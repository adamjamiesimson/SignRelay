import { Trial } from "@/components/adapt/trial/trial";
import { TRIAL_ENABLED } from "@/lib/adapt/trial";

/** Voluntary signer trial, in preparation. Not approved, and never part of a public export (docs/adapt/trial/README.md). */
export default function AdaptTrialPage() {
  return TRIAL_ENABLED ? <Trial /> : <main style={{ padding: 40 }}><h1>Not available</h1><p>The personal signs trial is not open.</p></main>;
}
