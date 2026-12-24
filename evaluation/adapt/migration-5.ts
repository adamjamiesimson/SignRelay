/**
 * Real recordings through every version of the code that people may have used, on one database.   migration-5.mjs PREFIX OUT.json
 *   PR #74's own store and engine (Adapt 3.1) -> this checkout with V4 L for personal signs -> PR #74 again -> this checkout again
 *   PR #79's own store and engine (Adapt 4.2) -> the same
 * After each step: every sign, recording and undo step is still there and byte for byte the same, and how many of the same test signs are answered with the right sign.
 */
import { writeFileSync, readFileSync } from "node:fs";
import { AdaptEngine as Engine31 } from "adapt31";
import { AdaptStore as Store31 } from "adapt31-store";
import { AdaptEngine as Engine42 } from "adapt42";
import { AdaptStore as Store42 } from "adapt42-store";
import { createAslV4lEmbedder, V4L_MODEL } from "../../lib/adapt/asl-v4l-embedder";
import { MemoryBackend } from "../../lib/adapt/backend";
import type { LandmarkClip } from "../../lib/adapt/clip";
import { EngineHost } from "../../lib/adapt/host";
import { splitProvider, type EmbeddingProvider, type ProviderSource } from "../../lib/adapt/provider";
import { AdaptStore } from "../../lib/adapt/store";
import { v31Adapt31Tuning } from "../../lib/adapt/tuning-v31";
import { v4lWithV31WordsTuning } from "../../lib/adapt/tuning-v4l";
import { labelKey } from "../../lib/adapt/types";
import { openBenchmark } from "./harness";

const [prefix, out] = process.argv.slice(2), bench = await openBenchmark(prefix), l1 = "engine-v4/models/v4.0-l1/", text = (file: string) => readFileSync(l1 + file, "utf8");
const real = await createAslV4lEmbedder({ model: readFileSync(`${l1}model.onnx`), meta: text("meta.json"), policy: text("policy.json") }, model => v4lWithV31WordsTuning(model, bench.real.model));
let read31 = 0, read4 = 0; const count = (provider: EmbeddingProvider, add: () => void): EmbeddingProvider => ({ ...provider, close() {}, embed: clip => { add(); return provider.embed(clip); } });
const v31 = count({ ...bench.real, tuning: v31Adapt31Tuning(bench.real.model) }, () => read31++), v4l = count(real, () => read4++), sources: ProviderSource[] = [{ model: V4L_MODEL, whenTaught: true, load: async () => splitProvider(v31, v4l) }, { model: v31.model, load: async () => v31 }];
const counts = new Map<string, number>(); for (const row of bench.rows) if (row.role === "enrol" && row.stored.frames) counts.set(row.signer, (counts.get(row.signer) ?? 0) + 1);
const signer = [...counts].sort((a, b) => b[1] - a[1])[0][0], taught = new Map<string, number[]>(); bench.rows.forEach((row, i) => { if (row.signer === signer && row.role === "enrol" && row.stored.frames && (taught.get(row.label)?.length ?? 0) < 3) taught.set(row.label, [...taught.get(row.label) ?? [], i]); });
const labels = [...taught.keys()].slice(0, 60), tests = bench.rows.flatMap((row, i) => row.signer === signer && row.role === "test" && row.stored.frames && labels.includes(row.label) ? [i] : []).slice(0, 80);
type Answer = { recognition: { personal: { sign: { label: string }; score: number; method: string }[] } };
async function score(recognise: (clip: LandmarkClip) => Promise<Answer>) { let right = 0, embedded = 0; for (const i of tests) { const [best] = (await recognise(bench.clips[i])).recognition.personal; if (best && labelKey(best.sign.label) === labelKey(bench.rows[i].label)) right++; if (best?.method === "embedding") embedded++; } return { right, of: tests.length, answeredByEmbedding: embedded }; }
const contents = (store: AdaptStore) => JSON.stringify([store.signs().map(({ id, label, text: shown, kind, movement }) => [id, label, shown, kind, movement]), store.signs().flatMap(sign => store.examples(sign.id).map(example => [example.id, example.fingerprint, example.createdAt, example.clip && [...example.clip.data]])), store.history()]);

/** The older apps, from their own commits. */
const older = (Store: typeof AdaptStore, Engine: typeof Engine31) => async (backend: MemoryBackend) => {
  const store = await Store.open({ backend, legacy: null } as never), engine = new Engine(bench.real as never), before = read31;
  if (!store.signs().length) for (const label of labels) await store.learn({ language: "asl", label, kind: "community" }, taught.get(label)!.map(i => ({ clip: bench.packed[i] })), "teach");
  const signs = store.signs(), examples = signs.flatMap(sign => store.examples(sign.id)), result = await engine.configure({ language: "asl", enabled: true, signs, examples }); let made = result.embeddings.length, state = (result as { state?: { pending: number } }).state;
  await store.cacheEmbeddings(result.embeddings);
  while (state?.pending) { const next = await engine.backfill(50); made += next.embeddings.length; await store.cacheEmbeddings(next.embeddings); state = next.state; }
  void before; return { store, made, ...await score(clip => engine.recognise(clip) as Promise<Answer>) };
};
async function current(backend: MemoryBackend) {
  const store = await AdaptStore.open({ backend, legacy: null }), host = new EngineHost(sources), signs = store.signs(), from = [read31, read4]; await host.handle({ type: "start", id: 0, loadNetwork: true });
  type State = { embeddings: Parameters<AdaptStore["cacheEmbeddings"]>[0]; state: { pending: number; model: string | null } };
  const first = await host.handle({ type: "configure", id: 0, config: { language: "asl", enabled: true, signs, examples: signs.flatMap(sign => store.examples(sign.id)) } }) as State; await store.cacheEmbeddings(first.embeddings);
  let { state } = await host.handle({ type: "upgrade", id: 0 }) as State; const started = performance.now(); let meanwhile: object | null = null;
  while (state.pending) { const next = await host.handle({ type: "backfill", id: 0, count: 8 }) as State; await store.cacheEmbeddings(next.embeddings); state = next.state; if (!meanwhile && state.pending) meanwhile = { pending: state.pending, matchedWith: state.model, ...await score(clip => host.handle({ type: "recognise", id: 0, clip }) as Promise<Answer>) }; }
  const readings = { byV31: read31 - from[0], byV4L: read4 - from[1] }; void started;
  return { store, made: readings, meanwhile, matchedWith: state.model, ...await score(clip => host.handle({ type: "recognise", id: 0, clip }) as Promise<Answer>) };
}
const result: Record<string, object[]> = {};
for (const [name, app] of [["from Adapt 3.1 (PR #74)", older(Store31 as never, Engine31)], ["from Adapt 4.2 (PR #79)", older(Store42 as never, Engine42 as never)]] as const) {
  const backend = new MemoryBackend(), steps: object[] = result[name] = []; let before = "";
  for (const [step, run] of [["taught in the older app", app], ["upgraded to V3.1 words with V4 L signs", current], ["back in the older app", app], ["upgraded again", current]] as const) {
    const { store: _, ...rest } = await run(backend), kept = contents(await AdaptStore.open({ backend, legacy: null })), same = !before || kept === before; before = kept; steps.push({ step, unchanged: same, ...rest }); console.log(name, step, JSON.stringify(steps.at(-1)));
  }
}
writeFileSync(out, JSON.stringify({ note: "One development signer. Shows that nothing is lost, not how well signs are recognised.", signs: labels.length, recordings: labels.length * 3, steps: result }, null, 1));
