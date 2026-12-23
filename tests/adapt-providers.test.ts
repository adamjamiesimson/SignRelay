import { describe, expect, it, vi } from "vitest";
import { ASL_V31_SOURCE } from "../lib/adapt/asl-v31-embedder";
import { MemoryBackend } from "../lib/adapt/backend";
import { packClip, type LandmarkClip } from "../lib/adapt/clip";
import { AdaptEngine } from "../lib/adapt/engine";
import { loadProvider, providerProblem, type EmbeddingProvider, type ProviderSource } from "../lib/adapt/provider";
import { PROVIDERS } from "../lib/adapt/providers";
import { AdaptSession } from "../lib/adapt/session";
import { AdaptStore } from "../lib/adapt/store";
import { v31Tuning } from "../lib/adapt/tuning-v31";
import { validExample } from "../lib/adapt/validate";
import { syntheticClip, type SyntheticSign } from "./fixtures/adapt-clips";
import { adaptPort } from "./fixtures/adapt-port";
import { fakeProvider } from "./fixtures/adapt-provider";

const extent = (clip: LandmarkClip, axis: number) => { const values = clip.map(frame => frame[63 + axis]).filter(Number.isFinite); return Math.max(...values) - Math.min(...values); };
/** Two models of different size that place signs on different axes: their embeddings must never be compared. */
const place = (size: number, first: number) => (clip: LandmarkClip) => { const out = new Float32Array(size), x = extent(clip, 0), y = extent(clip, 1); out[first + (x > .15 && y < .1 ? 0 : y > .1 ? 1 : 2)] = 1; out[first + 3] = .2; const n = Math.hypot(...out); return out.map(v => v / n); };
const older = () => fakeProvider(place(384, 10), undefined, { model: "v-old" }), newer = () => fakeProvider(place(64, 20), undefined, { model: "v-new", size: 64 });
const source = (provider: EmbeddingProvider): ProviderSource => ({ model: provider.model, load: async () => provider });
const open = (backend = new MemoryBackend()) => AdaptStore.open({ backend, legacy: null });
const NAMES: SyntheticSign[] = ["circle", "slide", "hold"];
const teach = async (store: AdaptStore, seeds = [1, 2, 3]) => { for (const name of NAMES) await store.learn({ language: "asl", label: name, kind: "community" }, seeds.map(seed => ({ clip: packClip(syntheticClip(name, seed)) })), "teach"); };
const settled = async (session: AdaptSession) => { await vi.waitFor(() => { expect(session.status.state).toBe("ready"); expect(session.status.updating).toBeUndefined(); }); await session.review(); await new Promise(resolve => setTimeout(resolve, 20)); };
const start = (store: AdaptStore, sources: ProviderSource[]) => new AdaptSession(store, "asl", () => adaptPort({ sources }) as unknown as Worker);
const best = async (session: AdaptSession, name: SyntheticSign) => (await session.recognise(syntheticClip(name, 50))).recognition.personal[0];
const models = (store: AdaptStore) => store.signs().flatMap(sign => store.examples(sign.id)).map(example => [example.embedding?.model, example.previous?.model]);

describe("choosing a model", () => {
  it("only trusts a model that brings numbers fitted for exactly itself", () => {
    expect(providerProblem(older())).toBeNull(); expect(providerProblem(newer())).toBeNull();
    expect(providerProblem(fakeProvider(place(384, 0), undefined, { tuning: null }))).toMatch(/no fitted limits/);
    expect(providerProblem(fakeProvider(place(384, 0), undefined, { model: "v4", tuning: v31Tuning("v3") }))).toMatch(/another model/);
    expect(providerProblem(fakeProvider(place(64, 0), undefined, { model: "v4", size: 64, tuning: v31Tuning("v4") }))).toMatch(/another size/);
    expect(providerProblem({ ...older(), prototypes: new Float32Array(5) })).toMatch(/damaged/);
  });
  it("falls back to the model before it when the newest fails, is unfitted or is not what was expected", async () => {
    const unfitted = fakeProvider(place(384, 0), undefined, { model: "v4", tuning: null }), old = older();
    const { provider, problems } = await loadProvider([{ model: "v5", load: async () => { throw new Error("download failed"); } }, source(unfitted), { model: "v9", load: async () => newer() }, source(old)]);
    expect(provider).toBe(old); expect(problems).toEqual(["download failed", expect.stringMatching(/no fitted limits/), expect.stringMatching(/not the expected version/)]); expect(unfitted.closed).toBe(true);
  });
  it("knows every model's id without loading it, and none twice", () => {
    expect(PROVIDERS).toContain(ASL_V31_SOURCE); expect(PROVIDERS.every(item => /^[a-z0-9.-]+:[0-9a-f]{12}$/.test(item.model))).toBe(true); expect(new Set(PROVIDERS.map(item => item.model)).size).toBe(PROVIDERS.length);
  });
});

