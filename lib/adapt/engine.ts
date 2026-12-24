import type { LanguageId } from "../model-adapters";
import { arbitrate, generalOnly, sameWord, type GeneralSignal, type PersonalMatch, type Recognition } from "./arbitration";
import { LANDMARK_CONFIDENCE, LANDMARK_DECISION, LANDMARK_LIMITS } from "./calibration";
import { bothHands, unpackClip, type LandmarkClip, type PackedClip } from "./clip";
import { describe, describeLegacyRows, STEPS, type Descriptor } from "./descriptor";
import { dtwDistance } from "./dtw";
import { legacyAspect } from "./legacy";
import { guide, oneHanded, reviewExamples, type ExampleNote, type Guidance, type Rival } from "./guidance";
import { confusionAdvice, impact, selfTest, standFor, wordVector, type Candidate, type Confusion, type ConfusionAdvice, type Impact, type SignReport } from "./learning";
import type { EmbeddingProvider, GeneralOutput } from "./provider";
import { assessRecording, type QualityIssue, type QualityReport } from "./quality";
import { dot, prototypeOf, toSpace } from "./space";
import { featureValues, jointConfidence, limitsFor, logit, probability, type Evidence, type Tuning } from "./tuning";
import { embeddingFor, labelKey, type Movement, type PersonalExample, type PersonalSign, type SignKind, type StoredEmbedding } from "./types";
import { LEGACY_ROW_VALUES } from "./validate";

export type EngineConfig = { language: LanguageId; enabled: boolean; signs: PersonalSign[]; examples: PersonalExample[] };
export type AssessmentTarget = { signId?: string; label: string; kind: SignKind; movement: Movement; takes: { clip: PackedClip; embedding: StoredEmbedding | null }[]; names?: string[] };
export type Assessment = { report: QualityReport; embedding: StoredEmbedding | null };

type Entry = {
  sign: PersonalSign;
  examples: number;
  /** The examples' embeddings in the personal space, and the one vector that stands for them. */
  vectors: { id: string; vector: Float32Array }[];
  prototype: Float32Array | null;
  /** General word with the same name, which is not a competitor of this sign. */
  classIndex: number;
  /** Evidence.signDensity, worked out when the sign is first a candidate. */
  density: number | null;
  descriptors: Descriptor[];
};

export function describeExample(example: PersonalExample, language: LanguageId): Descriptor | null {
  if (example.clip) return describe(unpackClip(example.clip));
  if (!example.legacyRows) return null;
  const rows = Array.from({ length: STEPS }, (_, t) => example.legacyRows!.subarray(t * LEGACY_ROW_VALUES, (t + 1) * LEGACY_ROW_VALUES));
  return describeLegacyRows(rows, legacyAspect(language));
}

const MAX_LEAD = 0.5;
/** Neighbours that make up a "crowd" (Evidence.wordCrowd, signCrowd, signDensity). */
const CROWD = 10;
/** Examples embedded at once while signs are being loaded. The rest follow through `backfill`, so recognition never waits for a large import. */
const LOAD_BATCH = 24;

/** @param joint chance that the general word is right given the personal evidence, or null when there are no personal signs. */
export function generalSignal(output: GeneralOutput, joint: number | null, tuning: Tuning): GeneralSignal {
  const [top, ...rest] = output.top;
  return { label: top.label, accepted: output.accepted !== null, confidence: joint ?? probability(tuning.general, [logit(top.p), output.pUnknown, output.proto]),
    alternatives: rest.filter(item => item.p >= 0.05).map(item => ({ label: item.label, confidence: null })) };
}

type Computed = { exampleId: string; embedding: StoredEmbedding }[];
/** Which model is matching, and how far the user's signs have moved to the newest one. */
export type ProviderState = { model: string | null; name: string | null; /** Examples the newest model has not seen yet. */ pending: number };
type Loaded = { provider: EmbeddingProvider; classIndex: Map<string, number>; /** The general vocabulary in the personal space: what else a sign could be. */ words: Float32Array; /** Examples in the personal space, by id. */ vectors: Map<string, Float32Array> };

/**
 * Few-shot matching for one language and profile. Learning is averaging: a sign is
 * the mean embedding of its approved examples, so adding or removing one example is exact,
 * immediate and reversible, and no network weight ever changes.
 *
 * It can hold two versions of the global model. The newest is used once it has seen every
 * example; until then the one that has seen the most keeps matching (`backfill`).
 */
