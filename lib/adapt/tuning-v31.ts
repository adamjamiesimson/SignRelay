import * as V31_SPACE from "./space-data";
import { decodeSpace, type Space } from "./space";
import type { Tuning } from "./tuning";

/**
 * Numbers for ASL V3.1, fitted on development signers only, by evaluation/adapt/v4: `joint` and `limits` by
 * fit41.py, `personalOnly` by fit.py, the space by space_file.py. They were frozen before the independent signers of
 * test C and B were scored. Changing one invalidates docs/adapt/EVALUATION-4.md.
 */
let space: Space | null = null;
export const v31Tuning = (model: string): Tuning => ({ model, version: "asl-v3.1/adapt-4.1", space: space ??= decodeSpace(V31_SPACE),
  wordAsExample: { weight: 1, from: 0.2, to: 0.5 },
  joint: {
    features: ["similarity", "leadOverSigns", "leadOverWords", "agrees", "top", "pUnknown", "proto", "agrees*top", "logExamples", "logSigns", "logSigns*similarity", "logSigns*leadOverSigns", "signDensity", "ownWord", "ownWord*top", "ownWord*pUnknown"],
    own: { bias: -2.4038, weights: [7.1884, 7.4229, 2.5401, -0.2597, 0.1304, -3.8353, -3.4569, 0.2062, -0.5407, -0.2827, -0.5185, -0.6108, 6.6343, -0.0868, 0.2994, 5.3846] },
    other: { bias: -3.9596, weights: [4.5601, 2.6467, -4.8004, -6.3887, 0.4279, -4.1776, -1.2256, -0.6019, -0.0395, 0.0572, 0.0666, -0.5876, 0.7553, -0.0783, 0.0607, 0.4818] },
  },
  personalOnly: { features: ["similarity", "leadOverSigns", "leadOverWords", "logExamples", "logSigns", "logSigns*similarity", "logSigns*leadOverSigns", "signDensity"],
    bias: -3.1087, weights: [4.2138, 7.5261, 5.1851, -0.4560, -0.4106, -0.2107, -0.8925, 6.1667] },
  general: { bias: -2.134, weights: [0.6567, -10.122, 1.402] },
  limits: { suggest: 0.55, general: 0.60, ask: 0.60, option: 0.15 },
  advice: { minTakes: 2, maxTakes: 5, minAgreement: 0.7, minLead: 0, otherSignLead: 0.1, nearCopy: 0.85, inconsistentSimilarity: 0.3, sameSignSimilarity: 0.7,
    sameMovement: 0.8, weakLead: 0.1, harmfulChange: 0.03 },
});
