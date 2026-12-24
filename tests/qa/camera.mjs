// The camera is the part most likely to fail on real machines, and the part
// people are most worried about. It must fail clearly, recover, and let go.
import { area } from "./suite.mjs";
import { assert, pause, until } from "./harness.mjs";

const stage = app => app.evaluate("document.querySelector('.camera-stage')?.innerText ?? ''");
const status = app => app.evaluate("document.querySelector('.recognition-state')?.dataset.status ?? null");
const ACTIVE = /waiting-for-hands|building-context|following-movement|checking-sign|no-confident-match/;

export default area("camera", check => {
  for (const [name, camera, words] of [
    ["NotAllowedError", "denied", /blocked|denied/i], ["NotFoundError", "error", /no camera was found/i], ["NotReadableError", "error", /busy/i],
    ["OverconstrainedError", "error", /could not start/i], ["AbortError", "error", /could not start/i], ["SecurityError", "error", /could not start/i],
  ]) check(`${name} is explained, and retry works`, async app => {
    await app.open(); await app.evaluate(`window.__qa.cameraError = '${name}'`);
    await app.click("Start signing");
    await until(async () => await app.camera() === camera, `${name} did not end in the ${camera} state`);
    assert.match(await stage(app), words);
    assert.doesNotMatch(await status(app), ACTIVE);
    await app.evaluate("window.__qa.cameraError = null");
    await app.click("Retry camera"); await app.active();
    assert.equal(await app.evaluate("window.__qa.liveTracks()"), 1);
  });

  check("a camera unplugged while signing is reported, and restarts", async app => {
    await app.start();
    await app.evaluate("window.__qa.tracks.at(-1).stop()");
    await until(async () => await app.camera() === "error", "A dead camera track was not noticed");
    assert.match(await stage(app), /disconnected/i);
    assert.doesNotMatch(await status(app), ACTIVE);
    await app.click("Retry camera"); await app.active();
    assert.equal(await app.evaluate("window.__qa.liveTracks()"), 1);
  });

  check("a frozen camera is reported within ten seconds", async app => {
    await app.start();
    // The track stays live but no new picture arrives, as with some drivers after sleep.
    await app.evaluate("(() => { const v = document.querySelector('video'); Object.defineProperty(v, 'currentTime', { get: () => 1 }); })()");
    await until(async () => await app.camera() === "error", "A frozen camera still counts as active", 11000);
    assert.match(await stage(app), /stopped sending video/i);
    assert.equal(await app.evaluate("window.__qa.liveTracks()"), 0);
  });

  check("two seconds without frames does not end the session", async app => {
    await app.start();
    await app.evaluate("(() => { const v = document.querySelector('video'); Object.defineProperty(v, 'currentTime', { configurable: true, get: () => 1 }); setTimeout(() => { delete v.currentTime; }, 2000); })()");
    await pause(2600);
    assert.equal(await app.camera(), "active");
    const before = await app.evaluate("window.__qa.frames");
    await until(async () => await app.evaluate("window.__qa.frames") > before, "Frames did not resume");
  });

  check("a permission prompt left open can be cancelled, and a late grant is released", async app => {
    await app.open();
    await app.evaluate("(() => { const n = navigator.mediaDevices.getUserMedia; navigator.mediaDevices.getUserMedia = c => new Promise(r => { window.__grant = () => n(c).then(r); }); })()");
    await app.click("Start signing");
    await until(async () => await app.camera() === "requesting", "Not waiting for permission");
    await app.click("Cancel");
    assert.equal(await app.camera(), "idle");
    await app.evaluate("window.__grant()");
    await until(() => app.evaluate("window.__qa.tracks.length === 1 && window.__qa.liveTracks() === 0"), "A camera granted after Cancel stayed on");
  });

  check("ten quick start and stop cycles leave no camera or worker behind", async app => {
    await app.start();
    for (let i = 0; i < 10; i++) { await app.click("Pause camera"); assert.equal(await app.evaluate("window.__qa.liveTracks()"), 0); await app.click("Start camera"); await app.active(); }
    assert.deepEqual(await app.evaluate("[window.__qa.liveTracks(), window.__qa.alive('recognition.worker')]"), [1, 1]);
    assert.ok(await app.evaluate("window.__qa.alive('asl-v3-tracker')") <= 2);
    await app.click("Pause camera");
    assert.deepEqual(await app.evaluate("[window.__qa.liveTracks(), window.__qa.alive('asl-v3-tracker')]"), [0, 0]);
  });

  check("leaving for the start page turns the camera off", async app => {
    await app.start(); await app.click("SignRelay, back to the start page");
    await until(() => app.evaluate("window.__qa.liveTracks() === 0"), "The camera is on behind the start page");
  });

  check("a hidden tab stops recognition, and a long absence turns the camera off", { app: {
    // Long timers run 40 times faster, so a minute away takes 1.5 s here.
    init: "(() => { const native = setTimeout; window.setTimeout = (run, ms, ...rest) => native(run, ms >= 30000 ? ms / 40 : ms, ...rest); })()",
  } }, async app => {
    await app.start(); await app.suggest("Hello");
    await app.evaluate("(() => { window.__hidden = true; Object.defineProperty(document, 'hidden', { configurable: true, get: () => window.__hidden }); Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => window.__hidden ? 'hidden' : 'visible' }); document.dispatchEvent(new Event('visibilitychange')); })()");
    await until(async () => !(await app.evaluate("!!document.querySelector('.relay-decision')")), "A suggestion survived the hidden tab");
    const frames = await app.evaluate("window.__qa.frames"); await pause(700);
    assert.ok(await app.evaluate("window.__qa.frames") <= frames + 1, "Frames were analysed in a hidden tab");
    await until(() => app.evaluate("window.__qa.liveTracks() === 0"), "The camera is still on long after the tab was hidden", 8000);
  });

  check("a computer without WebGL can still sign, or is told why it can't", { app: { tracking: "real", chromeArgs: ["--disable-gpu", "--disable-3d-apis", "--disable-software-rasterizer"] }, limitMs: 60000 }, async app => {
    await app.open(); await app.click("Start signing");
    await until(async () => ["error", "active"].includes(await app.camera()), "The camera never settled", 40000);
    await until(async () => await app.camera() === "error" || await app.evaluate("window.__qa.frameTimes.length >= 10"), "Neither tracking nor an error", 20000);
    if (await app.camera() === "active") return { tracking: "works without WebGL", frames: await app.evaluate("window.__qa.frameTimes.length") };
    const text = await stage(app);
    assert.match(text, /webgl|graphics|hardware acceleration/i, `The page only says: ${text.replace(/\s+/g, " ")}`);
  });

  check("a second camera can be chosen", { defect: "QA-013", app: { chromeArgs: ["--use-fake-device-for-media-stream=device-count=2"] } }, async app => {
    await app.start();
    assert.equal(await app.evaluate("navigator.mediaDevices.enumerateDevices().then(d => d.filter(x => x.kind === 'videoinput').length)"), 2);
    await app.click("Settings");
    await until(() => app.evaluate("[...document.querySelectorAll('dialog select, dialog [role=radiogroup], dialog button')].some(e => /camera/i.test(e.getAttribute('aria-label') ?? '') || /switch camera/i.test(e.textContent))"), "Two cameras are connected and there is no way to choose", 1000);
  });

  check("the preview keeps the camera's shape when the device turns", async app => {
    await app.viewport(390, 844); await app.start();
    const ratio = () => app.evaluate("(() => { const v = document.querySelector('video'), r = v.getBoundingClientRect(); return { box: r.width / r.height, video: v.videoWidth / v.videoHeight, fit: getComputedStyle(v).objectFit, left: r.left, right: innerWidth - r.right }; })()");
    for (const [w, h] of [[390, 844], [844, 390]]) {
      await app.viewport(w, h, true); await pause(150);
      const r = await ratio();
      assert.ok(r.left >= -1 && r.right >= -1, `The preview leaves the screen at ${w}x${h}`);
      assert.ok(Math.abs(r.box - r.video) < 0.02 || ["cover", "contain"].includes(r.fit), "The picture is stretched");
      assert.equal(await app.camera(), "active");
    }
  });
});
