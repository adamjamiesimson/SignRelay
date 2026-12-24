// Hours in miniature: one long session, and the same actions many times.
// QA_SOAK_MINUTES sets the length of the long session (default 3; the audit used 60).
// Start and stop no other Chrome meanwhile: they share program files, and when one closes, about 110 MB of
// them are counted for the others. That looks like growth, or hides it.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { area } from "./suite.mjs";
import { assert, pause, until } from "./harness.mjs";

const minutes = Number(process.env.QA_SOAK_MINUTES ?? 3);
const camera = process.env.QA_CAMERA ? [`--use-file-for-fake-video-capture=${process.env.QA_CAMERA}`] : [];
const reading = async app => {
  await app.evaluate("window.__qa.forget()"); 
  for (let i = 0; i < 3; i++) { await app.send("HeapProfiler.collectGarbage").catch(() => {}); await pause(200); }
  const counters = await app.send("Memory.getDOMCounters");
  const page = await app.evaluate("({ heap: performance.memory.usedJSHeapSize, workers: window.__qa.workers.filter(w => w.alive).length, tracks: window.__qa.liveTracks(), frames: window.__qa.frames, tracking: window.__qa.trackingMs.slice(-300), storage: Object.values(localStorage).join('').length, words: document.querySelectorAll('.transcript-entry').length, errors: window.__qa.errors.length })");
  const sorted = page.tracking.sort((a, b) => a - b);
  return { heap_mb: Number((page.heap / 1048576).toFixed(1)), chrome_mb: app.memoryMb(), nodes: counters.nodes, listeners: counters.jsEventListeners, workers: page.workers, tracks: page.tracks,
    frames: page.frames, tracking_p50: Math.round(sorted[sorted.length >> 1] ?? 0), tracking_p95: Math.round(sorted[Math.floor(sorted.length * .95)] ?? 0), storage: page.storage, words: page.words, errors: page.errors };
};
/** Growth per hour, from the middle third of the session to the last. Chrome's memory rises in steps to a
 * plateau, with single low readings, and a straight line through that reports growth where there is none. */
const growthPerHour = (rows, key) => {
  const third = Math.floor(rows.length / 3), middle = value => { const sorted = value.map(r => r[key]).sort((a, b) => a - b); return sorted[sorted.length >> 1]; };
  return third < 3 ? 0 : (middle(rows.slice(-third)) - middle(rows.slice(-2 * third, -third))) / (rows.at(-1).minute / 3) * 60;
};

export default area("soak", check => {
  check(`${minutes} minutes of continuous recognition`, { app: { recognition: "real", tracking: "real", chromeArgs: camera, cores: 2 }, limitMs: minutes * 60000 + 120000 }, async (app, { out }) => {
    await app.start(); await app.autoSpeak(true);
    const rows = [], started = Date.now(), step = Math.max(10, minutes) * 1000;
    while (Date.now() - started < minutes * 60000) {
      const next = Date.now() + step;
      while (Date.now() < next) { await app.evaluate("document.querySelector('.relay-decision .primary')?.click()"); await pause(500); }
      rows.push({ minute: Number(((Date.now() - started) / 60000).toFixed(2)), ...await reading(app) });
      writeFileSync(join(out, "soak.json"), JSON.stringify(rows, null, 1));
    }
    const last = rows.at(-1);
    const growth = { chrome_mb_per_hour: Math.round(growthPerHour(rows, "chrome_mb")), heap_mb_per_hour: Number((growthPerHour(rows, "heap_mb")).toFixed(1)) };
    assert.equal(await app.camera(), "active"); assert.equal(last.tracks, 1); assert.equal(last.errors, 0); assert.equal(last.workers, rows[0].workers, "The number of workers changed");
    if (minutes >= 10) assert.ok(growth.chrome_mb_per_hour < 150 && growth.heap_mb_per_hour < 30, JSON.stringify(growth));
    return { ...growth, first: rows[0], last };
  });

  check("repeated actions leave nothing behind", { app: { tracking: "real", recognition: "real" }, limitMs: 240000 }, async app => {
    const cycle = {
      camera: async () => { await app.click("Pause camera"); await app.click("Start camera"); await app.active(); },
      language: async () => { await app.language("bsl"); await pause(300); await app.language("asl"); await app.active(); },
      introduction: async () => { await app.click("Replay the introduction"); await until(() => app.has("Close introduction"), "Not open"); await pause(200); await app.click("Close introduction"); await until(() => app.has("Settings"), "Not closed"); },
      start_page: async () => { await app.click("SignRelay, back to the start page"); await app.click("Start signing"); await app.active(); },
    };
    await app.start(); const result = {};
    for (const [name, act] of Object.entries(cycle)) {
      // Pictures in flight move the count of listeners by up to 115 while the camera runs. With the camera off it is exact.
      const settled = async () => { await app.click("Pause camera"); await pause(1500); const seen = await reading(app); await app.click("Start camera"); await app.active(); return seen; };
      for (let i = 0; i < 3; i++) await act(); const before = await settled();
      for (let i = 0; i < 12; i++) await act(); const after = await settled();
      result[name] = { heap_mb: [before.heap_mb, after.heap_mb], chrome_mb: [before.chrome_mb, after.chrome_mb], nodes: [before.nodes, after.nodes], listeners: [before.listeners, after.listeners], workers: [before.workers, after.workers] };
      assert.equal(after.tracks, 0, `${name}: the camera is still on`); assert.ok(after.workers <= before.workers, `${name}: workers ${before.workers} → ${after.workers}`);
      assert.ok(after.listeners - before.listeners < 15, `${name}: listeners ${before.listeners} → ${after.listeners}`);
      assert.ok(after.heap_mb - before.heap_mb < 8, `${name}: heap ${before.heap_mb} → ${after.heap_mb} MB`);
    }
    return result;
  });
});
