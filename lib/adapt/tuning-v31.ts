import * as V31_SPACE from "./space-data";
import { decodeSpace, type Space } from "./space";
import type { Tuning } from "./tuning";

/**
 * Numbers for ASL V3.1, fitted on development signers only, by evaluation/adapt/v4: `joint` and `limits` by
 * fit42.py, `personalOnly` by fit.py, the space by space_file.py. They were frozen before the independent signers of
 * test C and B were scored. Changing one invalidates docs/adapt/EVALUATION-4.md.
 */
let space: Space | null = null;
export const v31Tuning = (model: string): Tuning => ({ model, version: "asl-v3.1/adapt-4.2", space: space ??= decodeSpace(V31_SPACE),
  wordAsExample: { weight: 1, from: 0.2, to: 0.5 },
  joint: {
    features: ["similarity", "leadOverSigns", "leadOverWords", "agrees", "logExamples", "logSigns", "logSigns*similarity", "logSigns*leadOverSigns", "signDensity"],
    own: { bias: -3.3399, weights: [5.3529, 7.4170, 4.1283, -0.3429, -0.5022, -0.3093, -0.4920, -0.4739, 6.1309] },
    other: { bias: -6.8250, weights: [7.0051, 3.4125, -7.9475, -6.1698, -0.0171, 0.1969, 0.0158, -0.6780, 0.6106] },
  },
  personalOnly: { features: ["similarity", "leadOverSigns", "leadOverWords", "logExamples", "logSigns", "logSigns*similarity", "logSigns*leadOverSigns", "signDensity"],
    bias: -3.1087, weights: [4.2138, 7.5261, 5.1851, -0.4560, -0.4106, -0.2107, -0.8925, 6.1667] },
  general: { bias: -2.134, weights: [0.6567, -10.122, 1.402] },
  limits: { suggest: 0.50, general: 0.55, ask: 0.60, option: 0.15 },
  advice: { minTakes: 2, maxTakes: 5, minAgreement: 0.7, minLead: 0, otherSignLead: 0.1, nearCopy: 0.85, inconsistentSimilarity: 0.3, sameSignSimilarity: 0.7,
    sameMovement: 0.8, weakLead: 0.1, harmfulChange: 0.03 },
});
