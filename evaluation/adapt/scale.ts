/**
 * SYNTHETIC engineering benchmark: how long the shipped engine takes with many signs. The embeddings are random numbers around random
 * centres, so nothing here says anything about recognition.   scale.mjs OUT.json
 */
import { writeFileSync } from "node:fs";
import type { LandmarkClip, PackedClip } from "../../lib/adapt/clip";
import { AdaptEngine } from "../../lib/adapt/engine";
import type { EmbeddingProvider } from "../../lib/adapt/provider";
import { exampleBytes } from "../../lib/adapt/store";
import type { PersonalExample, PersonalSign } from "../../lib/adapt/types";
import { openEmbedder } from "./clips";

const real = await openEmbedder(), size = real.size; let seed = 1;
const normal = () => { let sum = 0; for (let i = 0; i < 6; i++) { seed = seed * 48271 % 2147483647; sum += seed / 2147483647; } return sum - 3; };
const around = (centre: Float32Array | null, spread: number) => { const v = Float32Array.from({ length: size }, (_, i) => (centre?.[i] ?? 0) + normal() * spread), norm = Math.hypot(...v); return v.map(value => value / norm); };
const clip: PackedClip = { frames: 30, durationMs: 2000, data: new Int16Array(30 * 55 * 3).fill(100) };
let next = around(null, 1);
const provider: EmbeddingProvider = { ...real, embed: async () => ({ embedding: next, general: { accepted: null, top: [{ label: real.labels[0], p: .3 }, { label: real.labels[1], p: .1 }], pUnknown: .3, proto: .4 } }) };
const time = async (run: () => Promise<unknown>) => { const start = performance.now(); await run(); return performance.now() - start; }, middle = (list: number[]) => +[...list].sort((a, b) => a - b)[list.length >> 1].toFixed(2);
const rows = [];
for (const [count, k] of [[10, 3], [100, 3], [250, 3], [500, 3], [500, 20]]) {
  const centres = Array.from({ length: count }, () => around(null, 1));
  const signs: PersonalSign[] = centres.map((_, i) => ({ id: `s${i}`, profileId: "p", language: "asl", label: `SIGN ${i}`, text: `Sign ${i}`, kind: "community", movement: "auto", createdAt: 0, updatedAt: 0 }));
  const examples: PersonalExample[] = centres.flatMap((centre, i) => Array.from({ length: k }, (_, j) => ({ id: `${i}-${j}`, signId: `s${i}`, createdAt: j, source: "teach", clip, legacyRows: null, embedding: { model: real.model, values: around(centre, .02) }, fingerprint: `${i}-${j}`, warnings: [] })));
  const engine = new AdaptEngine(provider), config = { language: "asl" as const, enabled: true, signs, examples };
  await engine.configure(config); const load: number[] = [], match: number[] = [], advice: number[] = [], review: number[] = [];
  for (let i = 0; i < 3; i++) { const fresh = new AdaptEngine(provider); load.push(await time(() => fresh.configure(config))); }
  for (let i = 0; i < 60; i++) { next = around(centres[i % count], .02); match.push(await time(() => engine.recognise([] as LandmarkClip))); }
  for (let i = 0; i < 3; i++) { advice.push(await time(() => Promise.resolve(engine.insights([])))); review.push(await time(() => Promise.resolve(engine.review()))); }
  rows.push({ signs: count, examplesEach: k, loadMs: middle(load), matchMs: middle(match), adviceMs: middle(advice), reviewMs: middle(review), storageMb: +(examples.length * exampleBytes(examples[0]) / 1e6).toFixed(1) }); console.log(JSON.stringify(rows.at(-1)));
}
writeFileSync(process.argv[2], JSON.stringify({ synthetic: true, note: "Random embeddings. Speed and storage only, on one server CPU core. Not evidence about recognition or phones.", rows }, null, 1));
