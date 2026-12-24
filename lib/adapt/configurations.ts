import { EMBEDDING_MODEL, loadAslV31Embedder } from "./asl-v31-embedder";
import { loadAslV4lEmbedder, V4L_MODEL } from "./asl-v4l-embedder";
import { splitProvider, type EmbeddingProvider, type ProviderSource } from "./provider";
import { v31Adapt31Tuning, v31Adapt5Tuning, v31Tuning } from "./tuning-v31";
import { v4lAdapt31Tuning, v4lAdapt42Tuning, v4lAdapt5Tuning, v4lWithV31WordsTuning } from "./tuning-v4l";

/**
 * The configurations compared in docs/sprint-11/ADAPT5_REPORT.md, by name: which model reads signs, and which rules decide.
 * Each list is newest first. The last source is always V3.1, so a missing or damaged V4 L file never leaves people without their signs.
 */
const v31 = (tuning: typeof v31Tuning): ProviderSource => ({ model: EMBEDDING_MODEL, load: () => loadAslV31Embedder(undefined, tuning) });
const v4l = (tuning: typeof v31Tuning): ProviderSource => ({ model: V4L_MODEL, load: () => loadAslV4lEmbedder(tuning) });
/** V3.1 keeps recognising words. V4 L is only fetched once there is a sign to compare with, and runs beside it. */
const both: ProviderSource = { model: V4L_MODEL, whenTaught: true, async load(loaded: readonly EmbeddingProvider[] = []) {
  const words = loaded.find(provider => provider.model === EMBEDDING_MODEL) ?? await loadAslV31Embedder(undefined, v31Adapt31Tuning);
  return splitProvider(words, await loadAslV4lEmbedder(model => v4lWithV31WordsTuning(model, words.model)));
} };

const classic = v31(v31Adapt31Tuning);
export const CONFIGURATIONS = {
  /** The default: Adapt 3.1's rules, exactly. */
  "v31-adapt31": [classic],
  "v31-adapt42": [v31(v31Tuning)],
  "v31-adapt5": [v31(v31Adapt5Tuning)],
  "v4l-adapt31": [v4l(v4lAdapt31Tuning), classic],
  "v4l-adapt42": [v4l(v4lAdapt42Tuning), classic],
  "v4l-adapt5": [v4l(v4lAdapt5Tuning), classic],
  "v31-v4l-adapt5": [both, classic],
} as const satisfies Record<string, readonly ProviderSource[]>;
export type ConfigurationName = keyof typeof CONFIGURATIONS;
export const DEFAULT_CONFIGURATION: ConfigurationName = "v31-adapt31";
/** An unknown name means the default, never an error: people must always reach their signs. */
export const providersFor = (name: string | undefined): readonly ProviderSource[] => Object.hasOwn(CONFIGURATIONS, name ?? "") ? CONFIGURATIONS[name as ConfigurationName] : CONFIGURATIONS[DEFAULT_CONFIGURATION];
