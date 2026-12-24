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
    assert.deepEqual(await app.waiting(), ["Old"], "Only the word that was already waiting may still be there");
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
    check(`${what} waits for the person before it is added or spoken`, { app: { tracking: language === "asl" ? "controlled" : "real" } }, async app => {
      await app.start({ language }); await app.autoSpeak(true);
      await app.evaluate(`window.__qa.emit('Hospital', { type: 'confirmed', source: '${source}' })`); await pause(400);
      assert.deepEqual({ transcript: await app.words(), heard: await app.heard() }, { transcript: [], heard: [] }, "Added and spoken with no decision by the person signing");
    });

  check("a second sign does not silently replace an undecided one", async app => {
    await app.start(); await app.suggest("Yes"); await app.emit("No"); await app.emit("Yes"); await pause(200);
    assert.deepEqual(await app.waiting(), ["Yes", "No", "Yes"], "A word disappeared without being added or rejected");
    await app.click("Add to transcript: Yes"); await pause(150); assert.deepEqual([await app.words(), await app.waiting()], [["Yes"], ["No", "Yes"]]);
  });

  check("words stay in signing order however they are decided", async app => {
    await app.start(); await app.autoSpeak(true); for (const word of ["One", "Two", "Three", "Four"]) await app.emit(word);
    await until(async () => (await app.waiting()).length === 4, "Not all words are waiting");
    await app.click("Review Three"); await app.click("Add to transcript: Three"); await app.click("Not this"); // One
    await until(async () => (await app.waiting()).join() === "Two,Four", "The wrong words are waiting"); await pause(600); // a double click must not decide twice
    await app.click("Add all 2"); assert.deepEqual(await app.words(), ["Two", "Three", "Four"]);
    await until(async () => (await app.heard()).join(" ") === "Three Two Four", "Not every added word was spoken", 8000).catch(async e => { throw new Error(`${e.message} Heard: ${await app.heard()}`); }); assert.ok(!(await app.heard()).includes("One"), "A rejected word was spoken");
  });

  check("new words go after the ones kept from an earlier visit", async app => {
    await app.start(); for (const word of ["One", "Two", "Three"]) await app.add(word);
    await app.reload(); await app.click("Start signing"); await app.active(); await app.add("Four");
    assert.deepEqual(await app.words(), ["One", "Two", "Three", "Four"]);
  });

  check("a flood of suggestions is limited, and the page says so", async app => {
    await app.start(); for (let i = 0; i < 40; i++) await app.emit(`W${i}`); await pause(500);
    const waiting = await app.waiting(); assert.ok(waiting.length > 1 && waiting.length <= 24 && waiting[0] === "W0", waiting.join());
    assert.ok(await app.sees("/Decide on these words first/"), "Words were dropped without a message");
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
