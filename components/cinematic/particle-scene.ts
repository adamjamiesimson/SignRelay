import { HAND, handParticles } from "./hand-geometry";
import { clamp, mix, visibleFrames } from "./motion";

const vertex = `
attribute vec3 aHome;
attribute vec3 aBone;
attribute float aSeed;
uniform vec4 uImpulses[5];
uniform vec2 uAspect;
uniform float uTime, uMorph, uPoint, uLandmark, uDensity;
varying vec3 vColour;
varying float vAlpha;
void main() {
  float seed = aSeed;
  vec3 p = mix(aHome, aBone + (aHome-aBone)*0.028, uMorph);
  float yaw = -0.22 + sin(uTime*0.52)*0.12;
  p.xz = mat2(cos(yaw), -sin(yaw), sin(yaw), cos(yaw))*p.xz;
  p.x += sin(p.y*5.0+uTime*1.3)*0.008*(1.0-uMorph);
  p.y += sin(uTime*0.85)*0.011;
  float perspective = 1.0 / (1.0 - p.z*0.33);
  vec2 projected = p.xy*perspective;
  vec2 offset = vec2(0.0);
  for (int i=0; i<5; i++) {
    vec4 impulse = uImpulses[i];
    vec2 distance = projected - impulse.xy;
    float radius = length(distance);
    float zone = 1.0 - smoothstep(0.025, 0.345+seed*0.07, radius);
    vec2 direction = normalize(distance + vec2(0.0001));
    vec2 tangent = vec2(-direction.y, direction.x);
    float age = impulse.z;
    float spring = sin(age*5.0) * exp(-age*3.4) * impulse.w;
    offset += (direction + tangent*(seed-0.34)*0.88)*spring*zone*(1.0-uMorph*0.94);
  }
  projected += offset;
  gl_Position = vec4(projected*uAspect*0.985, 0.0, 1.0);
  gl_PointSize = max(1.0, uPoint * perspective * mix(0.83,1.82,pow(seed,4.0)) * (1.0+uLandmark*4.1));
  float light = clamp(0.38+p.z*2.8 + aHome.x*0.27 + aHome.y*0.1,0.0,1.0);
  vec3 green = mix(vec3(0.10,0.60,0.41),vec3(0.39,0.99,0.71),light);
  vColour = mix(green,vec3(0.84,1.0,0.90),smoothstep(0.91,1.0,seed)*0.85+uLandmark*0.12);
  vAlpha = (0.20+seed*0.52)*(0.60+light*0.78)*uDensity*mix(1.0,0.24,uMorph) + uLandmark*0.62*uMorph;
  vAlpha *= mix(1.0, uMorph, uLandmark);
}`;
const fragment = `
precision mediump float;
varying vec3 vColour;
varying float vAlpha;
void main(){
  float r = length(gl_PointCoord-0.5);
  float a = 1.0-smoothstep(0.12,0.5,r);
  gl_FragColor = vec4(vColour,a*vAlpha);
}`;

type Hardware = Pick<Navigator, "hardwareConcurrency"> & { deviceMemory?: number; connection?: { saveData?: boolean } };

export function particleCeiling(hardware: Hardware, compact: boolean) {
  const cores = hardware.hardwareConcurrency || 4;
  const memory = hardware.deviceMemory ?? 4;
  if (hardware.connection?.saveData || memory <= 2 || cores <= 3) return 0;
  if (compact || memory <= 4 || cores <= 5) return 20_000;
  return memory >= 8 && cores >= 8 ? 150_000 : 55_000;
}

function createProgram(gl: WebGLRenderingContext) {
  const program = gl.createProgram();
  const vs = gl.createShader(gl.VERTEX_SHADER);
  const fs = gl.createShader(gl.FRAGMENT_SHADER);
  try {
    if (!program || !vs || !fs) throw new Error("WebGL resources unavailable");
    gl.shaderSource(vs, vertex);
    gl.shaderSource(fs, fragment);
    gl.compileShader(vs);
    gl.compileShader(fs);
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error("Particle shader unavailable");
    return program;
  } catch (error) {
    gl.deleteProgram(program);
    throw error;
  } finally {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
  }
}

