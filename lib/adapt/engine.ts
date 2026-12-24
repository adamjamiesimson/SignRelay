import type { LanguageId } from "../model-adapters";
import { EMBEDDING_SIZE, type Embedder, type GeneralOutput } from "./asl-v31-embedder";
import { arbitrate, generalOnly, sameWord, type GeneralSignal, type PersonalMatch, type Recognition } from "./arbitration";
import { CALIBRATION, GUIDANCE, logit, PAIR_LIMITS, probability } from "./calibration";
import { unpackClip, type LandmarkClip, type PackedClip } from "./clip";
import { describe, describeLegacyRows, STEPS, type Descriptor } from "./descriptor";
import { dtwDistance } from "./dtw";
import { legacyAspect } from "./legacy";
import { guide, reviewExamples, type ExampleNote, type Guidance, type Rival } from "./guidance";
import { assessRecording, type QualityIssue, type QualityReport } from "./quality";
import { dot, prototypeOf, toPersonalSpace } from "./space";
import { labelKey, type Movement, type PersonalExample, type PersonalSign, type SignKind } from "./types";
import { LEGACY_ROW_VALUES } from "./validate";

export type EngineConfig = { language: LanguageId; enabled: boolean; signs: PersonalSign[]; examples: PersonalExample[] };
export type StoredEmbedding = NonNullable<PersonalExample["embedding"]>;
export type AssessmentTarget = { signId?: string; label: string; kind: SignKind; movement: Movement; takes: { clip: PackedClip; embedding: StoredEmbedding | null }[]; names?: string[] };
export type Assessment = { report: QualityReport; embedding: StoredEmbedding | null };

type Entry = {
  sign: PersonalSign;
  examples: number;
  /** The examples' embeddings in the personal space, and the one vector that stands for them. */
  vectors: { id: string; vector: Float32Array }[];
  prototype: Float32Array | null;
  /** V3.1 class with the same word, which is not a competitor of this sign. */
  classIndex: number;
  descriptors: Descriptor[];
};

export function describeExample(example: PersonalExample, language: LanguageId): Descriptor | null {
  if (example.clip) return describe(unpackClip(example.clip));
  if (!example.legacyRows) return null;
  const rows = Array.from({ length: STEPS }, (_, t) => example.legacyRows!.subarray(t * LEGACY_ROW_VALUES, (t + 1) * LEGACY_ROW_VALUES));
  return describeLegacyRows(rows, legacyAspect(language));
}

const MAX_LEAD = 0.5;
/** @param joint chance that the general word is right given the personal evidence, or null when there are no personal signs. */
export function generalSignal(output: GeneralOutput, joint: number | null): GeneralSignal {
  const [top, ...rest] = output.top;
  return { label: top.label, accepted: output.accepted !== null, confidence: joint ?? probability(CALIBRATION.general, [logit(top.p), output.pUnknown, output.proto]),
    alternatives: rest.filter(item => item.p >= 0.05).map(item => ({ label: item.label, confidence: null })) };
}

type Evidence = { similarity: number; leadOverSigns: number; leadOverWords: number; examples: number; agrees: boolean; view: GeneralOutput | null };
/** Chances that the personal sign is right, that the general word is right, and (the rest) that neither is. */
export function jointConfidence({ similarity, leadOverSigns, leadOverWords, examples, agrees, view }: Evidence): { own: number; other: number } {
  const top = logit(view!.top[0].p), features = [similarity, leadOverSigns, leadOverWords, +agrees, top, view!.pUnknown, view!.proto, agrees ? top : 0, Math.log(examples)];
  const [own, other] = [CALIBRATION.joint.own, CALIBRATION.joint.other].map(({ bias, weights }) => Math.exp(features.reduce((sum, value, i) => sum + value * weights[i], bias)));
  return { own: own / (1 + own + other), other: agrees ? 0 : other / (1 + own + other) };
}

/**
 * Few-shot matching for one language and profile. Learning is averaging: a sign is
 * the mean embedding of its approved examples, so adding or removing one example is exact,
 * immediate and reversible, and no network weight ever changes.
 */