export class AdaptEngine {
  private entries: Entry[] = [];
  private config: EngineConfig = { language: "asl", enabled: true, signs: [], examples: [] };
  private descriptors = new Map<string, Descriptor | null>();
  /** Embeddings made here, by model and example, until the page has stored them. */
  private computed = new Map<string, StoredEmbedding>();
  /** Recordings a model could not use, so they are not tried again. */
  private refused = new Set<string>();
  /** Newest first. */
  private loaded: Loaded[] = [];
  private active: Loaded | null = null;

  constructor(provider: EmbeddingProvider | null = null) { this.setProviders(provider ? [provider] : []); }

  /** A model that is about to be loaded. Recordings it has read already need no other reader. */
  private expected: string | null = null;

  /** @param providers newest first, already checked with `providerProblem`. */
  setProviders(providers: EmbeddingProvider[], expected: string | null = null) {
    this.expected = expected;
    this.loaded = providers.map(provider => {
      const { labels, prototypes, size, tuning } = provider, words = new Float32Array(prototypes.length);
      if (!tuning) throw new Error(`${provider.name} has no fitted limits for personal signs.`);
      for (let at = 0; at < words.length; at += size) words.set(toSpace(tuning.space, prototypes.subarray(at, at + size)), at);
      return { provider, words, classIndex: new Map(labels.map((label, index) => [labelKey(label), index])), vectors: new Map() };
    });
    this.choose();
  }

  get state(): ProviderState { return { model: this.active?.provider.model ?? null, name: this.active?.provider.name ?? null, pending: this.missing().length }; }

  /** Replace the signs to match. Returns embeddings that were missing or from another model. */
  async configure(config: EngineConfig): Promise<{ embeddings: Computed; state: ProviderState }> {
    const ids = new Set(config.examples.map(example => example.id));
    for (const id of this.descriptors.keys()) if (!ids.has(id)) this.descriptors.delete(id);
    for (const key of this.computed.keys()) if (!ids.has(key.slice(key.indexOf(" ") + 1))) this.computed.delete(key);
    for (const { vectors } of this.loaded) for (const id of vectors.keys()) if (!ids.has(id)) vectors.delete(id);
    for (const example of config.examples) if (!this.descriptors.has(example.id)) this.descriptors.set(example.id, describeExample(example, config.language));
    this.config = config;
    const embeddings = await this.embedMissing(LOAD_BATCH);
    this.choose();
    return { embeddings, state: this.state };
  }

  /** Let the newest model see more of the saved recordings. Matching goes on between calls. */
  async backfill(count: number): Promise<{ embeddings: Computed; state: ProviderState }> {
    const embeddings = await this.embedMissing(count);
    // Rebuilding compares nothing and is quick, but only the last step or a first model needs it.
    if (embeddings.length || !this.missing().length) this.choose();
    return { embeddings, state: this.state };
  }

  private stored(example: PersonalExample, model: string) { return embeddingFor(example, model) ?? this.computed.get(`${model} ${example.id}`); }
  private missing(target = this.loaded[0]) {
    if (!target) return [];
    const { model } = target.provider;
    return this.config.examples.filter(example => example.clip && !this.stored(example, model) && !(this.expected && this.stored(example, this.expected)) && !this.refused.has(`${model} ${example.id}`));
  }

  private async embedMissing(count: number): Promise<Computed> {
    const target = this.loaded[0], out: Computed = [];
    for (const example of this.missing().slice(0, count)) {
      const { model, size } = target.provider, key = `${model} ${example.id}`, read = target.provider.embedOnly ?? target.provider.embed, values = (await read.call(target.provider, unpackClip(example.clip!)))?.embedding;
      if (!values || values.length !== size || !values.every(Number.isFinite)) { this.refused.add(key); continue; }
      const embedding = { model, values };
      this.computed.set(key, embedding);
      out.push({ exampleId: example.id, embedding });
    }
    return out;
  }

  /** The newest model that has seen everything it can, or else the one that has seen the most. */
  private choose() {
    const seen = (item: Loaded) => this.config.examples.filter(example => example.clip && this.stored(example, item.provider.model)).length;
    this.active = this.loaded.find(item => !this.missing(item).length) ?? this.loaded.reduce<Loaded | null>((best, item) => !best || seen(item) > seen(best) ? item : best, null);
    this.build();
  }

