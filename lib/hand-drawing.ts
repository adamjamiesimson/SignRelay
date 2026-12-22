import { FINGER_RADII, THUMB_RADII, landmarks, skeleton, type HandFrame, type Vec } from "./hand-figure";

export type HandStyle = { ink: string; fill: string; line: number; points?: string; pointAlpha?: number };
type Dot = { x: number; y: number; r: number };

/** Outline of a tapered round-ended bone between two circles. */
function bone(path: Path2D, a: Dot, b: Dot) {
  const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
  const big = a.r > b.r ? a : b;
  if (d <= Math.abs(a.r - b.r) + 1e-3) { path.moveTo(big.x + big.r, big.y); path.arc(big.x, big.y, big.r, 0, Math.PI * 2); return; }
  const angle = Math.atan2(dy, dx), offset = Math.acos((a.r - b.r) / d);
  path.moveTo(a.x + Math.cos(angle + offset) * a.r, a.y + Math.sin(angle + offset) * a.r);
  path.arc(a.x, a.y, a.r, angle + offset, angle - offset + Math.PI * 2);
  path.arc(b.x, b.y, b.r, angle - offset, angle + offset);
  path.closePath();
}

const grow = (dot: Dot, by: number): Dot => ({ ...dot, r: dot.r + by });

/** Rounds a chain of joints into a smooth run, so knuckles bend like flesh. */
function soften(dots: Dot[], steps = 7): Dot[] {
  const smooth: Dot[] = [dots[0]];
  for (let i = 0; i < dots.length - 1; i++) {
    const a = dots[Math.max(0, i - 1)], b = dots[i], c = dots[i + 1], d = dots[Math.min(dots.length - 1, i + 2)];
    // Centripetal-style tangents scaled to the bone, so short bones never overshoot.
    const length = Math.hypot(c.x - b.x, c.y - b.y);
    const tangent = (p: Dot, q: Dot) => { const l = Math.hypot(q.x - p.x, q.y - p.y) || 1; return [((q.x - p.x) / l) * length * 0.8, ((q.y - p.y) / l) * length * 0.8]; };
    const [m0x, m0y] = tangent(a, c), [m1x, m1y] = tangent(b, d);
    for (let s = 1; s <= steps; s++) {
      const t = s / steps, t2 = t * t, t3 = t2 * t;
      const h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = 3 * t2 - 2 * t3, h11 = t3 - t2;
      smooth.push({ x: h00 * b.x + h10 * m0x + h01 * c.x + h11 * m1x, y: h00 * b.y + h10 * m0y + h01 * c.y + h11 * m1y, r: b.r + (c.r - b.r) * t });
    }
  }
  return smooth;
}

