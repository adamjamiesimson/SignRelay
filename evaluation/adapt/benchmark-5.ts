/**
 * Every configuration of docs/sprint-11/PROTOCOL.md through shipped code.   benchmark-5.mjs TRIALS.json V4L_CACHE OUT.json [PART/PARTS] [--frozen]
 * TRIALS.json is from v4/plan_trials.py and names the V3.1 cache; V4L_CACHE holds the same recordings read by V4 L (v5/embed.py).
 * --frozen also runs the engine of PR #74 from its own commit and counts every answer that differs from "v31-adapt31".
 * "grid" holds the answers with other limits for suggesting personal signs and general words, for comparisons at equal rates (v5/score5.py). Nothing is chosen from it here.
 * Writes one character per answer, without coordinates.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { AdaptEngine as OldEngine } from "adapt31";
import { decide } from "../../engine-v3/web/decision.mjs";
import { arbitrate, generalOnly, type Decision, type Recognition } from "../../lib/adapt/arbitration";
import { createAslV4lEmbedder } from "../../lib/adapt/asl-v4l-embedder";
import type { LandmarkClip, PackedClip } from "../../lib/adapt/clip";
import { AdaptEngine } from "../../lib/adapt/engine";
import { splitProvider, type EmbeddingProvider, type ProviderOutput } from "../../lib/adapt/provider";
import { limitsFor, type Tuning } from "../../lib/adapt/tuning";
import { v31Adapt31Tuning, v31Adapt5Tuning, v31Tuning } from "../../lib/adapt/tuning-v31";
import { v4lAdapt31Tuning, v4lAdapt42Tuning, v4lAdapt5Tuning, v4lWithV31WordsTuning } from "../../lib/adapt/tuning-v4l";
import { labelKey, type PersonalExample, type PersonalSign } from "../../lib/adapt/types";
import { openEmbedder } from "./clips";

type Trial = { signer: string; size: number; turn: number; signs: { label: string; known: boolean; examples: number[] }[]; queries: number[] };
const args = process.argv.slice(2), check = args.includes("--frozen"), [input, second, out, part = "0/1"] = args.filter(arg => !arg.startsWith("--")), [index, parts] = part.split("/").map(Number);
/** Outside ASL the general words are ignored, as in the app. */
const { cache, trials, language = "asl" } = JSON.parse(readFileSync(input, "utf8")) as { cache: string; trials: Trial[]; language?: PersonalSign["language"] };
function matrix(file: string) {
  const raw = readFileSync(file), header = raw.subarray(10, 10 + raw.readUInt16LE(8)).toString("latin1"), [rows, size] = header.match(/\((\d+), (\d+)\)/)!.slice(1).map(Number);
  if (!header.includes("'<f4'") || header.includes("True")) throw new Error(`${file}: unexpected format`);
  const values = new Float32Array(new Uint8Array(raw.subarray(10 + raw.readUInt16LE(8))).buffer);
  return { rows, at: (i: number) => values.slice(i * size, (i + 1) * size) };
}
const clips = new Map<LandmarkClip, number>();
/** The real model's vocabulary and prototypes with its cached outputs. */
function replay(real: EmbeddingProvider, folder: string, policy: object): EmbeddingProvider {
  const embedding = matrix(`${folder}/emb.npy`), logits = matrix(`${folder}/logit.npy`), outputs = new Map<number, ProviderOutput>();
  if (embedding.rows !== rows.length || logits.rows !== rows.length) throw new Error(`${folder} holds other recordings`);
  return { ...real, embed: async clip => {
    const i = clips.get(clip)!;
    if (!outputs.has(i)) { const raw = embedding.at(i), d = decide(logits.at(i), raw, { classes: real.labels, policy, prototypes: real.prototypes }); outputs.set(i, { embedding: raw, general: { accepted: d.status === "accepted" ? d.label : null, top: d.top5, pUnknown: d.scores.p_unknown, proto: d.scores.proto_cos ?? 0 } }); }
    return outputs.get(i)!;
  } };
}
const keys = (folder: string) => (JSON.parse(readFileSync(`${folder}/rows.json`, "utf8")) as { label: string; key: string }[]), rows = keys(cache), read = (file: string) => JSON.parse(readFileSync(file, "utf8"));
if (keys(second).some((row, i) => row.key !== rows[i].key)) throw new Error("The two caches are not aligned");
const l1 = "engine-v4/models/v4.0-l1/", v31 = replay(await openEmbedder(), cache, read("public/models/asl-v31/policy-strict.json"));
const v4l = replay(await createAslV4lEmbedder({ model: readFileSync(`${l1}model.onnx`), meta: readFileSync(`${l1}meta.json`, "utf8"), policy: readFileSync(`${l1}policy.json`, "utf8") }, v4lAdapt5Tuning), second, read(`${l1}policy.json`));
const tuned = (provider: EmbeddingProvider, tuning: (model: string) => Tuning) => ({ ...provider, tuning: tuning(provider.model) });
const systems: Record<string, EmbeddingProvider> = {
  "v31-adapt31": tuned(v31, v31Adapt31Tuning), "v31-adapt42": tuned(v31, v31Tuning), "v31-adapt5": tuned(v31, v31Adapt5Tuning),
  "v4l-adapt31": tuned(v4l, v4lAdapt31Tuning), "v4l-adapt42": tuned(v4l, v4lAdapt42Tuning), "v4l-adapt5": tuned(v4l, v4lAdapt5Tuning),
  "v31-v4l-adapt5": splitProvider(v31, tuned(v4l, model => v4lWithV31WordsTuning(model, v31.model))),
};
const engines = Object.entries(systems).map(([name, provider]) => ({ name, provider, engine: new AdaptEngine(provider), ms: 0 })), old = new OldEngine(v31 as never);
// Clips are never looked at when embeddings are there, so an index stands in for each.
const blank: PackedClip = { frames: 1, durationMs: 66, data: new Int16Array(55 * 3).fill(-32768) };
const same = (a: string | null | undefined, b: string) => !!a && labelKey(a) === labelKey(b);
/** 0 right, 1 wrong personal sign, 2 wrong general word, 3 question with the right answer, 4 question without it, 5 nothing. */
function code(decision: Decision, truth: string) {
  if (decision.outcome === "none") return 5;
  const { choice, alternatives } = decision;
  if (decision.outcome === "suggest") return same(choice!.label, truth) ? 0 : choice!.source === "general" ? 2 : 1;
  return [choice!, ...alternatives].some(item => same(item.label, truth)) ? 3 : 4;
}
const SUGGEST = [.2, .3, .4, .45, .5, .55, .6, .65, .7, .75, .8, .85, .9, .95], GENERAL = [.1, .2, .3, .4, .5, .6, .7, .8], records: object[] = [];
let asked = 0, different = 0, largest = 0;
for (const [n, trial] of trials.entries()) if (n % parts === index) {
  const signs: PersonalSign[] = trial.signs.map(({ label, known }) => ({ id: label, profileId: "p", language, label, text: label, kind: known ? "established" : "community", movement: "auto", createdAt: 0, updatedAt: 0 }));
  const answers: Record<string, string> = { general: "" }, grid: Record<string, string> = {};
  const taught = async (provider: EmbeddingProvider): Promise<PersonalExample[]> => Promise.all(trial.signs.flatMap(({ label, examples }) => examples.map(async (i, order) => {
    const clip = [] as LandmarkClip; clips.set(clip, i); const values = (await provider.embed(clip))!.embedding; clips.delete(clip);
    return { id: `${i}`, signId: label, createdAt: order, source: "teach" as const, clip: blank, legacyRows: null, embedding: { model: provider.model, values }, fingerprint: `${i}`, warnings: [] };
  })));
  for (const { name, provider, engine } of engines) { answers[name] = ""; grid[name] = ""; await engine.configure({ language, enabled: true, signs, examples: await taught(provider) }); }
  if (check) await old.configure({ language, enabled: true, signs, examples: await taught(v31) } as never);
  for (const i of trial.queries) {
    const clip = [] as LandmarkClip, truth = rows[i].label; clips.clear(); clips.set(clip, i); asked++;
    for (const item of engines) {
      const started = performance.now(), { recognition } = await item.engine.recognise(clip); item.ms += performance.now() - started;
      answers[item.name] += code(recognition.decision, truth);
      const { ask, option } = limitsFor(item.provider.tuning!, language === "asl");
      for (const suggest of SUGGEST) for (const general of GENERAL) grid[item.name] += code(arbitrate(recognition.general, recognition.personal, { suggest, general, ask, option }), truth);
      if (item.name !== "v31-adapt31") continue;
      answers.general += code(generalOnly(recognition.general), truth);
      if (check) {
        const was = (await old.recognise(clip)).recognition as Recognition, brief = ({ outcome, choice, alternatives }: Decision) => JSON.stringify([outcome, choice?.label, choice?.source, alternatives.map(item => item.label)]);
        if (brief(was.decision) !== brief(recognition.decision)) different++; largest = Math.max(largest, Math.abs((was.personal[0]?.confidence ?? 0) - (recognition.personal[0]?.confidence ?? 0)));
      }
    }
  }
  records.push({ signer: trial.signer, size: trial.size, turn: trial.turn, answers, grid });
}
writeFileSync(out, JSON.stringify({ suggest: SUGGEST, general: GENERAL, records }));
console.log(`${records.length} vocabularies, ${asked} tests, ms per match ${engines.map(item => `${item.name} ${(item.ms / asked).toFixed(2)}`).join(", ")}${check ? `; against PR #74's engine: ${different} different answers, largest difference in confidence ${largest.toExponential(1)}` : ""}`);
