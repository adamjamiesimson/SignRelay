/**
 * Latency, storage and memory of the shipped engine in Node (one thread, WebAssembly), at
 * realistic and maximum vocabulary sizes. bundled: node --expose-gc cost.mjs PREFIX OUT.json
 */
import { writeFileSync } from "node:fs";
import { AdaptEngine } from "../../lib/adapt/engine";
import { exampleBytes } from "../../lib/adapt/store";
import { openBenchmark } from "./harness";

const bench = await openBenchmark(process.argv[2]);
const collect = (globalThis as { gc?: () => void }).gc ?? (() => {});
const used = () => { collect(); const { heapUsed, arrayBuffers } = process.memoryUsage(); return (heapUsed + arrayBuffers) / 1e6; };
const stats = (values: number[]) => { const sorted = [...values].sort((a, b) => a - b); return { median: +sorted[sorted.length >> 1].toFixed(2), p95: +sorted[Math.floor(sorted.length * 0.95)].toFixed(2) }; };
const enrol = bench.rows.map((_, i) => i).filter(i => bench.rows[i].role === "enrol"), queries = bench.rows.map((_, i) => i).filter(i => bench.rows[i].role === "test").slice(0, 100);

const network: number[] = [];
for (const i of queries) { const start = performance.now(); await bench.real.embed(bench.clips[i]); network.push(performance.now() - start); }

// Warm up first, so compiled code and caches are not charged to the smallest vocabulary.
for (const i of queries.slice(0, 40)) await bench.engine.recognise(bench.clips[i]);
const sizes = [];
for (const [signs, examples] of [[5, 3], [20, 5], [100, 5], [500, 10]]) {
  const items = Array.from({ length: signs * examples }, (_, n) => ({ ...structuredClone(bench.example(enrol[n % enrol.length])), id: String(n), signId: `s${n % signs}` }));
  const config = { language: "asl" as const, enabled: true, signs: Array.from({ length: signs }, (_, n) => ({ ...bench.sign(`s${n}`, false) })), examples: items };
  const before = used();
  const run = async (embedding: boolean) => {
    const engine = new AdaptEngine(embedding ? bench.engineEmbedder : null);
    const start = performance.now(); await engine.configure(config); const configureMs = performance.now() - start;
    const memory = used() - before, times: number[] = [];
    for (const i of queries.slice(0, 40)) { const at = performance.now(); await engine.recognise(bench.clips[i]); times.push(performance.now() - at); }
    return { configureMs: +configureMs.toFixed(1), matchMs: stats(times), engineMemoryMb: +memory.toFixed(1) };
  };
  sizes.push({ signs, examplesPerSign: examples, storageMb: +(items.reduce((sum, item) => sum + exampleBytes(item), 0) / 1e6).toFixed(2), embedding: await run(true), landmarksOnly: await run(false) });
}
const bytes = enrol.map(i => exampleBytes(bench.example(i)));
const result = { networkMs: stats(network), bytesPerExample: { mean: Math.round(bytes.reduce((a, b) => a + b, 0) / bytes.length), max: Math.max(...bytes) }, sizes };
writeFileSync(process.argv[3], JSON.stringify(result, null, 1)); console.log(JSON.stringify(result, null, 1));