describe("moving saved signs to a new model", () => {
  it("keeps every sign, recording and undo step, and stores the old model's embeddings beside the new", async () => {
    const store = await open(), first = start(store, [source(older())]); await teach(store); await settled(first); first.close();
    const before = { signs: store.signs().map(sign => sign.id), examples: store.signs().flatMap(sign => store.examples(sign.id).map(({ id, fingerprint, clip }) => [id, fingerprint, clip])), history: store.history() };
    expect(models(store)).toEqual(Array(9).fill(["v-old", undefined]));
    const session = start(store, [source(newer()), source(older())]); await settled(session);
    expect(models(store)).toEqual(Array(9).fill(["v-new", "v-old"]));
    expect({ signs: store.signs().map(sign => sign.id), examples: store.signs().flatMap(sign => store.examples(sign.id).map(({ id, fingerprint, clip }) => [id, fingerprint, clip])), history: store.history() }).toEqual(before);
    expect(store.signs().flatMap(sign => store.examples(sign.id)).every(validExample)).toBe(true);
    for (const name of NAMES) expect((await best(session, name)).sign.text.toLowerCase()).toBe(name);
    session.close();
  });
  it("goes back to the old model without recomputing anything", async () => {
    const store = await open(), one = start(store, [source(older())]); await teach(store); await settled(one); one.close();
    const two = start(store, [source(newer()), source(older())]); await settled(two); two.close();
    const back = older(), three = start(store, [{ model: "v-new", load: async () => { throw new Error("gone"); } }, source(back)]); await settled(three);
    expect(back.calls).toBe(0); expect(three.status).toMatchObject({ network: true, model: "v-old", problem: "gone" });
    expect(await best(three, "circle")).toMatchObject({ method: "embedding", sign: { label: "CIRCLE" } });
    three.close();
  });
  it("matches with the old model until the new one has read everything, then lets the old one go", async () => {
    const store = await open(), first = start(store, [source(older())]); await teach(store, Array.from({ length: 16 }, (_, i) => i + 1)); await settled(first); first.close();
    const examples = store.signs().flatMap(sign => store.examples(sign.id)), old = older(), next = newer(), engine = new AdaptEngine(); engine.setProviders([next, old]);
    const { state } = await engine.configure({ language: "asl", enabled: true, signs: store.signs(), examples }); expect(state).toMatchObject({ model: "v-old", pending: 48 - 24 });
    expect((await engine.recognise(syntheticClip("slide", 50))).recognition.personal[0]).toMatchObject({ method: "embedding", sign: { label: "SLIDE" } });
    expect((await engine.backfill(20)).state).toMatchObject({ model: "v-old", pending: 4 }); expect((await engine.backfill(20)).state).toMatchObject({ model: "v-new", pending: 0 });
    expect((await engine.recognise(syntheticClip("slide", 50))).recognition.personal[0]).toMatchObject({ method: "embedding", sign: { label: "SLIDE" } });
    const session = start(store, [source(next), source(old)]); await settled(session); expect(old.closed).toBe(true); expect(next.closed).toBe(false); session.close();
  });
  it("carries on where it stopped when interrupted", async () => {
    const backend = new MemoryBackend(), store = await open(backend), first = start(store, [source(older())]); await teach(store); await settled(first); first.close();
    const examples = store.signs().flatMap(sign => store.examples(sign.id)), engine = new AdaptEngine(newer()), config = { language: "asl" as const, enabled: true, signs: store.signs(), examples };
    await store.cacheEmbeddings((await engine.configure(config)).embeddings.slice(0, 4));
    const next = newer(), session = start(await open(backend), [source(next), source(older())]); await settled(session); expect(next.calls).toBe(5); session.close();
  });
  it("leaves a recording the new model can't read to its landmarks, and tries it once", async () => {
    const refuses = newer(), read = refuses.embed.bind(refuses); let tries = 0; refuses.embed = clip => { if (extent(clip, 0) > .15 && extent(clip, 1) < .1) { tries++; return Promise.resolve(null); } return read(clip); };
    const store = await open(); await teach(store); const session = start(store, [source(refuses)]); await settled(session);
    expect(tries).toBe(3); expect(store.signs()).toHaveLength(3); await store.updateSettings({ correctionLearning: true }); await session.review(); expect(tries).toBe(3);
    session.close();
  });
  it("moves to a new model from a backup, which holds recordings and no embeddings", async () => {
    const { createBackup, parseBackup } = await import("../lib/adapt/backup"), store = await open(), first = start(store, [source(older())]); await teach(store); await settled(first); first.close();
    const text = await createBackup(store); expect(text).not.toContain("v-old");
    const other = await open(); await other.importSigns((await parseBackup(text)).signs); const session = start(other, [source(newer())]); await settled(session);
    expect(models(other)).toEqual(Array(9).fill(["v-new", undefined])); expect((await best(session, "circle")).sign.label).toBe("CIRCLE"); session.close();
  });
});
