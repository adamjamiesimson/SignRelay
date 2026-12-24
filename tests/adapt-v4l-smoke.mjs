// The V4 L configurations in a real browser: real IndexedDB, worker and networks, synthetic hands.
//   node tests/adapt-v4l-smoke.mjs [ORIGIN] [SCREENSHOT_DIR]
// ORIGIN must serve /adapt-lab with /models/asl-v4l: `npm run dev`, or an export built with SIGNRELAY_INCLUDE_PRIVATE_CAPTURE=1.
import assert from "node:assert/strict";
import { openPage } from "./fixtures/adapt-browser.mjs";

const origin = process.argv[2] ?? "http://localhost:3000", V31 = /^asl-v3\.1:/, V4L = /^asl-v4\.0-l1:/;
const { browser, page, problems, requests, shot, perform } = await openPage(origin, process.argv[3]);
const asked = []; page.on("request", request => { if (/\/models\/|adapt\.worker/.test(request.url())) asked.push(new URL(request.url()).pathname); });
const tab = name => page.getByRole("navigation", { name: "Personal signs" }).getByRole("button", { name, exact: true }).click();
const open = async (engine, status) => { asked.length = 0; await page.goto(`${origin}/adapt-lab${engine ? `?engine=${engine}` : ""}`); await page.getByText(status).waitFor({ timeout: 60_000 }); };
const camera = async () => { await page.getByRole("button", { name: "Start camera" }).click(); await page.getByText(/Bring your hands into view/).waitFor({ timeout: 30_000 }); };
/** What the database holds, read directly. */
const stored = () => page.evaluate(() => new Promise((ok, no) => { const opening = indexedDB.open("signrelay-adapt"); opening.onerror = () => no(opening.error); opening.onsuccess = () => {
  const database = opening.result, read = database.transaction("examples").objectStore("examples").getAll(); read.onsuccess = () => { database.close(); ok(read.result.map(item => ({ id: item.id, fingerprint: item.fingerprint, frames: item.clip.frames, model: item.embedding?.model ?? "", size: item.embedding?.values.length ?? 0, previous: item.previous?.model ?? "" }))); }; }; }));
const until = async (check, ms = 60_000) => { for (const end = Date.now() + ms; ;) { const now = await stored(); if (check(now)) return now; if (Date.now() > end) throw new Error(`not reached: ${JSON.stringify(now.slice(0, 3))} of ${now.length}`); await page.waitForTimeout(150); } };
const recognised = async sign => { await tab("Try"); await perform(sign, 41, { frames: 24, noise: .012 }); await page.getByRole("button", { name: /Correct it|Tell SignRelay what it was/ }).waitFor(); return page.locator("main").innerText(); };
const both = "Matching with the ASL V3.1 + ASL V4 L embedding.", classic = "Matching with the ASL V3.1 embedding.";

