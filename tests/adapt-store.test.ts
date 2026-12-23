import { describe, expect, it } from "vitest";
import { MemoryBackend, type Backend } from "../lib/adapt/backend";
import { createBackup, isEncryptedBackup, parseBackup } from "../lib/adapt/backup";
import { packClip } from "../lib/adapt/clip";
import type { LegacySource } from "../lib/adapt/legacy";
import { AdaptStore } from "../lib/adapt/store";
import { AdaptError, type Change } from "../lib/adapt/types";
import { LIMITS } from "../lib/adapt/validate";
import { prepareCalibrationSequence } from "../lib/personalized-recognition";
import type { CalibrationTemplate } from "../lib/vision-types";
import { makeSign } from "./fixtures/asl-motion";
import { syntheticClip } from "./fixtures/adapt-clips";

// Synthetic landmarks: these are engineering tests of storage rules, not recognition evidence.
const take = (seed: number) => ({ clip: packClip(syntheticClip("circle", seed)) });
const open = (backend: Backend = new MemoryBackend(), legacy: LegacySource | null = null) => AdaptStore.open({ backend, legacy });
const water = { language: "asl", label: "water", kind: "established" } as const;

const legacyTemplate = (gloss: string, n: number, language?: "bsl"): CalibrationTemplate => ({ id: `${gloss}-${1000 + n}-abc${n}`, gloss, text: gloss.toLowerCase(),
  createdAt: 1000 + n, ...(language ? { language } : {}), frames: prepareCalibrationSequence(makeSign("HELLO", { duration: 1500 + n * 100 })) });
function fakeLegacy(templates: CalibrationTemplate[]): LegacySource & { templates: CalibrationTemplate[] } {
  return { templates, async load() { return structuredClone(this.templates); },
    async remove(ids) { this.templates = this.templates.filter(item => !ids.includes(item.id)); }, async clear() { this.templates = []; } };
}

describe("the trial limit on signs", () => {
  const limited = (backend: Backend = new MemoryBackend(), legacy: LegacySource | null = null) => AdaptStore.open({ backend, legacy, signLimit: 2 });
  it("stops new signs in one language, not more examples or other languages", async () => {
    const store = await limited();
    const { sign } = await store.learn(water, [take(1)], "teach");
    await store.learn({ ...water, label: "milk" }, [take(2)], "teach");
    expect(store.atSignLimit("asl")).toBe(true);
    await expect(store.learn({ ...water, label: "bread" }, [take(3)], "teach")).rejects.toMatchObject({ code: "limit", message: expect.stringContaining("2 signs per language") });
    await store.learn({ signId: sign.id }, [take(4)], "teach");
    await store.learn({ ...water, language: "bsl" }, [take(5)], "teach");
    expect(store.signs()).toHaveLength(3);
  });
  it("applies to a restored backup, and says how many signs were left out", async () => {
    const full = await open();
    for (const [index, label] of ["water", "milk", "bread", "tea"].entries()) await full.learn({ ...water, label }, [take(index)], "teach");
    const { signs } = await parseBackup(await createBackup(full));
    const store = await limited();
    expect(await store.importSigns(signs)).toMatchObject({ signsAdded: 2, signsOverLimit: 2 });
    expect(await store.importSigns(signs)).toMatchObject({ signsAdded: 0, signsMerged: 2, signsOverLimit: 2 });
    expect(await store.importSigns(signs, "replace")).toMatchObject({ signsAdded: 2, signsOverLimit: 2 });
    expect(store.signs()).toHaveLength(2);
  });
  it("never removes signs taught before the trial", async () => {
    const store = await limited(undefined, fakeLegacy(["WATER", "MILK", "BREAD"].map((gloss, n) => legacyTemplate(gloss, n))));
    expect(store.signs()).toHaveLength(3);
    expect(store.atSignLimit("asl")).toBe(true);
  });
});

