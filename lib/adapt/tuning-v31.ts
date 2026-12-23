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
    features: ["similarity", "leadOverSigns", "leadOverWords", "agrees", "top", "pUnknown", "proto", "agrees*top", "logExamples", "logSigns", "logSigns*similarity", "logSigns*leadOverSigns", "signDensity"],
    own: { bias: 0.4204, weights: [8.3023, 8.3552, 1.9216, -0.5879, 0.4139, -0.9920, -7.1966, 0.1522, -0.4663, -0.4195, -0.0460, -1.1229, 2.5625] },
    other: { bias: -3.7413, weights: [6.9883, 1.3553, -6.2608, -6.7731, 0.4216, -3.8551, -2.7809, -0.4154, -0.0616, 0.0571, -0.0777, -0.4465, 0.2954] },
  },
  personalOnly: { features: ["similarity", "leadOverSigns", "leadOverWords", "logExamples", "logSigns", "logSigns*similarity", "logSigns*leadOverSigns", "signDensity"],
    bias: -3.2940, weights: [4.0339, 7.9750, 5.3475, -0.4732, -0.3328, -0.2551, -0.8923, 6.2661] },
  general: { bias: -2.134, weights: [0.6567, -10.122, 1.402] },
  limits: { suggest: 0.70, general: 0.60, ask: 0.60, option: 0.15 },
  advice: { minTakes: 2, maxTakes: 5, minAgreement: 0.7, minLead: 0, otherSignLead: 0.1, nearCopy: 0.85, inconsistentSimilarity: 0.3, sameSignSimilarity: 0.7,
    sameMovement: 0.8, weakLead: 0.1, harmfulChange: 0.03 },
});