try {
  // Nothing taught: V4 L is not fetched, although it was asked for.
  await open("v31-v4l-adapt5", classic); await page.waitForTimeout(1000); assert.ok(!asked.some(path => path.includes("asl-v4l")), "V4 L waits until something was taught");
  await camera();
  for (const [label, sign] of [["Adam", "circle"], ["Break please", "slide"]]) {
    await page.getByLabel("Word or name").fill(label); await page.getByRole("button", { name: "Start recording" }).click(); for (const seed of [1, 2, 3]) await perform(sign, seed, { frames: 22 + seed, noise: .012 });
    await page.getByRole("button", { name: /^Save \d examples?$/ }).click(); await page.getByRole("heading", { name: `${label} is saved` }).waitFor(); if (label === "Adam") { await page.getByText(both).waitFor({ timeout: 60_000 }); await page.getByRole("button", { name: "Teach another sign" }).click(); }
  }
  const first = await until(list => list.length === 6 && list.every(item => V4L.test(item.model) && item.size === 640)); assert.equal(asked.filter(path => path.endsWith("asl-v31/model.onnx")).length, 1, "V3.1 is shared, not loaded twice"); assert.equal(asked.filter(path => path.endsWith("asl-v4l/model.onnx")).length, 1);
  assert.match(await recognised("circle"), /Adam/); await shot("v4l-1-both");

  // Opening it again reads nothing again: the file with V4 L's vectors is enough, before and after V4 L has loaded.
  await open("v31-v4l-adapt5", both); await page.waitForTimeout(500); assert.deepEqual(await stored(), first);

  // The default configuration knows nothing of V4 L and still has every sign.
  await open("", classic); const back = await until(list => list.every(item => V31.test(item.model) || V31.test(item.previous))); assert.ok(!asked.some(path => path.includes("asl-v4l"))); await camera(); assert.match(await recognised("slide"), /Break please/);
  const plain = list => list.map(({ id, fingerprint, frames }) => [id, fingerprint, frames]).sort(); assert.deepEqual(plain(back), plain(first));

  // Forty times as many recordings, unread by any model, as after restoring a backup.
  const total = await page.evaluate(() => new Promise((ok, no) => { const opening = indexedDB.open("signrelay-adapt"); opening.onsuccess = () => { const database = opening.result, change = database.transaction(["examples", "signs"], "readwrite"), examples = change.objectStore("examples"), signs = change.objectStore("signs"); let count = 0;
    const list = examples.getAll(), names = signs.getAll(); names.onsuccess = () => { for (let copy = 0; copy < 40; copy++) { const ids = new Map(names.result.map(sign => [sign.id, `copy-${copy}-${sign.id}`])); for (const sign of names.result) signs.put({ ...sign, id: ids.get(sign.id), label: `COPY ${copy} ${sign.label}`, text: `Copy ${copy} ${sign.text}` });
      for (const example of list.result) { count++; const { previous: _, ...rest } = example, data = example.clip.data.slice(); data[copy] = data[copy] === -32768 ? -32768 : data[copy] + 1; examples.put({ ...rest, id: `copy-${copy}-${example.id}`, signId: ids.get(example.signId), embedding: null, clip: { ...example.clip, data }, fingerprint: `copy-${copy}-${example.fingerprint}` }); } } };
    change.oncomplete = () => { database.close(); ok(count + list.result.length); }; change.onerror = () => no(change.error); }; }));
  // The page is closed again and again in the middle of the move, each time as soon as more was stored: on a fast machine all of it takes a few seconds.
  // What was read stays read, nothing is lost, and it ends.
  const read = list => list.filter(item => V4L.test(item.model) || V4L.test(item.previous)).length, progress = [read(await stored())]; assert.equal(progress[0], 6);
  while (progress.length < 5 && progress.at(-1) < total) { await page.goto(`${origin}/adapt-lab?engine=v31-v4l-adapt5`); const now = await until(list => read(list) > progress.at(-1), 60_000); assert.equal(now.length, total); progress.push(read(now)); }
  assert.ok(progress[1] < total, `the first visit was cut short: ${progress}`); const moved = await (async () => { await open("v31-v4l-adapt5", both); return until(list => list.every(item => V4L.test(item.model) || V4L.test(item.previous)), 90_000); })(); assert.equal(moved.length, total);

  // A download that fails or was changed: V3.1 goes on, and the signs are there.
  for (const how of ["missing", "changed"]) {
    await page.route("**/models/asl-v4l/model.onnx", async route => { if (how === "missing") return route.abort(); const response = await route.fetch(), body = await response.body(); body[body.length >> 1] ^= 1; return route.fulfill({ response, body }); });
    await open("v31-v4l-adapt5", classic); await camera(); assert.match(await recognised("circle"), /Adam/, how); assert.equal((await stored()).length, total); await page.unroute("**/models/asl-v4l/model.onnx");
  }
  const real = problems.filter(problem => !/ERR_FAILED/.test(problem)); assert.deepEqual(real, [], "no page errors"); assert.deepEqual(requests, [], "nothing may leave the site");
  console.log(`Adapt V4 L smoke passed: on demand, shared V3.1, back to the default, ${total} recordings moved over ${progress.length} visits (${progress.join(", ")}), missing and changed download.`);
} catch (error) { await shot("v4l-failure"); console.error(asked.slice(-12), problems.slice(0, 5)); throw error; } finally { await browser.close(); }