describe("learning and forgetting", () => {
  it("saves approved examples and survives a reload", async () => {
    const backend = new MemoryBackend(), store = await open(backend);
    await store.learn(water, [take(1), take(2)], "teach");
    const again = await open(backend);
    expect(again.signs()).toMatchObject([{ label: "WATER", text: "water", kind: "established", language: "asl" }]);
    expect(again.examples(again.signs()[0].id)).toHaveLength(2);
  });
  it("adds to an existing sign and never learns the same recording twice", async () => {
    const store = await open();
    const { sign } = await store.learn(water, [take(1)], "teach");
    await store.learn({ ...water, label: "Water" }, [take(1), take(2)], "teach");
    expect(store.signs()).toHaveLength(1);
    expect(store.examples(sign.id)).toHaveLength(2);
    await expect(store.learn(water, [take(2)], "teach")).rejects.toMatchObject({ code: "duplicate" });
  });
  it("keeps gestures separate from sign-language vocabulary with the same label", async () => {
    const store = await open();
    await store.learn(water, [take(1)], "teach");
    await store.learn({ ...water, kind: "gesture" }, [take(2)], "teach");
    expect(store.signs().map(sign => sign.kind).sort()).toEqual(["established", "gesture"]);
  });
  it("refuses corrections until the user turns them on, and records what was corrected", async () => {
    const store = await open();
    expect(store.settings.correctionLearning).toBe(false);
    await expect(store.learn(water, [take(1)], "correction", "DRINK")).rejects.toMatchObject({ code: "disabled" });
    expect(store.signs()).toHaveLength(0);
    await store.updateSettings({ correctionLearning: true });
    const { examples } = await store.learn(water, [take(1)], "correction", "DRINK");
    expect(examples[0]).toMatchObject({ source: "correction", predicted: "DRINK" });
  });
  it("undoes learning actions one at a time, newest first", async () => {
    const store = await open();
    const { sign } = await store.learn(water, [take(1), take(2)], "teach");
    await store.learn({ signId: sign.id }, [take(3)], "teach");
    await store.undoLastLearning();
    expect(store.examples(sign.id)).toHaveLength(2);
    await store.undoLastLearning();
    expect(store.signs()).toHaveLength(0);
    expect(await store.undoLastLearning()).toBeNull();
  });
  it("edits a sign without losing examples and refuses a clashing name", async () => {
    const store = await open();
    const { sign } = await store.learn(water, [take(1)], "teach");
    await store.learn({ ...water, label: "milk" }, [take(2)], "teach");
    await store.editSign(sign.id, { label: "Adam", text: "Adam", kind: "name" });
    expect(store.sign(sign.id)).toMatchObject({ label: "ADAM", kind: "name" });
    expect(store.examples(sign.id)).toHaveLength(1);
    await expect(store.editSign(sign.id, { label: "Milk", kind: "established" })).rejects.toMatchObject({ code: "duplicate" });
  });
  it("limits examples per sign", async () => {
    const store = await open();
    await store.learn(water, Array.from({ length: LIMITS.examplesPerSign }, (_, i) => take(i + 1)), "teach");
    await expect(store.learn(water, [take(99)], "teach")).rejects.toMatchObject({ code: "limit" });
  });
});

describe("separation", () => {
  it("never lists another language's or profile's signs", async () => {
    const store = await open();
    await store.learn(water, [take(1)], "teach");
    await store.learn({ ...water, language: "bsl" }, [take(1)], "teach");
    expect(store.signs({ language: "asl" })).toHaveLength(1);
    expect(store.signs({ language: "bsl" })).toHaveLength(1);
    const first = store.activeProfile.id;
    const second = await store.createProfile("Sam");
    expect(store.activeProfile.id).toBe(second.id);
    expect(store.signs()).toHaveLength(0);
    await store.learn(water, [take(4)], "teach");
    await store.resetProfile();
    expect(store.signs()).toHaveLength(0);
    await store.selectProfile(first);
    expect(store.signs()).toHaveLength(2);
    await store.deleteProfile(second.id);
    expect(store.profiles).toHaveLength(1);
    await expect(store.deleteProfile(first)).rejects.toMatchObject({ code: "invalid" });
  });
});

