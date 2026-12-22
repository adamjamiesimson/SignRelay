import type { LanguageId } from "../model-adapters";
import { EMBEDDING_SIZE, type Embedder, type GeneralOutput } from "./asl-v31-embedder";
import { arbitrate, generalOnly, sameWord, type GeneralSignal, type PersonalMatch, type Recognition } from "./arbitration";
import { CALIBRATION, logit, PAIR_LIMITS, probability } from "./calibration";
import { unpackClip, type LandmarkClip, type PackedClip } from "./clip";
import { describe, describeLegacyRows, STEPS, type Descriptor } from "./descriptor";
import { dtwDistance } from "./dtw";
import { legacyAspect } from "./legacy";
import { assessRecording, type QualityIssue, type QualityReport } from "./quality";
import { labelKey, type Movement, type PersonalExample, type PersonalSign, type SignKind } from "./types";
import { LEGACY_ROW_VALUES } from "./validate";

export type EngineConfig = { language: LanguageId; enabled: boolean; signs: PersonalSign[]; examples: PersonalExample[] };
export type StoredEmbedding = NonNullable<PersonalExample["embedding"]>;
export type AssessmentTarget = { signId?: string; label: string; kind: SignKind; movement: Movement; takes: { clip: PackedClip; embedding: StoredEmbedding | null }[] };
export type Assessment = { report: QualityReport; embedding: StoredEmbedding | null };

type Entry = {
  sign: PersonalSign;
  examples: number;
  /** Mean of the examples' embeddings, unit length. Null until one has been computed. */
  prototype: Float32Array | null;
  /** V3.1 class with the same word, which is not a competitor of this sign. */
  classIndex: number;
  descriptors: Descriptor[];
};

const dot = (a: Float32Array, b: Float32Array, offset = 0) => { let sum = 0; for (let i = 0; i < a.length; i++) sum += a[i] * b[offset + i]; return sum; };

export function meanEmbedding(values: Float32Array[]): Float32Array | null {
  if (!values.length) return null;
  const mean = new Float32Array(EMBEDDING_SIZE);
  for (const value of values) for (let i = 0; i < EMBEDDING_SIZE; i++) mean[i] += value[i];
  const norm = Math.hypot(...mean);
  return norm > 1e-6 ? mean.map(value => value / norm) : null;
}

export function describeExample(example: PersonalExample, language: LanguageId): Descriptor | null {
  if (example.clip) return describe(unpackClip(example.clip));
  if (!example.legacyRows) return null;
  const rows = Array.from({ length: STEPS }, (_, t) => example.legacyRows!.subarray(t * LEGACY_ROW_VALUES, (t + 1) * LEGACY_ROW_VALUES));
  return describeLegacyRows(rows, legacyAspect(language));
}