export class AdaptEngine {
  private entries: Entry[] = [];
  private config: EngineConfig = { language: "asl", enabled: true, signs: [], examples: [] };
  private descriptors = new Map<string, Descriptor | null>();
  private computed = new Map<string, StoredEmbedding>();
  /** Embeddings in the personal space, by example. */
  private vectors = new Map<string, Float32Array>();
  private classIndex = new Map<string, number>();
  /** The general vocabulary in the personal space: what else a sign could be. */
  private words = new Float32Array();

  constructor(private embedder: Embedder | null = null) { this.setEmbedder(embedder); }

  setEmbedder(embedder: Embedder | null) {
    this.embedder = embedder;
    this.classIndex = new Map([...embedder?.labels ?? []].map((label, index) => [labelKey(label), index]));
    this.words = new Float32Array(embedder?.prototypes.length ?? 0);
    for (let at = 0; at < this.words.length; at += EMBEDDING_SIZE) this.words.set(toPersonalSpace(embedder!.prototypes.subarray(at, at + EMBEDDING_SIZE)), at);
    this.vectors.clear();
  }

  /** Replace the signs to match. Returns embeddings that were missing or from another model. */
  async configure(config: EngineConfig): Promise<{ embeddings: { exampleId: string; embedding: StoredEmbedding }[] }> {
    const embeddings: { exampleId: string; embedding: StoredEmbedding }[] = [];
    const ids = new Set(config.examples.map(example => example.id));
    for (const cache of [this.descriptors, this.computed, this.vectors]) for (const id of cache.keys()) if (!ids.has(id)) cache.delete(id);
    for (const example of config.examples) {
      if (!this.descriptors.has(example.id)) this.descriptors.set(example.id, describeExample(example, config.language));
      if (!this.embedder || !example.clip) continue;
      let embedding = [example.embedding, this.computed.get(example.id)].find(item => item?.model === this.embedder!.model);
      if (!embedding) {
        const output = await this.embedder.embed(unpackClip(example.clip));
        if (!output) continue;
        embedding = { model: this.embedder.model, values: output.embedding };
        this.computed.set(example.id, embedding);
        embeddings.push({ exampleId: example.id, embedding });
      }
      if (!this.vectors.has(example.id)) this.vectors.set(example.id, toPersonalSpace(embedding.values));
    }
    this.config = config;
    const bySign = new Map<string, PersonalExample[]>();
    for (const example of config.examples) bySign.set(example.signId, [...bySign.get(example.signId) ?? [], example]);
    this.entries = config.signs.map(sign => {
      const examples = bySign.get(sign.id) ?? [], vectors = examples.flatMap(({ id }) => { const vector = this.vectors.get(id); return vector ? [{ id, vector }] : []; });
      return { sign, examples: examples.length, vectors, prototype: prototypeOf(vectors.map(item => item.vector)),
        classIndex: sign.kind === "gesture" ? -1 : this.classIndex.get(labelKey(sign.label)) ?? -1,
        descriptors: examples.map(example => this.descriptors.get(example.id)).filter(descriptor => !!descriptor) as Descriptor[] };
    }).filter(entry => entry.examples > 0);
    return { embeddings };
  }

  async recognise(clip: LandmarkClip, external: GeneralSignal | null = null): Promise<{ recognition: Recognition; embedding: StoredEmbedding | null }> {
    const output = await this.embedder?.embed(clip) ?? null;
    // V3.1 is an ASL vocabulary. In other languages only its embedding is used.
    const view = this.config.language === "asl" ? output?.general ?? null : null;
    const embedding = output && this.embedder ? { model: this.embedder.model, values: output.embedding } : null;
    if (!this.config.enabled) { const general = view ? generalSignal(view, null) : external; return { recognition: { decision: generalOnly(general), general, personal: [] }, embedding }; }
    const { personal, generalConfidence } = this.match(clip, output ? toPersonalSpace(output.embedding) : null, view);
    const general = view ? generalSignal(view, generalConfidence) : external;
    return { recognition: { decision: arbitrate(general, personal), general, personal: personal.slice(0, 5) }, embedding };
  }

