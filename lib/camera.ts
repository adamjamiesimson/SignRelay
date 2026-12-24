/** Which camera to use, and how to get it back. Browsers name cameras only after permission was given. */
export const CAMERA_KEY = "signrelay.camera.v1";
export type Camera = { id: string; label: string };
export type Facing = "user" | "environment";

export function loadCameraChoice(): Camera | null {
  try {
    const value = JSON.parse(localStorage.getItem(CAMERA_KEY) ?? "null");
    return value && typeof value.id === "string" && value.id && typeof value.label === "string" ? { id: value.id.slice(0, 300), label: value.label.slice(0, 200) } : null;
  } catch { return null; }
}
export function saveCameraChoice({ id, label }: Camera) {
  try { localStorage.setItem(CAMERA_KEY, JSON.stringify({ id, label })); } catch { /* Asked again next time. */ }
}

export async function listCameras(): Promise<Camera[]> {
  try {
    const seen = new Set<string>();
    return (await navigator.mediaDevices.enumerateDevices()).filter(({ kind, deviceId }) => kind === "videoinput" && deviceId && !seen.has(deviceId) && seen.add(deviceId))
      .map(({ deviceId, label }) => ({ id: deviceId, label }));
  } catch { return []; }
}

/** Drivers add an identifier in brackets, such as "HD Webcam (04f2:b6dd)". */
export const cameraName = (camera: Camera, index: number) => camera.label.replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)\s*$/i, "").trim() || `Camera ${index + 1}`;
export function facingOf(label: string): Facing | null {
  return /\b(back|rear|environment|world)\b/i.test(label) ? "environment" : /\b(front|user|facetime|selfie)\b/i.test(label) ? "user" : null;
}

/** What the switch button goes to: on a phone the other side, whose first camera is the ordinary one of several lenses; otherwise the next camera. */
export function nextCamera(cameras: readonly Camera[], currentId: string | null): Camera | null {
  if (cameras.length < 2) return null;
  const at = cameras.findIndex(({ id }) => id === currentId), facing = at < 0 ? null : facingOf(cameras[at].label);
  return (facing && cameras.find(({ label }) => { const other = facingOf(label); return other !== null && other !== facing; })) || cameras[(at + 1) % cameras.length];
}

const missing = (error: unknown) => error instanceof Error && ["OverconstrainedError", "NotFoundError", "DevicesNotFoundError"].includes(error.name);
export type OpenCamera = { stream: MediaStream; id: string | null; facing: Facing | null; /** The camera someone chose is not there, so this is another one. */ fellBack: boolean };

/** Open the chosen camera, or the one facing the person when there is no choice or it is gone. */
export async function openCamera(size: MediaTrackConstraints, choice: Camera | null): Promise<OpenCamera> {
  const open = (device: MediaTrackConstraints) => navigator.mediaDevices.getUserMedia({ video: { ...device, ...size }, audio: false });
  const standard = () => open({ facingMode: "user" });
  const known = (cameras: Camera[]) => choice && (cameras.find(({ id }) => id === choice.id) ?? cameras.find(({ label }) => label !== "" && label === choice.label));
  const describe = (stream: MediaStream, fellBack: boolean): OpenCamera => {
    const track = stream.getVideoTracks()[0], settings = track?.getSettings?.() ?? {};
    return { stream, id: settings.deviceId ?? null, facing: settings.facingMode === "environment" || settings.facingMode === "user" ? settings.facingMode : facingOf(track?.label ?? ""), fellBack };
  };
  if (!choice) return describe(await standard(), false);
  // Some browsers give a camera a new ID on every visit, so its name counts too, as soon as names are given.
  const before = known(await listCameras());
  try { return describe(await open({ deviceId: { exact: before?.id ?? choice.id } }), false); }
  catch (error) { if (!missing(error)) throw error; }
  const stream = await standard(), after = known(await listCameras());
  if (!after || after.id === stream.getVideoTracks()[0]?.getSettings?.().deviceId) return describe(stream, !after);
  stream.getTracks().forEach(track => track.stop()); // Phones open one camera at a time.
  return describe(await open({ deviceId: { exact: after.id } }).catch(standard), false);
}
