import { deleteAdaptDatabase, IndexedDbBackend } from "../backend";
import { AdaptStore } from "../store";
import { deleteRecord, hasRecord } from "./record";

/**
 * Voluntary signer trial. Separate from everything else: its own flag, page, database and
 * storage key. It is not approved and must not be used with participants (docs/adapt/trial/README.md).
 */
export const TRIAL_ENABLED = process.env.NEXT_PUBLIC_SIGNRELAY_ADAPT_TRIAL === "1";
export const TRIAL_DATABASE = "signrelay-adapt-trial";
/** Signs taught in the trial never mix with the user's own, and their earlier signs are not copied in. */
export const openTrialStore = () => AdaptStore.open({ backend: new IndexedDbBackend(TRIAL_DATABASE), legacy: null });

/** Deletes the signs, their recordings, every measurement, the answers and the consent. @returns whether anything is left. */
export async function deleteTrial(storage: Storage, store?: AdaptStore) {
  deleteRecord(storage);
  // Closed first: an open store would answer the deletion by creating an empty database again.
  await store?.close();
  await deleteAdaptDatabase(TRIAL_DATABASE);
  const databases = await indexedDB.databases?.() ?? [];
  return { complete: !hasRecord(storage) && !databases.some(item => item.name === TRIAL_DATABASE) };
}
export * from "./consent";
export * from "./export";
export * from "./plan";
export * from "./record";
