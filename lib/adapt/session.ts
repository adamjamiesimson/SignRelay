import { AslV31Segmenter } from "../asl-v31-segmenter";
import type { LanguageId } from "../model-adapters";
import type { VisionFrame } from "../vision-types";
import { MAX_TRACKING_GAP_MS } from "../frame-timing";
import type { GeneralSignal, Recognition } from "./arbitration";
import { frameFeatures, packClip, type LandmarkClip, type PackedClip } from "./clip";
import type { Assessment, AssessmentTarget, EngineConfig } from "./engine";
import type { ExampleNote, Guidance } from "./guidance";
import type { AdaptStore } from "./store";
import { AdaptError, type Movement, type PersonalExample } from "./types";

export type Embedding = NonNullable<PersonalExample["embedding"]>;
/** The sign that was just performed. Held in memory only, until the next one or `forget`. */
export type Observation = { clip: LandmarkClip; packed: PackedClip; embedding: Embedding | null; recognition: Recognition; at: number;
  /** When the movement ended (Date.now clock), so a caller can drop answers that came too late. */
  endedAt: number };
/** "off": the user turned personal recognition off, so no worker runs and no model is downloaded. */
export type EngineStatus = { state: "off" | "starting" | "ready" | "failed"; network: boolean; problem?: string };

export type AdaptRequest =
  | { type: "start"; id: number; loadNetwork: boolean }
  | { type: "configure"; id: number; config: EngineConfig }
  | { type: "recognise"; id: number; clip: LandmarkClip; external?: GeneralSignal | null }
  | { type: "assess"; id: number; clip: LandmarkClip; target: AssessmentTarget; rawEnds: boolean }
  | { type: "guide"; id: number; target: AssessmentTarget }
  | { type: "review"; id: number };
export type AdaptReplies = {
  start: { network: boolean; problem?: string };
  configure: { embeddings: { exampleId: string; embedding: Embedding }[] };
  recognise: { recognition: Recognition; embedding: Embedding | null };
  assess: Assessment;
  guide: Guidance | null;
  review: ExampleNote[];
};
export type AdaptResponse = { id: number; result?: AdaptReplies[keyof AdaptReplies]; error?: string };
type Port = Pick<Worker, "postMessage" | "terminate" | "onmessage" | "onerror">;

const REPLY_TIMEOUT_MS = 15_000;
const START_TIMEOUT_MS = 120_000;

/**
 * Connects a camera to personal recognition for one language. Feed it tracked frames; it
 * finds complete signs (hands up to hands at rest) and reports one result for each.
 * Matching runs in its own worker. Nothing it sees is stored unless the app calls the store.
 */
export class AdaptSession {
  readonly language: LanguageId;
  status: EngineStatus = { state: "off", network: false };
  observation: Observation | null = null;