/** General confidence on the scale used for personal matches. */
export function calibrateGeneral(output: GeneralOutput): GeneralSignal {
  const [top, ...rest] = output.top;
  return { label: top.label, accepted: output.accepted !== null,
    confidence: probability(CALIBRATION.general, [logit(top.p), output.pUnknown, output.proto]),
    alternatives: rest.filter(item => item.p >= 0.05).map(item => ({ label: item.label, confidence: null })) };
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
  private classIndex = new Map<string, number>();

  constructor(private embedder: Embedder | null = null) { this.setEmbedder(embedder); }

  setEmbedder(embedder: Embedder | null) {
    this.embedder = embedder;
    this.classIndex = new Map([...embedder?.labels ?? []].map((label, index) => [labelKey(label), index]));
  }

  /** Replace the signs to match. Returns embeddings that were missing or from another model. */
  async configure(config: EngineConfig): Promise<{ embeddings: { exampleId: string; embedding: StoredEmbedding }[] }> {
    const embeddings: { exampleId: string; embedding: StoredEmbedding }[] = [];
    const ids = new Set(config.examples.map(example => example.id));
    for (const cache of [this.descriptors, this.computed]) for (const id of cache.keys()) if (!ids.has(id)) cache.delete(id);
    const vectors = new Map<string, Float32Array>();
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
      vectors.set(example.id, embedding.values);
    }
    this.config = config;
    this.entries = config.signs.map(sign => {
      const examples = config.examples.filter(example => example.signId === sign.id);
      return { sign, examples: examples.length,
        prototype: meanEmbedding(examples.map(example => vectors.get(example.id)).filter(vector => vector !== undefined)),
        classIndex: sign.kind === "gesture" ? -1 : this.classIndex.get(labelKey(sign.label)) ?? -1,
        descriptors: examples.map(example => this.descriptors.get(example.id)).filter(descriptor => !!descriptor) as Descriptor[] };
    }).filter(entry => entry.examples > 0);
    return { embeddings };
  }

  async recognise(clip: LandmarkClip, external: GeneralSignal | null = null): Promise<{ recognition: Recognition; embedding: StoredEmbedding | null }> {
    const output = await this.embedder?.embed(clip) ?? null;
    const general = this.generalSignal(output?.general ?? null, external);
    const embedding = output && this.embedder ? { model: this.embedder.model, values: output.embedding } : null;
    if (!this.config.enabled) return { recognition: { decision: generalOnly(general), general, personal: [] }, embedding };
    const personal = this.match(clip, output?.embedding ?? null);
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
    const siblings = [...takes, ...own?.descriptors ?? []];
    const ownPrototype = this.targetPrototype(own, target);
    const similarity = values && ownPrototype ? dot(values, ownPrototype) : null;
    if (siblings.length && (similarity !== null ? similarity < PAIR_LIMITS.inconsistentSimilarity : nearest(descriptor, siblings) > PAIR_LIMITS.inconsistentDistance)) {
      issues.push({ code: "inconsistent", severity: "warn", message: "This looks different from your other examples of the sign. Keep it only if you really sign it both ways." });
    }
    const clash = this.conflict(clip, values, output?.general ?? null, target, similarity ?? (siblings.length ? -nearest(descriptor, siblings) : null));
    if (clash) issues.push({ code: "conflict", severity: "warn", message: `This looks like ${clash}. SignRelay may ask you to choose between them.` });
    return { report: { ...report, ok: !issues.some(issue => issue.severity === "block"), issues },
      embedding: output && this.embedder ? { model: this.embedder.model, values: output.embedding } : null };
  }

  private generalSignal(output: GeneralOutput | null, external: GeneralSignal | null): GeneralSignal | null {
    // V3.1 is an ASL vocabulary. In other languages only its embedding is used.
    if (this.config.language === "asl" && output) return calibrateGeneral(output);
    return external;
  }

  private match(clip: LandmarkClip, values: Float32Array | null): PersonalMatch[] {
    const matches: PersonalMatch[] = [];
    const embedded = values ? this.entries.filter(entry => entry.prototype) : [];
    if (values && embedded.length) {
      const [first, runnerUp, firstIndex] = this.background(values);
      const scores = embedded.map(entry => dot(values, entry.prototype!));
      embedded.forEach((entry, index) => {
        const word = entry.classIndex === firstIndex ? runnerUp : first;
        const rival = scores.reduce((most, score, other) => other === index ? most : Math.max(most, score), word);
        const score = scores[index], margin = score - rival;
        matches.push({ sign: entry.sign, examples: entry.examples, method: "embedding", score, margin,
          confidence: probability(CALIBRATION.personalEmbedding, [score, margin]) });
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
        matches.push({ sign: entry.sign, examples: entry.examples, method: "landmarks", score, margin,
          confidence: probability(CALIBRATION.personalLandmarks, [score, margin]) });
      });
    }
    return matches.sort((a, b) => b.confidence - a.confidence);
  }

  /** Similarity to the closest and second-closest general word: what else this could be. */
  private background(values: Float32Array): [number, number, number] {
    let first = -1, second = -1, index = -1;
    const prototypes = this.embedder!.prototypes;
    for (let c = 0; c * EMBEDDING_SIZE < prototypes.length; c++) {
      const score = dot(values, prototypes, c * EMBEDDING_SIZE);
      if (score > first) { second = first; first = score; index = c; } else if (score > second) second = score;
    }
    return [first, second, index];
  }

  /** The sign being taught: its saved examples plus the takes accepted so far. */
  private targetPrototype(own: Entry | undefined, target: AssessmentTarget) {
    const vectors = target.takes.map(take => take.embedding).filter(item => item && item.model === this.embedder?.model).map(item => item!.values);
    return meanEmbedding(own?.prototype ? [...vectors, own.prototype] : vectors);
  }

  private conflict(clip: LandmarkClip, values: Float32Array | null, general: GeneralOutput | null, target: AssessmentTarget, ownScore: number | null): string | null {
    const other = this.match(clip, values).find(match => match.sign.id !== target.signId);
    // Signs may resemble each other. Warn only when this take is closer to the other one.
    if (other && other.confidence >= 0.5 && (ownScore === null || other.score > ownScore)) return `${other.sign.text}, which you already taught`;
    if (this.config.language !== "asl" || !general?.accepted) return null;
    const same = sameWord({ label: target.label, kind: target.kind } as PersonalSign, general.accepted);
    return same ? null : `the ASL sign for ${general.accepted.toLowerCase()}`;
  }
}

/** Mean of the two closest examples, or the only one: less sensitive to one odd recording. */
export function nearest(query: Descriptor, examples: Descriptor[]) {
  const distances = examples.map(example => dtwDistance(query, example)).sort((a, b) => a - b);
  return distances.length > 1 ? (distances[0] + distances[1]) / 2 : distances[0] ?? Infinity;
}
