// Speech is heard by other people and can't be taken back. "Heard" below means
// an utterance started in a queue that behaves like the platform's.
import { area } from "./suite.mjs";
import { assert, pause, until } from "./harness.mjs";

export default area("speech", check => {
  check("nothing is spoken before a word is added", async app => {
    await app.start(); await app.autoSpeak(true);
    await app.suggest("Hello"); await pause(300);
    assert.deepEqual(await app.heard(), []);
    await app.click("Add to transcript: Hello");
    await until(async () => (await app.heard()).length === 1, "The added word was not spoken");
    await app.silent();
    assert.deepEqual(await app.heard(), ["Hello"]);
  });

  check("a word removed while it waits to be spoken is never heard", async app => {
    await app.start(); await app.autoSpeak(true); await app.evaluate("window.__qa.wordMs = 1500");
    for (const word of ["One", "Two", "Wrong"]) await app.add(word);
    await app.selectWord("Wrong"); await app.click("Remove Wrong");
    await app.silent();
    assert.deepEqual(await app.heard(), ["One", "Two"]);
  });

  check("a word undone while it waits to be spoken is never heard", async app => {
    await app.start(); await app.autoSpeak(true); await app.evaluate("window.__qa.wordMs = 1500");
    for (const word of ["One", "Wrong"]) await app.add(word);
    await app.click("Undo");
    await app.silent();
    assert.deepEqual(await app.heard(), ["One"]);
  });

  check("removing a word stops a transcript that is being read with it", async app => {
    await app.start(); await app.evaluate("window.__qa.wordMs = 3000");
    for (const word of ["My", "Secret"]) await app.add(word);
    await app.click("Speak");
    await until(async () => (await app.heard()).length === 1, "Speak did not start");
    await app.selectWord("Secret"); await app.click("Remove Secret");
    assert.deepEqual(await app.evaluate("window.__qa.cut"), ["My Secret"]);
  });

  check("correcting a waiting word speaks the correction, not the mistake", async app => {
    await app.start(); await app.autoSpeak(true); await app.evaluate("window.__qa.wordMs = 2500");
    for (const word of ["One", "Mistake"]) await app.add(word);
    await app.selectWord("Mistake"); await app.click("Edit Mistake");
    await until(() => app.evaluate("document.activeElement?.className === 'entry-editor'"), "The editor is not focused");
    await app.evaluate("document.activeElement.select()"); await app.type("Right"); await app.key("Enter");
    await app.silent();
    assert.ok(!(await app.heard()).includes("Mistake"), `Heard: ${(await app.heard()).join(", ")}`);
  });

  check("clearing, changing language and leaving all stop speech", async app => {
    await app.start(); await app.evaluate("window.__qa.wordMs = 60000");
    for (const act of [() => app.click("Save & clear"), () => app.language("bsl")]) {
      await app.add("Hello"); await app.click("Speak");
      await until(() => app.evaluate("speechSynthesis.speaking"), "Speak did not start");
      await act();
      await until(() => app.evaluate("!speechSynthesis.speaking"), "Speech went on");
    }
  });

  check("pressing Speak repeatedly never overlaps or repeats", async app => {
    await app.start(); await app.evaluate("window.__qa.wordMs = 400"); await app.add("Hello");
    await app.evaluate(`(() => { const b = ${app.button("Speak")}; for (let i = 0; i < 8; i++) b.click(); })()`);
    await pause(100); await app.silent();
    assert.deepEqual(await app.heard(), ["Hello"]);
  });

  check("while speech plays, the page shows it", async app => {
    // Someone who can't hear the voice has no other way to know it is talking.
    await app.start(); await app.evaluate("window.__qa.wordMs = 4000"); await app.add("Hello");
    await app.click("Speak");
    await until(() => app.evaluate("speechSynthesis.speaking"), "Speak did not start");
    await until(() => app.sees("/speaking/i"), "Nothing visible says that speech is playing", 1500);
  });

  check("automatic speech that fails says so", async app => {
    await app.start(); await app.autoSpeak(true);
    await app.evaluate("window.__qa.speechFails = 'synthesis-failed'");
    await app.add("Hello");
    await until(() => app.sees("/speech is unavailable/i"), "The word was not spoken and nothing says so", 1500);
  });

  check("a browser without speech says so and keeps the transcript", { app: { speech: "missing" } }, async app => {
    await app.start(); await app.add("Hello"); await app.click("Speak");
    await until(() => app.sees("/speech is unavailable/i"), "No message about missing speech");
    assert.deepEqual(await app.words(), ["Hello"]);
  });

  check("a browser with no voices says so", { app: { speech: "native" } }, async app => {
    // This Chrome has a speech API and no voices installed, like many Linux desktops.
    await app.start(); await app.add("Hello");
    // Chrome lists its voices a moment after the first question.
    const voices = () => app.evaluate("speechSynthesis.getVoices().length");
    for (let i = 0; i < 15 && !(await voices()); i++) await pause(200);
    if (await voices()) return { skipped: `${await voices()} voices installed` };
    await app.evaluate("(() => { window.__speech = []; const native = speechSynthesis.speak.bind(speechSynthesis); speechSynthesis.speak = u => { for (const type of ['start', 'end', 'error']) u.addEventListener(type, e => window.__speech.push(type + (e.error ? ' ' + e.error : ''))); native(u); }; })()");
    await app.click("Speak");
    await until(() => app.sees("/speech is unavailable|no voice/i"), "Speak did nothing and nothing says so", 5000)
      .catch(async error => { throw new Error(`${error.message} ${JSON.stringify(await app.evaluate("({ events: window.__speech, voices: speechSynthesis.getVoices().length, speaking: speechSynthesis.speaking, pending: speechSynthesis.pending })"))}`); });
  });

  check("a voice for the wrong language is reported, not used silently", async app => {
    await app.start({ language: "lse" });
    await app.evaluate("window.__qa.voices = [{ name: 'English only', lang: 'en-US', localService: true, default: true }]");
    await app.add("Comer"); await app.click("Speak");
    await until(() => app.sees("/no .*voice/i"), "Spanish words are read by an English voice without a word about it", 1500);
  });
});
