// Everything SignRelay remembers is on the device. Damaged, full, missing or
// shared storage must never break the page or lose words.
import { area } from "./suite.mjs";
import { assert, pause, until } from "./harness.mjs";

const session = (extra = {}) => ({ id: "1", language: "asl", createdAt: 1760000000000, entries: [{ id: "a", text: "Hello", gloss: "HELLO", confidence: 0.9, timestamp: 1760000000000 }], ...extra });
const DAMAGED = { "not JSON": "{oops", "null": "null", "a number": "7", "wrong shapes": JSON.stringify([null, 1, "x", {}, { id: 1 }, { ...session(), entries: "x" }]),
  "a date out of range": JSON.stringify([session({ createdAt: 1e20 })]), "a negative date": JSON.stringify([session({ createdAt: -1e16 })]),
  "an unknown language": JSON.stringify([session({ language: "klingon" })]), "two sessions with one id": JSON.stringify([session(), session()]) };
const openHistory = async app => { await app.evaluate("document.querySelector('#tab-history').click()"); await pause(100); };

export default area("storage", check => {
  check("damaged saved data never breaks the page", async app => {
    const broken = [];
    for (const [name, value] of Object.entries(DAMAGED)) {
      await app.open();
      await app.evaluate(`localStorage.setItem('signrelay.history.v1', ${JSON.stringify(value)}); localStorage.setItem('signrelay.settings.v1', ${JSON.stringify(value)}); localStorage.setItem('signrelay.language.v1', ${JSON.stringify(value)}); localStorage.setItem('signrelay.theme.v1', ${JSON.stringify(value)})`);
      try { await app.reload(); await app.click("Start signing");
        await until(() => app.evaluate("document.querySelector('.camera-stage')?.dataset.camera === 'active' && !!document.querySelector('.history-panel')"), "the translator did not open", 4000); await openHistory(app);
        assert.ok(await app.evaluate("!!document.querySelector('.history-panel')")); }
      catch (error) { broken.push(`${name}: ${error.message.split("\n")[0]}`); }
    }
    assert.deepEqual(broken, []);
  });

  check("a full disk keeps the words on screen and says so", async app => {
    await app.start(); await app.add("Hello");
    await app.evaluate("(() => { const set = Storage.prototype.setItem; Storage.prototype.setItem = function () { throw new DOMException('full', 'QuotaExceededError'); }; window.__restore = () => { Storage.prototype.setItem = set; }; })()");
    await app.click("Save & clear");
    await until(() => app.sees("/could not save/i"), "A failed save was silent");
    assert.deepEqual(await app.words(), ["Hello"]);
    await app.evaluate("window.__restore()"); await app.click("Save & clear");
    await until(async () => (await app.words()).length === 0, "Saving did not work once there was room");
  });

  check("blocked storage leaves the translator usable", { app: { init: "for (const name of ['getItem', 'setItem', 'removeItem']) Storage.prototype[name] = () => { throw new DOMException('blocked', 'SecurityError'); }; Object.defineProperty(window, 'indexedDB', { value: { open() { throw new DOMException('blocked', 'SecurityError'); }, deleteDatabase() { throw new DOMException('blocked', 'SecurityError'); } } });" } }, async app => {
    await app.open(); await app.click("Start signing");
    await until(async () => await app.has("Close introduction") || await app.has("Do this later") || await app.camera() === "active", "The translator did not open");
    for (const way of ["Close introduction", "Do this later"]) if (await app.has(way)) { await app.click(way); await pause(400); }
    if (await app.has("Start signing")) await app.click("Start signing");
    if (await app.has("Start camera")) await app.click("Start camera");
    await app.active(); await app.add("Hello");
    assert.deepEqual(await app.words(), ["Hello"]);
  });

  check("only the last eight transcripts are kept, newest first", async app => {
    await app.start();
    for (let i = 1; i <= 9; i++) { await app.add(`Line ${i}`); await app.click("Save & clear"); await until(async () => !(await app.words()).length, "Not cleared"); }
    await openHistory(app);
    assert.deepEqual(await app.evaluate("[...document.querySelectorAll('.history-list li p')].map(p => p.textContent)"), Array.from({ length: 8 }, (_, i) => `Line ${9 - i}`));
  });

  check("Clear local data leaves nothing personal behind", async app => {
    await app.start(); await app.add("Private"); await app.click("Save & clear"); await app.add("Still here"); await app.autoSpeak(true);
    await app.evaluate(`(async () => { const open = indexedDB.open('signrelay-personal-vocabulary', 1); const db = await new Promise((r, j) => { open.onsuccess = () => r(open.result); open.onerror = j; });
      await new Promise(r => { const t = db.transaction('templates', 'readwrite'); t.objectStore('templates').put({ id: 'x', gloss: 'PRIVATE', text: 'Private', createdAt: 1, frames: [] }); t.oncomplete = r; }); db.close(); })()`);
    await app.click("Settings"); await app.click("Clear local data");
    await until(() => app.sees("/were cleared from this browser/"), "No confirmation");
    const left = await app.evaluate(`(async () => { const out = { local: Object.entries(localStorage), session: Object.entries(sessionStorage), cookies: document.cookie, caches: await caches.keys(), db: {} };
      for (const { name } of await indexedDB.databases()) { const db = await new Promise(r => { const q = indexedDB.open(name); q.onsuccess = () => r(q.result); });
        for (const store of db.objectStoreNames) out.db[name + '/' + store] = await new Promise(r => { const q = db.transaction(store).objectStore(store).count(); q.onsuccess = () => r(q.result); }); db.close(); } return out; })()`);
    assert.deepEqual(left, { local: [], session: [], cookies: "", caches: [], db: { "signrelay-personal-vocabulary/templates": 0 } });
    assert.deepEqual(await app.words(), []);
    await app.reload(); assert.equal(await app.sees("/Private|Still here/"), false);
  });

  check("two tabs do not overwrite each other's saved transcripts", async app => {
    await app.start(); await app.add("First tab");
    // The other tab saves while this one is open.
    await app.evaluate(`localStorage.setItem('signrelay.history.v1', JSON.stringify([${JSON.stringify(session({ id: "other-tab" }))}]))`);
    await app.click("Save & clear");
    assert.deepEqual(await app.evaluate("JSON.parse(localStorage.getItem('signrelay.history.v1')).map(s => s.id === 'other-tab' ? 'other-tab' : s.entries[0].text)"), ["First tab", "other-tab"]);
  });

  check("personal sign storage that fails is reported in My signs", { app: { init: "IDBFactory.prototype.open = () => { throw new DOMException('blocked', 'SecurityError'); };" } }, async app => {
    await app.start(); await app.evaluate("document.querySelector('#tab-signs').click()");
    await until(() => app.sees("/storage is unavailable/i"), "Nothing says that personal signs can't be saved", 2000);
  });
});
