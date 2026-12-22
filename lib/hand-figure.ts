/** An original, hand-authored drawing of one signing hand.
 *
 * The hand is a small jointed skeleton in three dimensions, posed by joint
 * angles and drawn as ink line art, so movement stays anatomically plausible
 * from any side. Nothing here is recorded from a person, recognised or scored.
 * Pure geometry: canvas drawing lives in components/figure/signing-hand.tsx. */

export type Vec = [number, number, number];
/** Flexion at the knuckle, middle joint and fingertip joint, then sideways spread. Degrees. */
export type Finger = [mcp: number, pip: number, dip: number, spread: number];
export type Handshape = { fingers: [Finger, Finger, Finger, Finger]; thumb: [Vec, Vec, Vec] };
export type HandPlacement = {
  /** Wrist position in the picture: 0–1 across and down. */
  x: number; y: number;
  /** Nod (toward the viewer), turn (about the forearm) and tilt (in the picture). Degrees. */
  nod: number; turn: number; tilt: number;
  /** Forearm direction in the picture, degrees from straight up; the wrist bends against it. */
  arm: number;
};
export type HandFrame = { shape: Handshape; place: HandPlacement };

const rad = (degrees: number) => (degrees * Math.PI) / 180;

// Mirror view of a raised right hand: palm to the viewer, thumb to the left.
// One unit is the distance from the wrist to the middle knuckle.
const KNUCKLES: Vec[] = [[-0.29, 0.95, 0], [-0.06, 1, 0.02], [0.16, 0.95, 0], [0.35, 0.84, -0.04]];
const BONES = [[0.5, 0.3, 0.2], [0.55, 0.34, 0.21], [0.51, 0.32, 0.21], [0.39, 0.23, 0.19]];
const THUMB_ROOT: Vec = [-0.13, 0.3, 0.06];
const THUMB_BONES = [0.4, 0.34, 0.27];
export const FINGER_RADII = [[0.118, 0.108, 0.1, 0.086], [0.122, 0.112, 0.103, 0.088], [0.116, 0.106, 0.098, 0.084], [0.102, 0.092, 0.086, 0.074]];
export const THUMB_RADII = [0.21, 0.155, 0.128, 0.1];
export const PALM: Vec[] = [[-0.12, 0.08, 0], [-0.3, 0.44, 0], [-0.33, 0.93, 0], [-0.06, 1.02, 0], [0.17, 0.97, 0], [0.39, 0.84, 0], [0.38, 0.42, 0], [0.2, 0.06, 0]];

const unit = ([x, y, z]: Vec): Vec => { const l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; };

export const SHAPES = {
  open: {
    fingers: [[2, 4, 2, -9], [0, 3, 2, -1], [2, 4, 2, 7], [4, 6, 3, 17]],
    thumb: [[-0.62, 0.72, 0.22], [-0.5, 0.86, 0.1], [-0.34, 0.94, 0.04]],
  },
  flat: {
    fingers: [[4, 4, 2, -1], [3, 3, 2, 0], [4, 4, 2, 1], [6, 6, 3, 3]],
    thumb: [[-0.42, 0.86, 0.3], [-0.12, 0.98, 0.12], [0.02, 1, 0.02]],
  },
  relaxed: {
    fingers: [[18, 26, 14, -5], [24, 32, 18, 0], [30, 36, 20, 4], [34, 38, 22, 10]],
    thumb: [[-0.5, 0.76, 0.42], [-0.26, 0.88, 0.38], [-0.1, 0.95, 0.28]],
  },
  fist: {
    fingers: [[84, 100, 62, 0], [86, 102, 62, 0], [86, 102, 62, 0], [84, 100, 62, 0]],
    thumb: [[-0.42, 0.5, 0.75], [0.42, 0.34, 0.72], [0.98, 0.1, -0.08]],
  },
  /** Index and middle fingers out together, the thumb held apart. */
  noOpen: {
    fingers: [[34, 10, 6, 0], [36, 10, 6, 0], [84, 100, 62, 0], [84, 100, 62, 0]],
    thumb: [[-0.36, 0.46, 0.8], [-0.1, 0.5, 0.86], [0.02, 0.44, 0.9]],
  },
  noClosed: {
    fingers: [[80, 28, 14, 0], [82, 28, 14, 0], [86, 102, 62, 0], [86, 102, 62, 0]],
    thumb: [[-0.36, 0.6, 0.72], [-0.02, 0.62, 0.78], [0.08, 0.42, 0.9]],
  },
} satisfies Record<string, Handshape>;

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export function mixShape(a: Handshape, b: Handshape, t: number): Handshape {
  return {
    fingers: a.fingers.map((finger, f) => finger.map((value, i) => lerp(value, b.fingers[f][i], t)) as Finger) as Handshape["fingers"],
    thumb: a.thumb.map((bone, i) => unit(bone.map((value, axis) => lerp(value, b.thumb[i][axis], t)) as Vec)) as Handshape["thumb"],
  };
}
export function mixFrame(a: HandFrame, b: HandFrame, t: number): HandFrame {
  const place = { ...a.place };
  for (const key of Object.keys(place) as (keyof HandPlacement)[]) place[key] = lerp(a.place[key], b.place[key], t);
  return { shape: mixShape(a.shape, b.shape, t), place };
}

