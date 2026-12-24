import { readFileSync } from "node:fs";
import * as ort from "onnxruntime-web/wasm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { EMBEDDING_MODEL } from "../lib/adapt/asl-v31-embedder";
import { createAslV4lEmbedder, V4L_MODEL, V4L_PINS, V4L_SIZE } from "../lib/adapt/asl-v4l-embedder";
import { MemoryBackend } from "../lib/adapt/backend";
import { packClip, unpackClip, type LandmarkClip } from "../lib/adapt/clip";
import { CONFIGURATIONS, DEFAULT_CONFIGURATION, providersFor } from "../lib/adapt/configurations";
import { AdaptEngine } from "../lib/adapt/engine";
import { providerProblem, splitProvider, type EmbeddingProvider, type ProviderSource } from "../lib/adapt/provider";
import { AdaptSession } from "../lib/adapt/session";
import { AdaptStore } from "../lib/adapt/store";
import { limitsFor } from "../lib/adapt/tuning";
import { v31Adapt31Tuning, v31Adapt5Tuning, v31Tuning } from "../lib/adapt/tuning-v31";
import { v4lAdapt31Tuning, v4lAdapt42Tuning, v4lAdapt5Tuning, v4lWithV31WordsTuning } from "../lib/adapt/tuning-v4l";
import { ADAPT_ENGINES } from "../scripts/adapt-engines.mjs";
import { ADAPT_FILES, unusedAdaptFiles, V4L_FILES } from "../scripts/exclude-private-routes.mjs";
import { syntheticClip, type SyntheticSign } from "./fixtures/adapt-clips";
import { adaptPort } from "./fixtures/adapt-port";
import { fakeProvider } from "./fixtures/adapt-provider";

const NAMES: SyntheticSign[] = ["circle", "slide", "hold"];
const extent = (clip: LandmarkClip, axis: number) => { const values = clip.map(frame => frame[63 + axis]).filter(Number.isFinite); return Math.max(...values) - Math.min(...values); };
const place = (size: number, first: number) => (clip: LandmarkClip) => { const out = new Float32Array(size), x = extent(clip, 0), y = extent(clip, 1); out[first + (x > .15 && y < .1 ? 0 : y > .1 ? 1 : 2)] = 1; return out; };
const water = { accepted: "WATER", p: .97, pUnknown: .01, proto: .9 };
/** Stand-ins with the two real ids, sizes and fitted numbers. */
const words = (general = water) => fakeProvider(place(384, 10), general, { model: EMBEDDING_MODEL, tuning: v31Adapt31Tuning(EMBEDDING_MODEL) });
const signs = (tuning = v4lWithV31WordsTuning(V4L_MODEL, EMBEDDING_MODEL)) => fakeProvider(place(V4L_SIZE, 20), undefined, { model: V4L_MODEL, size: V4L_SIZE, tuning });
const open = (backend = new MemoryBackend()) => AdaptStore.open({ backend, legacy: null });
const teach = async (store: AdaptStore, names = NAMES) => { for (const name of names) await store.learn({ language: "asl", label: name, kind: "community" }, [1, 2, 3].map(seed => ({ clip: packClip(syntheticClip(name, seed)) })), "teach"); };
const start = (store: AdaptStore, sources: ProviderSource[]) => new AdaptSession(store, "asl", () => adaptPort({ sources }) as unknown as Worker);
const settled = async (session: AdaptSession) => { await vi.waitFor(() => { expect(session.status.state).toBe("ready"); expect(session.status.updating).toBeUndefined(); }); await session.review(); await new Promise(resolve => setTimeout(resolve, 20)); };
const stored = (store: AdaptStore) => store.signs().flatMap(sign => store.examples(sign.id)).map(example => [example.embedding?.model, example.previous?.model]);
/** The same two sources as "v31-v4l-adapt5", counting loads. */
function pair({ fail = false } = {}) {
  const v31 = words(), v4l = signs(), loads: string[] = [];
  const sources: ProviderSource[] = [
    { model: V4L_MODEL, whenTaught: true, load: async (loaded = []) => { loads.push("v4l"); if (fail) throw new Error("ASL V4 L model.onnx failed integrity verification"); return splitProvider(loaded.find(item => item.model === EMBEDDING_MODEL)!, v4l); } },
    { model: EMBEDDING_MODEL, load: async () => { loads.push("v31"); return v31; } }];
  return { v31, v4l, loads, sources };
}

