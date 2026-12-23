import type { LandmarkClip } from "../../lib/adapt/clip";
import type { EmbeddingProvider } from "../../lib/adapt/provider";
import type { Tuning } from "../../lib/adapt/tuning";
import { v31Tuning } from "../../lib/adapt/tuning-v31";

export const SIZE = 384;
/** A stand-in model that puts each synthetic sign where `place` says, with general words WATER (axis 0) and HOUSE (axis 1). */
export function fakeProvider(place: (clip: LandmarkClip) => Float32Array, general = { accepted: null as string | null, p: 0.05, pUnknown: 0.9, proto: 0.1 },
  { model = "fake", size = SIZE, tuning }: { model?: string; size?: number; tuning?: Tuning | null } = {}): EmbeddingProvider & { calls: number; closed: boolean } {
  const prototypes = new Float32Array(size * 2); prototypes[0] = 1; prototypes[size + 1] = 1;
  // Another size needs its own space: here, one that changes nothing.
  const own = tuning === undefined ? { ...v31Tuning(model), ...(size === SIZE ? {} : { space: { size, directions: new Float32Array(), gains: new Float32Array() } }) } : tuning;
  return { model, name: model, size, vocabulary: "asl", labels: ["WATER", "HOUSE"], prototypes, tuning: own, calls: 0, closed: false, close() { this.closed = true; },
    async embed(clip) { this.calls++; return { embedding: place(clip), general: { accepted: general.accepted, top: [{ label: general.accepted ?? "HOUSE", p: general.p }], pUnknown: general.pUnknown, proto: general.proto } }; } };
}