describe("failures", () => {
  it("changes nothing when the disk is full", async () => {
    class Full extends MemoryBackend { full = false; async apply(change: Change) { if (this.full) throw new AdaptError("quota", "full"); return super.apply(change); } }
    const backend = new Full(), store = await open(backend);
    await store.learn(water, [take(1)], "teach");
    backend.full = true;
    await expect(store.learn({ ...water, label: "milk" }, [take(2)], "teach")).rejects.toMatchObject({ code: "quota" });
    expect(store.signs()).toHaveLength(1);
    backend.full = false;
    await store.learn({ ...water, label: "milk" }, [take(2)], "teach");
    expect(store.signs()).toHaveLength(2);
  });
  it("skips damaged records, keeps the rest and reports the count", async () => {
    const backend = new MemoryBackend(), store = await open(backend);
    const { sign, examples } = await store.learn(water, [take(1), take(2)], "teach");
    const damaged = { ...examples[0], clip: { frames: 999, durationMs: 1, data: new Int16Array(3) } };
    await backend.apply({ examples: { put: [damaged] }, signs: { put: [{ ...sign, id: "bad", language: "klingon" as never }] } });
    const again = await open(backend);
    expect(again.examples(sign.id)).toHaveLength(1);
    expect(again.status.damagedRecords).toBe(2);
  });
  it("falls back to memory when storage is blocked, and says so", async () => {
    class Blocked extends MemoryBackend { async load(): Promise<never> { throw new AdaptError("unavailable", "blocked"); } }
    const store = await open(new Blocked());
    expect(store.status).toMatchObject({ persistent: false, problem: "blocked" });
    await store.learn(water, [take(1)], "teach");
    expect(store.signs()).toHaveLength(1);
  });
  it("never hides data written by a newer version behind an empty vocabulary", async () => {
    class Newer extends MemoryBackend { async load(): Promise<never> { throw new AdaptError("newer-version", "newer"); } }
    await expect(open(new Newer())).rejects.toMatchObject({ code: "newer-version" });
  });
});

describe("signs from the original panel", () => {
  it("copies them once, by language, without changing the original", async () => {
    const legacy = fakeLegacy([legacyTemplate("WATER", 1), legacyTemplate("WATER", 2), legacyTemplate("TEA", 3, "bsl")]);
    const backend = new MemoryBackend(), store = await open(backend, legacy);
    expect(store.signs({ language: "asl" })).toMatchObject([{ label: "WATER" }]);
    expect(store.examples(store.signs({ language: "asl" })[0].id).map(example => example.source)).toEqual(["legacy", "legacy"]);
    expect(store.signs({ language: "bsl" })).toMatchObject([{ label: "TEA" }]);
    expect(legacy.templates).toHaveLength(3);
    const again = await open(backend, legacy);
    expect([...again.signs()].flatMap(sign => again.examples(sign.id))).toHaveLength(3);
  });
  it("carries deletions in both directions", async () => {
    const legacy = fakeLegacy([legacyTemplate("WATER", 1), legacyTemplate("TEA", 2)]);
    const backend = new MemoryBackend(), store = await open(backend, legacy);
    await store.deleteSign(store.signs().find(sign => sign.label === "WATER")!.id);
    expect(legacy.templates.map(item => item.gloss)).toEqual(["TEA"]);
    expect((await open(backend, legacy)).signs()).toHaveLength(1);
    legacy.templates = [];
    expect((await open(backend, legacy)).signs()).toHaveLength(0);
  });
  it("keeps copies when the original panel only rotated out its oldest take", async () => {
    const legacy = fakeLegacy([legacyTemplate("WATER", 1), legacyTemplate("WATER", 2)]);
    const backend = new MemoryBackend(); await open(backend, legacy);
    legacy.templates = [legacyTemplate("WATER", 2), legacyTemplate("WATER", 3)];
    const store = await open(backend, legacy);
    expect(store.examples(store.signs()[0].id)).toHaveLength(3);
  });
  it("deletes everything, everywhere, without it coming back", async () => {
    const legacy = fakeLegacy([legacyTemplate("WATER", 1)]);
    const backend = new MemoryBackend(), store = await open(backend, legacy);
    await store.updateSettings({ correctionLearning: true });
    await store.deleteEverything();
    expect(store.signs()).toHaveLength(0);
    expect(store.settings.correctionLearning).toBe(false);
    expect(Object.values(await backend.load()).flat()).toHaveLength(0);
    expect((await open(backend, legacy)).signs()).toHaveLength(0);
  });
});

