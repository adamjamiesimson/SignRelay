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

  const TWO = { chromeArgs: ["--use-fake-device-for-media-stream=device-count=2"] };
  const using = app => app.evaluate("document.querySelector('video').srcObject?.getVideoTracks()[0]?.label ?? null");
  const cameraList = "document.querySelector('.select-field select')";
  check("another camera can be chosen without losing a word, and is remembered", { app: TWO }, async app => {
    await app.start(); await app.add("Hello"); await app.suggest("Yes");
    const first = await using(app); await until(() => app.evaluate(`${cameraList}?.options.length === 2`), "Two cameras are connected and there is no way to choose");
    await app.evaluate(`(() => { const s = ${cameraList}; s.value = [...s.options].find(o => o.value !== s.value).value; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await until(async () => { const now = await using(app); return now && now !== first; }, "The camera did not change"); const second = await using(app);
    assert.equal(await app.evaluate("window.__qa.liveTracks()"), 1, "The first camera is still on"); assert.equal(await app.camera(), "active");
    assert.deepEqual([await app.words(), await app.waiting()], [["Hello"], ["Yes"]]);
    const frames = await app.evaluate("window.__qa.frames"); await until(async () => await app.evaluate("window.__qa.frames") > frames + 5, "Recognition did not go on");
    await app.reload(); await app.click("Start signing"); await app.active(); assert.equal(await using(app), second, "The choice was not remembered");
    // The button on the picture goes to the next one.
    await app.evaluate("[...document.querySelectorAll('.stage-button')].find(b => /^Use /.test(b.title)).click()"); await until(async () => await using(app) === first, "The button did not switch");
  });
  check("a chosen camera that is gone is replaced by another one, with a note", { app: TWO }, async app => {
    await app.open(); await app.evaluate("localStorage.setItem('signrelay.camera.v1', JSON.stringify({ id: 'unplugged', label: 'Desk camera' }))"); await app.reload();
    await app.click("Start signing"); await app.active(); assert.ok(await using(app));
    await until(() => app.sees("/usual camera is not connected/"), "Nothing says that this is another camera");
  });
  check("a camera that can't be opened leaves the current one running", { app: TWO }, async app => {
    await app.start(); const first = await using(app); await until(() => app.evaluate(`${cameraList}?.options.length === 2`), "No choice");
    await app.evaluate(`(() => { const s = ${cameraList}, other = [...s.options].find(o => o.value !== s.value).value; const get = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      MediaDevices.prototype.getUserMedia = c => c.video.deviceId?.exact === other ? Promise.reject(new DOMException('busy', 'NotReadableError')) : get(c); s.value = other; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await until(() => app.sees("/could not be used/"), "A failed change was silent"); assert.equal(await using(app), first); assert.equal(await app.camera(), "active"); assert.equal(await app.evaluate("window.__qa.liveTracks()"), 1);
  });
  check("a camera taken by a call is explained and comes back by itself", async app => {
    await app.start(); await app.add("Hello");
    await app.evaluate("void Object.defineProperty(document.querySelector('video').srcObject.getVideoTracks()[0], 'muted', { configurable: true, get: () => window.__muted ?? true }); void Object.defineProperty(HTMLMediaElement.prototype, 'currentTime', { configurable: true, get: () => window.__muted === false ? performance.now() / 1000 : 5 })");
    await until(() => app.sees("/another app or a call is using the camera/i"), "Nothing explains the still picture"); await pause(9500);
    assert.equal(await app.camera(), "active", "Gave up on a camera that was only borrowed");
    await app.evaluate("window.__muted = false"); await until(async () => !(await app.sees("/another app or a call/i")), "The explanation stays"); assert.deepEqual(await app.words(), ["Hello"]);
  });
  check("waking from sleep is not mistaken for a broken camera", { app: { init: "(() => { const native = requestAnimationFrame; let held = []; window.requestAnimationFrame = run => window.__asleep ? held.push(run) : native(run); window.__wake = () => { window.__asleep = false; const all = held; held = []; all.forEach(run => native(run)); }; })()" } }, async app => {
    await app.start(); await app.add("Hello");
    await app.evaluate("(() => { window.__asleep = true; const at = document.querySelector('video').currentTime; Object.defineProperty(HTMLMediaElement.prototype, 'currentTime', { configurable: true, get: () => window.__late ? performance.now() / 1000 : at }); })()"); await pause(9000);
    await app.evaluate("setTimeout(() => { window.__late = true; }, 1500); window.__wake()"); await pause(2500);
    assert.equal(await app.camera(), "active"); assert.deepEqual(await app.words(), ["Hello"]);
  });
  check("words that waited when the tab was hidden can be brought back", async app => {
    await app.start(); await app.suggest("Hello"); await app.emit("Yes"); await pause(100);
    await app.evaluate("(() => { window.__hidden = true; Object.defineProperty(document, 'hidden', { configurable: true, get: () => window.__hidden }); document.dispatchEvent(new Event('visibilitychange')); })()"); await pause(200);
    await app.evaluate("window.__hidden = false; document.dispatchEvent(new Event('visibilitychange'))");
    await until(() => app.sees("/2 words were waiting when you left/"), "The words vanished without a message"); assert.deepEqual(await app.words(), []);
    await app.click("Bring them back"); await until(async () => (await app.waiting()).join() === "Hello,Yes", "The words did not come back");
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
