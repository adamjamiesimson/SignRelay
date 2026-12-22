// The five chains use MediaPipe's wrist, MCP, PIP, DIP and tip ordering.
// The pose is sculpted for illustration, independent of recognition inputs.
export const HAND = [
  [0.05, -0.51, 0],
  [-0.13, -0.43, 0.06], [-0.31, -0.32, 0.085], [-0.46, -0.22, 0.13], [-0.60, -0.12, 0.15],
  [-0.22, 0.135, 0.016], [-0.30, 0.422, 0.006], [-0.342, 0.578, 0.029], [-0.384, 0.735, 0.057],
  [-0.058, 0.201, -0.01], [-0.083, 0.520, -0.035], [-0.099, 0.700, -0.014], [-0.113, 0.86, 0.013],
  [0.113, 0.18, -0.011], [0.145, 0.464, -0.045], [0.158, 0.626, -0.032], [0.181, 0.755, -0.01],
  [0.253, 0.093, 0.008], [0.327, 0.311, -0.025], [0.373, 0.444, -0.013], [0.416, 0.557, 0.012],
] as const;

export const BONES = [
  [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 0], [17, 18], [18, 19], [19, 20],
] as const;

const fingers = [
  { start: 1, radii: [0.127, 0.106, 0.077, 0.063] },
  { start: 5, radii: [0.095, 0.074, 0.063, 0.054] },
  { start: 9, radii: [0.093, 0.077, 0.067, 0.056] },
  { start: 13, radii: [0.081, 0.072, 0.06, 0.05] },
  { start: 17, radii: [0.066, 0.059, 0.05, 0.043] },
];

type Point = readonly [number, number, number];
type Segment = { a: Point; b: Point; from: number; to: number; weight: number };

const segments: Segment[] = fingers.flatMap(({ start, radii }) => {
  const chain: Point[] = HAND.slice(start, start + 4);
  const [x, y, z] = chain[3];
  const [px, py] = chain[2];
  const length = Math.hypot(x - px, y - py);
  const tip = radii[3];
  const points = [...chain, [x + (x - px) / length * tip, y + (y - py) / length * tip, z] as const];
  return points.slice(0, -1).map((a, index) => {
    const b = points[index + 1];
    const from = radii[index], to = radii[index + 1] ?? 0;
    return { a, b, from, to, weight: Math.hypot(b[0] - a[0], b[1] - a[1]) * (from + to) };
  });
});
const fingerWeight = segments.reduce((sum, segment) => sum + segment.weight, 0);
const lerp = (a: number, b: number, ratio: number) => a + (b - a) * ratio;

/** Interleaved surface sample, nearest bone target and stable variation. */
export function handParticles(count: number) {
  let seed = 0x1a5f13d;
  const random = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 4294967296;
  };
  const data = new Float32Array(count * 7);
  for (let i = 0; i < count; i++) {
    const part = random();
    const angle = random() * 2 * Math.PI;
    const depth = 0.58 + 0.42 * Math.sqrt(random());
    let x, y, z;
    if (part < 0.47) {
      const v = random() * 2 - 1;
      y = -0.19 + v * 0.44;
      const width = (0.253 + (v + 1) * 0.027) * Math.pow(1 - v ** 4, 0.42);
      x = 0.029 + v * 0.014 + width * Math.cos(angle) * depth;
      z = 0.15 * Math.sin(angle) * depth * Math.sqrt(1 - v * v) + x * 0.09;
    } else if (part < 0.56) {
      const t = random();
      const fade = Math.min(1, Math.sqrt((1 - t) * 5));
      x = 0.055 + 0.134 * Math.cos(angle) * depth * fade;
      y = -0.45 - t * 0.37;
      z = 0.10 * Math.sin(angle) * depth * fade;
    } else {
      let weight = random() * fingerWeight;
      const segment = segments.find(candidate => (weight -= candidate.weight) <= 0) ?? segments[0];
      const { a, b, from, to } = segment;
      const t = random();
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const radius = (to ? lerp(from, to, t) + Math.sin(Math.PI * t) * 0.006 : from * Math.sqrt(1 - t * t)) * depth;
      x = lerp(a[0], b[0], t) - (b[1] - a[1]) / length * radius * Math.cos(angle);
      y = lerp(a[1], b[1], t) + (b[0] - a[0]) / length * radius * Math.cos(angle);
      z = lerp(a[2], b[2], t) + radius * Math.sin(angle) * 0.82;
    }
    let nearest = Infinity;
    let tx = 0, ty = 0, tz = 0;
    for (const [first, second] of BONES) {
      const a = HAND[first], b = HAND[second];
      const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
      const t = Math.min(1, Math.max(0, ((x - a[0]) * dx + (y - a[1]) * dy + (z - a[2]) * dz) / (dx * dx + dy * dy + dz * dz)));
      const u = a[0] + t * dx, v = a[1] + t * dy, w = a[2] + t * dz;
      const distance = (u - x) ** 2 + (v - y) ** 2 + (w - z) ** 2;
      if (distance < nearest) { nearest = distance; tx = u; ty = v; tz = w; }
    }
    // The whole plate is tilted counterclockwise in screen space.
    const rotation = 0.214;
    const c = Math.cos(rotation), s = Math.sin(rotation);
    const j = i * 7;
    data[j] = x * c - y * s;
    data[j + 1] = x * s + y * c;
    data[j + 2] = z;
    data[j + 3] = tx * c - ty * s;
    data[j + 4] = tx * s + ty * c;
    data[j + 5] = tz;
    data[j + 6] = random();
  }
  return data;
}
