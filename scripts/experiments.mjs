/**
 * Which experimental features a build contains. Decided once, when the site is built, and read by next.config.ts,
 * prepare-export.mjs and exclude-private-routes.mjs.
 *
 *   NEXT_PUBLIC_SIGNRELAY_EXPERIMENTS=1  Settings gets an Experimental section. Everything in it is off until chosen.
 *   NEXT_PUBLIC_SIGNRELAY_ADAPT=1|0      Ship or leave out personal learning on its own. Follows the line above by default.
 *
 * Vercel preview deployments get the experiments without configuration. A production build has to ask for them.
 *
 * @param {Record<string, string | undefined>} env
 */
export function experimentFlags(env = process.env) {
  const experiments = env.NEXT_PUBLIC_SIGNRELAY_EXPERIMENTS ? env.NEXT_PUBLIC_SIGNRELAY_EXPERIMENTS === "1" : env.VERCEL_ENV === "preview";
  const adapt = env.NEXT_PUBLIC_SIGNRELAY_ADAPT ? env.NEXT_PUBLIC_SIGNRELAY_ADAPT === "1" : experiments;
  return { experiments, adapt };
}