  /** Changes whenever the signs or the model do. */
  version = 0;
  private build() {
    this.version++;
    const { config, active } = this, bySign = new Map<string, PersonalExample[]>();
    if (active) for (const example of config.examples) {
      const embedding = active.vectors.has(example.id) ? null : this.stored(example, active.provider.model);
      if (embedding && embedding.values.length === active.provider.size) active.vectors.set(example.id, toSpace(active.provider.tuning!.space, embedding.values));
    }
    for (const example of config.examples) bySign.set(example.signId, [...bySign.get(example.signId) ?? [], example]);
    this.entries = config.signs.map(sign => {
      const examples = bySign.get(sign.id) ?? [], vectors = examples.flatMap(({ id }) => { const vector = active?.vectors.get(id); return vector ? [{ id, vector }] : []; });
      const classIndex = sign.kind === "gesture" ? -1 : active?.classIndex.get(labelKey(sign.label)) ?? -1;
      return { sign, examples: examples.length, vectors, classIndex, prototype: active ? this.stand(vectors.map(item => item.vector), classIndex) : null, density: null,
        descriptors: examples.map(example => this.descriptors.get(example.id)).filter(descriptor => !!descriptor) as Descriptor[] };
    }).filter(entry => entry.examples > 0);
  }

  /** What the matching model makes of a clip. The general half is left out where it costs extra and says nothing. */
  private async read(clip: LandmarkClip, only = false): Promise<{ embedding: Float32Array; general?: GeneralOutput } | null> {
    const provider = this.active?.provider;
    return provider ? provider.embedOnly && (only || !this.native) ? provider.embedOnly(clip) : provider.embed(clip) : null;
  }

  /** The general words mean something only in the model's own language. */
  private get native() { return !!this.active && this.config.language === this.active.provider.vocabulary; }
  private get wordList() { return { size: this.active!.provider.size, values: this.active!.words }; }
  private stand(vectors: Float32Array[], classIndex: number) {
    return standFor(vectors, this.native ? wordVector(this.wordList, classIndex) : null, this.active!.provider.tuning!.wordAsExample);
  }
  private get candidates(): Candidate[] {
    return this.entries.flatMap(({ sign, vectors, prototype, classIndex }) => prototype ? [{ id: sign.id, text: sign.text, vectors, prototype, word: classIndex }] : []);
  }

  async recognise(clip: LandmarkClip, external: GeneralSignal | null = null): Promise<{ recognition: Recognition; embedding: StoredEmbedding | null }> {
    const { active } = this, output = await this.read(clip), view = this.native ? output?.general ?? null : null, tuning = active?.provider.tuning ?? null;
    const embedding = output && active ? { model: active.provider.model, values: output.embedding } : null;
    if (!this.config.enabled) { const general = view ? generalSignal(view, null, tuning!) : external; return { recognition: { decision: generalOnly(general), general, personal: [] }, embedding }; }
    const { personal, generalConfidence } = this.match(clip, output ? toSpace(tuning!.space, output.embedding) : null, view);
    const general = view ? generalSignal(view, generalConfidence, tuning!) : external;
    return { recognition: { decision: arbitrate(general, personal, tuning ? limitsFor(tuning, !!view) : LANDMARK_DECISION), general, personal: personal.slice(0, 5) }, embedding };
  }

