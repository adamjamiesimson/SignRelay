import type { LanguageId } from "../model-adapters";
import type { LandmarkClip } from "./clip";
import type { Tuning } from "./tuning";

/** What a general model made of a clip. */
export type GeneralOutput = {
  /** Label the model's own policy accepts, or null when it abstains. */
  accepted: string | null;
  /** Most likely labels first. At least one. */
  top: { label: string; p: number }[];
  /** The model's own chance that the sign is outside its vocabulary. */
  pUnknown: number;
  /** Similarity between the clip and the top label's prototype. */
  proto: number;
};
export type ProviderOutput = { embedding: Float32Array; general: GeneralOutput };

/**
 * One version of a global model, as personal recognition sees it. Everything that depends on
 * the model travels with it, so two versions can be used side by side and nothing in the
 * engine knows which one it has. What a new model must supply: docs/adapt/V4-HANDOFF.md.
 */
export interface EmbeddingProvider {
  /** Identifies the exact weights. Stored embeddings are only ever compared under the same id. */
  readonly model: string;
  /** Shown to people: "ASL V3.1". */
  readonly name: string;
  /** Values per embedding. */
  readonly size: number;
  /** The language of `labels`. In every other language only the embedding is used. */
  readonly vocabulary: LanguageId;
  /** General words, in the order of `prototypes`. */
  readonly labels: readonly string[];
  /** `size` values per word, in the same space as the embeddings. */
  readonly prototypes: Float32Array;
  /** Numbers fitted for exactly this model. A provider without them is never used. */
  readonly tuning: Tuning | null;
  /** Null when the clip has too little to go on. */
  embed(clip: LandmarkClip): Promise<ProviderOutput | null>;
  /** The embedding alone, where the general answer costs extra. For reading saved recordings. */
  embedOnly?(clip: LandmarkClip): Promise<Pick<ProviderOutput, "embedding"> | null>;
  /** When the general answer comes from another model: that model, which must stay open. */
  readonly words?: EmbeddingProvider;
  close?(): void;
}

/** A model this build can load. `model` is known before loading, so stored embeddings can be matched to it. */
export type ProviderSource = { readonly model: string;
  /** Load it only once there is a recording to compare with. Until then the next source does the work. */
  readonly whenTaught?: boolean;
  /** @param loaded providers already running, to share instead of loading them twice. */
  load(loaded?: readonly EmbeddingProvider[]): Promise<EmbeddingProvider> };

/** General words from one model, personal signs compared with another. Both run on every sign. Embeddings carry the id of `signs`, so the two models' vectors never meet. */
export function splitProvider(words: EmbeddingProvider, signs: EmbeddingProvider): EmbeddingProvider {
  return { ...signs, name: `${words.name} + ${signs.name}`, words,
    close() { signs.close?.(); words.close?.(); },
    embedOnly: clip => signs.embed(clip),
    async embed(clip) {
      const [general, own] = [await words.embed(clip), await signs.embed(clip)];
      return general && own && { embedding: own.embedding, general: general.general };
    } };
}

/** Why a provider can't be used, or null. Checked once after loading: a wrong pairing must fail here and not as odd matches. */
export function providerProblem(provider: EmbeddingProvider): string | null {
  const { tuning, size, labels, prototypes, model } = provider;
  if (!model || !Number.isInteger(size) || size < 1) return "The model does not say what it produces.";
  if (!tuning) return `${provider.name} has no fitted limits for personal signs yet.`;
  if (tuning.model !== model) return `${provider.name} came with limits fitted for another model.`;
  if (tuning.words !== provider.words?.model) return `${provider.name} came with limits fitted for other general words.`;
  if (tuning.space.size !== size) return `${provider.name} came with a matching space of another size.`;
  if (prototypes.length !== labels.length * size || !prototypes.every(Number.isFinite)) return `${provider.name} has damaged word prototypes.`;
  return null;
}

export type LoadedProvider = { provider: EmbeddingProvider | null; problems: string[] };
/** The first source, in order of preference, that loads and passes the checks. A broken new model falls back to the one before it. */
export async function loadProvider(sources: readonly ProviderSource[], loaded: readonly EmbeddingProvider[] = []): Promise<LoadedProvider> {
  const problems: string[] = [];
  for (const source of sources) {
    try {
      const provider = await source.load(loaded), problem = provider.model === source.model ? providerProblem(provider) : "The loaded model is not the expected version.";
      if (!problem) return { provider, problems };
      problems.push(problem);
      if (!provider.words || !loaded.includes(provider.words)) provider.close?.();
    } catch (error) { problems.push(error instanceof Error ? error.message : String(error)); }
  }
  return { provider: null, problems };
}
