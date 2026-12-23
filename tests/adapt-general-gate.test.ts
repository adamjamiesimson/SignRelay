import { describe, expect, it } from "vitest";
import { GENERAL_HOLD_MS, GeneralGate } from "../lib/adapt/general-gate";

const hello = { text: "Hello" };
describe("one answer per sign when two recognisers watch it", () => {
  it("gives the general word to Adapt once, and does not show it a second time", () => {
    const gate = new GeneralGate<typeof hello>();
    gate.hold(hello, 1000);
    expect(gate.read()).toMatchObject({ label: "Hello", accepted: true, confidence: null });
    expect(gate.read()).toBeNull();
    expect(gate.release(1000 + GENERAL_HOLD_MS)).toBeNull();
  });
  it("shows the general word on its own when no personal answer comes", () => {
    const gate = new GeneralGate<typeof hello>();
    gate.hold(hello, 1000);
    expect(gate.release(1000 + GENERAL_HOLD_MS - 1)).toBeNull();
    expect(gate.release(1000 + GENERAL_HOLD_MS)).toBe(hello);
    expect(gate.release(1000 + GENERAL_HOLD_MS)).toBeNull();
  });
  it("drops a general word that arrives just after the same sign was answered", () => {
    const gate = new GeneralGate<typeof hello>();
    gate.answer(1000);
    gate.hold(hello, 1200);
    expect(gate.release(9000)).toBeNull();
    gate.hold(hello, 1000 + GENERAL_HOLD_MS);
    expect(gate.release(9000)).toBe(hello);
  });
  it("forgets everything on a reset", () => {
    const gate = new GeneralGate<typeof hello>();
    gate.hold(hello, 1000);
    gate.reset();
    expect(gate.release(9000)).toBeNull();
  });
});