  /** Quality of a recording by itself, and against everything already taught. */
  async assess(clip: LandmarkClip, target: AssessmentTarget, rawEnds = true, secondHandLost = false): Promise<Assessment> {
    const descriptor = describe(clip);
    const report = assessRecording(clip, descriptor, target.movement, rawEnds);
    if (!report.ok || !descriptor) return { report, embedding: null };
    const { active } = this, output = await this.read(clip, true), advice = active?.provider.tuning!.advice;
    const issues: QualityIssue[] = [...report.issues];
    const own = this.entries.find(entry => entry.sign.id === target.signId);
    const takes = target.takes.map(take => describe(unpackClip(take.clip))).filter(item => item !== null);
    const everywhere = [...takes, ...this.entries.flatMap(entry => entry.descriptors)];
    if (everywhere.some(other => dtwDistance(descriptor, other) < LANDMARK_LIMITS.duplicate)) {
      issues.push({ code: "duplicate", severity: "block", message: "This is the same recording as one you already have. Sign it again instead." });
    }
    const vector = output && toSpace(active!.provider.tuning!.space, output.embedding), saved = own?.vectors.map(item => item.vector) ?? [];
    const prototype = prototypeOf([...saved, ...this.takeVectors(target)]);
    const similarity = vector && prototype ? dot(vector, prototype) : null;
    // The recording has one hand where there were two, and nothing can bring the other back later.
    if (secondHandLost && !issues.some(issue => issue.code === "landmark-loss")) issues.push({ code: "landmark-loss", severity: "warn", message: "SignRelay lost track of which hand is which, so one hand is missing from part of this take. Face the camera and keep your hands apart where the sign allows it, or keep the take if the sign crosses them." });
    const siblings = [...takes, ...own?.descriptors ?? []];
    const distance = siblings.length ? nearest(descriptor, siblings) : null;
    const clash = this.otherSign(clip, vector, target, similarity, distance);
    if (clash) issues.push({ code: "conflict", severity: "warn", message: `This looks like ${clash}, which you already taught. Check that it’s the right sign.` });
    // People do not repeat themselves exactly, and that variation helps, so only a take that shares almost nothing is questioned.
    else if (similarity !== null ? similarity < advice!.inconsistentSimilarity : distance !== null && distance > LANDMARK_LIMITS.inconsistent) {
      issues.push({ code: "inconsistent", severity: "warn", message: "This looks very different from your other examples of the sign. Keep it only if you really sign it both ways." });
    }
    return { report: { ...report, ok: !issues.some(issue => issue.severity === "block"), issues },
      embedding: output && active ? { model: active.provider.model, values: output.embedding } : null };
  }

  /** @param view what the general model made of the same clip, or null outside its language. */
  private match(clip: LandmarkClip, vector: Float32Array | null, view: GeneralOutput | null): { personal: PersonalMatch[]; generalConfidence: number | null } {
    const personal: PersonalMatch[] = [], embedded = vector ? this.entries.filter(entry => entry.prototype) : [];
    let generalConfidence: number | null = null;
    if (vector && embedded.length) {
      const tuning = this.active!.provider.tuning!, words = this.similarWords(vector), scores = embedded.map(entry => dot(vector, entry.prototype!));
      const order = scores.map((_, i) => i).sort((a, b) => scores[b] - scores[a]);
      // Nothing below the first few can be an answer, and each needs its own evidence.
      order.slice(0, OPTIONS).forEach((index, rank) => {
        const entry = embedded[index], similarity = scores[index], rivals = words.filter(word => word.index !== entry.classIndex);
        const signs = order.filter(other => other !== index).slice(0, CROWD).map(other => scores[other]), next = signs[0] ?? -1, word = rivals[0]?.score ?? -1, wordCrowd = mean(rivals.slice(0, CROWD).map(item => item.score));
        const agrees = !!view && sameWord(entry.sign, view.top[0].label);
        const evidence: Evidence = { similarity, leadOverSigns: Math.min(similarity - next, MAX_LEAD), leadOverWords: similarity - word, agrees: +agrees, logExamples: Math.log(entry.examples), logSigns: Math.log(embedded.length),
          wordCrowd, signCrowd: signs.length ? mean(signs) : wordCrowd, signDensity: entry.density ??= this.density(entry), top: view ? logit(view.top[0].p) : 0, pUnknown: view?.pUnknown ?? 0, proto: view?.proto ?? 0 };
        const { own, other } = view ? jointConfidence(tuning, evidence) : { own: probability(tuning.personalOnly, featureValues(tuning.personalOnly.features, evidence)), other: null };
        if (!rank) generalConfidence = other;
        personal.push({ sign: entry.sign, examples: entry.examples, method: "embedding", score: similarity, margin: similarity - Math.max(next, word), confidence: own });
      });
      // One movement under two names, and this recording does not separate them either: then asking is the only honest answer.
      const [first, second] = order.map(index => embedded[index]);
      if (second && tuning.twins !== false && scores[order[0]] - scores[order[1]] < tuning.advice.weakLead && dot(first.prototype!, second.prototype!) >= tuning.advice.sameMovement) personal[0].sameAs = second.sign.id;
    }
    // Signs without an embedding: older templates, or the network is not available.
    const rest = this.entries.filter(entry => !embedded.includes(entry) && entry.descriptors.length);
    const query = rest.length ? describe(clip) : null;
    if (query) {
      const scored = rest.map(entry => ({ entry, score: -nearest(query, entry.descriptors) })).filter(item => Number.isFinite(item.score)).sort((a, b) => b.score - a.score);
      const next = scored[1]?.score ?? -LANDMARK_LIMITS.inconsistent;
      scored.forEach(({ entry, score }, rank) => {
        const margin = score - (rank ? scored[0].score : next);
        personal.push({ sign: entry.sign, examples: entry.examples, method: "landmarks", score, margin,
          confidence: probability(LANDMARK_CONFIDENCE, [score, margin]) });
      });
    }
    return { personal: personal.sort((a, b) => b.confidence - a.confidence), generalConfidence };
  }

