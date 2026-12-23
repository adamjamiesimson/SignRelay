/** Shared by benchmark.ts and sweep.ts: loads a cohort and runs the shipped engine on it. */
import { readFileSync } from "node:fs";
import { EMBEDDING_MODEL, EMBEDDING_SIZE, type Embedder, type ModelOutput } from "../../lib/adapt/asl-v31-embedder";
import { unpackClip, type PackedClip } from "../../lib/adapt/clip";
import { AdaptEngine } from "../../lib/adapt/engine";
import type { PersonalExample, PersonalSign } from "../../lib/adapt/types";
import type { CalibrationTemplate } from "../../lib/vision-types";
import { openEmbedder, openRecordings, type ClipInfo } from "./clips";

export type Row = ClipInfo & { general: ModelOutput["general"] | null; stored: { frames: number; durationMs: number; data: string }; legacy: number[][] | null };

export async function openBenchmark(prefix: string, language: PersonalSign["language"] = "asl") {
  const rows: Row[] = JSON.parse(readFileSync(prefix + ".embedded.json", "utf8"));
  const vectors = new Float32Array(new Uint8Array(readFileSync(prefix + ".emb.bin")).buffer);
  const recordings = openRecordings(prefix), real = await openEmbedder();
  const packed: PackedClip[] = rows.map(row => ({ ...row.stored, data: new Int16Array(new Uint8Array(Buffer.from(row.stored.data, "base64")).buffer) }));
  const clips = packed.map(unpackClip);
  const embeddingOf = (i: number) => vectors.slice(i * EMBEDDING_SIZE, (i + 1) * EMBEDDING_SIZE);
  // The network is deterministic, so replay its cached outputs instead of recomputing them.
  const cached = new Map(clips.map((clip, i) => [clip, rows[i].general ? { embedding: embeddingOf(i), general: rows[i].general! } : null]));
  const replay: Embedder = { model: real.model, labels: real.labels, prototypes: real.prototypes, embed: async clip => cached.get(clip) ?? null };
  const engine = new AdaptEngine(replay);
  const sign = (label: string, known: boolean): PersonalSign => ({ id: label, profileId: "p", language, label, text: label, kind: known ? "established" : "community", movement: "auto", createdAt: 0, updatedAt: 0 });
  const example = (i: number): PersonalExample => ({ id: String(i), signId: rows[i].label, createdAt: rows[i].order, source: "teach", clip: packed[i], legacyRows: null,
    embedding: { model: EMBEDDING_MODEL, values: embeddingOf(i) }, fingerprint: String(i), warnings: [] });
  const template = (i: number): CalibrationTemplate | null => rows[i].legacy && { id: String(i), language, gloss: rows[i].label, text: rows[i].label, createdAt: rows[i].order, frames: rows[i].legacy! };
  /** Deterministic example sets from each sign's ten earliest recordings. */
  const draws: Record<number, number[][]> = { 1: [[0], [4], [9]], 3: [[0, 1, 2], [3, 4, 5], [7, 8, 9]], 5: [[0, 1, 2, 3, 4], [5, 6, 7, 8, 9]], 10: [[0, 1, 2, 3, 4, 5, 6, 7, 8, 9]] };
  return { rows, clips, packed, engine, engineEmbedder: replay, real, recordings, draws, sign, example, template, signers: [...new Set(rows.map(row => row.signer))],
    of: (signer: string) => rows.map((_, i) => i).filter(i => rows[i].signer === signer),
    /** Teach exactly these recordings. `target` defaults to the replaying engine. */
    async enrol(examples: number[], target = engine) {
      const labels = [...new Set(examples.map(i => rows[i].label))];
      await target.configure({ language, enabled: true, signs: labels.map(label => sign(label, rows[examples.find(i => rows[i].label === label)!].known_to_general)), examples: examples.map(example) });
    } };
}
