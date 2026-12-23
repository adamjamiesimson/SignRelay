import { ASL_V31_SOURCE } from "./asl-v31-embedder";
import type { ProviderSource } from "./provider";

/**
 * The global models personal recognition may use, newest first. To add one, put its source in front
 * and keep the older one behind it for as long as its files are shipped: people's signs move to the
 * new model in the background and stay on the old one until that is done (docs/adapt/V4-HANDOFF.md).
 */
export const PROVIDERS: readonly ProviderSource[] = [ASL_V31_SOURCE];
