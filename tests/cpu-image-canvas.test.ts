import { describe, expect, it } from "vitest";
import { createMemoryContext } from "../lib/cpu-image-canvas";

const picture = (width: number, height: number, value: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4).fill(value) });
const setup = (pixels: ReturnType<typeof picture>) => {
  const gl = createMemoryContext({} as OffscreenCanvas, () => pixels);
  const texture = gl.createTexture(), framebuffer = gl.createFramebuffer();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, {});
  gl.bindFramebuffer(0x8d40, framebuffer);
  gl.framebufferTexture2D(0x8d40, 0x8ce0, gl.TEXTURE_2D, texture);
  return gl;
};

describe("handing pictures to MediaPipe without WebGL", () => {
  it("returns exactly the uploaded pixels, at the requested position", () => {
    const gl = setup(picture(2, 2, 7)), memory = new Uint8Array(24);
    gl.readPixels(0, 0, 2, 2, gl.RGBA, gl.UNSIGNED_BYTE, memory, 4);
    expect([...memory]).toEqual([0, 0, 0, 0, ...Array(16).fill(7), 0, 0, 0, 0]);
  });
  it("fails loudly for anything it does not do, rather than returning a wrong picture", () => {
    const gl = setup(picture(2, 2, 7));
    expect(() => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4))).toThrow("without WebGL");
    expect(() => gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 2, 2, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)).toThrow("whole pictures");
    expect("drawArrays" in gl).toBe(false);
  });
});
