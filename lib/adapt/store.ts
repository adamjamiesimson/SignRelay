import { createCustomVocabularyEntry, type LanguageId } from "../model-adapters";
import { IndexedDbBackend, MemoryBackend, SCHEMA_VERSION, type Backend } from "./backend";
import type { BackupSign } from "./backup";
import type { PackedClip } from "./clip";
import { legacyHandRows, legacySource, type LegacySource } from "./legacy";
import { AdaptError, labelKey, STORE_NAMES, type AdaptSettings, type Change, type LearningEvent, type Movement, type PersonalExample, type PersonalSign,
  type Profile, type QualityCode, type Records, type SignKind, type StoreName } from "./types";
import { fingerprint, LIMITS, validEvent, validExample, validProfile, validSettings, validSign } from "./validate";

export type NewSign = { language: LanguageId; label: string; text?: string; kind: SignKind; movement?: Movement };
export type NewExample = { clip: PackedClip; embedding?: PersonalExample["embedding"]; warnings?: QualityCode[] };
export type ImportReport = { signsAdded: number; signsMerged: number; examplesAdded: number; duplicatesSkipped: number; overLimit: number;
  /** New signs left out because of `signLimit`. */
  signsOverLimit: number };
export type StoreStatus = { persistent: boolean; damagedRecords: number; legacy: "synced" | "unavailable"; problem?: string };
export type StorageUsage = { signs: number; examples: number; bytes: number; quotaBytes: number | null; usedBytes: number | null; persisted: boolean | null };

type State = { [K in StoreName]: Map<string, Records[K]> };
const emptyState = () => Object.fromEntries(STORE_NAMES.map(name => [name, new Map()])) as State;
const newId = () => crypto.randomUUID();
export const DEFAULT_PROFILE_ID = "default";
const defaultProfile = (): Profile => ({ id: DEFAULT_PROFILE_ID, name: "My signs", createdAt: 0 });
const defaultSettings = (): AdaptSettings => ({ id: "settings", schema: SCHEMA_VERSION, enabled: true, correctionLearning: false, activeProfileId: DEFAULT_PROFILE_ID });

/**
 * All personal learning data. Reads come from memory; every write is one database
 * transaction that must commit before memory changes, so a full disk or a closed tab
 * can never leave half an action behind.
 */
export class AdaptStore {
  private state = emptyState();
  private queue: Promise<unknown> = Promise.resolve();
  private listeners = new Set<() => void>();
  private revision = 0;
  status: StoreStatus = { persistent: false, damagedRecords: 0, legacy: "unavailable" };

  private constructor(private backend: Backend, private legacy: LegacySource | null,
    /** Signs per language in one profile that can be taught or imported. Signs already stored are never removed because of it. */
    readonly signLimit: number | null) {}

  /** Falls back to memory for this visit when IndexedDB is blocked, and says so in `status`. */
  static async open(options: { backend?: Backend; legacy?: LegacySource | null; signLimit?: number } = {}) {
    const legacy = options.legacy === undefined ? legacySource : options.legacy, signLimit = options.signLimit ?? null;
    let store = new AdaptStore(options.backend ?? new IndexedDbBackend(), legacy, signLimit);
    try { await store.reload(); }
    catch (error) {
      // Newer data must not look like an empty vocabulary that is safe to replace.
      if (error instanceof AdaptError && error.code === "newer-version") throw error;
      store = new AdaptStore(new MemoryBackend(), legacy, signLimit);
      await store.reload();
      store.status.problem = error instanceof Error ? error.message : String(error);
    }
    await store.syncLegacy();
    store.backend.onExternalChange?.(() => { void store.enqueue(() => store.reload()).then(() => store.changed(), () => {}); });
    return store;
  }

  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  /** Changes on every update. Suits useSyncExternalStore. */
  getRevision = () => this.revision;