  /** Quality of a recording by itself, and against everything already taught. */
  async assess(clip: LandmarkClip, target: AssessmentTarget, rawEnds = true): Promise<Assessment> {
    const descriptor = describe(clip);
    const report = assessRecording(clip, descriptor, target.movement, rawEnds);
    if (!report.ok || !descriptor) return { report, embedding: null };
    const output = await this.embedder?.embed(clip) ?? null;
    const values = output?.embedding ?? null;
    const issues: QualityIssue[] = [...report.issues];
    const own = this.entries.find(entry => entry.sign.id === target.signId);
    const takes = target.takes.map(take => describe(unpackClip(take.clip))).filter(item => item !== null);
    const everywhere = [...takes, ...this.entries.flatMap(entry => entry.descriptors)];
    if (everywhere.some(other => dtwDistance(descriptor, other) < PAIR_LIMITS.duplicateDistance)) {
      issues.push({ code: "duplicate", severity: "block", message: "This is the same recording as one you already have. Sign it again instead." });
    }
    const vector = values && toPersonalSpace(values), saved = own?.vectors.map(item => item.vector) ?? [];
    const prototype = prototypeOf([...saved, ...this.takeVectors(target)]);
    const similarity = vector && prototype ? dot(vector, prototype) : null;
    const siblings = [...takes, ...own?.descriptors ?? []];
    const distance = siblings.length ? nearest(descriptor, siblings) : null;
    const clash = this.otherSign(clip, vector, target, similarity, distance);
    if (clash) issues.push({ code: "conflict", severity: "warn", message: `This looks like ${clash}, which you already taught. Check that it’s the right sign.` });
    // People do not repeat themselves exactly, and that variation helps, so only a take that shares almost nothing is questioned.
    else if (similarity !== null ? similarity < PAIR_LIMITS.inconsistentSimilarity : distance !== null && distance > PAIR_LIMITS.inconsistentDistance) {
      issues.push({ code: "inconsistent", severity: "warn", message: "This looks very different from your other examples of the sign. Keep it only if you really sign it both ways." });
    }
    return { report: { ...report, ok: !issues.some(issue => issue.severity === "block"), issues },
      embedding: output && this.embedder ? { model: this.embedder.model, values: output.embedding } : null };
  }

  /** @param view what V3.1 made of the same clip, or null outside ASL. */
  private match(clip: LandmarkClip, vector: Float32Array | null, view: GeneralOutput | null): { personal: PersonalMatch[]; generalConfidence: number | null } {
    const personal: PersonalMatch[] = [], embedded = vector ? this.entries.filter(entry => entry.prototype) : [];
    let generalConfidence: number | null = null;
    if (vector && embedded.length) {
      const [first, runnerUp, firstIndex] = this.closestWords(vector), scores = embedded.map(entry => dot(vector, entry.prototype!));
      const order = scores.map((_, i) => i).sort((a, b) => scores[b] - scores[a]);
      order.forEach((index, rank) => {
        const entry = embedded[index], score = scores[index], next = order.length > 1 ? scores[order[rank ? 0 : 1]] : -1, word = entry.classIndex === firstIndex ? runnerUp : first;
        const evidence = { similarity: score, leadOverSigns: Math.min(score - next, MAX_LEAD), leadOverWords: score - word, examples: entry.examples, view, agrees: !!view && sameWord(entry.sign, view.top[0].label) };
        const { own, other } = view ? jointConfidence(evidence) : { own: probability(CALIBRATION.personalOnly, [evidence.similarity, evidence.leadOverSigns, evidence.leadOverWords, Math.log(entry.examples)]), other: null };
        if (!rank) generalConfidence = other;
        personal.push({ sign: entry.sign, examples: entry.examples, method: "embedding", score, margin: score - Math.max(next, word), confidence: own });
      });
    }
    // Signs without an embedding: older templates, or the network is not available.
    const rest = this.entries.filter(entry => !embedded.includes(entry) && entry.descriptors.length);
    const query = rest.length ? describe(clip) : null;
    if (query) {
      const scored = rest.map(entry => ({ entry, score: -nearest(query, entry.descriptors) })).filter(item => Number.isFinite(item.score)).sort((a, b) => b.score - a.score);
      const next = scored[1]?.score ?? -PAIR_LIMITS.inconsistentDistance;
      scored.forEach(({ entry, score }, rank) => {
        const margin = score - (rank ? scored[0].score : next);
        personal.push({ sign: entry.sign, examples: entry.examples, method: "landmarks", score, margin,
          confidence: probability(CALIBRATION.personalLandmarks, [score, margin]) });
      });
    }
    return { personal: personal.sort((a, b) => b.confidence - a.confidence), generalConfidence };
  }

