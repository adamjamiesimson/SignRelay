import { afterEach, describe, expect, it, vi } from "vitest";
import { ASL_CONTINUOUS_DEFAULT, ASL_V31_MODEL_FILE, ASL_V31_TUNING_DEFAULT, ASL_V31_TUNINGS } from "../lib/asl-v31-assets.mjs";
import { experimentFlags } from "../scripts/experiments.mjs";

const load = async (env: Record<string, string>) => {
  vi.resetModules();
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
  return import("../lib/recognition-mode");
};
const storage = (initial?: string) => {
  const values = new Map(initial ? [["signrelay.recognition.v1", initial]] : []);
  vi.stubGlobal("window", {});
  vi.stubGlobal("localStorage", { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key) });
  return values;
};
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
const ON = { NEXT_PUBLIC_SIGNRELAY_EXPERIMENTS: "1", NEXT_PUBLIC_SIGNRELAY_ADAPT: "1" };

describe("which builds contain experiments", () => {
  it("leaves them out of production unless it asks", () => {
    expect(experimentFlags({})).toEqual({ experiments: false, adapt: false });
    expect(experimentFlags({ VERCEL_ENV: "production" })).toEqual({ experiments: false, adapt: false });
    expect(experimentFlags({ NEXT_PUBLIC_SIGNRELAY_ADAPT: "1" })).toEqual({ experiments: false, adapt: true });
  });
  it("includes them in previews, and each can be switched off", () => {
    expect(experimentFlags({ VERCEL_ENV: "preview" })).toEqual({ experiments: true, adapt: true });
    expect(experimentFlags({ VERCEL_ENV: "preview", NEXT_PUBLIC_SIGNRELAY_ADAPT: "0" })).toEqual({ experiments: true, adapt: false });
    expect(experimentFlags({ VERCEL_ENV: "preview", NEXT_PUBLIC_SIGNRELAY_EXPERIMENTS: "0" })).toEqual({ experiments: false, adapt: false });
  });
});

describe("the recognition choice", () => {
  it("is Standard until someone chooses, and Standard changes nothing about the engine", async () => {
    storage();
    const { loadRecognitionMode, engineOptions } = await load(ON);
    expect(loadRecognitionMode()).toBe("standard");
    expect(engineOptions("standard")).toEqual({});
  });
  it("is remembered, and choosing Standard leaves nothing behind", async () => {
    const values = storage();
    const { loadRecognitionMode, saveRecognitionMode } = await load(ON);
    saveRecognitionMode("personal");
    expect(loadRecognitionMode()).toBe("personal");
    saveRecognitionMode("standard");
    expect(values.size).toBe(0);
  });
  it.each([["a build without experiments", {}, "personal"], ["a build without personal learning", { NEXT_PUBLIC_SIGNRELAY_EXPERIMENTS: "1" }, "personal"], ["an unknown value", ON, "turbo"]])("ignores a stored choice in %s", async (_, env, stored) => {
    storage(stored);
    const { loadRecognitionMode } = await load({ NEXT_PUBLIC_SIGNRELAY_EXPERIMENTS: "", NEXT_PUBLIC_SIGNRELAY_ADAPT: "", ...env });
    expect(loadRecognitionMode()).toBe("standard");
  });
  it("falls back to Standard for languages an ASL experiment does not cover", async () => {
    const { modeFor, engineOptions } = await load(ON);
    expect(modeFor("continuous", "bsl")).toBe("standard");
    expect(modeFor("personal", "bsl")).toBe("personal");
    expect(engineOptions(modeFor("continuous", "asl"))).toEqual({ aslTuning: "improved", aslContinuous: true });
  });
});

describe("the shipped ASL engine", () => {
  // Changing either default changes production recognition. That is the owner's decision, not a refactoring.
  it("stays what production ran before sprint 02", () => {
    expect(ASL_V31_TUNING_DEFAULT).toBe("baseline");
    expect(ASL_V31_TUNINGS.baseline).toEqual({ modelFile: "model.onnx", signingHandOnly: false, bridgesStalls: false, middleSquare: false });
    expect(ASL_V31_MODEL_FILE).toBe("model.onnx");
    expect(ASL_CONTINUOUS_DEFAULT).toBe(false);
  });
});
