// Timings on this computer, with fewer cores and a slower network standing in
// for modest hardware. They are not measurements of a physical laptop or phone.
// QA_CAMERA=/path/reel.y4m plays a recording as the camera (docs/qa/PERFORMANCE_BASELINE.md).
import { area } from "./suite.mjs";
import { assert, pause, until } from "./harness.mjs";

const camera = process.env.QA_CAMERA ? [`--use-file-for-fake-video-capture=${process.env.QA_CAMERA}`] : [];
const real = extra => ({ recognition: "real", tracking: "real", path: "/?perf", chromeArgs: camera, ...extra });
const at = (list, q) => [...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * q))];
const round = (value, digits = 0) => Number(value.toFixed(digits));
const OBSERVE = "window.__long = []; new PerformanceObserver(l => window.__long.push(...l.getEntries().map(e => [e.startTime, e.duration]))).observe({ type: 'longtask', buffered: true }); window.__lcp = 0; new PerformanceObserver(l => { window.__lcp = l.getEntries().at(-1).startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });";
const modelReady = app => app.evaluate("/Model ready/.test(document.querySelector('[data-perf-stages]')?.textContent ?? '')");

async function session(app, seconds = 20) {
  const opened = Date.now(); await app.open(); const interactive = Date.now() - opened;
  const paint = await app.evaluate("({ lcp: window.__lcp, fcp: performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? null })");
  const started = Date.now(); await app.click("Start signing"); await app.active(); const cameraMs = Date.now() - started;
  await until(() => modelReady(app), "Recognition never became ready", 120000); const recognitionMs = Date.now() - started;
  await pause(1500); await app.evaluate("window.__qa.trackingMs.length = window.__qa.frameTimes.length = window.__long.length = 0");
  const from = Date.now(); await pause(seconds * 1000); const took = (Date.now() - from) / 1000;
  const m = await app.evaluate("({ tracking: window.__qa.trackingMs, times: window.__qa.frameTimes, long: window.__long.map(l => l[1]), perf: document.querySelector('[data-perf-stages]').textContent, heap: performance.memory.usedJSHeapSize, workers: window.__qa.workers.filter(w => w.alive).length, cores: navigator.hardwareConcurrency, suggestions: window.__qa.suggestions ?? [] })");
  const gaps = m.times.slice(1).map((t, i) => t - m.times[i]);
  const own = app.server.log ?? [];
  return { cores: m.cores, first_paint_ms: round(paint.fcp ?? 0), largest_paint_ms: round(paint.lcp), interactive_ms: interactive, camera_ready_ms: cameraMs, recognition_ready_ms: recognitionMs,
    frames_per_second: round(m.tracking.length / took, 1), tracking_ms_p50: round(at(m.tracking, .5)), tracking_ms_p95: round(at(m.tracking, .95)), frame_gap_ms_p95: round(at(gaps, .95)),
    recognition: m.perf.match(/runs [^·]+/)?.[0].trim(), suggestions: m.suggestions.map(s => s.text), long_tasks: m.long.length, blocked_ms_per_minute: round(m.long.reduce((n, d) => n + Math.max(0, d - 50), 0) / took * 60),
    page_heap_mb: round(m.heap / 1048576), chrome_mb: app.memoryMb(), workers: m.workers, ...(own.length ? { downloaded_mb: round(own.reduce((n, r) => n + r.bytes, 0) / 1048576, 1) } : {}) };
}

export default area("performance", check => {
  for (const cores of [4, 2, 1]) check(`a session with ${cores} processor core${cores > 1 ? "s" : ""}`, { app: real({ cores, init: OBSERVE }), limitMs: 200000 }, async app => {
    const result = await session(app);
    // A sign needs about ten observations; below this rate short signs are lost.
    if (cores >= 2) assert.ok(result.frames_per_second >= 8, JSON.stringify(result));
    return result;
  });
  check("first visit on a 10 Mbit/s connection", { app: real({ relay: true, init: OBSERVE }), limitMs: 200000 }, async app => {
    app.server.rules.push({ match: /./, bytesPerSecond: 1_250_000 });
    return session(app, 5);
  });
  check("no large file is downloaded twice, in one visit or the next", { app: real({ relay: true }), limitMs: 120000 }, async app => {
    const visit = async () => { await app.open(); await app.click("Start signing"); await app.active(); await until(() => modelReady(app), "Not ready", 60000); await pause(1000); };
    const large = () => app.server.log.filter(r => r.bytes > 100000).map(r => r.url), mb = () => Number((app.server.log.reduce((sum, r) => sum + r.bytes, 0) / 1e6).toFixed(1));
    await visit(); const first = large(), firstMb = mb(); await visit(); const all = large();
    assert.deepEqual(all.filter((url, i) => all.indexOf(url) !== i), [], "Downloaded more than once");
    return { first_visit_mb: firstMb, return_visit_mb: Number((mb() - firstMb).toFixed(1)), large_files: first.length };
  });
});