/** Draws one hand as ink line art. `scale` is the wrist-to-knuckle distance in pixels. */
export function drawHand(context: CanvasRenderingContext2D, frame: HandFrame, width: number, height: number, scale: number, style: HandStyle) {
  const bones = skeleton(frame);
  const ox = frame.place.x * width, oy = frame.place.y * height, line = style.line;
  // Mild perspective: parts nearer the viewer are drawn slightly larger.
  const project = ([x, y, z]: Vec, radius = 0): Dot => {
    const k = 1 + z * 0.1;
    return { x: ox + x * k * scale, y: oy - y * k * scale, r: radius * k * scale };
  };
  const chain = (joints: Dot[], ink: boolean) => {
    const dots = soften(joints);
    const pass = (extra: number, colour: string) => {
      const path = new Path2D();
      context.fillStyle = colour;
      for (let i = 1; i < dots.length; i++) bone(path, grow(dots[i - 1], extra), grow(dots[i], extra));
      context.fill(path, "nonzero");
    };
    if (ink) pass(line, style.ink);
    pass(0, style.fill);
  };

  // Forearm, wrist and palm share one outline.
  const armAngle = (frame.place.arm * Math.PI) / 180;
  const along = (distance: number): Vec => [-Math.sin(armAngle) * distance, -Math.cos(armAngle) * distance, 0];
  const [lowLeft, , , , , , , lowRight] = bones.palm;
  const heel: Vec = [(lowLeft[0] + lowRight[0]) / 2, (lowLeft[1] + lowRight[1]) / 2 + 0.1, (lowLeft[2] + lowRight[2]) / 2];
  const armDots = soften([project(along(2.6), 0.38), project(along(1.3), 0.32), project(along(0.34), 0.245), project([heel[0] * 0.5, heel[1] * 0.4, 0], 0.255), project(heel, 0.27)]);
  const palm = bones.palm.map(point => project(point));
  const body = (extra: number, colour: string) => {
    const path = new Path2D();
    for (let i = 1; i < armDots.length; i++) bone(path, grow(armDots[i - 1], extra), grow(armDots[i], extra));
    context.fillStyle = colour;
    context.fill(path, "nonzero");
    const hand = new Path2D();
    const mid = (p: Dot, q: Dot) => [(p.x + q.x) / 2, (p.y + q.y) / 2] as const;
    hand.moveTo(...mid(palm[palm.length - 1], palm[0]));
    palm.forEach((dot, i) => hand.quadraticCurveTo(dot.x, dot.y, ...mid(dot, palm[(i + 1) % palm.length])));
    hand.closePath();
    context.fill(hand);
    context.strokeStyle = colour; context.lineJoin = "round";
    context.lineWidth = (0.09 * scale + extra) * 2;
    context.stroke(hand);
  };
  body(line, style.ink);
  body(0, style.fill);

  const fingers = bones.fingers.map((points, f) => {
    const dots = points.map((point, i) => project(point, FINGER_RADII[f][i]));
    const [a, b] = [points[0], points[1]];
    // How far the first bone lies in the picture plane, rather than pointing out of it.
    const flat = Math.hypot(b[0] - a[0], b[1] - a[1]) / Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const depth = points.reduce((sum, point) => sum + point[2], 0) / points.length;
    const folded = points[3][1] < points[1][1];
    return { f, dots, flat, depth, folded };
  });
  const order = [...fingers].sort((a, b) => a.depth - b.depth);
  const thumb = bones.thumb.map((point, i) => project(point, THUMB_RADII[i]));
  const thumbDepth = bones.thumb[3][2];
  const drawThumb = () => {
    chain(thumb, true);
    // The base of the thumb belongs to the palm: no line where they join.
    const join = new Path2D();
    const inner = project([bones.thumb[0][0] * 0.35 + heel[0] * 0.65, bones.thumb[0][1] * 0.6 + heel[1] * 0.4, 0], 0.2);
    bone(join, grow(thumb[0], 0.3), inner);
    const web = bones.palm[1].map((value, i) => value * 0.35 + bones.palm[6][i] * 0.65) as Vec;
    bone(join, grow(thumb[0], -scale * 0.02), project(web, 0.12));
    context.fillStyle = style.fill;
    context.fill(join, "nonzero");
  };
  let thumbDrawn = false;
  const webs = () => {
    for (const { f, dots, flat, folded } of fingers) {
      if (folded || flat < 0.45) continue;
      const amount = Math.min(1, (flat - 0.45) / 0.35);
      const path = new Path2D();
      const reach = 0.3 * amount;
      const tip = { x: dots[0].x + (dots[1].x - dots[0].x) * reach, y: dots[0].y + (dots[1].y - dots[0].y) * reach, r: dots[0].r * 0.98 };
      const palmward = palm[f + 2];
      bone(path, { x: palmward.x * 0.75 + ox * 0.25, y: palmward.y * 0.75 + oy * 0.25, r: dots[0].r }, tip);
      context.fillStyle = style.fill;
      context.fill(path);
    }
  };
  for (const finger of order.filter(item => !item.folded)) {
    chain(finger.dots, true);
  }
  webs();
  const foldedDepth = Math.min(...order.filter(item => item.folded).map(item => item.depth), Infinity);
  if (thumbDepth < foldedDepth && foldedDepth !== Infinity) { drawThumb(); thumbDrawn = true; }
  for (const finger of order.filter(item => item.folded)) chain(finger.dots, true);
  if (!thumbDrawn) drawThumb();

  if (style.points && style.pointAlpha) {
    context.save();
    context.globalAlpha = style.pointAlpha;
    context.fillStyle = style.points;
    for (const point of landmarks(bones)) {
      const dot = project(point);
      context.beginPath(); context.arc(dot.x, dot.y, Math.max(2.2, scale * 0.032), 0, Math.PI * 2); context.fill();
    }
    context.restore();
  }
}