  private takes: ((clip: LandmarkClip) => void) | null = null;
  private external: (() => GeneralSignal | null) | null = null;
  private segmenter = new AslV31Segmenter();
  private lastFrame = -Infinity;
  private worker: Port | null = null;
  private pending = new Map<number, { resolve: (value: never) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  private nextId = 0;
  private closed = false;
  private generation = 0;
  private restarts = 0;
  private configured: Promise<void> = Promise.resolve();
  private unsubscribe: () => void;
  private listeners = new Set<(observation: Observation) => void>();
  private statusListeners = new Set<() => void>();

  constructor(private store: AdaptStore, language: LanguageId,
    private createWorker: () => Port = () => new Worker("/workers/adapt.worker.js", { type: "module" })) {
    this.language = language;
    this.unsubscribe = store.subscribe(() => this.sync());
    this.sync();
  }

  onResult(listener: (observation: Observation) => void) { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; }
  onStatus(listener: () => void) { this.statusListeners.add(listener); return () => { this.statusListeners.delete(listener); }; }

  /** While teaching: completed signs go to `listener` instead of being recognised. Returns a stop function. */
  captureTakes(listener: (clip: LandmarkClip) => void) { this.takes = listener; return () => { if (this.takes === listener) this.takes = null; }; }
  /** Supplies the app's own result for the same sign, for languages without V3.1 (docs/adapt/INTEGRATION.md). */
  setGeneralSource(read: (() => GeneralSignal | null) | null) { this.external = read; }

  /** @param aspect video width / height, only used when the frame has no V3.1 features. */
  pushFrame(frame: VisionFrame, aspect?: number) {
    if (this.closed || this.status.state === "off") return { reason: "hands" as const };
    // A sign never spans a break in the picture.
    if (frame.timestamp - this.lastFrame > MAX_TRACKING_GAP_MS) this.segmenter.reset();
    this.lastFrame = frame.timestamp;
    const { reason, clip } = this.segmenter.observe(frame.timestamp, frameFeatures(frame, aspect));
    if (clip) {
      if (this.takes) this.takes(clip);
      else void this.recognise(clip).catch(() => { /* reported through status */ });
    }
    return { reason };
  }

  async recognise(clip: LandmarkClip, external = this.external?.() ?? null): Promise<Observation> {
    const generation = this.generation, endedAt = Date.now();
    await this.configured;
    const { recognition, embedding } = await this.call("recognise", { clip, external });
    const observation = { clip, packed: packClip(clip), embedding, recognition, at: Date.now(), endedAt };
    if (generation === this.generation) {
      this.observation = observation;
      for (const listener of this.listeners) listener(observation);
    }
    return observation;
  }

  async assess(clip: LandmarkClip, target: AssessmentTarget, rawEnds = true) {
    await this.configured;
    return this.call("assess", { clip, target, rawEnds });
  }

  /** What to do next while teaching (lib/adapt/guidance.ts). Null when there is no measured basis for advice. */
  async guide(target: AssessmentTarget) { await this.configured; return this.call("guide", { target }); }
  /** Saved examples worth a second look. Changes nothing. */
  async review() { await this.configured; return this.call("review", {}); }

  /** Call on camera stop, tracking loss or language change: a sign never spans a break. */
  reset() { this.segmenter.reset(); this.forget(); }
  forget() { this.generation++; this.observation = null; }

  close() {
    this.closed = true;
    this.unsubscribe();
    this.forget();
    this.stopWorker(new Error("Personal recognition was closed."));
    this.listeners.clear(); this.statusListeners.clear();
  }

  /** Follow the user's on/off setting. Off releases the worker and everything in it. */
  private sync() {
    if (this.closed) return;
    if (!this.store.settings.enabled) {
      if (this.status.state === "off") return;
      this.reset();
      this.stopWorker(new Error("Personal recognition is off."));
      this.setStatus({ state: "off", network: false });
    } else if (this.status.state === "off") { this.restarts = 0; this.start(); }
    else this.configure();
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
      this.call("start", { loadNetwork: true }).then(({ network, problem }) => {
        this.setStatus({ state: "ready", network, problem });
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
    this.configured = this.call("configure", { config }).then(({ embeddings }) => {
      // Saving them notifies this session again; the second pass finds nothing left to compute.
      if (embeddings.length && !this.closed) void this.store.cacheEmbeddings(embeddings).catch(() => { /* recomputed next visit */ });
    }).catch(() => { /* matching falls back to the general result */ });
  }

  private call<K extends keyof AdaptReplies>(type: K, body: Omit<Extract<AdaptRequest, { type: K }>, "type" | "id">) {
    return new Promise<AdaptReplies[K]>((resolve, reject) => {
      if (!this.worker) { reject(new AdaptError("unavailable", "Personal recognition is not running.")); return; }
      const id = ++this.nextId;
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error("Personal recognition took too long.")); this.fail("Personal recognition took too long."); },
        type === "recognise" || type === "assess" ? REPLY_TIMEOUT_MS : START_TIMEOUT_MS);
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
