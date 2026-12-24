// Shared devices: what a visit leaves behind, and what it must not.
// A closed tab is played by emptying session storage, as the browser does with it.
import { area } from "./suite.mjs";
import { assert, pause, until } from "./harness.mjs";

const holds = (app, text) => app.evaluate(`({ local: Object.values(localStorage).join().includes(${JSON.stringify(text)}), session: Object.values(sessionStorage).join().includes(${JSON.stringify(text)}) })`);
const newTab = async app => { await app.evaluate("sessionStorage.clear()"); await app.open(); };
const dialogButton = (app, name) => app.evaluate(`[...document.querySelectorAll('dialog[open] button')].find(b => b.textContent.trim() === ${JSON.stringify(name)}).click()`);
const showWords = async app => { await app.click("Start signing"); await app.active(); return app.words(); };
const toggle = (app, name) => app.evaluate(`[...document.querySelectorAll('dialog[open] label')].find(l => l.textContent.includes(${JSON.stringify(name)})).querySelector('input').click()`);

export default area("session", check => {
  check("unsaved words survive a reload, and only in this tab", async app => {
    await app.start(); await app.add("Hello"); await app.add("Water");
    assert.deepEqual(await holds(app, "Water"), { local: false, session: true });
    await app.reload(); assert.deepEqual(await showWords(app), ["Hello", "Water"]);
    await newTab(app); assert.deepEqual(await showWords(app), []);
  });

  check("ending the session deletes its words at once and keeps saved transcripts", async app => {
    await app.start(); await app.add("Saved"); await app.click("Save & clear"); await app.add("Secret"); await app.suggest("Pending");
    await app.click("End session"); await dialogButton(app, "End session");
    await until(() => app.sees("/Session ended. Its words were deleted./"), "No confirmation");
    assert.deepEqual(await holds(app, "Secret"), { local: false, session: false }); assert.equal(await app.evaluate("window.__qa.liveTracks()"), 0, "The camera is still on");
    assert.equal((await holds(app, "Saved")).local, true, "A saved transcript was deleted without asking");
    await app.reload(); assert.deepEqual(await showWords(app), []); assert.equal(await app.sees("/Secret|Pending/"), false);
  });

  check("ending the session can save its words first, or delete everything", async app => {
    await app.start(); await app.add("Keep me"); await app.click("End session"); await dialogButton(app, "Save and end");
    await until(() => app.sees("/Your words are in History/"), "No confirmation"); assert.equal((await holds(app, "Keep me")).local, true);
    await showWords(app); await app.add("Gone"); await app.click("End session"); await toggle(app, "Also delete everything"); await dialogButton(app, "Delete and end");
    await until(() => app.sees("/Everything SignRelay kept in this browser was deleted/"), "No confirmation");
    assert.deepEqual(await app.evaluate("(async () => [Object.keys(localStorage), Object.keys(sessionStorage), await caches.keys()])()"), [[], [], []]);
  });

  check("a private session stores no words and keeps history out of sight", async app => {
    await app.start(); await app.add("Earlier"); await app.click("Save & clear"); await app.add("Before");
    await app.click("Settings"); await app.click("Start a private session"); await app.key("Escape"); await app.add("Whisper"); await pause(200);
    for (const word of ["Whisper", "Before"]) assert.deepEqual(await holds(app, word), { local: false, session: false }, `"${word}" is stored`);
    await app.evaluate("document.querySelector('#tab-history').click()"); await until(() => app.sees("/hidden in a private session/"), "History is shown"); await until(async () => !(await app.sees("/Earlier/")), "A saved transcript is shown", 1500);
    await app.evaluate("document.querySelector('#tab-transcript').click()"); await app.click("Clear"); await until(async () => !(await app.words()).length, "Not cleared");
    assert.equal(await app.evaluate("JSON.parse(localStorage.getItem('signrelay.history.v1')).length"), 1, "A private session was saved");
    // Still private after a reload, so nothing is stored by accident.
    await app.add("Whisper"); await app.reload(); assert.deepEqual(await showWords(app), []); await app.add("Again"); await pause(200);
    assert.deepEqual(await holds(app, "Again"), { local: false, session: false });
    await app.click("End session"); await dialogButton(app, "End session"); await showWords(app); await app.add("Normal"); await pause(200); assert.equal((await holds(app, "Normal")).session, true, "Still private after its end");
  });

  check("a private session does not lose words when the language changes", async app => {
    await app.start(); await app.click("Settings"); await app.click("Start a private session"); await app.key("Escape"); await app.add("Whisper");
    await app.language("bsl"); await until(() => app.sees("/does not save words. Clear them before/"), "The change was silent"); assert.deepEqual(await app.words(), ["Whisper"]);
    await app.click("Clear"); await app.language("bsl"); await until(() => app.evaluate("document.querySelector('.language-current strong').textContent === 'BSL'"), "The language did not change");
  });

  check("words are kept after the tab closes only when asked, and forgotten when that is turned off", async app => {
    await app.start(); await app.click("Settings"); await toggle(app, "Keep unsaved words"); await app.key("Escape"); await app.add("Later"); await pause(200);
    assert.equal((await holds(app, "Later")).local, true); await newTab(app); await until(async () => (await app.sees("/Start signing/")), "No start page"); await pause(300); assert.deepEqual(await showWords(app), ["Later"]);
    await app.click("Settings"); await toggle(app, "Keep unsaved words"); await pause(100);
    assert.equal((await holds(app, "Later")).local, false, "Turning it off left the words on the device");
  });

  check("words an older version left behind are offered, never shown or deleted unasked", async app => {
    const seed = `localStorage.setItem('signrelay.transcript.v1', JSON.stringify({ id: '1', language: 'asl', createdAt: 1760000000000, entries: [{ id: 'a', text: 'Oldword', gloss: 'OLDWORD', confidence: 0.9, timestamp: 1 }] }))`;
    await app.open(); await app.evaluate(seed); await app.reload(); assert.deepEqual(await showWords(app), []);
    assert.ok(await app.sees("/left on this device/")); assert.equal(await app.sees("/Oldword/"), false); assert.equal((await holds(app, "Oldword")).local, true);
    await app.click("Move to History"); await app.evaluate("document.querySelector('#tab-history').click()"); await until(() => app.sees("/Oldword/"), "Not in History"); assert.equal(await app.evaluate("localStorage.getItem('signrelay.transcript.v1')"), null);
    await app.evaluate(seed.replaceAll("Oldword", "Second")); await app.reload(); await showWords(app); await app.click("Delete"); assert.equal((await holds(app, "Second")).local, false);
  });

  check("clearing local data in one tab clears the words in the others", async app => {
    await app.start(); await app.add("Hello"); await app.suggest("Yes");
    await app.evaluate("(() => { const other = new BroadcastChannel('signrelay'); other.postMessage('cleared'); })()");
    await until(async () => !(await app.words()).length, "Words stay in this tab"); assert.deepEqual(await app.waiting(), []);
    assert.ok(await app.sees("/cleared in another tab/")); assert.deepEqual(await holds(app, "Hello"), { local: false, session: false });
  });

  check("words don't come back in a tab the browser reopens after everything was cleared", async app => {
    await app.start(); await app.add("Hello");
    const closed = await app.evaluate("JSON.stringify(Object.entries(sessionStorage))");
    await app.click("Settings"); await app.click("Clear local data"); await until(() => app.sees("/were cleared from this browser/"), "No confirmation");
    await app.evaluate(`for (const [key, value] of ${closed}) sessionStorage.setItem(key, value)`); await app.reload(); assert.deepEqual(await showWords(app), []);
  });
});
