import { afterEach, describe, expect, it, vi } from "vitest";
import { ASL_V31_ASSET_PATH, ASL_V31_MODEL_FILE, ASL_V31_QUICK_START_FILE } from "../lib/asl-v31-assets.mjs";
import { N_POINTS } from "../engine-v3/web/preprocess.mjs";

afterEach(() => vi.unstubAllGlobals());

describe("V3.1 model input and asset checks", () => {
  it("rejects corrupt assets and allows the verified load to be retried", async () => {
    const fetch = vi.fn(async (url: string) => new Response(`corrupted asset at ${url}`));
    vi.stubGlobal("fetch", fetch);
    vi.resetModules();
    const { warmAslV31Model } = await import("../lib/asl-v31-runtime");
    await expect(warmAslV31Model()).rejects.toThrow("failed integrity verification");
    await expect(warmAslV31Model()).rejects.toThrow("failed integrity verification");
    const round = [`${ASL_V31_ASSET_PATH}/${ASL_V31_QUICK_START_FILE}`, `${ASL_V31_ASSET_PATH}/meta.json`, `${ASL_V31_ASSET_PATH}/policy-strict.json`];
    // The runtime's own file is fetched once, beside the model.
    expect(fetch.mock.calls.map(([url]) => url)).toEqual(["/workers/ort-wasm-simd-threaded.wasm", ...round, ...round]);
  });

  it("starts with Standard's full weights when this device already has them", async () => {
    const fetch = vi.fn(async (url: string) => new Response(`corrupted asset at ${url}`));
    vi.stubGlobal("fetch", fetch);
    vi.stubGlobal("caches", { match: async (url: string) => url.endsWith(ASL_V31_MODEL_FILE) ? new Response("stored") : undefined });
    vi.resetModules();
    const { warmAslV31Model } = await import("../lib/asl-v31-runtime");
    await expect(warmAslV31Model()).rejects.toThrow("failed integrity verification");
    const urls = fetch.mock.calls.map(([url]) => url);
    expect(urls).toContain(`${ASL_V31_ASSET_PATH}/${ASL_V31_MODEL_FILE}`);
    expect(urls).not.toContain(`${ASL_V31_ASSET_PATH}/${ASL_V31_QUICK_START_FILE}`);
  });

  it("does not change weights before a model answers", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    vi.resetModules();
    const { aslV31Weights, upgradeAslV31Model } = await import("../lib/asl-v31-runtime");
    expect(aslV31Weights()).toBeNull();
    expect(await upgradeAslV31Model("baseline")).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("never calls the model for a segment with no observed hand", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    vi.resetModules();
    const { recognizeAslV31 } = await import("../lib/asl-v31-runtime");
    const blank = new Float32Array(N_POINTS * 3).fill(NaN);
    expect(await recognizeAslV31(Array.from({ length: 12 }, () => blank), {})).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });
});