  /** The closest general words, best first: what else this could be. One more than a crowd, because a sign's own word is left out. */
  private similarWords(vector: Float32Array): { index: number; score: number }[] {
    const { size, values } = this.wordList, best: { index: number; score: number }[] = [];
    for (let index = 0; index * size < values.length; index++) {
      const score = dot(vector, values, index * size);
      if (best.length > CROWD && score <= best[CROWD].score) continue;
      let at = best.length; while (at > 0 && best[at - 1].score < score) at--;
      best.splice(at, 0, { index, score }); if (best.length > CROWD + 1) best.pop();
    }
    return best;
  }

  private density(entry: Entry) {
    const near = [...this.entries.flatMap(other => other !== entry && other.prototype ? [dot(entry.prototype!, other.prototype)] : []), ...this.similarWords(entry.prototype!).filter(word => word.index !== entry.classIndex).map(word => word.score)];
    return mean(near.sort((a, b) => b - a).slice(0, CROWD));
  }

  private takeVectors(target: AssessmentTarget) {
    const { active } = this;
    return !active ? [] : target.takes.flatMap(({ embedding }) => embedding && embedding.model === active.provider.model ? [toSpace(active.provider.tuning!.space, embedding.values)] : []);
  }

  /** Another taught sign this take clearly belongs to instead, or null. */
  private otherSign(clip: LandmarkClip, vector: Float32Array | null, target: AssessmentTarget, similarity: number | null, distance: number | null): string | null {
    const others = this.entries.filter(entry => entry.sign.id !== target.signId);
    const embedded = vector ? others.filter(entry => entry.prototype) : [];
    if (vector && embedded.length) {
      const { advice } = this.active!.provider.tuning!;
      const [first] = embedded.map(entry => ({ entry, score: dot(vector, entry.prototype!) })).sort((a, b) => b.score - a.score);
      if (similarity === null ? first.score > advice.sameSignSimilarity : first.score - similarity > advice.otherSignLead) return first.entry.sign.text;
      return null;
    }
    const query = describe(clip), scores = query ? others.filter(entry => entry.descriptors.length).map(entry => ({ entry, score: nearest(query, entry.descriptors) })).sort((a, b) => a.score - b.score) : [];
    return scores.length && scores[0].score < (distance ?? LANDMARK_LIMITS.sameSign) ? scores[0].entry.sign.text : null;
  }

  /** What else a sign could be: the user's other signs and, in the model's own language, the general words. */
  private rivals(signId: string | undefined, label: string, kind: SignKind): Rival[] {
    const taught = this.entries.filter(entry => entry.sign.id !== signId && entry.prototype).map(entry => ({ text: entry.sign.text, vector: entry.prototype!, taught: true }));
    if (!this.native) return taught;
    const { active, wordList } = this, own = kind === "gesture" ? -1 : active!.classIndex.get(labelKey(label)) ?? -1, language = active!.provider.vocabulary.toUpperCase();
    return [...taught, ...active!.provider.labels.flatMap((word, index) => index === own ? [] : [{ text: `the ${language} sign for ${word.toLowerCase()}`, vector: wordVector(wordList, index)!, taught: false }])];
  }

  /** What to do next while teaching. Null when signs are compared by landmarks only. */
  guide(target: AssessmentTarget): Guidance | null {
    const saved = this.entries.find(entry => entry.sign.id === target.signId)?.vectors ?? [], takes = this.takeVectors(target);
    if (!this.active || takes.length < target.takes.length) return null;
    return { ...guide([...saved.map(({ vector }, i) => ({ name: `Saved example ${i + 1}`, vector })), ...takes.map((vector, i) => ({ name: target.names?.[i] ?? `Take ${i + 1}`, vector }))],
      this.rivals(target.signId, target.label, target.kind), this.active.provider.tuning!.advice), affects: this.affects(target, takes) };
  }

