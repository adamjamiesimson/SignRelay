import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Decision } from "../lib/adapt/arbitration";
import { CONSENT_ITEMS, CONSENT_VERSION, consentValid, TRIAL_APPROVED, type Consent } from "../lib/adapt/trial/consent";
import { createExport } from "../lib/adapt/trial/export";
import { INFORMATION } from "../lib/adapt/trial/information";
import { createPlan, GENERAL_WORDS, TRIAL_SIZE } from "../lib/adapt/trial/plan";
import { deleteRecord, emptyRecord, hasRecord, loadRecord, outcomeOf, saveRecord, type Result, type TrialRecord } from "../lib/adapt/trial/record";

const consent = (changes: Partial<Consent> = {}): Consent => ({ version: CONSENT_VERSION, at: 1_700_000_000_000, agreed: CONSENT_ITEMS.map(item => item.id), ...changes });
const box = () => { const data = new Map<string, string>(); return { data, getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value); }, removeItem: (key: string) => { data.delete(key); } }; };
const read = (file: string) => readFileSync(file, "utf8");

describe("approval and consent", () => {
  it("is a draft until someone approves it on purpose", () => { expect(TRIAL_APPROVED).toBe(false); expect(read("lib/adapt/trial/index.ts")).toContain('NEXT_PUBLIC_SIGNRELAY_ADAPT_TRIAL === "1"'); });
  it("counts only complete agreement to the current wording", () => {
    expect(consentValid(consent())).toBe(true); expect(consentValid(null)).toBe(false); expect(consentValid(consent({ version: "older" }))).toBe(false); expect(consentValid(consent({ agreed: consent().agreed.slice(1) }))).toBe(false);
  });
  it("writes nothing before the participant agrees", () => {
    const storage = box(); saveRecord(storage, { ...emptyRecord(), step: "consent" }); expect(storage.data.size).toBe(0);
    saveRecord(storage, { ...emptyRecord(), step: "before", consent: consent() }); expect(hasRecord(storage)).toBe(true); deleteRecord(storage); expect(storage.data.size).toBe(0);
  });
  it("starts over when the record is damaged or the wording has changed", () => {
    const storage = box(), put = (value: unknown) => { storage.setItem("signrelay-adapt-trial", typeof value === "string" ? value : JSON.stringify(value)); return loadRecord(storage).step; };
    expect(put("{broken")).toBe("information"); expect(put({ ...emptyRecord(), step: "after" })).toBe("information"); expect(put({ ...emptyRecord(), step: "after", consent: consent({ version: "older" }) })).toBe("information"); expect(put({ ...emptyRecord(), step: "after", consent: consent() })).toBe("after");
  });
  it("shows the same words on the page and in the documents under review", () => {
    const form = read("docs/adapt/trial/CONSENT.md"), sheet = read("docs/adapt/trial/PARTICIPANT-INFORMATION.md");
    for (const { text } of CONSENT_ITEMS) expect(form).toContain(text); expect(form).toContain(`\`${CONSENT_VERSION}\``);
    for (const { title, text, list } of INFORMATION) for (const part of [title, ...text, ...list ?? []]) expect(sheet).toContain(part);
  });
});

describe("random exercises", () => {
  const plan = createPlan(42), count = (round: string, kind: string) => plan.prompts.filter(prompt => prompt.round === round && prompt.kind === kind).length;
  it("asks for everything the protocol names, in an order that differs between participants and not between reloads", () => {
    expect([count("before", "general"), count("after", "taught"), count("after", "general"), count("after", "free"), count("again", "taught"), count("again", "free")]).toEqual([5, 15, 5, 5, 10, 3]);
    expect(createPlan(42)).toEqual(plan); expect(createPlan(43).prompts.map(prompt => prompt.kind)).not.toEqual(plan.prompts.map(prompt => prompt.kind)); expect(new Set(plan.prompts.map(prompt => prompt.id)).size).toBe(plan.prompts.length);
  });
  it("does not ask for the same sign twice in a row", () => {
    for (let seed = 0; seed < 40; seed++) { const { prompts } = createPlan(seed); prompts.forEach((prompt, i) => { const last = prompts[i - 1]; if (i && last.round === prompt.round && prompt.kind === "taught") expect(last.kind === "taught" && last.item === prompt.item).toBe(false); }); }
  });
  it("uses words V3.1 knows that have no twin", () => {
    const known = new Set(JSON.parse(read("public/models/asl-v31/meta.json")).classes as string[]), twins = new Set((JSON.parse(read("evaluation/adapt/v4/twins.json")) as string[][]).flat());
    for (const word of GENERAL_WORDS) { expect(known.has(word)).toBe(true); expect(twins.has(word)).toBe(false); }
  });
});

