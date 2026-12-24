import { AslV31Segmenter } from "../asl-v31-segmenter";
import type { LanguageId } from "../model-adapters";
import type { VisionFrame } from "../vision-types";
import type { GeneralSignal, Recognition } from "./arbitration";
import { frameFeatures, packClip, type LandmarkClip, type PackedClip } from "./clip";
import type { Assessment, AssessmentTarget, EngineConfig, Insights, ProviderState } from "./engine";
import { ADAPT_ENGINE } from "./flag";
import type { ExampleNote, Guidance } from "./guidance";
import type { Confusion } from "./learning";
import type { AdaptStore } from "./store";
import { AdaptError, type Movement, type StoredEmbedding } from "./types";

export type Embedding = StoredEmbedding;
/** The sign that was just performed. Held in memory only, until the next one or `forget`. */
export type Observation = { clip: LandmarkClip; packed: PackedClip; embedding: Embedding | null; recognition: Recognition; at: number; /** Milliseconds from the end of the sign to the answer. */ took: number };
/** "off": the user turned personal recognition off, so no worker runs and no model is downloaded. */
export type EngineStatus = { state: "off" | "starting" | "ready" | "failed"; network: boolean; /** Name of the model signs are matched with. */ model?: string; /** Saved examples still to be read by the newest model. Matching works meanwhile. */ updating?: number; problem?: string };

export type AdaptRequest =
  | { type: "start"; id: number; loadNetwork: boolean; /** lib/adapt/configurations.ts. The default when missing or unknown. */ configuration?: string }
  | { type: "upgrade"; id: number }
  | { type: "configure"; id: number; config: EngineConfig }
  | { type: "recognise"; id: number; clip: LandmarkClip; external?: GeneralSignal | null }
  | { type: "assess"; id: number; clip: LandmarkClip; target: AssessmentTarget; rawEnds: boolean; secondHandLost?: boolean }
  | { type: "guide"; id: number; target: AssessmentTarget }
  | { type: "review"; id: number }
  | { type: "backfill"; id: number; count: number }
  | { type: "insights"; id: number; noted: Confusion[] };
type Embedded = { embeddings: { exampleId: string; embedding: Embedding }[]; state: ProviderState };
export type AdaptReplies = {
  start: { network: boolean; model?: string; problem?: string };
  upgrade: { state: ProviderState; problem?: string };
  /** `upgrade`: a better model could be loaded now that there are signs to compare with. */
  configure: Embedded & { upgrade?: boolean };
  backfill: Embedded;
  insights: Insights;
  recognise: { recognition: Recognition; embedding: Embedding | null };
  assess: Assessment;
  guide: Guidance | null;
  review: ExampleNote[];
};
export type AdaptResponse = { id: number; result?: AdaptReplies[keyof AdaptReplies]; error?: string };
/** What the camera showed of a take that its recording does not. */
export type Seen = { secondHandLost: boolean };
type Port = Pick<Worker, "postMessage" | "terminate" | "onmessage" | "onerror">;

/** Share of a take's hand frames without the second hand from which it is worth another try (docs/sprint-11/ADAPT5_REPORT.md, second hand). */
const SECOND_HAND_LOST = 0.3;
const REPLY_TIMEOUT_MS = 15_000;
const START_TIMEOUT_MS = 120_000;
/** Recordings read per request, so that recognition gets its turn in between, and how many to collect, or how long to wait, before writing them: closing the page loses only what was not written. */
const BACKFILL_BATCH = 8, SAVE_BATCH = 256, SAVE_MS = 1500;

/**
 * Connects a camera to personal recognition for one language. Feed it tracked frames; it
 * finds complete signs (hands up to hands at rest) and reports one result for each.
 * Matching runs in its own worker. Nothing it sees is stored unless the app calls the store.
 */
export class AdaptSession {
  readonly language: LanguageId;
  status: EngineStatus = { state: "off", network: false };
  observation: Observation | null = null;

