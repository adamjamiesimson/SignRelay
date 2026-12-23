import { describe, expect, it, vi } from "vitest";
import { NO_WEBGL, requireWebGl } from "../lib/webgl";

describe("WebGL check before hand tracking", () => {
  const surface = (kinds: string[], lost = vi.fn()) => () => ({ getContext: (kind: string) => kinds.includes(kind) ? { getExtension: () => ({ loseContext: lost }) } : null });
  it("accepts either version and gives the context back", () => {
    for (const kind of ["webgl2", "webgl"]) { const lost = vi.fn(); requireWebGl(surface([kind], lost)); expect(lost).toHaveBeenCalledOnce(); }
  });
  it("names the missing part", () => expect(() => requireWebGl(surface([]))).toThrow(NO_WEBGL));
});
