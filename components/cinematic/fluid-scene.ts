import { clamp, visibleFrames } from "./motion";

export function mountFluid(canvas: HTMLCanvasElement, image: HTMLImageElement) {
  const context = canvas.getContext("2d");
  const mask = document.createElement("canvas");
  const maskContext = mask.getContext("2d");
  if (!context || !maskContext) return;

  const columns = matchMedia("(pointer: coarse)").matches ? 66 : 90;
  const rows = Math.round(columns * 2 / 3);
  const length = columns * rows;
  const grid = () => new Float32Array(length);
  let u = grid(), v = grid(), dye = grid(), uNext = grid(), vNext = grid(), dyeNext = grid();
  let pressure = grid(), pressureNext = grid();
  const divergence = grid();
  mask.width = columns;
  mask.height = rows;
  const pixels = maskContext.createImageData(columns, rows);
  let last: { x: number; y: number; time: number } | null = null;
  let previousStep = 0;
  let dryAt = 0;

  function sample(field: Float32Array, x: number, y: number) {
    x = clamp(x, 0, columns - 1.001);
    y = clamp(y, 0, rows - 1.001);
    const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
    const index = iy * columns + ix;
    return (field[index] * (1 - fx) + field[index + 1] * fx) * (1 - fy)
      + (field[index + columns] * (1 - fx) + field[index + columns + 1] * fx) * fy;
  }

  function clear() {
    dryAt = 0;
    last = null;
    u.fill(0); v.fill(0); dye.fill(0);
    context?.clearRect(0, 0, canvas.width, canvas.height);
    delete canvas.dataset.fluid;
  }

  function draw(time: number) {
    if (time >= dryAt) {
      clear();
      previousStep = 0;
      return false;
    }
    if (time - previousStep < 26) return true;
    const dt = clamp((time - previousStep) / 1000, 0.016, 0.045);
    previousStep = time;
    const fade = Math.exp(-dt * 1.44);
    // Semi-Lagrangian advection. Local averaging adds viscosity before projecting the velocity.
    for (let y = 1; y < rows - 1; y++) {
      for (let x = 1; x < columns - 1; x++) {
        const i = x + y * columns;
        const px = x - u[i] * dt, py = y - v[i] * dt;
        uNext[i] = (sample(u, px, py) * 0.91 + (u[i - 1] + u[i + 1] + u[i - columns] + u[i + columns]) * 0.019) * 0.98;
        vNext[i] = (sample(v, px, py) * 0.91 + (v[i - 1] + v[i + 1] + v[i - columns] + v[i + columns]) * 0.019) * 0.98;
      }
    }
    [u, uNext] = [uNext, u];
    [v, vNext] = [vNext, v];
    pressure.fill(0);
    for (let i = columns + 1; i < length - columns - 1; i++) {
      if (i % columns === 0 || i % columns === columns - 1) continue;
      divergence[i] = (u[i + 1] - u[i - 1] + v[i + columns] - v[i - columns]) * 0.5;
    }
    for (let iteration = 0; iteration < 6; iteration++) {
      for (let i = columns + 1; i < length - columns - 1; i++) {
        if (i % columns === 0 || i % columns === columns - 1) continue;
        pressureNext[i] = (pressure[i - 1] + pressure[i + 1] + pressure[i - columns] + pressure[i + columns] - divergence[i]) * 0.25;
      }
      [pressure, pressureNext] = [pressureNext, pressure];
    }
    for (let y = 1; y < rows - 1; y++) {
      for (let x = 1; x < columns - 1; x++) {
        const i = x + y * columns;
        u[i] -= (pressure[i + 1] - pressure[i - 1]) * 0.5;
        v[i] -= (pressure[i + columns] - pressure[i - columns]) * 0.5;
        const advected = sample(dye, x - u[i] * dt, y - v[i] * dt);
        dyeNext[i] = (advected * 0.965 + (dye[i - 1] + dye[i + 1] + dye[i - columns] + dye[i + columns]) * 0.00875) * fade;
        const density = clamp((dyeNext[i] - 0.13) / 0.52);
        pixels.data[i * 4 + 3] = density * density * (3 - 2 * density) * 255;
      }
    }
    [dye, dyeNext] = [dyeNext, dye];
    if (!context || !maskContext || !image.complete || !image.naturalWidth) return true;
    maskContext.putImageData(pixels, 0, 0);
    context.globalCompositeOperation = "source-over";
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    context.globalCompositeOperation = "destination-in";
    context.drawImage(mask, 0, 0, canvas.width, canvas.height);
    canvas.dataset.fluid = "active";
    return true;
  }

  const frames = visibleFrames(canvas, draw, clear);
  function resize() {
    const scale = Math.min(1.15, window.devicePixelRatio || 1, 800 / Math.max(1, canvas.clientWidth));
    canvas.width = Math.max(1, Math.round(canvas.clientWidth * scale));
    canvas.height = Math.max(1, Math.round(canvas.clientHeight * scale));
  }
  function splat(x: number, y: number, vx: number, vy: number, speed: number) {
    const radius = 6 + Math.min(10, speed * 0.045);
    for (let iy = Math.max(1, Math.floor(y - radius)); iy < Math.min(rows - 1, y + radius); iy++) {
      for (let ix = Math.max(1, Math.floor(x - radius)); ix < Math.min(columns - 1, x + radius); ix++) {
        const dx = ix - x, dy = iy - y;
        const angular = 1 + 0.18 * Math.sin(Math.atan2(dy, dx) * 3 + x * 0.55 + y * 0.4);
        const influence = Math.max(0, 1 - (dx * dx + dy * dy) * angular / (radius * radius));
        const i = ix + iy * columns;
        dye[i] = Math.min(1.65, dye[i] + influence * 1.6);
        u[i] += (vx * 0.43 - dy * 2.1) * influence;
        v[i] += (vy * 0.43 + dx * 2.1) * influence;
      }
    }
  }
  function disturb(event: PointerEvent) {
    if (event.pointerType === "touch" && !event.buttons) return;
    const box = canvas.getBoundingClientRect();
    if (!box.width || !box.height) return;
    const x = (event.clientX - box.left) / box.width * (columns - 1);
    const y = (event.clientY - box.top) / box.height * (rows - 1);
    const time = performance.now();
    const seconds = last && time - last.time < 130 ? Math.max(0.016, (time - last.time) / 1000) : 0;
    if (last && seconds) {
      const dx = x - last.x, dy = y - last.y;
      const vx = clamp(dx / seconds, -100, 100), vy = clamp(dy / seconds, -100, 100);
      const speed = Math.hypot(vx, vy);
      const steps = Math.min(8, Math.max(1, Math.ceil(Math.hypot(dx, dy) / 2.5)));
      for (let i = 1; i <= steps; i++) splat(last.x + dx * i / steps, last.y + dy * i / steps, vx, vy, speed);
    } else splat(x, y, 0, 0, 0);
    last = { x, y, time };
    dryAt = time + 2600;
    frames.wake();
  }
  const sizeObserver = "ResizeObserver" in window ? new ResizeObserver(resize) : null;
  sizeObserver?.observe(canvas);
  resize();
  canvas.addEventListener("pointerdown", disturb);
  canvas.addEventListener("pointermove", disturb, { passive: true });
  return () => {
    frames.dispose();
    sizeObserver?.disconnect();
    canvas.removeEventListener("pointerdown", disturb);
    canvas.removeEventListener("pointermove", disturb);
    clear();
    canvas.width = canvas.height = 1;
    mask.width = mask.height = 1;
  };
}