  private takes: ((clip: LandmarkClip, seen: Seen) => void) | null = null;
  /** Frames since the last sign with a hand, and those where the second hand got the first one's label and was dropped (frameFeatures). */
  private hands = { frames: 0, lost: 0 };
  private external: (() => GeneralSignal | null) | null = null;
  private segmenter = new AslV31Segmenter();
  private worker: Port | null = null;
  private pending = new Map<number, { resolve: (value: never) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  private nextId = 0;
  private closed = false;
  private generation = 0;
  private restarts = 0;
  private confusions: Confusion[] = [];
  private filling = false;
  private savingRevision: number | null = null;
  private configured: Promise<void> = Promise.resolve();
  private unsubscribe: () => void;
  private listeners = new Set<(observation: Observation) => void>();
  private statusListeners = new Set<() => void>();

  constructor(private store: AdaptStore, language: LanguageId,
    private createWorker: () => Port = () => new Worker("/workers/adapt.worker.js", { type: "module" }), private configuration: string | undefined = ADAPT_ENGINE) {
    this.language = language;
    this.unsubscribe = store.subscribe(() => this.sync());
    this.sync();
  }

  onResult(listener: (observation: Observation) => void) { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; }
  onStatus(listener: () => void) { this.statusListeners.add(listener); return () => { this.statusListeners.delete(listener); }; }

  /** While teaching: completed signs go to `listener` instead of being recognised. Returns a stop function. */
  captureTakes(listener: (clip: LandmarkClip, seen: Seen) => void) { this.takes = listener; return () => { if (this.takes === listener) this.takes = null; }; }
  /** Supplies the app's own result for the same sign, for languages without V3.1 (docs/adapt/INTEGRATION.md). */
  setGeneralSource(read: (() => GeneralSignal | null) | null) { this.external = read; }

  /** @param aspect video width / height, only used when the frame has no V3.1 features. */
  pushFrame(frame: VisionFrame, aspect?: number) {
    if (this.closed || this.status.state === "off") return { reason: "hands" as const };
    const { reason, clip } = this.segmenter.observe(frame.timestamp, frameFeatures(frame, aspect));
    if (frame.hands.length) this.hands.frames++;
    if (frame.hands.length === 2 && frame.hands[0].handedness !== "Unknown" && frame.hands[0].handedness === frame.hands[1].handedness) this.hands.lost++;
    if (clip) {
      const seen = { secondHandLost: this.hands.lost > this.hands.frames * SECOND_HAND_LOST }; this.hands = { frames: 0, lost: 0 };
      if (this.takes) this.takes(clip, seen);
      else void this.recognise(clip).catch(() => { /* reported through status */ });
    }
    return { reason };
  }

  async recognise(clip: LandmarkClip, external = this.external?.() ?? null): Promise<Observation> {
    const generation = this.generation, started = performance.now();
    await this.configured;
    const { recognition, embedding } = await this.call("recognise", { clip, external });
    const observation = { clip, packed: packClip(clip), embedding, recognition, at: Date.now(), took: performance.now() - started };
    if (generation === this.generation) {
      this.observation = observation;
      for (const listener of this.listeners) listener(observation);
    }
    return observation;
  }

  async assess(clip: LandmarkClip, target: AssessmentTarget, rawEnds = true, { secondHandLost }: Partial<Seen> = {}) {
    await this.configured;
    return this.call("assess", { clip, target, rawEnds, secondHandLost });
  }

  /** What to do next while teaching (lib/adapt/guidance.ts). Null when there is no measured basis for advice. */
  async guide(target: AssessmentTarget) { await this.configured; return this.call("guide", { target }); }
  /** Saved examples worth a second look. Changes nothing. */
  async review() { await this.configured; return this.call("review", {}); }

  /** How each taught sign is doing and which signs keep being mixed up (lib/adapt/learning.ts). Changes nothing. */
  async insights() { await this.configured; return this.call("insights", { noted: this.confusions }); }
  /** The user corrected one of their signs to another. Kept for this visit only, and only to advise them. */
  noteConfusion(confusion: Confusion) { this.confusions = [...this.confusions.slice(-99), confusion]; }

  /** Call on camera stop, tracking loss or language change: a sign never spans a break. */
  reset() { this.segmenter.reset(); this.hands = { frames: 0, lost: 0 }; this.forget(); }
  forget() { this.generation++; this.observation = null; }

  close() {
    this.closed = true;
    this.unsubscribe();
    this.forget(); this.confusions = [];
    this.stopWorker(new Error("Personal recognition was closed."));
    this.listeners.clear(); this.statusListeners.clear();
  }

  /** Follow the user's on/off setting. Off releases the worker and everything in it. */
  private sync() {
    if (this.closed) return;
    if (!this.store.settings.enabled) {
      if (this.status.state === "off") return;
      this.reset(); this.confusions = [];
      this.stopWorker(new Error("Personal recognition is off."));
      this.setStatus({ state: "off", network: false });
    } else if (this.status.state === "off") { this.restarts = 0; this.start(); }
    // Embeddings saved by this session came from the worker, so it need not be told.
    else if (this.savingRevision === null || this.store.getRevision() !== this.savingRevision) this.configure();
  }

  private start() {
    try {
      const worker = this.createWorker();
      this.worker = worker;
      worker.onmessage = ({ data }: MessageEvent<AdaptResponse>) => {
        const request = this.pending.get(data.id);
        if (!request || worker !== this.worker) return;
        this.pending.delete(data.id);
        clearTimeout(request.timer);
        if (data.error) request.reject(new Error(data.error)); else request.resolve(data.result as never);
      };
      worker.onerror = event => { (event as Event).preventDefault?.(); if (worker === this.worker) this.fail("Personal recognition stopped unexpectedly."); };
      this.setStatus({ state: "starting", network: false });
      this.call("start", { loadNetwork: true, configuration: this.configuration }).then(({ network, model, problem }) => {
        this.setStatus({ state: "ready", network, model, problem });
        this.configure();
      }).catch(error => { if (worker === this.worker) this.fail(error.message); });
      // Configure before the network has loaded, so landmark matching is usable meanwhile.
      this.configure();
    } catch (error) { this.fail(error instanceof Error ? error.message : String(error)); }
  }

  private configure() {
    if (this.closed || !this.worker) return;
    const signs = this.store.signs({ language: this.language });
    const config: EngineConfig = { language: this.language, enabled: this.store.settings.enabled, signs,
      examples: signs.flatMap(sign => this.store.examples(sign.id)) };
    this.configured = this.call("configure", { config }).then(result => { void this.keep(result.embeddings).then(() => result.upgrade ? this.upgrade() : this.fill(result.state)); }).catch(() => { /* matching falls back to the general result */ });
  }

  /** Load the better model without holding anything up. If that fails, matching stays as it is and `status.problem` says why. */
  private async upgrade() {
    const worker = this.worker;
    try {
      const { state, problem } = await this.call("upgrade", {});
      if (worker !== this.worker) return;
      this.setStatus({ ...this.status, model: state.name ?? this.status.model, ...(problem ? { problem } : {}) });
      await this.fill(state);
    } catch { /* the worker stopped */ }
  }

  /** Let a new model read the saved recordings, a few at a time. Safe to interrupt: what was read is saved, the rest is done next time. */
  private async fill(state: ProviderState) {
    if (this.filling) return;
    this.filling = true;
    const worker = this.worker;
    let unsaved: Embedded["embeddings"] = [], savedAt = performance.now();
    try {
      while (state.pending && worker === this.worker && !this.closed) {
        this.setStatus({ ...this.status, model: state.name ?? undefined, updating: state.pending });
        const next: Embedded = await this.call("backfill", { count: BACKFILL_BATCH });
        unsaved.push(...next.embeddings);
        if (unsaved.length >= SAVE_BATCH || performance.now() - savedAt > SAVE_MS) { const ready = unsaved; unsaved = []; await this.keep(ready); savedAt = performance.now(); }
        state = next.state;
      }
    } catch { /* the worker stopped; it starts over from what was saved */ }
    finally {
      this.filling = false;
      await this.keep(unsaved);
      if (worker === this.worker && this.status.updating !== undefined) this.setStatus({ ...this.status, model: state.name ?? this.status.model, updating: undefined });
    }
  }

  private async keep(embeddings: Embedded["embeddings"]) {
    if (!embeddings.length || this.closed) return;
    try {
      const saving = this.store.cacheEmbeddings(embeddings);
      this.savingRevision = this.store.getRevision() + 1;
      await saving;
    } catch { /* recomputed next visit */ }
    finally { this.savingRevision = null; }
  }

  private call<K extends keyof AdaptReplies>(type: K, body: Omit<Extract<AdaptRequest, { type: K }>, "type" | "id">) {
    return new Promise<AdaptReplies[K]>((resolve, reject) => {
      if (!this.worker) { reject(new AdaptError("unavailable", "Personal recognition is not running.")); return; }
      const id = ++this.nextId;
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error("Personal recognition took too long.")); this.fail("Personal recognition took too long."); },
        type === "recognise" || type === "assess" || type === "backfill" ? REPLY_TIMEOUT_MS : START_TIMEOUT_MS);
      this.pending.set(id, { resolve: resolve as (value: never) => void, reject, timer });
      try { this.worker.postMessage({ type, id, ...body }); }
      catch (error) { clearTimeout(timer); this.pending.delete(id); reject(error instanceof Error ? error : new Error(String(error))); }
    });
  }

  private fail(problem: string) {
    if (this.closed) return;
    this.stopWorker(new Error(problem));
    this.setStatus({ state: "failed", network: false, problem });
    // One automatic restart. After that the app keeps its general recognition.
    if (this.restarts++ < 1) this.start();
  }

  private stopWorker(reason: Error) {
    if (this.worker) { this.worker.onmessage = this.worker.onerror = null; this.worker.terminate(); this.worker = null; }
    for (const { reject, timer } of this.pending.values()) { clearTimeout(timer); reject(reason); }
    this.pending.clear();
  }

  private setStatus(status: EngineStatus) { this.status = status; for (const listener of this.statusListeners) listener(); }
}

/** Movement options shown to users. */
export const MOVEMENT_LABELS: Record<Movement, string> = { auto: "Let SignRelay decide", static: "Held handshape", moving: "Moving sign" };
