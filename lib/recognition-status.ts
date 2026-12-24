/** One honest status for the live workspace. A tentative candidate is never
 * presented as a translation, and nothing claims to be listening while the
 * camera is off, starting, denied or broken. */
export type CameraPhase = "idle" | "requesting" | "loading" | "active" | "denied" | "error";
export type StatusKey = "camera-off" | "permission" | "starting" | "camera-denied" | "camera-error" | "unavailable"
  | "preparing" | "waiting-for-hands" | "building-context" | "following-movement" | "checking-sign" | "no-confident-match";

export type StatusInput = {
  camera: CameraPhase; unavailable: boolean; preparing?: boolean; handsVisible: boolean;
  motionReason?: string | null; candidate: string | null; bufferSize: number;
};

const LABELS: Record<StatusKey, { chip: string; detail: string; tone: "paused" | "listening" | "processing" | "uncertain" }> = {
  "camera-off": { chip: "Camera off", detail: "Start the camera to begin", tone: "paused" },
  permission: { chip: "Waiting for permission", detail: "Allow camera access to begin", tone: "paused" },
  starting: { chip: "Starting", detail: "Preparing hand tracking…", tone: "paused" },
  "camera-denied": { chip: "Camera blocked", detail: "Camera permission was denied", tone: "paused" },
  "camera-error": { chip: "Camera unavailable", detail: "The camera is unavailable", tone: "paused" },
  unavailable: { chip: "Recognition unavailable", detail: "Recognition unavailable", tone: "paused" },
  preparing: { chip: "Getting ready", detail: "Loading recognition. The first time can take a minute.", tone: "paused" },
  "waiting-for-hands": { chip: "Ready", detail: "Show your hands to begin", tone: "listening" },
  "building-context": { chip: "Watching movement", detail: "Keep signing…", tone: "listening" },
  "following-movement": { chip: "Watching movement", detail: "Following your movement…", tone: "processing" },
  "checking-sign": { chip: "Checking sign", detail: "Checking a possible match…", tone: "processing" },
  "no-confident-match": { chip: "No confident match", detail: "No confident match", tone: "uncertain" },
};

/** Worker feedback worth showing in place of the status detail. With no hand in
 * view the status already says what to do, more briefly. */
export function usefulFeedback(feedback: string, key: StatusKey) {
  return (key === "waiting-for-hands" || key === "preparing") && feedback.startsWith("Keep your signing hand in view") ? "" : feedback;
}

export function recognitionStatus(input: StatusInput) {
  let key: StatusKey;
  if (input.camera === "idle") key = "camera-off";
  else if (input.camera === "requesting") key = "permission";
  else if (input.camera === "loading") key = "starting";
  else if (input.camera === "denied") key = "camera-denied";
  else if (input.camera === "error") key = "camera-error";
  else if (input.unavailable) key = "unavailable";
  else if (input.preparing && !input.candidate) key = "preparing";
  else if (input.candidate && (input.handsVisible || input.motionReason === "ready")) key = "checking-sign";
  else if (!input.handsVisible) key = "waiting-for-hands";
  else if (input.motionReason === "moving") key = "following-movement";
  else if (input.bufferSize < 10) key = "building-context";
  else key = "no-confident-match";
  return { key, ...LABELS[key] };
}
