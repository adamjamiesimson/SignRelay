/** The hand-tracking runtime draws every frame through WebGL, also when it runs on the
 * processor. Without it each frame fails, so say what is missing before starting. */
export const NO_WEBGL = "WebGL is unavailable";

type Surface = { getContext(kind: string): unknown };
export function requireWebGl(create: () => Surface) {
  const context = (create().getContext("webgl2") ?? create().getContext("webgl")) as WebGLRenderingContext | null;
  if (!context) throw new Error(NO_WEBGL);
  context.getExtension("WEBGL_lose_context")?.loseContext();
}
