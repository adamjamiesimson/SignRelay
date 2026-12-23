// Teaching, keeping and deleting personal signs. The hand that is recorded is
// drawn by the check, so this says nothing about how well signs are matched.
import { area } from "./suite.mjs";
import { assert, pause, until } from "./harness.mjs";

const HAND = `window.__qa.hands = t => [{ handedness: 'Right', gesture: 'None', gestureScore: 0, landmarks: Array.from({ length: 21 }, (_, i) => ({ x: 0.4 + 0.1 * Math.sin(t / 400) + (i % 4) * 0.02, y: 0.4 + 0.1 * Math.cos(t / 400) + Math.floor(i / 4) * 0.02, z: 0 })) }]`;
const stored = app => app.evaluate("new Promise((resolve, reject) => { const open = indexedDB.open('signrelay-personal-vocabulary'); open.onerror = () => reject(open.error); open.onsuccess = () => { const db = open.result, name = db.objectStoreNames[0]; if (!name) { db.close(); resolve([]); return; } const all = db.transaction(name).objectStore(name).getAll(); all.onsuccess = () => { db.close(); resolve(all.result.map(t => ({ text: t.text, language: t.language, frames: t.frames.length }))); }; }; })");
const choose = async (app, word) => {
  await app.evaluate("document.querySelector('#tab-signs').click()");
  await app.evaluate("(() => { const e = document.querySelector('#personal-word'); e.focus(); })()"); await app.type(word); await app.click("Use this word");
};
const record = async app => {
  const before = (await stored(app)).length;
  await app.click("Record example"); await until(async () => (await stored(app)).length !== before || await app.sees("/Not enough hand movement|Record two or three|is now active/"), "The recording never finished", 12000);
  await until(() => app.has("Record example"), "Recording can't be started again");
};

export default area("personal", check => {
  check("teaching keeps up to three examples, across a reload, and only for its language", async app => {
    await app.start(); await app.evaluate(HAND); await choose(app, "Grandma");
    for (let i = 0; i < 4; i++) { await record(app); await pause(100); }
    assert.deepEqual(await stored(app), Array(3).fill({ text: "Grandma", language: "asl", frames: 24 }));
    await app.reload(); await app.click("Start signing"); await app.active(); await app.evaluate("document.querySelector('#tab-signs').click()");
    await until(() => app.sees("/Grandma/"), "The sign is gone after a reload");
    await app.language("bsl"); await pause(400); assert.equal(await app.sees("/Grandma/"), false, "An ASL sign is offered for BSL");
  });
  check("a recording without hands is refused and explained", async app => {
    await app.start(); await choose(app, "Nothing"); await record(app);
    assert.deepEqual(await stored(app), []); assert.ok(await app.sees("/Not enough hand movement/"));
  });
  check("losing the camera while recording saves nothing and can be repeated", async app => {
    await app.start(); await app.evaluate(HAND); await choose(app, "Cut"); await app.click("Record example"); await pause(3000);
    await app.evaluate("window.__qa.tracks.at(-1).stop()"); await until(async () => await app.camera() === "error", "No camera error"); await pause(3500);
    assert.deepEqual(await stored(app), []);
    await app.click("Retry camera"); await app.active(); await record(app); assert.equal((await stored(app)).length, 1);
  });
  check("nothing is suggested or spoken while a sign is being recorded", async app => {
    await app.start(); await app.autoSpeak(true); await app.evaluate(HAND); await choose(app, "Quiet"); const frames = await app.evaluate("window.__qa.frames");
    await app.click("Record example"); await pause(2500); assert.ok(await app.evaluate("window.__qa.frames") <= frames + 3, "Recorded movement also went to recognition"); assert.deepEqual(await app.words(), []);
  });
  check("deleting a sign, and clearing all data, really removes it", async app => {
    await app.start(); await app.evaluate(HAND);
    await choose(app, "One"); await record(app); await choose(app, "Two"); await record(app); assert.equal((await stored(app)).length, 2);
    await app.click("Delete Two"); await until(async () => (await stored(app)).length === 1, "Deleting did not remove the sign");
    await app.click("Settings"); await app.click("Clear local data"); await until(async () => (await stored(app)).length === 0, "The sign is still stored");
    assert.deepEqual(await app.evaluate("Object.keys(localStorage).filter(k => /history|transcript|settings|language|introduction/.test(k))"), []);
  });
});
