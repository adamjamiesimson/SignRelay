import { afterEach, describe, expect, it, vi } from "vitest";
import { cameraName, facingOf, loadCameraChoice, nextCamera, openCamera, saveCameraChoice } from "../lib/camera";

const fail = (name: string) => Object.assign(new Error(name), { name });
type Device = { id: string; label: string; facing?: string };
/** Labels stay empty until a camera has been opened, as in browsers without a stored permission. */
function browser(devices: Device[], { labels = true, denied = false } = {}) {
  const opened: string[] = [], stopped: string[] = [];
  let open = 0, most = 0;
  vi.stubGlobal("navigator", { mediaDevices: {
    enumerateDevices: async () => devices.map(({ id, label }) => ({ kind: "videoinput", deviceId: id, label: labels || opened.length ? label : "" })),
    getUserMedia: async ({ video }: { video: { deviceId?: { exact: string } } }) => {
      if (denied) throw fail("NotAllowedError");
      const device = video.deviceId ? devices.find(({ id }) => id === video.deviceId!.exact) : devices[0];
      if (!device) throw fail(video.deviceId ? "OverconstrainedError" : "NotFoundError");
      opened.push(device.id); most = Math.max(most, ++open);
      const track = { label: device.label, getSettings: () => ({ deviceId: device.id, facingMode: device.facing }), stop: () => { open--; stopped.push(device.id); } };
      return { getTracks: () => [track], getVideoTracks: () => [track] };
    } } });
  return { opened, stopped, most: () => most };
}
afterEach(() => vi.unstubAllGlobals());
const A = { id: "a", label: "Built-in" }, B = { id: "b", label: "USB camera" };

describe("opening the chosen camera", () => {
  it("opens the one that was chosen", async () => {
    browser([A, B]); expect(await openCamera({}, B)).toMatchObject({ id: "b", fellBack: false });
  });
  it("uses another one, and says so, when the chosen one is gone", async () => {
    browser([A]); expect(await openCamera({}, B)).toMatchObject({ id: "a", fellBack: true });
  });
  it("finds it by name when the browser has given it a new identifier", async () => {
    browser([A, { ...B, id: "new" }]); expect(await openCamera({}, B)).toMatchObject({ id: "new", fellBack: false });
  });
  it("finds it by name once names are given, with one camera open at a time", async () => {
    const seen = browser([A, { ...B, id: "new" }], { labels: false });
    expect(await openCamera({}, B)).toMatchObject({ id: "new", fellBack: false });
    expect(seen.opened).toEqual(["a", "new"]); expect(seen.stopped).toEqual(["a"]); expect(seen.most()).toBe(1);
  });
  it("does not ask twice after a refusal", async () => {
    browser([A, B], { denied: true });
    const ask = vi.spyOn(navigator.mediaDevices, "getUserMedia");
    await expect(openCamera({}, B)).rejects.toThrow("NotAllowedError"); expect(ask).toHaveBeenCalledTimes(1);
  });
  it("knows which way it looks", async () => {
    browser([{ ...A, facing: "environment" }]); expect((await openCamera({}, null)).facing).toBe("environment");
    browser([{ id: "x", label: "camera2 0, facing back" }]); expect((await openCamera({}, null)).facing).toBe("environment");
    browser([A]); expect((await openCamera({}, null)).facing).toBeNull();
  });
});

describe("choosing another camera", () => {
  const phone = [{ id: "1", label: "camera2 1, facing front" }, { id: "2", label: "camera2 0, facing back" }, { id: "3", label: "camera2 2, facing back" }];
  it("goes from front to back and to front again on a phone with several lenses", () => {
    expect(nextCamera(phone, "1")?.id).toBe("2"); expect(nextCamera(phone, "2")?.id).toBe("1"); expect(nextCamera(phone, "3")?.id).toBe("1");
  });
  it("goes round the webcams of a computer, and offers nothing with one", () => {
    expect(nextCamera([A, B], "a")?.id).toBe("b"); expect(nextCamera([A, B], "b")?.id).toBe("a"); expect(nextCamera([A], "a")).toBeNull(); expect(nextCamera([A, B], null)?.id).toBe("a");
  });
  it("shows names without driver codes, and numbers without names", () => {
    expect(cameraName({ id: "x", label: "HD Webcam (04f2:b6dd)" }, 0)).toBe("HD Webcam"); expect(cameraName({ id: "x", label: "" }, 1)).toBe("Camera 2");
    expect(facingOf("Background Studio")).toBeNull();
  });
  it("remembers the choice and ignores damaged storage", () => {
    const values: Record<string, string> = {};
    vi.stubGlobal("localStorage", { getItem: (key: string) => values[key] ?? null, setItem: (key: string, value: string) => { values[key] = value; } });
    saveCameraChoice(B); expect(loadCameraChoice()).toEqual(B);
    for (const damaged of ["{", "[]", "{\"id\":\"\"}", "{\"id\":1,\"label\":2}"]) { values["signrelay.camera.v1"] = damaged; expect(loadCameraChoice()).toBeNull(); }
  });
});
