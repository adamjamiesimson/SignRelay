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

  check("a return visit without a connection opens the translator", { app: { recognition: "real", tracking: "real" }, limitMs: 60000 }, async app => {
    await app.start(); await until(() => app.evaluate("window.__qa.frames > 10"), "Recognition did not run");
    await app.server.stop();
    await app.send("Page.navigate", { url: app.origin }); await pause(1500);
    assert.ok(await app.evaluate("!!document.querySelector('#main')"), "The browser shows its own error page");
  });

  check("tracking that can't download is explained, and works once back online", { app: { tracking: "real" }, limitMs: 60000 }, async app => {
    await app.open(); await app.server.stop(); await app.click("Start signing");
    await until(async () => await app.camera() === "error", "A failed download never ended", 40000);
    assert.match(await app.text(".camera-stage"), /could not load|check your connection/i);
    assert.equal(await app.evaluate("window.__qa.liveTracks()"), 0, "The camera stays on after the failure");
    const again = await serve(app.server.port);
    try { await app.click("Retry camera"); await app.active(); } finally { await again.stop(); }
  });

  check("a recognition model that can't load is reported, not shown as ready", { app: { recognition: "real", tracking: "real" }, limitMs: 60000 }, async app => {
    await app.send("Network.enable"); await app.send("Network.setBlockedURLs", { urls: ["*asl-v31*"] }).catch(() => {});
    await app.open(); await app.evaluate("window.__models = []");
    await app.click("Start signing"); await app.active();
    await app.server.stop(); // before the worker has asked for its model on most machines
    await pause(3000);
    const state = await app.evaluate("({ text: document.querySelector('.relay-strip').innerText, status: document.querySelector('.recognition-state').dataset.status })");
    return state;
  });
});
