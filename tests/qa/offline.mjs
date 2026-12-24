// Lost, slow and interrupted connections. "Offline" here means the server is
// stopped, so nothing depends on browser emulation that skips workers.
import { area } from "./suite.mjs";
import { assert, pause, serve, until } from "./harness.mjs";

export default area("offline", check => {
  check("losing the connection while signing changes nothing", { app: { recognition: "real", tracking: "real" }, limitMs: 60000 }, async app => {
    await app.start(); await until(() => app.evaluate("window.__qa.frames > 20"), "Recognition did not run");
    await app.server.stop();
    const before = await app.evaluate("window.__qa.frames"); await until(async () => await app.evaluate("window.__qa.frames") > before + 20, "Frames stopped");
    await app.add("Hello"); assert.deepEqual(await app.words(), ["Hello"]);
    await app.click("Pause camera"); await app.click("Start camera");
    await until(async () => ["active", "error"].includes(await app.camera()), "Restarting offline never settled", 40000);
    return { restart_offline: await app.camera() };
  });

  const kept = (app, language = "ASL") => until(() => app.evaluate(`[...document.querySelectorAll('#settings-offline + p')].some(p => /${language}/.test(p.textContent))`), "The page never said that this language is ready offline", 40000);
  check("a return visit without a connection opens the translator and recognises with what is stored", { app: { recognition: "real", tracking: "real" }, limitMs: 90000 }, async app => {
    await app.start(); await kept(app);
    await app.server.stop();
    await app.send("Page.navigate", { url: app.origin }); await pause(1500);
    assert.ok(await app.evaluate("!!document.querySelector('#main')"), "The browser shows its own error page");
    await app.hydrated(); await app.click("Start signing"); await app.active();
    await until(() => app.evaluate("window.__qa.frames > 20"), "Recognition did not run");
    await until(async () => await app.evaluate("document.querySelector('.recognition-state').dataset.status") === "waiting-for-hands", "Recognition never became ready", 30000);
    // Languages that were never opened are marked, and can't be chosen by mistake.
    await app.evaluate("dispatchEvent(new Event('offline'))"); await app.evaluate("Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false }); dispatchEvent(new Event('offline'))");
    await until(() => app.evaluate("(() => { const o = [...document.querySelectorAll('.workspace-language-switcher option')].find(o => o.value === 'bsl'); return o.disabled && /needs a connection/.test(o.textContent); })()"), "BSL is offered although it can't load");
    for (const path of ["/privacy", "/how-it-works", "/languages"]) { await app.send("Page.navigate", { url: app.origin + path }); await pause(500); assert.ok(await app.evaluate("!!document.querySelector('h1')"), `${path} does not open offline`); }
  });
  check("what is stored for offline use is only this site's own published files", { app: { recognition: "real", tracking: "real" }, limitMs: 90000 }, async app => {
    await app.start(); await app.suggest("Zebrafish"); await app.click("Add to transcript: Zebrafish"); await app.click("Save & clear"); await kept(app);
    const paths = await app.evaluate("(async () => (await Promise.all((await caches.keys()).map(async name => (await (await caches.open(name)).keys()).map(r => new URL(r.url).pathname + new URL(r.url).search)))).flat())()");
    assert.ok(paths.length > 20);
    for (const path of paths) { const answer = await fetch(app.origin + path, { method: "HEAD" }); assert.equal(answer.status, 200, `${path} is not one of the site's files`); }
    await app.click("Settings"); await app.click("Remove downloads");
    await until(() => app.evaluate("caches.keys().then(names => names.length === 0)"), "Removing downloads left some behind");
    assert.equal(await app.evaluate("JSON.parse(localStorage.getItem('signrelay.history.v1')).length"), 1, "Removing downloads removed a transcript");
    await pause(1500); assert.deepEqual(await app.evaluate("caches.keys()"), [], "Something was stored again");
    // Starting the language on the next visit makes it ready again.
    await app.reload(); await app.click("Start signing"); await app.active(); await kept(app);
  });
  check("a download that breaks off carries on where it stopped", { app: { relay: true, recognition: "real", tracking: "real" }, limitMs: 60000 }, async app => {
    const rule = { match: /hand_landmarker/, bytesPerSecond: 8e6, cutAfter: 2e6 }; app.server.rules.push(rule);
    await app.open(); await app.click("Start signing");
    await until(() => app.server.log.some(entry => /hand_landmarker/.test(entry.path ?? entry.url)), "Never requested"); await pause(600); app.server.rules.length = 0;
    await app.active();
  });

  check("tracking that can't download is explained, and works once back online", { app: { tracking: "real" }, limitMs: 60000 }, async app => {
    await app.open(); await app.server.stop(); await app.click("Start signing");
    await until(async () => await app.camera() === "error", "A failed download never ended", 40000);
    assert.match(await app.text(".camera-stage"), /could not load|check your connection/i);
    assert.equal(await app.evaluate("window.__qa.liveTracks()"), 0, "The camera stays on after the failure");
    const again = await serve(app.server.port);
    try { await app.click("Retry camera"); await app.active(); } finally { await again.stop(); }
  });

  const status = app => app.evaluate("({ text: document.querySelector('.relay-strip').innerText.replace(/\\s+/g, ' ').trim(), status: document.querySelector('.recognition-state').dataset.status })");
  check("while the recognition model downloads, the page does not say it is ready", { app: { relay: true, recognition: "real", tracking: "real" }, limitMs: 90000 }, async app => {
    app.server.rules.push({ match: /onnx|ort-wasm.*\.wasm/, delayMs: 15000 });
    await app.start(); await pause(3000);
    const seen = await status(app); assert.notEqual(seen.status, "waiting-for-hands", `Signs made now are lost, and the page says: ${seen.text}`);
    await until(async () => (await status(app)).status === "waiting-for-hands", "Never became ready", 40000);
  });
  for (const language of ["asl", "bsl"]) check(`the page never says ready before the ${language.toUpperCase()} model is there, not even for a moment`, { app: { relay: true, recognition: "real", tracking: "real",
    init: `if (location.protocol.startsWith('http')) localStorage.setItem('signrelay.language.v1', '${language}'); window.__ready = []; new MutationObserver(() => { const status = document.querySelector('.recognition-state')?.dataset.status; if (status === 'waiting-for-hands' && !window.__ready.length) window.__ready.push(Date.now()); }).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-status'] });` }, limitMs: 90000 }, async app => {
    app.server.rules.push({ match: /\.onnx/, delayMs: 8000 });
    await app.open(); await app.click("Start signing"); await app.active();
    await until(() => app.evaluate("window.__ready.length > 0"), "Never became ready", 60000);
    const asked = app.server.log.find(({ url }) => /\.onnx/.test(url)).at, ready = await app.evaluate("window.__ready[0]");
    assert.ok(ready - asked >= 8000, `Said ready ${ready - asked} ms after the model was asked for, which takes 8000 ms`);
    return { model_took_at_least_ms: 8000, ready_after_ms: ready - asked };
  });
  check("a recognition model that can't load is reported, not shown as ready", { app: { relay: true, recognition: "real", tracking: "real" }, limitMs: 60000 }, async app => {
    app.server.rules.push({ match: /onnx/, status: 503 });
    await app.start(); await until(async () => /could not/.test((await status(app)).text), "Nothing says that the model failed", 20000);
    assert.notEqual((await status(app)).status, "waiting-for-hands", (await status(app)).text);
  });
});