  get settings(): AdaptSettings { return this.state.settings.get("settings") ?? defaultSettings(); }
  get profiles() { return [...this.state.profiles.values()].sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id)); }
  get activeProfile() { return this.state.profiles.get(this.settings.activeProfileId) ?? this.profiles[0]; }

  signs(filter: { language?: LanguageId; profileId?: string } = {}) {
    const profileId = filter.profileId ?? this.activeProfile.id;
    return [...this.state.signs.values()].filter(sign => sign.profileId === profileId && (!filter.language || sign.language === filter.language))
      .sort((a, b) => a.text.localeCompare(b.text) || a.createdAt - b.createdAt);
  }
  sign(id: string) { return this.state.signs.get(id); }
  examples(signId: string) {
    return [...this.state.examples.values()].filter(example => example.signId === signId).sort((a, b) => a.createdAt - b.createdAt);
  }
  /** Learning actions in the active profile, newest first. */
  history() { return [...this.state.events.values()].filter(event => event.profileId === this.activeProfile.id).sort((a, b) => b.at - a.at); }

  updateSettings(changes: Partial<Pick<AdaptSettings, "enabled" | "correctionLearning">>) {
    return this.write(() => ({ settings: { put: [{ ...this.settings, ...changes }] } }));
  }

  // ---------- Profiles ----------
  createProfile(name: string) {
    const profile: Profile = { id: newId(), name: cleanText(name, LIMITS.profileName), createdAt: Date.now() };
    return this.write(() => {
      if (!profile.name) throw new AdaptError("invalid", "Give the profile a name.");
      if (this.state.profiles.size >= LIMITS.profiles) throw new AdaptError("limit", `This device can hold ${LIMITS.profiles} profiles.`);
      return { profiles: { put: [profile] }, settings: { put: [{ ...this.settings, activeProfileId: profile.id }] } };
    }).then(() => profile);
  }
  selectProfile(id: string) {
    return this.write(() => {
      if (!this.state.profiles.has(id)) throw new AdaptError("not-found", "That profile no longer exists.");
      return { settings: { put: [{ ...this.settings, activeProfileId: id }] } };
    });
  }
  renameProfile(id: string, name: string) {
    return this.write(() => {
      const profile = this.state.profiles.get(id), clean = cleanText(name, LIMITS.profileName);
      if (!profile || !clean) throw new AdaptError("invalid", "Give the profile a name.");
      return { profiles: { put: [{ ...profile, name: clean }] } };
    });
  }
  /** Deletes the profile and everything it learned. The last profile can be reset but not removed. */
  async deleteProfile(id: string) {
    await this.resetProfile(id);
    await this.write(() => {
      const next = this.profiles.find(profile => profile.id !== id);
      if (!next) throw new AdaptError("invalid", "At least one profile is needed. Its signs were deleted.");
      return { profiles: { delete: [id] }, ...(this.settings.activeProfileId === id ? { settings: { put: [{ ...this.settings, activeProfileId: next.id }] } } : {}) };
    });
  }

  // ---------- Signs and examples ----------
  /** One approved learning action: a new or existing sign plus its recordings, saved together. */
  learn(target: { signId: string } | NewSign, recordings: NewExample[], action: "teach" | "correction", predicted?: string | null) {
    let sign!: PersonalSign;
    let added: PersonalExample[] = [];
    return this.write(() => {
      if (!recordings.length) throw new AdaptError("invalid", "Record at least one example first.");
      if (action === "correction" && !this.settings.correctionLearning) throw new AdaptError("disabled", "Learning from corrections is turned off.");
      const existing = "signId" in target ? this.state.signs.get(target.signId) : this.findSign(target.language, target.label, target.kind);
      if ("signId" in target && !existing) throw new AdaptError("not-found", "That sign no longer exists.");
      sign = existing ?? this.buildSign(target as NewSign);
      const siblings = this.examples(sign.id);
      const known = new Set(siblings.map(example => example.fingerprint));
      const now = this.eventTime();
      added = recordings.map((recording, index) => ({
        id: newId(), signId: sign.id, createdAt: now + index, source: action, clip: recording.clip, legacyRows: null,
        embedding: recording.embedding ?? null, fingerprint: fingerprint(recording.clip), warnings: recording.warnings ?? [],
        ...(action === "correction" ? { predicted: predicted ?? null } : {}),
      }) satisfies PersonalExample).filter(example => !known.has(example.fingerprint) && known.add(example.fingerprint));
      if (!added.length) throw new AdaptError("duplicate", "SignRelay has already learned this exact recording.");
      if (siblings.length + added.length > LIMITS.examplesPerSign) throw new AdaptError("limit", `A sign can hold ${LIMITS.examplesPerSign} examples. Remove one first.`);
      const event: LearningEvent = { id: newId(), profileId: sign.profileId, at: now, action, exampleIds: added.map(example => example.id),
        createdSignIds: existing ? [] : [sign.id], summary: `${sign.text}: ${added.length} ${added.length === 1 ? "example" : "examples"}` };
      return { signs: { put: [{ ...sign, updatedAt: now }] }, examples: { put: added }, events: { put: [event], delete: this.expiredEvents(sign.profileId) } };
    }).then(() => ({ sign: this.state.signs.get(sign.id)!, examples: added }));
  }

  editSign(id: string, changes: Partial<Pick<PersonalSign, "text" | "kind" | "movement">> & { label?: string }) {
    return this.write(() => {
      const current = this.state.signs.get(id);
      if (!current) throw new AdaptError("not-found", "That sign no longer exists.");
      const draft = this.buildSign({ language: current.language, label: changes.label ?? current.label, text: changes.text ?? current.text,
        kind: changes.kind ?? current.kind, movement: changes.movement ?? current.movement }, current);
      const clash = this.findSign(draft.language, draft.label, draft.kind);
      if (clash && clash.id !== id) throw new AdaptError("duplicate", `You already have a sign called ${clash.text}.`);
      return { signs: { put: [{ ...draft, updatedAt: Date.now() }] } };
    });
  }

  async deleteSign(id: string) {
    const examples = this.examples(id);
    await this.removeLegacy(examples);
    await this.write(() => ({ signs: { delete: [id] }, examples: { delete: examples.map(example => example.id) } }));
  }

  async deleteExample(id: string) {
    const example = this.state.examples.get(id);
    if (!example) return;
    await this.removeLegacy([example]);
    await this.write(() => ({ examples: { delete: [id] } }));
  }

  /** Reverse the newest learning action in the active profile. Returns it, or null if there is none. */
  async undoLastLearning() {
    let undone: LearningEvent | null = null;
    await this.write(() => {
      undone = this.history()[0] ?? null;
      if (!undone) return {};
      const removed = new Set(undone.exampleIds);
      const empty = undone.createdSignIds.filter(id => this.examples(id).every(example => removed.has(example.id)));
      return { examples: { delete: undone.exampleIds }, signs: { delete: empty }, events: { delete: [undone.id] } };
    });
    return undone as LearningEvent | null;
  }

  /** Forget everything learned in one profile. Settings and other profiles stay. */
  async resetProfile(id = this.activeProfile.id) {
    const signs = this.signs({ profileId: id }), examples = signs.flatMap(sign => this.examples(sign.id));
    await this.removeLegacy(examples);
    await this.write(() => ({ signs: { delete: signs.map(sign => sign.id) }, examples: { delete: examples.map(example => example.id) },
      events: { delete: [...this.state.events.values()].filter(event => event.profileId === id).map(event => event.id) } }));
  }

  /** Every profile, sign, example, setting and the original panel's recordings. */
  async deleteEverything() {
    await this.enqueue(async () => {
      await this.legacy?.clear();
      await this.backend.destroy();
      this.adopt(emptyState());
    });
    this.changed();
  }

  /** Cache embeddings computed after saving. Not a learning action: nothing new is learned. */
  cacheEmbeddings(entries: { exampleId: string; embedding: NonNullable<PersonalExample["embedding"]> }[]) {
    return this.write(() => ({ examples: { put: entries.flatMap(({ exampleId, embedding }) => {
      const example = this.state.examples.get(exampleId);
      return example ? [{ ...example, embedding }] : [];
    }) } }));
  }

  // ---------- Backup ----------
  /** Add a validated backup to the active profile. Existing signs are merged and repeated recordings skipped. */
  async importSigns(signs: BackupSign[], mode: "merge" | "replace" = "merge"): Promise<ImportReport> {
    const report: ImportReport = { signsAdded: 0, signsMerged: 0, examplesAdded: 0, duplicatesSkipped: 0, overLimit: 0, signsOverLimit: 0 };
    const replaced = mode === "replace" ? this.signs() : [];
    const replacedExamples = replaced.flatMap(sign => this.examples(sign.id));
    await this.write(() => {
      const now = this.eventTime(), putSigns: PersonalSign[] = [], putExamples: PersonalExample[] = [], created: string[] = [];
      for (const incoming of signs) {
        const pending = putSigns.find(sign => sameIdentity(sign, incoming));
        const existing = pending ?? (mode === "merge" ? this.findSign(incoming.language, incoming.label, incoming.kind) : undefined);
        if (!existing && this.signLimit !== null && putSigns.filter(sign => sign.language === incoming.language).length
          + (mode === "merge" ? this.signs({ language: incoming.language }).length : 0) >= this.signLimit) { report.signsOverLimit++; continue; }
        const sign = existing ?? this.buildSign(incoming, undefined, putSigns.length, true);
        const siblings = [...(existing && mode === "merge" ? this.examples(existing.id) : []), ...putExamples.filter(example => example.signId === sign.id)];
        const known = new Set(siblings.map(example => example.fingerprint));
        let room = LIMITS.examplesPerSign - siblings.length;
        for (const example of incoming.examples) {
          const print = fingerprint(example.clip ?? example.legacyRows!);
          if (known.has(print)) { report.duplicatesSkipped++; continue; }
          if (room-- <= 0) { report.overLimit++; continue; }
          known.add(print);
          putExamples.push({ id: newId(), signId: sign.id, createdAt: example.createdAt, source: "import", clip: example.clip, legacyRows: example.legacyRows,
            embedding: null, fingerprint: print, warnings: example.warnings });
          report.examplesAdded++;
        }
        if (existing) report.signsMerged++;
        else { report.signsAdded++; created.push(sign.id); putSigns.push(sign); }
      }
      if (!putExamples.length && !putSigns.length && mode === "merge") return {};
      const event: LearningEvent = { id: newId(), profileId: this.activeProfile.id, at: now, action: "import", exampleIds: putExamples.map(example => example.id),
        createdSignIds: created, summary: `Imported ${putExamples.length} examples` };
      // Replacing and adding share one transaction, so a failed restore keeps the old signs.
      return { signs: { put: putSigns, delete: replaced.map(sign => sign.id) }, examples: { put: putExamples, delete: replacedExamples.map(example => example.id) },
        events: { put: [event], delete: mode === "replace" ? this.history().map(item => item.id) : this.expiredEvents(this.activeProfile.id) } };
    });
    await this.removeLegacy(replacedExamples);
    return report;
  }

  async usage(): Promise<StorageUsage> {
    let bytes = 0;
    for (const example of this.state.examples.values()) bytes += exampleBytes(example);
    const manager = typeof navigator === "undefined" ? undefined : navigator.storage;
    const [estimate, persisted] = await Promise.all([manager?.estimate?.().catch(() => null) ?? null, manager?.persisted?.().catch(() => null) ?? null]);
    return { signs: this.state.signs.size, examples: this.state.examples.size, bytes,
      quotaBytes: estimate?.quota ?? null, usedBytes: estimate?.usage ?? null, persisted };
  }

  /** Copy new recordings from the original panel; drop copies of words deleted there. */
  async syncLegacy() {
    if (!this.legacy) return;
    let templates;
    try { templates = await this.legacy.load(); } catch { this.status.legacy = "unavailable"; return; }
    this.status.legacy = "synced";
    const key = (language: string, gloss: string) => `${language}|${labelKey(gloss)}`;
    const remaining = new Set(templates.map(template => key(template.language ?? "asl", template.gloss)));
    await this.write(() => {
      const home = this.state.profiles.get(DEFAULT_PROFILE_ID) ?? this.profiles[0];
      const copied = new Set<string>(), gone: string[] = [], counts = new Map<string, number>();
      for (const example of this.state.examples.values()) {
        counts.set(example.signId, (counts.get(example.signId) ?? 0) + 1);
        if (!example.legacyId) continue;
        copied.add(example.legacyId);
        const sign = this.state.signs.get(example.signId);
        // The label may have been edited here, so compare with the word inside the original id.
        if (sign && !remaining.has(key(sign.language, example.legacyId.replace(/-\d+-[^-]*$/, "")))) {
          gone.push(example.id);
          counts.set(example.signId, counts.get(example.signId)! - 1);
        }
      }
      const signs: PersonalSign[] = [], examples: PersonalExample[] = [];
      for (const template of templates) {
        if (copied.has(template.id)) continue;
        const language = template.language ?? "asl";
        let sign = this.findSign(language, template.gloss, "established", home.id) ?? signs.find(item => item.language === language && labelKey(item.label) === labelKey(template.gloss));
        if (!sign) {
          sign = { id: newId(), profileId: home.id, language, label: template.gloss, text: template.text || template.gloss, kind: "established",
            movement: "auto", createdAt: template.createdAt, updatedAt: template.createdAt };
          if (!validSign(sign)) continue;
          signs.push(sign);
        }
        const count = counts.get(sign.id) ?? 0;
        if (count >= LIMITS.examplesPerSign) continue;
        counts.set(sign.id, count + 1);
        const legacyRows = legacyHandRows(template);
        examples.push({ id: newId(), signId: sign.id, createdAt: template.createdAt, source: "legacy", clip: null, legacyRows, legacyId: template.id,
          embedding: null, fingerprint: fingerprint(legacyRows), warnings: [] });
      }
      const goneSet = new Set(gone);
      const empty = [...new Set(gone.map(id => this.state.examples.get(id)!.signId))].filter(signId => this.examples(signId).every(example => goneSet.has(example.id))
        && !examples.some(example => example.signId === signId));
      return { signs: { put: signs, delete: empty }, examples: { put: examples, delete: gone } };
    }).catch(error => { this.status.problem ??= error instanceof Error ? error.message : String(error); });
  }

  /** True when no new sign can be taught in this language. Existing ones can still get examples. */
  atSignLimit(language: LanguageId) { return this.signLimit !== null && this.signs({ language }).length >= this.signLimit; }

  // ---------- Internals ----------
  private findSign(language: LanguageId, label: string, kind: SignKind, profileId = this.activeProfile.id) {
    return [...this.state.signs.values()].find(sign => sign.profileId === profileId && sameIdentity(sign, { language, label, kind }));
  }

  private buildSign(input: NewSign, current?: PersonalSign, pending = 0, limitChecked = false): PersonalSign {
    const entry = createCustomVocabularyEntry(input.label);
    if (!entry) throw new AdaptError("invalid", "Use letters or numbers for the sign's name, up to 48 characters.");
    if (!current && this.signs().length + pending >= LIMITS.signs) throw new AdaptError("limit", `A profile can hold ${LIMITS.signs} signs.`);
    if (!current && !limitChecked && this.atSignLimit(input.language)) throw new AdaptError("limit", `This trial holds ${this.signLimit} signs per language. Delete one to teach another.`);
    const now = Date.now();
    const sign: PersonalSign = { id: current?.id ?? newId(), profileId: current?.profileId ?? this.activeProfile.id, language: input.language, label: entry.gloss,
      text: cleanText(input.text ?? "", LIMITS.text) || entry.text, kind: input.kind, movement: input.movement ?? "auto", createdAt: current?.createdAt ?? now, updatedAt: now };
    if (!validSign(sign)) throw new AdaptError("invalid", "That sign could not be saved.");
    return sign;
  }

  /** Strictly increasing, so "last" stays unambiguous within a millisecond or after a clock change. */
  private eventTime() { return Math.max(Date.now(), ...[...this.state.events.values()].map(event => event.at + 1)); }

  private expiredEvents(profileId: string) {
    return [...this.state.events.values()].filter(event => event.profileId === profileId).sort((a, b) => b.at - a.at).slice(LIMITS.events - 1).map(event => event.id);
  }

  private async removeLegacy(examples: PersonalExample[]) {
    const ids = examples.flatMap(example => example.legacyId ?? []);
    if (ids.length) await this.legacy?.remove(ids);
  }

  private enqueue<T>(task: () => Promise<T>) {
    const next = this.queue.then(task);
    this.queue = next.catch(() => {});
    return next;
  }

  private write(build: () => Change) {
    return this.enqueue(async () => {
      const change = build();
      if (!STORE_NAMES.some(name => change[name]?.put?.length || change[name]?.delete?.length)) return;
      // The default profile and settings exist in memory only until the first real write.
      const first: Change = {};
      if (!this.stored) { first.profiles = { put: this.profiles }; first.settings = { put: [this.settings] }; }
      const full: Change = { ...change };
      if (first.profiles) full.profiles = { delete: change.profiles?.delete, put: [...first.profiles.put!, ...(change.profiles?.put ?? [])] };
      if (first.settings) full.settings = { put: [...first.settings.put!, ...(change.settings?.put ?? [])] };
      await this.backend.apply(full);
      this.stored = true;
      for (const name of STORE_NAMES) {
        const map = this.state[name] as Map<string, { id: string }>;
        for (const id of full[name]?.delete ?? []) map.delete(id);
        for (const record of full[name]?.put ?? []) map.set(record.id, record);
      }
    }).then(() => this.changed());
  }
  private stored = false;

  private changed() { this.revision++; for (const listener of this.listeners) listener(); }

  /** Damaged records are skipped and counted, never deleted: one bad row must not cost the rest. */
  private async reload() {
    const snapshot = await this.backend.load();
    const state = emptyState();
    let damaged = 0;
    const read = <K extends StoreName>(name: K, valid: (value: unknown) => value is Records[K]) => {
      for (const value of snapshot[name]) if (valid(value)) (state[name] as Map<string, Records[K]>).set(value.id, value); else damaged++;
    };
    read("profiles", validProfile); read("signs", validSign); read("examples", validExample); read("events", validEvent); read("settings", validSettings);
    // Keep signs reachable if only their profile record was lost.
    for (const { profileId, createdAt } of state.signs.values()) {
      if (!state.profiles.has(profileId)) state.profiles.set(profileId, { id: profileId, name: "Recovered signs", createdAt });
    }
    for (const [id, example] of state.examples) if (!state.signs.has(example.signId)) { state.examples.delete(id); damaged++; }
    this.stored = state.profiles.size > 0 && state.settings.size > 0;
    this.adopt(state);
    this.status = { ...this.status, persistent: this.backend.persistent, damagedRecords: damaged };
  }

  private adopt(state: State) {
    if (!state.profiles.size) state.profiles.set(DEFAULT_PROFILE_ID, defaultProfile());
    if (!state.settings.size) { state.settings.set("settings", { ...defaultSettings(), activeProfileId: [...state.profiles.keys()][0] }); this.stored = false; }
    this.state = state;
  }
}

const sameIdentity = (a: { language: LanguageId; label: string; kind: SignKind }, b: { language: LanguageId; label: string; kind: SignKind }) =>
  a.language === b.language && labelKey(a.label) === labelKey(b.label) && (a.kind === "gesture") === (b.kind === "gesture");

// Strip control and bidi-override characters: labels may arrive in imported files.
const cleanText = (value: string, max: number) => value.normalize("NFC").replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, " ").replace(/\s+/g, " ").trim().slice(0, max);

export function exampleBytes(example: PersonalExample) {
  return (example.clip?.data.byteLength ?? 0) + (example.legacyRows?.byteLength ?? 0) + (example.embedding?.values.byteLength ?? 0) + 300;
}