describe("named configurations", () => {
  it("default to V3.1 with Adapt 3.1's rules, whatever is asked for by mistake", () => {
    expect(DEFAULT_CONFIGURATION).toBe("v31-adapt31");
    for (const name of [undefined, "", "newest", "constructor", "__proto__"]) expect(providersFor(name)).toBe(CONFIGURATIONS["v31-adapt31"]);
    expect(providersFor("v4l-adapt5")).toBe(CONFIGURATIONS["v4l-adapt5"]);
  });
  it("always end with V3.1, so a missing V4 L file costs nobody their signs", () => {
    for (const sources of Object.values(CONFIGURATIONS)) { expect(sources.at(-1)!.model).toBe(EMBEDDING_MODEL); expect((sources.at(-1) as ProviderSource).whenTaught).toBeUndefined(); }
  });
  it("are the names a build accepts, and only a build that uses V4 L carries it", () => {
    expect([...ADAPT_ENGINES].sort()).toEqual(Object.keys(CONFIGURATIONS).sort());
    const files = (adapt?: string, engine?: string) => unusedAdaptFiles({ NEXT_PUBLIC_SIGNRELAY_ADAPT: adapt, NEXT_PUBLIC_SIGNRELAY_ADAPT_ENGINE: engine } as never);
    expect(files()).toEqual([...ADAPT_FILES, ...V4L_FILES]); expect(files("0", "v4l-adapt5")).toEqual([...ADAPT_FILES, ...V4L_FILES]); expect(files("1")).toEqual(V4L_FILES); expect(files("1", "v31-adapt5")).toEqual(V4L_FILES); expect(files("1", "v31-v4l-adapt5")).toEqual([]);
  });
  it("ask instead of suggesting where no general word vouches for a match, in Adapt 5 only", () => {
    for (const tuning of [v31Adapt5Tuning("m"), v4lAdapt5Tuning("m"), v4lWithV31WordsTuning("m", "w")]) {
      expect(limitsFor(tuning, true)).toBe(tuning.limits); expect(limitsFor(tuning, false).suggest).toBeGreaterThan(tuning.limits.suggest); expect(limitsFor(tuning, false).ask).toBeLessThan(limitsFor(tuning, false).suggest);
    }
    for (const tuning of [v31Tuning("m"), v31Adapt31Tuning("m"), v4lAdapt42Tuning("m")]) expect(limitsFor(tuning, false)).toBe(tuning.limits);
  });
  it("use numbers fitted for the model they come with", () => {
    for (const tuning of [v31Tuning, v31Adapt31Tuning, v31Adapt5Tuning]) expect(providerProblem(fakeProvider(place(384, 0), undefined, { model: EMBEDDING_MODEL, tuning: tuning(EMBEDDING_MODEL) }))).toBeNull();
    for (const tuning of [v4lAdapt31Tuning, v4lAdapt42Tuning, v4lAdapt5Tuning]) expect(providerProblem(signs(tuning(V4L_MODEL)))).toBeNull();
    expect(providerProblem(fakeProvider(place(384, 0), undefined, { model: EMBEDDING_MODEL, tuning: v4lAdapt5Tuning(EMBEDDING_MODEL) }))).toMatch(/another size/);
    const versions = [v31Tuning, v31Adapt31Tuning, v31Adapt5Tuning, v4lAdapt31Tuning, v4lAdapt42Tuning, v4lAdapt5Tuning].map(tuning => tuning("m").version); expect(new Set(versions).size).toBe(versions.length);
  });
});