const choice = (label: string, signId?: string) => ({ source: signId ? "personal" as const : "general" as const, label, text: label, kind: null, signId, confidence: null });
const decision = (outcome: Decision["outcome"], ...options: ReturnType<typeof choice>[]): Decision => ({ outcome, choice: options[0] ?? null, alternatives: options.slice(1), reason: "no-match", explanation: "" });
it("scores answers", () => {
  const mine = { signId: "a", label: "HOME" };
  expect(outcomeOf(decision("suggest", choice("HOME", "a")), mine)).toBe("right"); expect(outcomeOf(decision("suggest", choice("HOME")), mine)).toBe("right"); expect(outcomeOf(decision("suggest", choice("HOME", "b")), mine)).toBe("wrong");
  expect(outcomeOf(decision("choose", choice("DOG"), choice("HOME", "a")), mine)).toBe("offered"); expect(outcomeOf(decision("choose", choice("DOG")), mine)).toBe("offered-wrong"); expect(outcomeOf(decision("none"), mine)).toBe("nothing"); expect(outcomeOf(decision("suggest", choice("DOG")), { label: "dog" })).toBe("right");
});

describe("the results file", () => {
  const result = (prompt: string, changes: Partial<Result> = {}): Result => ({ prompt, round: "after", kind: "taught", item: 0, outcome: "right", fromPersonal: true, ms: 113, repeats: 0, ...changes });
  const record = { ...emptyRecord(), consent: consent(), plan: createPlan(1234567), models: ["asl-v3.1:abc"], teaching: [{ item: 0, takes: 3 }, { item: 1, takes: 2 }], results: [result("1-0"), result("1-1", { outcome: "wrong", repeats: 1, ms: 180 }), result("1-2", { kind: "free", outcome: "nothing", ms: 96 })],
    corrections: { made: 2, learned: 1 }, feedback: { scores: { teach: 4 }, comment: "My friend Alex helped", shareComment: false }, secret: "added later" } as TrialRecord;
  const file = createExport(record);
  it("holds totals", () => expect(file).toMatchObject({ rehearsal: true, models: ["asl-v3.1:abc"], adapt: "4.2", signsTaught: 2, recordings: 5, repeats: 1, medianMs: 100, corrections: { made: 2, learned: 1 }, feedback: { teach: 4 }, results: { after: { taught: { asked: 2, right: 1, wrong: 1 }, free: { asked: 1, nothing: 1 } } } }));
  it("holds no names, seed, dates, order or comment, and nothing that was added to the record by accident", () => {
    const text = JSON.stringify(file); for (const secret of ["Alex", "1234567", "1700000000", "added later", "prompt", "1-0", ...record.plan!.words]) expect(text).not.toContain(secret); expect("comment" in file).toBe(false);
    expect(createExport({ ...record, feedback: { ...record.feedback!, shareComment: true } }).comment).toBe("My friend Alex helped");
  });
});

it("is separate: nothing outside the trial refers to it, and it has no way to send anything", () => {
  const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? walk(join(dir, entry.name)) : /\.tsx?$/.test(entry.name) ? [join(dir, entry.name)] : []);
  const files = ["lib", "components", "app", "workers"].flatMap(walk), inside = (file: string) => /[\\/](trial|adapt-trial)[\\/]/.test(file);
  expect(files.filter(file => !inside(file) && /adapt\/trial|adapt-trial/.test(read(file)))).toEqual([]);
  expect(files.filter(inside).length).toBeGreaterThan(6); expect(files.filter(inside).filter(file => /\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|RTCPeerConnection|https?:\/\//.test(read(file)))).toEqual([]);
  // The page's own bundle stays free of the network runtime, which belongs to the worker.
  expect(files.filter(inside).filter(file => /adapt\/(configurations|asl-v31-embedder|asl-v4l-embedder|tuning-v31|tuning-v4l)"/.test(read(file)))).toEqual([]);
  expect(TRIAL_SIZE.signs).toBeLessThanOrEqual(25);
});