describe("backup", () => {
  async function filled() {
    const store = await open(new MemoryBackend(), fakeLegacy([legacyTemplate("TEA", 1)]));
    await store.learn(water, [take(1), take(2)], "teach");
    await store.learn({ language: "bsl", label: "Adam", kind: "name", text: "Adam Smith" }, [take(3)], "teach");
    return store;
  }
  it("restores signs exactly, including migrated ones", async () => {
    const source = await filled(), target = await open();
    const parsed = await parseBackup(await createBackup(source));
    expect(await target.importSigns(parsed.signs)).toMatchObject({ signsAdded: 3, examplesAdded: 4, duplicatesSkipped: 0 });
    expect(target.signs().map(({ label, text, kind, language }) => ({ label, text, kind, language })))
      .toEqual(source.signs().map(({ label, text, kind, language }) => ({ label, text, kind, language })));
    const clips = (store: AdaptStore) => store.signs().flatMap(sign => store.examples(sign.id)).map(example => example.fingerprint).sort();
    expect(clips(target)).toEqual(clips(source));
  });
  it("skips duplicates when the same file is imported twice, and can be undone", async () => {
    const store = await filled(), parsed = await parseBackup(await createBackup(store));
    expect(await store.importSigns(parsed.signs)).toMatchObject({ signsAdded: 0, examplesAdded: 0, duplicatesSkipped: 4 });
    const target = await open();
    await target.importSigns(parsed.signs);
    await target.undoLastLearning();
    expect(target.signs()).toHaveLength(0);
  });
  it("replaces the profile in one step when restoring", async () => {
    const parsed = await parseBackup(await createBackup(await filled()));
    const target = await open();
    await target.learn({ ...water, label: "old" }, [take(9)], "teach");
    await target.importSigns(parsed.signs, "replace");
    expect(target.signs().map(sign => sign.label).sort()).toEqual(["ADAM", "TEA", "WATER"]);
  });
  it("encrypts with a passphrase and rejects the wrong one", async () => {
    const text = await createBackup(await filled(), "correct horse");
    expect(isEncryptedBackup(text)).toBe(true);
    expect(text).not.toContain("WATER");
    await expect(parseBackup(text)).rejects.toMatchObject({ code: "passphrase" });
    await expect(parseBackup(text, "wrong")).rejects.toMatchObject({ code: "passphrase" });
    expect((await parseBackup(text, "correct horse")).signs).toHaveLength(3);
  });
  it("rejects foreign, newer and damaged files and drops invalid entries", async () => {
    await expect(parseBackup("hello")).rejects.toMatchObject({ code: "invalid" });
    await expect(parseBackup('{"format":"other"}')).rejects.toMatchObject({ code: "invalid" });
    const root = JSON.parse(await createBackup(await filled()));
    await expect(parseBackup(JSON.stringify({ ...root, version: 99 }))).rejects.toMatchObject({ code: "newer-version" });
    root.signs[0].examples.push({ createdAt: 1, warnings: [], clip: { frames: 5, durationMs: 1, data: "AAAA" } }, null);
    root.signs.push({ language: "asl", label: 5 }, null);
    expect((await parseBackup(JSON.stringify(root))).rejected).toBe(4);
  });
});
