/**
 * Hand tracking without WebGL.
 *
 * MediaPipe's CPU tasks run entirely in WebAssembly, but its browser runtime still hands every
 * image over through a WebGL texture: upload the picture, then read the same pixels back. Where
 * the browser has no WebGL (blocked, disabled by policy, or no usable graphics driver) each frame
 * fails with "Cannot read properties of undefined (reading 'activeTexture')".
 *
 * This is that one hand-over, done in memory. It draws nothing and implements only the calls the
 * CPU path makes; anything else throws, so a GPU task can never appear to work here. The browser's
 * own graphics and security settings are left alone.
 */
type Pixels = { width: number; height: number; data: Uint8ClampedArray };
type Texture = { pixels: Pixels | null };
type Framebuffer = { texture: Texture | null };
type AnyCanvas = OffscreenCanvas | HTMLCanvasElement;

const VENDOR = 0x1f00, RENDERER = 0x1f01, VERSION = 0x1f02, SHADING_LANGUAGE_VERSION = 0x8b8c;
const RGBA = 0x1908, UNSIGNED_BYTE = 0x1401, TEXTURE_2D = 0x0de1;

const newCanvas = (width: number, height: number): AnyCanvas => typeof OffscreenCanvas === "function" ? new OffscreenCanvas(width, height)
  : Object.assign(document.createElement("canvas"), { width, height });

export function webGlAvailable() {
  if (typeof OffscreenCanvas !== "function" && typeof document === "undefined") return true; // not a browser: nothing to replace
  try {
    const canvas = newCanvas(1, 1);
    const context = (canvas.getContext("webgl2") ?? canvas.getContext("webgl")) as WebGLRenderingContext | null;
    if (!context) return false;
    context.getExtension("WEBGL_lose_context")?.loseContext();
    return true;
  } catch { return false; }
}

export function createMemoryContext(canvas: AnyCanvas, readPicture: (source: CanvasImageSource) => Pixels) {
  let texture: Texture | null = null, framebuffer: Framebuffer | null = null;
  return {
    canvas, RGBA, UNSIGNED_BYTE, TEXTURE_2D, drawingBufferWidth: 1, drawingBufferHeight: 1,
    getContextAttributes: () => ({ alpha: true, antialias: false, depth: false, stencil: false, premultipliedAlpha: true, preserveDrawingBuffer: false }),
    getSupportedExtensions: () => [] as string[],
    getExtension: () => null,
    getError: () => 0,
    isContextLost: () => false,
    getParameter: (name: number) => name === VERSION ? "WebGL 2.0 (in memory, CPU only)" : name === SHADING_LANGUAGE_VERSION ? "WebGL GLSL ES 3.00"
      : name === RENDERER || name === VENDOR ? "SignRelay CPU" : 0,
    activeTexture() {}, texParameteri() {}, pixelStorei() {}, flush() {}, finish() {},
    createTexture: (): Texture => ({ pixels: null }),
    deleteTexture(target: Texture | null) { if (target) target.pixels = null; if (texture === target) texture = null; },
    bindTexture(_target: number, next: Texture | null) { texture = next; },
    texImage2D(...args: unknown[]) {
      if (args.length !== 6 || !texture) throw new Error("Only whole pictures can be tracked without WebGL");
      texture.pixels = readPicture(args[5] as CanvasImageSource);
    },
    createFramebuffer: (): Framebuffer => ({ texture: null }),
    deleteFramebuffer(target: Framebuffer | null) { if (framebuffer === target) framebuffer = null; },
    bindFramebuffer(_target: number, next: Framebuffer | null) { framebuffer = next; },
    framebufferTexture2D(_target: number, _attachment: number, _textureTarget: number, next: Texture | null) { if (framebuffer) framebuffer.texture = next; },
    checkFramebufferStatus: () => 0x8cd5,
    readPixels(x: number, y: number, width: number, height: number, format: number, type: number, into: Uint8Array, offset = 0) {
      const pixels = framebuffer?.texture?.pixels;
      if (!pixels || x || y || width !== pixels.width || height !== pixels.height || format !== RGBA || type !== UNSIGNED_BYTE) {
        throw new Error("This picture cannot be read without WebGL");
      }
      into.set(pixels.data, offset);
    },
    fenceSync: () => ({}), deleteSync() {}, waitSync() {}, clientWaitSync: () => 0x911a, getSyncParameter: () => 0x9119,
  };
}

/** The `canvas` option for a CPU task: undefined (MediaPipe's own) with WebGL, the in-memory one without it. */
export function cpuTaskCanvas(available = webGlAvailable()): AnyCanvas | undefined {
  if (available) return undefined;
  // MediaPipe's loader compares against this class; some builds without WebGL do not define it.
  const scope = globalThis as { WebGLRenderingContext?: unknown };
  scope.WebGLRenderingContext ??= class {};
  let scratch: AnyCanvas | null = null;
  let picture: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null = null;
  const canvas = newCanvas(1, 1);
  const context = createMemoryContext(canvas, source => {
    const [width, height] = pictureSize(source);
    if (!scratch || scratch.width !== width || scratch.height !== height) {
      scratch = newCanvas(width, height);
      picture = scratch.getContext("2d", { willReadFrequently: true }) as typeof picture;
    }
    if (!picture) throw new Error("This browser cannot read camera pictures");
    picture.drawImage(source, 0, 0, width, height);
    return picture.getImageData(0, 0, width, height);
  });
  Object.defineProperty(canvas, "getContext", { configurable: true, writable: true,
    value: (type: string) => type === "webgl2" ? context : null });
  return canvas;
}

function pictureSize(source: CanvasImageSource): [number, number] {
  if ("videoWidth" in source) return [source.videoWidth, source.videoHeight];
  if ("displayWidth" in source) return [source.displayWidth, source.displayHeight];
  return [Number(source.width), Number(source.height)];
}