  /** Similarity to the closest and second-closest general word: what else this could be. */
  private closestWords(vector: Float32Array): [number, number, number] {
    let first = -1, second = -1, index = -1;
    for (let c = 0; c * EMBEDDING_SIZE < this.words.length; c++) {
      const score = dot(vector, this.words, c * EMBEDDING_SIZE);
      if (score > first) { second = first; first = score; index = c; } else if (score > second) second = score;
    }
    return [first, second, index];
  }

  private takeVectors(target: AssessmentTarget) {
    return target.takes.flatMap(({ embedding }) => embedding && embedding.model === this.embedder?.model ? [toPersonalSpace(embedding.values)] : []);
  }

  /** Another taught sign this take clearly belongs to instead, or null. */
  private otherSign(clip: LandmarkClip, vector: Float32Array | null, target: AssessmentTarget, similarity: number | null, distance: number | null): string | null {
    const others = this.entries.filter(entry => entry.sign.id !== target.signId);
    const embedded = vector ? others.filter(entry => entry.prototype) : [];
    if (vector && embedded.length) {
      const [first] = embedded.map(entry => ({ entry, score: dot(vector, entry.prototype!) })).sort((a, b) => b.score - a.score);
      if (similarity === null ? first.score > PAIR_LIMITS.sameSignSimilarity : first.score - similarity > GUIDANCE.otherSignLead) return first.entry.sign.text;
      return null;
    }
    const query = describe(clip), scores = query ? others.filter(entry => entry.descriptors.length).map(entry => ({ entry, score: nearest(query, entry.descriptors) })).sort((a, b) => a.score - b.score) : [];
    return scores.length && scores[0].score < (distance ?? PAIR_LIMITS.sameSignDistance) ? scores[0].entry.sign.text : null;
  }

  /** What else a sign could be: the user's other signs and, for ASL, the general words. */
  private rivals(signId: string | undefined, label: string, kind: SignKind): Rival[] {
    const taught = this.entries.filter(entry => entry.sign.id !== signId && entry.prototype).map(entry => ({ text: entry.sign.text, vector: entry.prototype!, taught: true }));
    if (this.config.language !== "asl" || !this.embedder) return taught;
    const own = kind === "gesture" ? -1 : this.classIndex.get(labelKey(label)) ?? -1;
    return [...taught, ...this.embedder.labels.flatMap((word, index) => index === own ? [] : [{ text: `the ASL sign for ${word.toLowerCase()}`, vector: this.words.subarray(index * EMBEDDING_SIZE, (index + 1) * EMBEDDING_SIZE), taught: false }])];
  }

  /** What to do next while teaching. Null when signs are compared by landmarks only. */
  guide(target: AssessmentTarget): Guidance | null {
    const saved = this.entries.find(entry => entry.sign.id === target.signId)?.vectors ?? [], takes = this.takeVectors(target);
    if (!this.embedder || takes.length < target.takes.length) return null;
    return guide([...saved.map(({ vector }, i) => ({ name: `Saved example ${i + 1}`, vector })), ...takes.map((vector, i) => ({ name: target.names?.[i] ?? `Take ${i + 1}`, vector }))], this.rivals(target.signId, target.label, target.kind));
  }

  /** Saved examples worth a second look, for the vocabulary screen. */
  review(): ExampleNote[] {
    return this.entries.flatMap(entry => reviewExamples(entry.vectors, this.rivals(entry.sign.id, entry.sign.label, entry.sign.kind).filter(rival => rival.taught)));
  }
}

/** Mean of the two closest examples, or the only one: less sensitive to one odd recording. */
export function nearest(query: Descriptor, examples: Descriptor[]) {
  const distances = examples.map(example => dtwDistance(query, example)).sort((a, b) => a - b);
  return distances.length > 1 ? (distances[0] + distances[1]) / 2 : distances[0] ?? Infinity;
}
