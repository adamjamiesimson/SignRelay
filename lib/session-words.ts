import { parseSession, type TranscriptSession } from "./browser-storage";

/** Words that have not been saved. They live in this tab's session storage, so a reload brings them back and closing the tab
 * lets go of them. Only someone who asks for it keeps them longer, in local storage under a separate name. */
export const WORDS_KEY = "signrelay.transcript.v1";
export const KEPT_KEY = "signrelay.kept-words.v1";
export const TAB_KEY = "signrelay.tab.v1";
export const PRIVATE_KEY = "signrelay.private-session.v1";
/** A random mark on every stored copy. Clearing local data removes it, so a copy the browser restores later, with a tab
 * that had been closed, no longer fits and is not shown. */
export const MARK_KEY = "signrelay.words-mark.v1";
const MAX_KEPT = 8, KEPT_MS = 30 * 24 * 60 * 60 * 1000;

type Draft = { savedAt: number; mark: string | null; session: TranscriptSession };
type Kept = Record<string, Draft>;

const read = (storage: () => Storage, key: string): unknown => { try { return JSON.parse(storage().getItem(key) ?? "null"); } catch { return null; } };
const remove = (storage: () => Storage, key: string) => { try { storage().removeItem(key); return true; } catch { return false; } };
const write = (storage: () => Storage, key: string, value: unknown) => { try { storage().setItem(key, JSON.stringify(value)); return true; } catch { return false; } };
const tab = () => sessionStorage, device = () => localStorage;

/** An edit that was open when the page closed may have left a word empty. Signing order counts from the start of each
 * visit, so an old one would put new words before these. */
function usable(value: unknown): TranscriptSession | null {
  const session = parseSession(value);
  if (!session) return null;
  const entries = session.entries.filter(entry => entry.text.trim()).map(entry => ({ ...entry, order: undefined }));
  return entries.length ? { ...session, entries } : null;
}
function draft(value: unknown): Draft | null {
  if (!value || typeof value !== "object") return null;
  const { savedAt, mark, session } = value as Draft, words = usable(session);
  return words && Number.isFinite(savedAt) && mark === currentMark() ? { savedAt, mark, session: words } : null;
}
function currentMark(create = false) {
  const stored = read(device, MARK_KEY);
  if (typeof stored === "string") return stored;
  const mark = newName();
  return create && write(device, MARK_KEY, mark) ? mark : null;
}
function kept(): Kept {
  const value = read(device, KEPT_KEY);
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).flatMap(([id, item]) => {
    const valid = draft(item);
    return valid && Date.now() - valid.savedAt < KEPT_MS ? [[id, valid] as const] : [];
  }).sort(([, a], [, b]) => b.savedAt - a.savedAt).slice(0, MAX_KEPT));
}
const saveKept = (all: Kept) => Object.keys(all).length ? write(device, KEPT_KEY, all) : remove(device, KEPT_KEY);

let id: string | null = null;
const lockName = (tabId: string) => `signrelay-tab-${tabId}`;
/** Names this tab, and holds a lock with that name while it is open. A duplicated tab starts with a copy of the other
 * one's session storage, so it finds the name taken and gets its own. */
export async function claimTab() {
  if (id) return id;
  const claim = (name: string) => new Promise<boolean>(resolve => {
    if (typeof navigator === "undefined" || !navigator.locks) { resolve(true); return; }
    navigator.locks.request(lockName(name), { ifAvailable: true }, lock => { resolve(lock !== null); return lock ? new Promise<void>(() => {}) : undefined; }).catch(() => resolve(true));
  });
  const stored = read(tab, TAB_KEY);
  let name = typeof stored === "string" && stored.length < 60 ? stored : newName();
  if (!await claim(name)) { name = newName(); await claim(name); }
  id ??= name;
  return id;
}
const newName = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
async function openTabs() {
  try { return new Set((await navigator.locks.query()).held?.map(lock => lock.name)); } catch { return new Set<string | undefined>(); }
}

/** Called after every change. `keep`: the person asked for words to outlast the tab. False when nothing could be stored. */
export function saveWords(session: TranscriptSession, keep: boolean) {
  if (!session.entries.length) { forgetWords(); return true; }
  const value: Draft = { savedAt: Date.now(), mark: currentMark(true), session };
  const stored = write(tab, WORDS_KEY, value);
  if (!keep || !id) return stored;
  write(tab, TAB_KEY, id);
  return saveKept({ ...kept(), [id]: value }) && stored;
}

/** Remove this tab's unsaved words from storage. */
export function forgetWords() {
  let done = remove(tab, WORDS_KEY);
  if (id) { const { [id]: mine, ...others } = kept(); if (mine) done = saveKept(others) && done; }
  return done;
}

/** This tab's words after a reload. */
export function wordsInThisTab(): TranscriptSession | null {
  const here = draft(read(tab, WORDS_KEY));
  if (!here) remove(tab, WORDS_KEY);
  return here?.session ?? null;
}

/** Only for someone who asked to keep words: the latest from a tab that is no longer open. */
export async function recoverWords(): Promise<TranscriptSession | null> {
  const mine = await claimTab();
  if (read(tab, WORDS_KEY)) return null;
  const all = kept(), open = await openTabs();
  const found = Object.keys(all).find(name => name === mine || !open.has(lockName(name)));
  if (!found) return null;
  const { [found]: words, ...others } = all;
  // One copy, now this tab's.
  if (write(tab, WORDS_KEY, words)) { write(tab, TAB_KEY, mine); saveKept({ ...others, [mine]: words }); }
  return words.session;
}
export const forgetKeptWords = () => remove(device, KEPT_KEY);

/** Before sprint 09, unsaved words stayed on the device without asking. They are neither shown nor deleted until someone decides. */
export const oldWords = () => usable(read(device, WORDS_KEY));
export const forgetOldWords = () => remove(device, WORDS_KEY);

export const isPrivateSession = () => read(tab, PRIVATE_KEY) === true;
/** False when the browser could not remember it: then a reload would end the private session without a word. */
export const setPrivateSession = (on: boolean) => on ? write(tab, PRIVATE_KEY, true) : remove(tab, PRIVATE_KEY);

/** Everything above. Without the mark, copies in closed or sleeping tabs are worthless too. */
export const clearAllWords = () => [forgetWords(), remove(tab, TAB_KEY), remove(tab, PRIVATE_KEY), forgetKeptWords(), forgetOldWords(), remove(device, MARK_KEY)].every(Boolean);
/** Tells other open tabs to let go of their words too. */
export function openChannel(onCleared: () => void) {
  if (typeof BroadcastChannel !== "function") return { announce: () => {}, close: () => {} };
  const channel = new BroadcastChannel("signrelay");
  channel.onmessage = event => { if (event.data === "cleared") onCleared(); };
  return { announce: () => channel.postMessage("cleared"), close: () => channel.close() };
}
