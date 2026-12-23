import * as V31_SPACE from "./space-data";
import { decodeSpace, type Space } from "./space";
import type { Tuning } from "./tuning";

/**
 * Numbers for ASL V3.1, fitted by evaluation/adapt/v4/fit.py on development signers only and frozen
 * before the independent signers were scored. Changing one invalidates docs/adapt/EVALUATION-4.0.md.
 */
let space: Space | null = null;
export const v31Tuning = (model: string): Tuning => ({ model, version: "asl-v3.1/adapt-4.0", space: space ??= decodeSpace(V31_SPACE),
  wordAsExample: { weight: 1, from: 0.2, to: 0.5 },
  joint: {
    features: ["similarity", "leadOverSigns", "leadOverWords", "agrees", "top", "pUnknown", "proto", "agrees*top", "logExamples"],
    own: { bias: -0.7595, weights: [5.3588, 6.7713, 4.4406, -0.8199, 0.1336, -2.4250, -2.6444, 0.3025, -0.7078] },
    other: { bias: -3.6706, weights: [12.8248, 0.4082, -12.4583, -6.2040, 0.3006, -3.2702, -8.4226, -0.3946, -0.0123] },
  },
  personalOnly: { features: ["similarity", "leadOverSigns", "leadOverWords", "logExamples"], bias: -2.2513, weights: [3.4923, 6.5591, 5.1033, -0.6090] },
  general: { bias: -2.134, weights: [0.6567, -10.122, 1.402] },
  limits: { suggest: 0.82, general: 0.60, ask: 0.62, option: 0.15 },
  advice: { minTakes: 2, maxTakes: 5, minAgreement: 0.7, minLead: 0, otherSignLead: 0.1, nearCopy: 0.85, inconsistentSimilarity: 0.3, sameSignSimilarity: 0.7,
    sameMovement: 0.8, weakLead: 0.1, harmfulChange: 0.03 },
});
