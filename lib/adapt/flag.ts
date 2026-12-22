/**
 * Experimental feature flag, fixed at build time: NEXT_PUBLIC_SIGNRELAY_ADAPT=1.
 * Off by default, so production builds neither show nor open anything from this module.
 */
export const ADAPT_ENABLED = process.env.NEXT_PUBLIC_SIGNRELAY_ADAPT === "1";
