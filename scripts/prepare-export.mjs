import { readdir, readFile, rm } from "node:fs/promises";
import { ADAPT_ENGINES } from "./adapt-engines.mjs";

const publicKeys = new Set(["NEXT_PUBLIC_GA_MEASUREMENT_ID", "NEXT_PUBLIC_SIGNRELAY_PROFILE", "NEXT_PUBLIC_SIGNRELAY_ADAPT", "NEXT_PUBLIC_SIGNRELAY_ADAPT_TRIAL", "NEXT_PUBLIC_SIGNRELAY_ADAPT_ENGINE"]);
const PROFILES = new Set(["full", "asl-demo", "rehearsal"]);
function validate(key, value) {
  if (!key.startsWith("NEXT_PUBLIC_")) return;
  if (!publicKeys.has(key)) throw new Error(`Unsupported public environment variable: ${key}. Never expose credentials through NEXT_PUBLIC_.`);
  if (key === "NEXT_PUBLIC_SIGNRELAY_PROFILE") {
    if (value && !PROFILES.has(value)) throw new Error(`Unknown build profile ${value}; use full, asl-demo or rehearsal.`);
    return;
  }
  if (key === "NEXT_PUBLIC_SIGNRELAY_ADAPT") {
    if (value && value !== "0" && value !== "1") throw new Error("NEXT_PUBLIC_SIGNRELAY_ADAPT must be 1 (on) or 0 (off).");
    return;
  }
  if (key === "NEXT_PUBLIC_SIGNRELAY_ADAPT_ENGINE") {
    if (value && !ADAPT_ENGINES.includes(value)) throw new Error(`Unknown NEXT_PUBLIC_SIGNRELAY_ADAPT_ENGINE; use one of ${ADAPT_ENGINES.join(", ")}.`);
    return;
  }
  if (key === "NEXT_PUBLIC_SIGNRELAY_ADAPT_TRIAL") {
    if (value && value !== "0" && value !== "1") throw new Error("NEXT_PUBLIC_SIGNRELAY_ADAPT_TRIAL must be 1 (on) or 0 (off).");
    // Not approved for use with participants (docs/adapt/trial/README.md), so it can only be built for local rehearsal.
    if (value === "1" && process.env.SIGNRELAY_INCLUDE_PRIVATE_CAPTURE !== "1") throw new Error("The signer trial is a draft and cannot be part of a public export. For a local rehearsal, also set SIGNRELAY_INCLUDE_PRIVATE_CAPTURE=1.");
    return;
  }
  if (value && !/^G-[A-Z0-9]{6,20}$/.test(value)) throw new Error("Invalid Google Analytics measurement ID (value omitted).");
}
for (const [key, value] of Object.entries(process.env)) validate(key, value);
for (const name of (await readdir(".")).filter(name => /^\.env(?:\.|$)/.test(name))) {
  for (const line of (await readFile(name, "utf8")).split("\n")) {
    const match = line.match(/^\s*(?:export\s+)?([A-Z][A-Z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (match) validate(match[1], match[2].replace(/^['"]|['"]$/g, ""));
  }
}
// A fresh export prevents removed assets or obsolete chunks from being deployed.
await rm("out", { recursive: true, force: true });
