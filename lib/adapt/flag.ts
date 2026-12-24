/**
 * Experimental feature flag, fixed at build time: NEXT_PUBLIC_SIGNRELAY_ADAPT=1.
 * Off by default, so production builds neither show nor open anything from this module.
 */
export const ADAPT_ENABLED = process.env.NEXT_PUBLIC_SIGNRELAY_ADAPT === "1";
/** Which models and rules to use (lib/adapt/configurations.ts), also fixed at build time. Without it: V3.1 with Adapt 3.1's rules. */
export const ADAPT_ENGINE = process.env.NEXT_PUBLIC_SIGNRELAY_ADAPT_ENGINE;