export type Skeleton = { fingers: Vec[][]; thumb: Vec[]; palm: Vec[]; wrist: Vec };

/** Joint positions in hand units: x right, y up, z toward the viewer. */
export function skeleton({ shape, place }: HandFrame): Skeleton {
  const [sn, cn] = [Math.sin(rad(place.nod)), Math.cos(rad(place.nod))];
  const [st, ct] = [Math.sin(rad(place.turn)), Math.cos(rad(place.turn))];
  const [sl, cl] = [Math.sin(rad(place.tilt)), Math.cos(rad(place.tilt))];
  const rotate = ([x, y, z]: Vec): Vec => {
    // Turn about the forearm, then nod toward the viewer, then tilt in the picture.
    const x1 = x * ct + z * st, z1 = -x * st + z * ct;
    const y2 = y * cn - z1 * sn, z2 = y * sn + z1 * cn;
    return [x1 * cl + y2 * sl, -x1 * sl + y2 * cl, z2];
  };
  const fingers = shape.fingers.map(([mcp, pip, dip, spread], f) => {
    let point = KNUCKLES[f];
    const chain = [point];
    let flex = 0;
    [mcp, pip, dip].forEach((angle, bone) => {
      flex += angle;
      const along = Math.cos(rad(flex)) * BONES[f][bone], out = Math.sin(rad(flex)) * BONES[f][bone];
      point = [point[0] + Math.sin(rad(spread)) * along, point[1] + Math.cos(rad(spread)) * along, point[2] + out];
      chain.push(point);
    });
    return chain.map(rotate);
  });
  let point = THUMB_ROOT;
  const thumb = [point];
  shape.thumb.forEach((bone, i) => {
    const [x, y, z] = unit(bone);
    point = [point[0] + x * THUMB_BONES[i], point[1] + y * THUMB_BONES[i], point[2] + z * THUMB_BONES[i]];
    thumb.push(point);
  });
  return { fingers, thumb: thumb.map(rotate), palm: PALM.map(rotate), wrist: [0, 0, 0] };
}

/** The 21 points in tracker order: wrist, thumb, index, middle, ring, little. */
export const landmarks = ({ wrist, thumb, fingers }: Skeleton): Vec[] => [wrist, ...thumb, ...fingers.flat()];

const smooth = (t: number) => { const x = Math.min(1, Math.max(0, t)); return x * x * (3 - 2 * x); };
const at = (shape: Handshape, place: Partial<HandPlacement>): HandFrame =>
  ({ shape, place: { x: 0.5, y: 0.66, nod: 0, turn: 0, tilt: 0, arm: 0, ...place } });

export type SignName = "HELLO" | "YES" | "NO";
export type SignDemo = { text: string; how: string; needsHead: boolean; seconds: number; frame: (p: number) => HandFrame };

/** Demonstrations as a function of progress 0–1. The three signs are in the
 * V3.1 vocabulary and were accepted in the committed browser replays. */
export const SIGNS: Record<SignName, SignDemo> = {
  YES: {
    text: "Yes", how: "Make a fist and nod it at the wrist, twice.", needsHead: false, seconds: 1.5,
    frame: p => {
      const nod = Math.sin(Math.PI * 2 * smooth(p)) ** 2;
      return at(SHAPES.fist, { nod: lerp(-8, 54, nod), turn: 16, tilt: 3 });
    },
  },
  NO: {
    text: "No", how: "Close your first two fingers onto your thumb, twice.", needsHead: false, seconds: 1.4,
    frame: p => {
      const close = Math.sin(Math.PI * 2 * smooth(p)) ** 2;
      return at(mixShape(SHAPES.noOpen, SHAPES.noClosed, close), { turn: 58, nod: 4, tilt: -4, x: 0.46 });
    },
  },
  HELLO: {
    text: "Hello", how: "Touch your flat hand near your temple, then move it outward.", needsHead: true, seconds: 1.3,
    frame: p => {
      const t = smooth(p);
      return at(SHAPES.flat, { x: lerp(0.665, 0.8, t), y: lerp(0.5, 0.47, t), tilt: lerp(-38, 4, t), turn: lerp(26, 6, t), arm: lerp(-22, -6, t) });
    },
  },
};
export const REST: HandFrame = at(SHAPES.relaxed, { y: 0.7, turn: 14, tilt: 4 });
export const OPEN: HandFrame = at(SHAPES.open, { y: 0.68 });
