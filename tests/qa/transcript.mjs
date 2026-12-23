// The transcript is what a person has chosen to say. It must hold exactly the
// words they confirmed, in order, until they remove them.
import { area } from "./suite.mjs";
import { assert, pause, until } from "./harness.mjs";

export default area("transcript", check => {
  check("a suggestion alone never enters the transcript", async app => {
    await app.start();
    await app.suggest("Hello");
    assert.deepEqual(await app.words(), []);
    await app.click("Not this");
    await until(async () => !(await app.has("Not this")), "Rejecting did not dismiss the suggestion");
    assert.deepEqual(await app.words(), []);
  });

  check("ten rapid clicks and Enter presses add one word once", async app => {
    await app.start(); await app.suggest("Hello");
    await app.evaluate("(() => { const b = document.querySelector('.relay-decision .primary'); for (let i = 0; i < 10; i++) b.click(); })()");
    for (let i = 0; i < 5; i++) await app.key("Enter");
    await pause(200);
    assert.deepEqual(await app.words(), ["Hello"]);
  });

  check("a held Enter key does not add the next suggestion", async app => {
    await app.start(); await app.suggest("Hello");
    await app.evaluate("document.activeElement?.blur()");
    await app.key("Enter");
    await until(async () => (await app.words()).length === 1, "Enter did not add the word");
    await app.suggest("Wrong");
    for (let i = 0; i < 5; i++) await app.key("Enter", { repeat: true });
    await pause(150);
    assert.deepEqual(await app.words(), ["Hello"]);
  });

  check("a click aimed at one word never adds the word that replaced it", async app => {
    // A person needs at least ~200 ms to react. A replacement 60 ms before the click was not what they chose.
    await app.start(); await app.suggest("Yes");
    await app.evaluate("window.__qa.emit('No')");
    await until(() => app.evaluate("document.querySelector('.relay-decision .primary')?.getAttribute('aria-label').endsWith('No')"), "The replacement did not show");
    await pause(60);
    await app.evaluate("document.querySelector('.relay-decision .primary').click()");
    await pause(200);
    assert.deepEqual(await app.words(), [], "The word added was on screen for about 60 ms");
  });

  check("thirty words keep their order, with repeats", async app => {
    await app.start();
    const wanted = Array.from({ length: 30 }, (_, i) => ["Yes", "Yes", "No", "Help me", "Water"][i % 5]);
    for (const word of wanted) await app.add(word);
    assert.deepEqual(await app.words(), wanted);
  });

  check("undo restores a removed word in its place, and steps back through edits", async app => {
    await app.start();
    for (const word of ["One", "Two", "Three"]) await app.add(word);
    await app.selectWord("Two"); await app.click("Remove Two");
    assert.deepEqual(await app.words(), ["One", "Three"]);
    await app.click("Undo");
    assert.deepEqual(await app.words(), ["One", "Two", "Three"]);
    await app.click("Undo");
    assert.deepEqual(await app.words(), ["One", "Two"]);
  });

  check("Escape while editing keeps the original word", async app => {
    await app.start(); await app.add("Hello");
    await app.selectWord("Hello"); await app.click("Edit Hello");
    await until(() => app.evaluate("document.activeElement?.className === 'entry-editor'"), "The editor is not focused");
    await app.evaluate("document.activeElement.select()"); await app.type("Oops");
    await app.key("Escape");
    await until(async () => (await app.words()).length === 1, "The editor did not close");
    assert.deepEqual(await app.words(), ["Hello"]);
  });

  check("confirmed words survive a page reload", async app => {
    await app.start();
    for (const word of ["I", "Need", "Help"]) await app.add(word);
    await app.reload(); await app.click("Start signing"); await app.active();
    await until(async () => (await app.words()).length === 3, "The confirmed transcript is gone after a reload", 3000);
    assert.deepEqual(await app.words(), ["I", "Need", "Help"]);
  });

  check("confirmed words survive a closed tab", async app => {
    await app.start(); await app.add("Hello");
    await app.send("Page.navigate", { url: "about:blank" });
    await app.open(); await app.click("Start signing");
    await until(async () => (await app.words()).join() === "Hello", "The confirmed transcript is gone after leaving the page", 3000);
  });

  check("a cleared transcript does not come back after a reload", async app => {
    await app.start(); await app.add("Private");
    await app.click("Save & clear");
    await app.reload(); await app.click("Start signing"); await app.active(); await pause(200);
    assert.deepEqual(await app.words(), []);
  });

  check("words stay when the camera stops, fails or restarts", async app => {
    await app.start(); await app.add("Hello");
    await app.click("Pause camera");
    assert.deepEqual(await app.words(), ["Hello"]);
    await app.click("Start camera"); await app.active();
    await app.evaluate("window.__qa.trackingError = 'Raised by a QA check'");
    await until(async () => await app.camera() === "error", "Repeated tracking errors were not reported");
    assert.deepEqual(await app.words(), ["Hello"]);
  });

  check("changing language saves the old transcript and starts an empty one", async app => {
    await app.start(); await app.add("Hello");
    await app.language("bsl");
    await until(async () => (await app.words()).length === 0, "The new language shows the old transcript");
    const history = await app.evaluate("JSON.parse(localStorage.getItem('signrelay.history.v1'))");
    assert.deepEqual([history[0].language, history[0].entries.map(e => e.text)], ["asl", ["Hello"]]);
  });

  check("Unicode, right-to-left and mixed text are kept exactly", async app => {
    await app.start(); await app.add("Hello");
    const text = "مرحبا، Adam! שלום 👋🏽 नमस्ते";
    await app.selectWord("Hello"); await app.click("Edit Hello");
    await until(() => app.evaluate("document.activeElement?.className === 'entry-editor'"), "The editor is not focused");
    await app.evaluate("document.activeElement.select()"); await app.type(text); await app.key("Enter");
    await until(async () => (await app.words())[0] === text, "The edited text changed");
  });

  check("Arabic words are laid out right to left, in the order they were added", async app => {
    await app.start({ language: "uaesl" });
    for (const word of ["أنا", "أريد", "ماء"]) await app.add(word);
    const lefts = await app.evaluate("[...document.querySelectorAll('.transcript-entry .word')].map(e => Math.round(e.getBoundingClientRect().left))");
    assert.ok(lefts[0] > lefts[1] && lefts[1] > lefts[2], `Word positions from the left: ${lefts.join(", ")}. An Arabic reader starts at the right.`);
  });

  check("a 300-word transcript stays usable", async app => {
    await app.start();
    const ms = await app.evaluate(`(async () => { const took = [];
      for (let i = 0; i < 300; i++) { window.__qa.emit('Word ' + i); 
        await new Promise(r => setTimeout(r, 0)); const wanted = 'Add to transcript: Word ' + i;
        for (let t = 0; t < 200 && document.querySelector('.relay-decision .primary')?.getAttribute('aria-label') !== wanted; t++) await new Promise(r => setTimeout(r, 5));
        const at = performance.now(); document.querySelector('.relay-decision .primary').click(); took.push(performance.now() - at); }
      return took; })()`);
    assert.equal((await app.words()).length, 300);
    const tail = ms.slice(-50).sort((a, b) => a - b);
    assert.ok(tail[25] < 50, `Adding a word took ${tail[25].toFixed(0)} ms at 300 words`);
    return { median_ms_at_300_words: Number(tail[25].toFixed(1)) };
  });
});