describe("words from V3.1, personal signs with V4 L", () => {
  it("takes each half from its own model, and refuses numbers fitted for one model alone", async () => {
    const v31 = words(), v4l = signs(), both = splitProvider(v31, v4l), clip = syntheticClip("circle", 1), output = await both.embed(clip);
    expect(providerProblem(both)).toBeNull(); expect(output!.embedding).toEqual(place(V4L_SIZE, 20)(clip)); expect(output!.general.accepted).toBe("WATER"); expect(both.model).toBe(V4L_MODEL);
    expect(providerProblem(splitProvider(v31, signs(v4lAdapt5Tuning(V4L_MODEL))))).toMatch(/other general words/); expect(providerProblem(signs())).toMatch(/other general words/);
    const before = v31.calls; await both.embedOnly!(clip); expect(v31.calls).toBe(before);
  });
  it("fetches V4 L only when there is a sign to compare with, and V3.1 once", async () => {
    const store = await open(), { loads, sources, v31, v4l } = pair(), session = start(store, sources); await settled(session);
    expect(loads).toEqual(["v31"]); expect((await session.recognise(syntheticClip("circle", 9))).recognition.general?.label).toBe("WATER"); expect(v4l.calls).toBe(0);
    await teach(store); await vi.waitFor(() => expect(stored(store).every(([model]) => model === V4L_MODEL)).toBe(true)); await settled(session);
    expect(loads).toEqual(["v31", "v4l"]); expect(v31.closed).toBe(false); expect(v4l.closed).toBe(false); expect(session.status.model).toBe(`${EMBEDDING_MODEL} + ${V4L_MODEL}`);
    const { recognition, embedding } = await session.recognise(syntheticClip("slide", 9)); expect(embedding!.model).toBe(V4L_MODEL); expect(recognition.personal[0]).toMatchObject({ method: "embedding", sign: { label: "SLIDE" } }); expect(recognition.general?.label).toBe("WATER");
    session.close();
  });
  it("goes on with V3.1 when V4 L cannot be loaded, and says why", async () => {
    const store = await open(); await teach(store); const { loads, sources } = pair({ fail: true }), session = start(store, sources); await settled(session);
    await vi.waitFor(() => expect(stored(store)).toEqual(Array(9).fill([EMBEDDING_MODEL, undefined])));
    expect(session.status).toMatchObject({ state: "ready", network: true, problem: expect.stringMatching(/integrity/) }); expect((await session.recognise(syntheticClip("hold", 9))).recognition.personal[0].sign.label).toBe("HOLD");
    await store.updateSettings({ correctionLearning: true }); await session.review(); expect(loads).toEqual(["v31", "v4l"]);
    session.close();
  });
  it("goes up and down again without losing a sign or computing twice", async () => {
    const store = await open(), classic = pair(), first = start(store, [classic.sources[1]]); await teach(store); await settled(first); first.close(); expect(stored(store)).toEqual(Array(9).fill([EMBEDDING_MODEL, undefined]));
    const recordings = store.signs().flatMap(sign => store.examples(sign.id).map(example => example.clip));
    const up = pair(), second = start(store, up.sources); await vi.waitFor(() => expect(stored(store)).toEqual(Array(9).fill([V4L_MODEL, EMBEDDING_MODEL]))); await settled(second); expect(up.v31.calls).toBe(0); expect(up.v4l.calls).toBe(9); second.close();
    const down = pair(), third = start(store, [down.sources[1]]); await settled(third); expect(down.v31.calls).toBe(0); expect((await third.recognise(syntheticClip("circle", 9))).recognition.personal[0]).toMatchObject({ method: "embedding", sign: { label: "CIRCLE" } }); third.close();
    const again = pair(), fourth = start(store, again.sources); await settled(fourth); await vi.waitFor(() => expect(fourth.status.model).toContain(V4L_MODEL)); expect(again.v4l.calls).toBe(0); fourth.close();
    expect(store.signs().flatMap(sign => store.examples(sign.id).map(example => example.clip))).toEqual(recordings);
  });
  it("does not let V3.1 read again what V4 L has read, unless V4 L fails", async () => {
    const store = await open(), up = pair(), first = start(store, up.sources); await teach(store); await vi.waitFor(() => expect(stored(store).every(([model]) => model === V4L_MODEL)).toBe(true)); await settled(first); first.close();
    for (const sign of store.signs()) await store.cacheEmbeddings(store.examples(sign.id).map(({ id, embedding }) => ({ exampleId: id, embedding: embedding! }))); const bare = store.signs().flatMap(sign => store.examples(sign.id)).map(example => ({ ...example, previous: undefined }));
    (store as unknown as { state: { examples: Map<string, unknown> } }).state.examples = new Map(bare.map(example => [example.id, example]));
    const again = pair(), second = start(store, again.sources); await settled(second); await vi.waitFor(() => expect(second.status.model).toContain(V4L_MODEL)); expect([again.v31.calls, again.v4l.calls]).toEqual([0, 0]); expect((await second.recognise(syntheticClip("circle", 9))).recognition.personal[0]).toMatchObject({ method: "embedding", sign: { label: "CIRCLE" } }); second.close();
    const broken = pair({ fail: true }), third = start(store, broken.sources); await settled(third); await vi.waitFor(() => expect(broken.v31.calls).toBe(9)); await settled(third); expect((await third.recognise(syntheticClip("circle", 9))).recognition.personal[0]).toMatchObject({ method: "embedding", sign: { label: "CIRCLE" } }); third.close();
  });
  it("keeps matching when the disk is full, and stores the rest once there is room", async () => {
    const backend = new MemoryBackend(), store = await open(backend), first = start(store, [pair().sources[1]]); await teach(store); await settled(first); first.close();
    const write = vi.spyOn(backend, "apply").mockImplementation(() => Promise.reject(new DOMException("full", "QuotaExceededError")));
    const up = pair(), session = start(store, up.sources); await vi.waitFor(() => expect(session.status.model).toContain(V4L_MODEL)); await settled(session);
    expect((await session.recognise(syntheticClip("slide", 9))).recognition.personal[0]).toMatchObject({ method: "embedding", sign: { label: "SLIDE" } }); expect(stored(store)).toEqual(Array(9).fill([EMBEDDING_MODEL, undefined])); session.close();
    write.mockRestore(); const later = pair(), next = start(await open(backend), later.sources); await vi.waitFor(() => expect(later.v4l.calls).toBe(9)); await settled(next); next.close();
  });
  it("never compares vectors of two models, even of the same size", async () => {
    const store = await open(); await teach(store); const examples = store.signs().flatMap(sign => store.examples(sign.id)), v31 = words(), engine = new AdaptEngine(v31);
    const foreign = examples.map(example => ({ ...example, clip: null, embedding: { model: "asl-v9:000000000000", values: place(384, 10)(unpackClip(example.clip!)) } }));
    const { state } = await engine.configure({ language: "asl", enabled: true, signs: store.signs(), examples: foreign }); expect(state.pending).toBe(0);
    expect((await engine.recognise(syntheticClip("circle", 9))).recognition.personal).toEqual([]);
  });
});

