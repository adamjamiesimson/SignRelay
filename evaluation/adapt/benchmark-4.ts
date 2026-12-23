/**
 * Runs the trials of PROTOCOL-4.0.md through shipped code.   benchmark-4.mjs TRIALS.json OUT.json [PART/PARTS]
 *   V3.1        the general model with its strict policy
 *   Adapt 3.1   the engine of PR #74, from its own commit
 *   Adapt 4.0   the frozen engine, from its own commit (55018db)
 *   Adapt 4.2   the engine of this checkout
 * The network's outputs come from the cache made by v4/cache.py, which matches the browser code to a cosine of 0.999998.
 * "curve" holds what 4.2 would answer with other limits for suggesting, for v4/curve.py. It is never used to choose one.
 * Writes one small record per answer, without coordinates. Statistics: v4/score.py.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { AdaptEngine as OldEngine } from "adapt31";
import { AdaptEngine as FrozenEngine } from "adapt40";
import { v31Tuning as frozenTuning } from "adapt40-tuning";
import { decide } from "../../engine-v3/web/decision.mjs";
import { arbitrate, generalOnly, type Decision, type Recognition } from "../../lib/adapt/arbitration";
import type { LandmarkClip, PackedClip } from "../../lib/adapt/clip";
import { AdaptEngine } from "../../lib/adapt/engine";
import type { EmbeddingProvider, ProviderOutput } from "../../lib/adapt/provider";
import { labelKey, type PersonalExample, type PersonalSign } from "../../lib/adapt/types";
import { openEmbedder } from "./clips";

type Trial = { signer: string; size: number; turn: number; signs: { label: string; known: boolean; examples: number[] }[]; queries: number[]; truth: number[] };
const [input, out, part = "0/1"] = process.argv.slice(2), [index, parts] = part.split("/").map(Number);
const { cache, trials } = JSON.parse(readFileSync(input, "utf8")) as { cache: string; trials: Trial[] };
/** A little-endian float32 .npy file of two dimensions. */
function matrix(file: string) {
  const raw = readFileSync(`${cache}/${file}.npy`), header = raw.subarray(10, 10 + raw.readUInt16LE(8)).toString("latin1"), [rows, size] = header.match(/\((\d+), (\d+)\)/)!.slice(1).map(Number);
  if (!header.includes("'<f4'") || header.includes("True")) throw new Error(`${file}: unexpected format`);
  const values = new Float32Array(new Uint8Array(raw.subarray(10 + raw.readUInt16LE(8))).buffer);
  return (i: number) => { if (i >= rows) throw new Error("row"); return values.slice(i * size, (i + 1) * size); };
}
const embedding = matrix("emb"), logits = matrix("logit"), rows = JSON.parse(readFileSync(`${cache}/rows.json`, "utf8")) as { label: string }[];
const real = await openEmbedder(), policy = JSON.parse(readFileSync("public/models/asl-v31/policy-strict.json", "utf8"));
const outputs = new Map<number, ProviderOutput>();
function output(i: number): ProviderOutput {
  if (!outputs.has(i)) {
    const raw = embedding(i), d = decide(logits(i), raw, { classes: real.labels, policy, prototypes: real.prototypes });
    outputs.set(i, { embedding: raw, general: { accepted: d.status === "accepted" ? d.label : null, top: d.top5, pUnknown: d.scores.p_unknown, proto: d.scores.proto_cos ?? 0 } });
  }
  return outputs.get(i)!;
}
// Clips are never looked at when embeddings are there, so an index stands in for each.
const blank: PackedClip = { frames: 1, durationMs: 66, data: new Int16Array(55 * 3).fill(-32768) }, clips = new Map<LandmarkClip, number>();
const replay: EmbeddingProvider = { ...real, embed: async clip => output(clips.get(clip)!) };
const now = new AdaptEngine(replay), before = new OldEngine(replay as never), frozen = new FrozenEngine({ ...replay, tuning: frozenTuning(real.model) } as never);

const same = (a: string | null | undefined, b: string) => !!a && labelKey(a) === labelKey(b);
/** 0 right, 1 wrong personal sign, 2 wrong general word, 3 question with the right answer, 4 question without it, 5 nothing. */
function code(decision: Decision, truth: string) {
  if (decision.outcome === "none") return 5;
  const { choice, alternatives } = decision;
  if (decision.outcome === "suggest") return same(choice!.label, truth) ? 0 : choice!.source === "general" ? 2 : 1;
  return [choice!, ...alternatives].some(item => same(item.label, truth)) ? 3 : 4;
}
const CURVE = [0.2, 0.25, 0.3, 0.35, 0.4, 0.45, 0.5, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95], limits = real.tuning!.limits;
const records: object[] = [];
let ms = 0, asked = 0;
for (const [n, trial] of trials.entries()) if (n % parts === index) {
  const signs: PersonalSign[] = trial.signs.map(({ label, known }) => ({ id: label, profileId: "p", language: "asl", label, text: label, kind: known ? "established" : "community", movement: "auto", createdAt: 0, updatedAt: 0 }));
  const examples: PersonalExample[] = trial.signs.flatMap(({ label, examples: taken }) => taken.map((i, order) => ({ id: `${i}`, signId: label, createdAt: order, source: "teach", clip: blank, legacyRows: null, embedding: { model: real.model, values: output(i).embedding }, fingerprint: `${i}`, warnings: [] })));
  const config = { language: "asl" as const, enabled: true, signs, examples };
  await now.configure(config); await before.configure(config as never); await frozen.configure(config as never);
  const answers = { general: "", old: "", first: "", now: "" }, shown: (string | null)[] = [], curve = Object.fromEntries(CURVE.map(suggest => [suggest, ""]));
  for (const [q, i] of trial.queries.entries()) {
    const clip = [] as LandmarkClip, truth = rows[i].label; clips.clear(); clips.set(clip, i);
    // Adapt must not be credited for a word it only knows from the general vocabulary, nor blamed for a sign that has no name: truth is the recording's label.
    const old = (await before.recognise(clip)).recognition as Recognition, started = performance.now(), mine = (await now.recognise(clip)).recognition; ms += performance.now() - started; asked++;
    answers.general += code(generalOnly(old.general), truth); answers.old += code(old.decision, truth); answers.first += code((await frozen.recognise(clip)).recognition.decision as Decision, truth); answers.now += code(mine.decision, truth);
    for (const suggest of CURVE) curve[suggest] += code(arbitrate(mine.general, mine.personal, { ...limits, suggest }), truth);
    shown.push(trial.truth[q] >= 0 || mine.decision.outcome !== "suggest" ? null : mine.decision.choice!.label);
  }
  records.push({ signer: trial.signer, size: trial.size, turn: trial.turn, answers, shown, curve });
}
writeFileSync(out, JSON.stringify(records)); console.log(`${records.length} vocabularies, ${asked} tests, ${(ms / asked).toFixed(2)} ms per match`);
