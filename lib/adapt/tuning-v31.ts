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
    own: { bias: 0.5503, weights: [8.8297, 7.5307, 1.6963, -0.6503, 0.3749, -1.4342, -7.3331, 0.1936, -0.4413, -0.4756, -0.0676, -0.9947, 2.5932] },
    other: { bias: -3.6425, weights: [5.5952, 1.4649, -5.5043, -6.8454, 0.4422, -3.6339, -2.0776, -0.4621, -0.0481, 0.0348, 0.1038, -0.5067, 0.2520] },
  },
  personalOnly: { features: ["similarity", "leadOverSigns", "leadOverWords", "logExamples", "logSigns", "logSigns*similarity", "logSigns*leadOverSigns", "signDensity"],
    bias: -3.1087, weights: [4.2138, 7.5261, 5.1851, -0.4560, -0.4106, -0.2107, -0.8925, 6.1667] },
  general: { bias: -2.134, weights: [0.6567, -10.122, 1.402] },
  limits: { suggest: 0.60, general: 0.60, ask: 0.60, option: 0.15 },
  advice: { minTakes: 2, maxTakes: 5, minAgreement: 0.7, minLead: 0, otherSignLead: 0.1, nearCopy: 0.85, inconsistentSimilarity: 0.3, sameSignSimilarity: 0.7,
    sameMovement: 0.8, weakLead: 0.1, harmfulChange: 0.03 },
});