describe("the real V4 L files", () => {
  const dir = "engine-v4/models/v4.0-l1/", read = (file: string) => readFileSync(dir + file), text = (file: string) => readFileSync(dir + file, "utf8"); let v4l: EmbeddingProvider;
  beforeAll(async () => { ort.env.wasm.numThreads = 1; v4l = await createAslV4lEmbedder({ model: read("model.onnx"), meta: text("meta.json"), policy: text("policy.json") }, v4lAdapt5Tuning); });
  it("are the pinned ones and give one unit vector per recording, always the same", async () => {
    for (const [file, pin] of Object.entries(V4L_PINS)) expect(read(file).byteLength).toBe(pin.bytes);
    expect(providerProblem(v4l)).toBeNull(); const clip = syntheticClip("circle", 1), one = await v4l.embed(clip), other = await v4l.embed(unpackClip(packClip(clip)));
    expect(one!.embedding).toHaveLength(640); expect(Math.hypot(...one!.embedding)).toBeCloseTo(1, 3); expect((await v4l.embed(clip))!.embedding).toEqual(one!.embedding);
    expect(one!.embedding.reduce((sum, value, i) => sum + value * other!.embedding[i], 0)).toBeGreaterThan(.999); expect(await v4l.embed(clip.map(() => new Float32Array(258).fill(NaN)))).toBeNull();
  });
  it("are refused when they are for another track, input or size", async () => {
    const meta = JSON.parse(text("meta.json")), attempt = (change: object) => createAslV4lEmbedder({ model: read("model.onnx"), meta: JSON.stringify({ ...meta, ...change }), policy: text("policy.json") }, v4lAdapt5Tuning);
    await expect(attempt({ track: "R" })).rejects.toThrow(/track L/); for (const change of [{ input: { ...meta.input, contract: "clip4-3" } }, { embedding: { ...meta.embedding, size: 384 } }, { embedding: { ...meta.embedding, id: "asl-v4.0-l2:000000000000" } }]) await expect(attempt(change)).rejects.toThrow(/contract/);
  });
  it("teaches and recognises through the engine", async () => {
    const store = await open(); await teach(store); const engine = new AdaptEngine(v4l); await engine.configure({ language: "asl", enabled: true, signs: store.signs(), examples: store.signs().flatMap(sign => store.examples(sign.id)) });
    for (const name of NAMES) expect((await engine.recognise(syntheticClip(name, 50))).recognition.personal.sort((a, b) => b.score - a.score)[0].sign.label).toBe(name.toUpperCase());
  });
});
