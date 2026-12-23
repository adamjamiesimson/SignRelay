/**
 * Changing the global model, with two real networks in the shipped code: V3.0 plays the old model, V3.1 the new one.
 *   migration.mjs PREFIX OUT.json [SIGNER]
 * It shows that saved recordings move over completely, and that matching goes on meanwhile. How well each model recognises signs is
 * measured in v4/migrate.py, because V3.0 has no fitted limits. Here it borrows V3.1's, which is good enough to see it answer.
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { createAslV31Embedder, EMBEDDING_MODEL } from "../../lib/adapt/asl-v31-embedder";
import { unpackClip } from "../../lib/adapt/clip";
import type { EngineConfig } from "../../lib/adapt/engine";
import { EngineHost } from "../../lib/adapt/host";
import type { EmbeddingProvider, ProviderSource } from "../../lib/adapt/provider";
import { labelKey, type PersonalExample, type StoredEmbedding } from "../../lib/adapt/types";
import { openBenchmark } from "./harness";

const [prefix, out, only] = process.argv.slice(2), bench = await openBenchmark(prefix), dir = "engine-v3/models/v3.0/", weights = readFileSync(`${dir}model.onnx`);
const OLD = `asl-v3.0:${createHash("sha256").update(weights).digest("hex").slice(0, 12)}`;
const oldSource: ProviderSource = { model: OLD, load: async (): Promise<EmbeddingProvider> => {
  const network = await createAslV31Embedder({ model: weights, meta: readFileSync(`${dir}meta.json`, "utf8"), policy: readFileSync(`${dir}policy-strict.json`, "utf8") });
  return { ...network, model: OLD, name: "ASL V3.0", tuning: { ...network.tuning!, model: OLD } };
} }, newSource: ProviderSource = { model: EMBEDDING_MODEL, load: async () => bench.real };

const count = new Map<string, number>(); for (const row of bench.rows) if (row.role === "enrol" && row.stored.frames) count.set(row.signer, (count.get(row.signer) ?? 0) + 1);
const signer = only ?? [...count].sort((a, b) => b[1] - a[1])[0][0], of = (role: string) => bench.rows.flatMap((row, i) => row.signer === signer && row.role === role && row.stored.frames ? [i] : []);
const taken = new Map<string, number[]>(); for (const i of of("enrol")) { const list = taken.get(bench.rows[i].label) ?? []; if (list.length < 3) taken.set(bench.rows[i].label, [...list, i]); }
const labels = [...taken.keys()].slice(0, 100), tests = of("test").filter(i => labels.includes(bench.rows[i].label)).slice(0, 60);
const examples: PersonalExample[] = labels.flatMap(label => taken.get(label)!.map(i => ({ ...bench.example(i), embedding: null, previous: undefined })));
const config = (list: PersonalExample[]): EngineConfig => ({ language: "asl", enabled: true, signs: labels.map(label => bench.sign(label, true)), examples: list });
const ask = async (host: EngineHost) => { let right = 0; for (const i of tests) { const result = await host.handle({ type: "recognise", id: 0, clip: bench.clips[i], external: undefined } as never) as Awaited<ReturnType<EngineHost["engine"]["recognise"]>>; if (labelKey(result.recognition.personal[0]?.sign.label ?? "") === labelKey(bench.rows[i].label)) right++; } return right; };

/** Runs until every recording has moved. Returns what the page would have saved. */
async function move(host: EngineHost, list: PersonalExample[], onStep?: (pending: number, name: string | null) => Promise<void>) {
  await host.handle({ type: "start", id: 0, loadNetwork: true });
  let { embeddings, state } = await host.handle({ type: "configure", id: 0, config: config(list) } as never) as { embeddings: { exampleId: string; embedding: StoredEmbedding }[]; state: { pending: number; name: string | null } };
  const all = new Map(embeddings.map(item => [item.exampleId, item.embedding])), started = performance.now(); let batches = 0, during = 0;
  while (state.pending) { if (onStep && batches++ === 10) { const at = performance.now(); await onStep(state.pending, state.name); during = performance.now() - at; } ({ embeddings, state } = await host.handle({ type: "backfill", id: 0, count: 8 } as never) as never); for (const item of embeddings) all.set(item.exampleId, item.embedding); }
  return { all, name: state.name, ms: performance.now() - started - during };
}
const before = new EngineHost([oldSource]), first = await move(before, examples), saved = examples.map(example => ({ ...example, embedding: first.all.get(example.id) ?? null })), rightBefore = await ask(before);
const host = new EngineHost([newSource, oldSource]); let meanwhile: object = {};
const second = await move(host, saved, async (pending, name) => { meanwhile = { matchedWith: name, pending, right: await ask(host) }; }), rightAfter = await ask(host);
// The same recordings taught fresh with the new model must give the same numbers, bit for bit.
let same = 0; const unread: string[] = []; for (const example of saved) { const fresh = (await bench.real.embed(unpackClip(example.clip!)))?.embedding, moved = second.all.get(example.id)?.values; if (fresh && moved && fresh.every((value, i) => value === moved[i])) same++; else unread.push(`${bench.rows[Number(example.id)].stored.frames} frames, ${fresh ? "different" : "the model gives nothing"}, moved: ${!!moved}`); }
const result = { note: "Development signer. Shows that the change works, not how well signs are recognised.", signs: labels.length, recordings: examples.length, tests: tests.length, rightFirst: { before: rightBefore, meanwhile, after: rightAfter }, matchedWithAfter: second.name, identicalToFreshlyTaught: same, others: unread, msPerRecording: +(second.ms / examples.length).toFixed(1) };
writeFileSync(out, JSON.stringify(result, null, 1)); console.log(JSON.stringify(result, null, 1));