  /** The user's other signs that would become harder to recognise if these takes were saved. */
  private affects(target: AssessmentTarget, takes: Float32Array[]): Impact[] {
    if (!takes.length) return [];
    const signs = this.candidates, before = signs.find(item => item.id === target.signId) ?? null, word = target.kind === "gesture" ? -1 : this.active!.classIndex.get(labelKey(target.label)) ?? -1;
    const vectors = [...before?.vectors ?? [], ...takes.map((vector, i) => ({ id: `take-${i}`, vector }))];
    const after: Candidate = { id: target.signId ?? "new", text: target.label, vectors, word, prototype: this.stand(vectors.map(item => item.vector), word)! };
    return impact(before, after, signs, this.wordList, this.active!.provider.tuning!.advice);
  }

  /** Saved examples worth a second look, for the vocabulary screen. */
  review(): ExampleNote[] { return finish(this.reviewSteps()); }
  /** The same, pausing after each sign. With hundreds of signs it takes seconds, and matching must not wait for it. */
  *reviewSteps(): Generator<void, ExampleNote[]> {
    const advice = this.active?.provider.tuning!.advice, taught = this.entries.flatMap(entry => entry.prototype ? [{ id: entry.sign.id, text: entry.sign.text, vector: entry.prototype, taught: true }] : []), notes: ExampleNote[] = [];
    const unread = new Set(this.active ? this.config.examples.filter(example => !this.stored(example, this.active!.provider.model) && (!example.clip || this.refused.has(`${this.active!.provider.model} ${example.id}`))).map(example => example.id) : []);
    for (const exampleId of unread) notes.push({ exampleId, code: "unread" });
    for (const entry of this.entries) {
      const shares = this.config.examples.flatMap(({ id, signId, clip }) => signId === entry.sign.id && clip ? [{ id, both: bothHands(unpackClip(clip)) }] : []);
      notes.push(...oneHanded(shares).map(exampleId => ({ exampleId, code: "one-hand" as const }))); yield;
    }
    if (advice) for (const entry of this.entries) { notes.push(...reviewExamples(entry.vectors, taught.filter(rival => rival.id !== entry.sign.id), advice)); yield; }
    return notes;
  }

  /** How well each taught sign would do, judged from its own examples, and which signs the user keeps having to correct. */
  insights(noted: Confusion[] = []): Insights { return finish(this.insightSteps(noted)); }
  *insightSteps(noted: Confusion[] = []): Generator<void, Insights> {
    if (!this.active) return { signs: [], confusions: [] };
    const { tuning } = this.active.provider, signs = this.candidates, words = this.native ? this.wordList : { ...this.wordList, values: new Float32Array() };
    // Corrections the user approved carry what had been shown, so this needs no record of its own.
    const byText = new Map(this.entries.map(entry => [entry.sign.text, entry.sign.id]));
    const approved = this.config.examples.flatMap(({ signId, source, predicted }) => { const shownId = source === "correction" && predicted ? byText.get(predicted) : undefined; return shownId ? [{ meantId: signId, shownId }] : []; });
    const reports: SignReport[] = [];
    for (const sign of signs) { reports.push(selfTest(sign, signs, words, tuning!)); yield; }
    return { signs: reports, confusions: confusionAdvice([...approved, ...noted], signs, tuning!.advice) };
  }
}
export type Insights = { signs: SignReport[]; confusions: ConfusionAdvice[] };

function finish<T>(steps: Generator<void, T>): T { for (;;) { const step = steps.next(); if (step.done) return step.value; } }

/** Candidates that get full evidence. An answer or option can only come from these. */
const OPTIONS = 5;
const mean = (values: number[]) => values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;

/** Mean of the two closest examples, or the only one: less sensitive to one odd recording. */
export function nearest(query: Descriptor, examples: Descriptor[]) {
  const distances = examples.map(example => dtwDistance(query, example)).sort((a, b) => a - b);
  return distances.length > 1 ? (distances[0] + distances[1]) / 2 : distances[0] ?? Infinity;
}
