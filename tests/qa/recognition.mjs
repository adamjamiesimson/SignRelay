// What the interface does with recognition results, including late, stale and
// failed ones. Worker messages are controlled: nothing here measures accuracy.
import { area } from "./suite.mjs";
import { assert, pause, until } from "./harness.mjs";

export default area("recognition", check => {
  check("results from before a camera restart are ignored", async app => {
    await app.start(); await app.suggest("Old");
    const old = await app.evaluate("window.__qa.workers.find(w => w.url.includes('recognition')).session");
    await app.click("Pause camera"); await app.click("Start camera"); await app.active();
    await app.evaluate(`window.__qa.emit('Late', { session: ${old} })`); await pause(150);
    assert.equal(await app.evaluate("!!document.querySelector('.relay-decision')"), false);
  });

  check("results after the camera stops are ignored", async app => {
    await app.start();
    const session = await app.evaluate("window.__qa.workers.find(w => w.url.includes('recognition')).session");
    await app.click("Pause camera");
    await app.evaluate(`window.__qa.emit('Ghost', { session: ${session} }); window.__qa.emit('Ghost', { session: ${session}, type: 'confirmed', source: 'personal' }); window.__qa.emit('Ghost')`); await pause(200);
    assert.equal(await app.evaluate("!!document.querySelector('.relay-decision')"), false);
    assert.deepEqual(await app.words(), []);
  });

  for (const [language, source, what] of [["asl", "personal", "a personal sign"], ["bsl", "model", "a BSL model word"], ["isl", "model", "an ISL model word"], ["lse", "model", "an LSE model word"], ["psl", "model", "a PSL model word"]])
    check(`${what} waits for the person before it is added or spoken`, { app: { tracking: language === "asl" ? "controlled" : "real" }, defect: "QA-003" }, async app => {
      await app.start({ language }); await app.autoSpeak(true);
      await app.evaluate(`window.__qa.emit('Hospital', { type: 'confirmed', source: '${source}' })`); await pause(400);
      assert.deepEqual({ transcript: await app.words(), heard: await app.heard() }, { transcript: [], heard: [] }, "Added and spoken with no decision by the person signing");
    });

  check("a second sign does not silently replace an undecided one", { defect: "QA-008" }, async app => {
    await app.start(); await app.suggest("Yes"); await app.suggest("No");
    assert.ok(await app.sees("/\\bYes\\b/"), "“Yes” disappeared without being added or rejected");
  });

  check("a stalled worker is restarted and says so", { limitMs: 40000 }, async app => {
    await app.start(); await app.evaluate("window.__qa.recognitionStalls = true");
    await until(() => app.evaluate("window.__qa.workers.filter(w => w.url.includes('recognition')).length >= 2"), "A silent worker was not replaced", 14000);
    await app.evaluate("window.__qa.recognitionStalls = false");
    const frames = await app.evaluate("window.__qa.frames");
    await until(async () => await app.evaluate("window.__qa.frames") > frames + 5, "Recognition did not resume");
    assert.equal(await app.evaluate("window.__qa.alive('recognition.worker')"), 1);
  });

  check("a worker that can't start is reported with a way to restart", async app => {
    await app.open(); await app.evaluate("window.__qa.failWorker = 'recognition.worker'");
    await app.click("Start signing");
    await until(() => app.has("Restart recognition"), "No way to restart recognition");
    assert.equal(await app.evaluate("document.querySelector('.recognition-state').dataset.status") === "waiting-for-hands", false, "The page claims to be ready while recognition is down");
    await app.evaluate("window.__qa.failWorker = null");
    await app.active(); await app.click("Restart recognition");
    await until(async () => !(await app.has("Restart recognition")), "Restarting did not work");
  });

  check("a suggestion is offered on its own again after it was rejected", async app => {
    await app.start(); await app.suggest("Hello"); await app.click("Not this"); await app.suggest("Hello"); await app.click("Add to transcript: Hello");
    assert.deepEqual(await app.words(), ["Hello"]);
  });

  check("suggestions made during the introduction do not surface after it", async app => {
    await app.start(); await app.click("Replay the introduction");
    await until(() => app.evaluate("!!document.querySelector('.guide')"), "The introduction did not open");
    await app.evaluate("window.__qa.emit('Stale')"); await pause(100);
    await app.click("Close introduction");
    await until(() => app.evaluate("!document.querySelector('.guide')"), "The introduction did not close"); await pause(700);
    assert.equal(await app.evaluate("!!document.querySelector('.relay-decision')"), false, "An old, unseen suggestion appears as if it had just been signed");
  });
});
