export const ASL_V31_ASSET_PATH = "/models/asl-v31";
export const ASL_V31_SOURCE_COMMIT = "ea4e5432df811fcfb91db926b741d21b12222098";
export const ASL_V31_POLICY = "strict";
export const ASL_V31_MODEL_VERSION = "v3.1";
/**
 * How V3.1 is run. The network, vocabulary and Strict policy are the same in both.
 *
 * `baseline`  what production ran before sprint 02: float weights, both hands, and a movement is dropped after a stall of
 *             about 240 ms.
 * `improved`  sprint 02: INT8 weights (3.9 instead of 13.7 MB, about a third faster), only the signing hand, and stalls up
 *             to 750 ms are bridged. The tracker also looks for hands in the middle square of a landscape picture, which is
 *             faster and loses hands less often, but cuts off signs wider than the square. It finds more signs, above all on a computer that stalls, but it also accepted more
 *             unknown signs from webcam signers (26 to 32 of 400), so its registered rule "false activations do not rise"
 *             was not cleanly met (docs/sprint-02-recognition/REPORT.md).
 *
 * @type {Record<"baseline" | "improved", { modelFile: "model.onnx" | "model-int8.onnx", signingHandOnly: boolean, bridgesStalls: boolean, middleSquare: boolean }>}
 */
export const ASL_V31_TUNINGS = {
  baseline: { modelFile: "model.onnx", signingHandOnly: false, bridgesStalls: false, middleSquare: false },
  improved: { modelFile: "model-int8.onnx", signingHandOnly: true, bridgesStalls: true, middleSquare: true },
};
/** What people get without choosing. Changing this line to "improved" is the owner's decision (docs/RECOGNITION_DEFAULTS.md).
 * @type {"baseline" | "improved"} */
export const ASL_V31_TUNING_DEFAULT = "baseline";
/**
 * On a first visit Standard starts with the INT8 weights (3.2 instead of 12.5 MB to download) and moves to its own float weights
 * as soon as those have arrived. On 418 replayed streams both gave the same answers, except two more correct ones from INT8
 * (docs/sprint-09/RELEASE_HANDOFF.md). `null` makes Standard wait for its own weights, as before sprint 09.
 * @type {"model-int8.onnx" | null} */
export const ASL_V31_QUICK_START_FILE = "model-int8.onnx";
export const ASL_V31_MODEL_FILE = ASL_V31_TUNINGS[ASL_V31_TUNING_DEFAULT].modelFile;
/** Decode signs that follow each other without a pause. Off by default: it finds many more signs in continuous signing but also
 * shows more wrong ones. A page can opt in with `aslContinuous: true`, together with the improved tuning it was measured with.
 * Evidence and trade-off: docs/sprint-02-recognition/REPORT.md. @type {boolean} */
export const ASL_CONTINUOUS_DEFAULT = false;
export const ASL_V31_TRACKER_FILE = "asl-v3-tracker.worker.js";

// Exact assets from the frozen V3.1 model in PR #65, and its weights in INT8 (engine-v3/train/quantize_int8.py).
export const ASL_V31_ASSET_PINS = {
  "model.onnx": { bytes: 13740990, sha256: "b3e05424f4674d8235ac8bc51970cef6822e12ac629c4a02bca596bc7f5d3090" },
  "model-int8.onnx": { bytes: 3897287, sha256: "30bba4c01d33100c085d4ced73b0690705d12a79321b12e94d0afc6af7cd5ca2" },
  "meta.json": { bytes: 1077990, sha256: "50d59fdada18cc5c43ac61585f3af9c81d828402e2c2ba27c5ebeae86489ad22" },
  "policy-strict.json": { bytes: 535, sha256: "751fd950bde3ab3166653bb1dd4884a155fd831bb92bc4a7a16a6691c5fb48e0" },
  "policy-balanced.json": { bytes: 536, sha256: "feca858e67e0fa5bd89ee3be7ce80bd599a7c9ab0ac8d7f952c52648519e460a" },
};