export function mountParticles(canvas: HTMLCanvasElement, scene: HTMLElement, hero: HTMLElement, manual = false) {
  const maximum = particleCeiling(navigator, matchMedia("(pointer: coarse)").matches);
  if (!maximum) return;
  const gl = canvas.getContext("webgl", { alpha: true, antialias: false, depth: false, stencil: false,
    powerPreference: "low-power", failIfMajorPerformanceCaveat: false });
  if (!gl) return;

  let data: Float32Array | undefined;
  let resources: ReturnType<typeof setup> | undefined;
  let count = Math.min(maximum, 38_000);
  let quality = 1;
  let morph = 0;
  let time = 0;
  let recentTime = -1;
  let avgFrame = 16.7;
  let measured = 0;
  let ready = false;
  let width = 0, height = 0, backingScale = 1;
  let prevX = 0, prevY = 0, prevTime = 0;
  const impulses = new Float32Array(20);
  for (let index = 2; index < impulses.length; index += 4) impulses[index] = 10;

  function setup(context: WebGLRenderingContext) {
    const program = createProgram(context);
    const buffer = context.createBuffer();
    if (!buffer) {
      context.deleteProgram(program);
      throw new Error("Particle buffer unavailable");
    }
    if (!data) {
      const points = handParticles(maximum);
      data = new Float32Array(points.length + HAND.length * 7);
      data.set(points);
      const c = Math.cos(0.214), s = Math.sin(0.214);
      HAND.forEach(([x, y, z], index) => {
        const u = x * c - y * s, v = x * s + y * c;
        data?.set([u, v, z, u, v, z, 0.96], points.length + index * 7);
      });
    }
    context.useProgram(program);
    context.bindBuffer(context.ARRAY_BUFFER, buffer);
    context.bufferData(context.ARRAY_BUFFER, data, context.STATIC_DRAW);
    for (const [name, size, offset] of [["aHome", 3, 0], ["aBone", 3, 12], ["aSeed", 1, 24]] as const) {
      const index = context.getAttribLocation(program, name);
      context.enableVertexAttribArray(index);
      context.vertexAttribPointer(index, size, context.FLOAT, false, 28, offset);
    }
    const location = (name: string) => context.getUniformLocation(program, name);
    context.clearColor(0, 0, 0, 0);
    context.enable(context.BLEND);
    context.blendFuncSeparate(context.SRC_ALPHA, context.ONE, context.ONE, context.ONE_MINUS_SRC_ALPHA);
    return {
      buffer, program, impulses: location("uImpulses[0]"), aspect: location("uAspect"),
      time: location("uTime"), morph: location("uMorph"), point: location("uPoint"),
      landmark: location("uLandmark"), density: location("uDensity"),
    };
  }

  function size() {
    if (!gl || !width || !height) return;
    backingScale = Math.min(window.devicePixelRatio || 1, maximum <= 20_000 ? 1.35 : 1.75) * quality;
    canvas.width = Math.max(1, Math.round(width * backingScale));
    canvas.height = Math.max(1, Math.round(height * backingScale));
    gl.viewport(0, 0, canvas.width, canvas.height);
  }

  const frames = visibleFrames(scene, (_stamp, dt) => {
    if (!gl || !resources || gl.isContextLost() || !width || !height) return false;
    time += dt;
    if (recentTime < 0) recentTime = time;
    else {
      avgFrame = mix(avgFrame, dt * 1000, 0.045);
      measured++;
    }
    if (measured >= (avgFrame > 23 ? 36 : 100)) {
      if (avgFrame > 21 && (quality > 0.62 || count > 5_000)) {
        count = Math.max(5_000, Math.round(count * 0.69));
        quality = Math.max(0.62, quality * 0.88);
        size();
      } else if (avgFrame < 18.1 && quality === 1) count = Math.min(maximum, Math.round(count * 1.45));
      measured = 0;
    }
    const bounds = manual ? null : hero.getBoundingClientRect();
    const progress = bounds
      ? clamp((-bounds.top + bounds.height * 0.08) / (bounds.height * 0.62))
      : Number(scene.dataset.landmarkView === "true");
    const target = progress * progress * (3 - 2 * progress);
    morph = mix(morph, target, Math.min(1, dt * 8));
    for (let index = 2; index < impulses.length; index += 4) impulses[index] = Math.min(10, impulses[index] + dt);
    const square = Math.min(width, height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform4fv(resources.impulses, impulses);
    gl.uniform2f(resources.aspect, square / width, square / height);
    gl.uniform1f(resources.time, time);
    gl.uniform1f(resources.morph, morph);
    gl.uniform1f(resources.point, clamp(square / 350, 0.8, 1.72) * backingScale);
    gl.uniform1f(resources.density, clamp(Math.sqrt(32_000 / count), 0.29, 1.6));
    gl.uniform1f(resources.landmark, 0);
    gl.drawArrays(gl.POINTS, 0, count);
    if (morph > 0.04) {
      gl.uniform1f(resources.landmark, 1);
      gl.drawArrays(gl.POINTS, maximum, HAND.length);
    }
    if (!ready) {
      ready = true;
      scene.dataset.graphics = "ready";
    }
    return true;
  }, () => { recentTime = -1; });
  const resize = "ResizeObserver" in window ? new ResizeObserver(([entry]) => {
    ({ width, height } = entry.contentRect);
    size();
    frames.wake();
  }) : null;
  function recover() {
    if (!gl) return;
    try {
      resources = setup(gl);
      size();
      frames.wake();
    } catch {
      delete scene.dataset.graphics;
    }
  }
  function lost(event: Event) {
    event.preventDefault();
    resources = undefined;
    ready = false;
    delete scene.dataset.graphics;
  }
  function disturb(event: PointerEvent) {
    if (event.pointerType === "touch" && (!manual || (event.type === "pointermove" && !event.buttons))) return;
    if (!ready || morph > 0.96) return;
    const now = event.timeStamp;
    if (now - prevTime < 44) return;
    const box = canvas.getBoundingClientRect();
    const square = Math.min(box.width, box.height);
    const x = (2 * (event.clientX - box.left) - box.width) / square;
    const y = (box.height - 2 * (event.clientY - box.top)) / square;
    const speed = now - prevTime < 220 ? Math.hypot(x - prevX, y - prevY) / Math.max(44, now - prevTime) : 0;
    impulses.copyWithin(4, 0, 16);
    impulses.set([x, y, 0, 0.16 + Math.min(0.64, speed * 98)], 0);
    prevX = x; prevY = y; prevTime = now;
  }
  canvas.addEventListener("webglcontextlost", lost);
  canvas.addEventListener("webglcontextrestored", recover);
  scene.addEventListener("pointermove", disturb, { passive: true });
  if (manual) scene.addEventListener("pointerdown", disturb, { passive: true });
  resize?.observe(canvas);
  width = canvas.clientWidth;
  height = canvas.clientHeight;
  recover();
  return () => {
    frames.dispose();
    resize?.disconnect();
    canvas.removeEventListener("webglcontextlost", lost);
    canvas.removeEventListener("webglcontextrestored", recover);
    scene.removeEventListener("pointermove", disturb);
    scene.removeEventListener("pointerdown", disturb);
    if (resources) {
      gl.deleteBuffer(resources.buffer);
      gl.deleteProgram(resources.program);
    }
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    delete scene.dataset.graphics;
  };
}
