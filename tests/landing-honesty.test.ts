import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ASL_DEMO_WORDS } from "../lib/capability-status";
import { SIGNS, landmarks, skeleton } from "../lib/hand-figure";
import { PRACTICE } from "../lib/onboarding";

const asl = JSON.parse(readFileSync("public/models/asl-v31/meta.json", "utf8")) as unknown;

describe("illustrated signs", () => {
  it("draws only signs that the demo and the installed ASL vocabulary include", () => {
    const vocabulary = JSON.stringify(asl).toUpperCase();
    for (const sign of Object.keys(SIGNS)) {
      expect((ASL_DEMO_WORDS as readonly string[]).includes(sign)).toBe(true);
      expect(vocabulary).toContain(`"${sign}"`);
    }
    // Every ASL practice word needs a drawing that shows how it is signed.
    expect(PRACTICE.asl?.length).toBeGreaterThan(0);
    for (const word of PRACTICE.asl ?? []) expect(Object.keys(SIGNS)).toContain(word.toUpperCase());
  });
  it("keeps every hand at 21 finite points throughout the movement", () => {
    for (const demo of Object.values(SIGNS)) for (let p = 0; p <= 1; p += 0.1) {
      const points = landmarks(skeleton(demo.frame(p)));
      expect(points).toHaveLength(21);
      expect(points.flat().every(Number.isFinite)).toBe(true);
    }
  });
  it("labels illustrations and shows no invented confidence figures", () => {
    const landing = readFileSync("components/landing.tsx", "utf8"), guide = readFileSync("components/workspace/guide.tsx", "utf8");
    expect(landing).toMatch(/Illustration, not live/);
    expect(guide).toMatch(/, not live/);
    expect(guide).toMatch(/Demonstration, a drawing in ASL/);
    for (const source of [landing, guide]) expect(source).not.toMatch(/confidence|\d+\s?%/i);
  });
});
