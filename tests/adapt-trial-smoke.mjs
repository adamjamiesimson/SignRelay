// The draft signer trial, start to finish, in a real browser with synthetic hands. Proves the
// workflow, the local storage and the deletion. It says nothing about recognition of real signing.
//
//   node tests/adapt-trial-smoke.mjs [ORIGIN] [SCREENSHOT_DIR]
// ORIGIN must serve /adapt-trial with NEXT_PUBLIC_SIGNRELAY_ADAPT_TRIAL=1 (never a public export).
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { openPage } from "./fixtures/adapt-browser.mjs";

const origin = process.argv[2] ?? "http://localhost:3000", { browser, page, problems, requests, shot, perform } = await openPage(origin, process.argv[3]);
const button = name => page.getByRole("button", { name, exact: true }), title = name => page.getByRole("heading", { level: 1, name }).waitFor();
const stored = () => page.evaluate(async () => ({ local: Object.keys(localStorage).filter(key => key.includes("trial")), databases: (await indexedDB.databases()).map(item => item.name).filter(name => name.includes("trial")) }));
// Five movements that differ in path and place. "Any other sign" is one of them at another place.
const moves = [["circle", {}], ["slide", {}], ["hold", {}], ["circle", { y: 0.75 }], ["slide", { y: 0.3 }]];
const signFor = async (index, seed) => perform(moves[index][0], seed, { frames: 24, noise: 0.012, ...moves[index][1] });
let seed = 100;
async function round() {
  for (let n = 0; n < 40; n++) {
    if (await page.getByText("That was the last one.").count()) return n;
    const text = await page.locator("p[class*=prompt]").innerText(), index = Number(/^My sign (\d)$/i.exec(text)?.[1] ?? 3) - 1;
    await signFor(index, seed++);
    const answer = button("Next").or(button("That’s wrong")); await answer.waitFor(); await answer.click();
  }
  throw new Error("the round did not end");
}

try {
  await page.goto(`${origin}/adapt-trial`);
  await title("About this trial"); await page.getByText("This trial has not been approved.").waitFor(); await shot("trial-1-information");
  await button("Continue").click(); await title("Your agreement");
  assert.equal(await page.locator("input:checked").count(), 0, "nothing is ticked in advance"); assert.ok(await button("I agree. Start").isDisabled());
  const boxes = page.getByRole("checkbox"); for (let i = 0; i < await boxes.count(); i++) { assert.ok(await button("I agree. Start").isDisabled(), "every statement counts"); await boxes.nth(i).check(); }
  await shot("trial-2-consent"); assert.deepEqual(await stored(), { local: [], databases: [] }, "nothing is saved before agreement");
  await button("I agree. Start").click(); await title(/Part 1/); await page.getByText("Your camera picture stays on this device.").waitFor({ timeout: 90_000 });
  await button("Start camera").click(); await page.getByText(/Start with your hands lowered/).waitFor({ timeout: 30_000 }); await shot("trial-3-words");
  assert.equal(await round(), 5); await button("Continue").click();

  await title(/Part 2/);
  for (let i = 0; i < 5; i++) {
    await page.getByLabel("Word or name").fill(`My sign ${i + 1}`); await page.getByLabel("What is it?").selectOption("community"); await button("Start recording").click();
    for (const take of [1, 2]) await signFor(i, i * 10 + take);
    const anyway = page.getByLabel("Use it anyway"); for (let n = 0; n < await anyway.count(); n++) await anyway.nth(n).check();
    if (i === 1) await shot("trial-4-teach");
    await page.getByRole("button", { name: /^Save \d examples?$/ }).click();
    if (i < 4) { await page.getByRole("heading", { name: `My sign ${i + 1} is saved` }).waitFor(); await button("Done").click(); }
  }
  await page.getByText("You taught all the signs.").waitFor(); await button("Continue").click();
  await title(/Part 3/); await page.getByText("Please sign").waitFor(); await signFor(0, 90); await button("I made a mistake. Sign it again").click(); await shot("trial-5-mixed");
  // A reload in the middle keeps the order and the answers.
  await page.reload(); await title(/Part 3/); await button("Start camera").click(); await page.getByText(/Start with your hands lowered/).waitFor({ timeout: 60_000 });
  assert.equal(await round(), 25); await button("Continue").click();
  await title(/Part 4/); assert.equal(await page.getByLabel(/Let me add corrections as examples/).isChecked(), false); await shot("trial-6-correct"); await button("Continue").click();
  await title(/Part 5/); assert.equal(await round(), 13); await button("Continue").click();
  await title("Your opinion"); await page.getByRole("group", { name: "Teaching a sign was easy." }).getByLabel("4").check(); await page.getByLabel(/Anything else/).fill("private remark"); await shot("trial-7-feedback"); await button("Continue").click();

  await title("Finished"); await shot("trial-8-finish");
  const [download] = await Promise.all([page.waitForEvent("download"), button("Save results file").click()]), text = await readFile(await download.path(), "utf8"), file = JSON.parse(text);
  assert.equal(text, await page.getByLabel("Results file").innerText(), "the participant sees exactly what the file holds");
  assert.equal(file.rehearsal, true); assert.equal(file.models.length, 1); assert.match(file.models[0], /v3\.1/); assert.equal(file.signsTaught, 5); assert.equal(file.recordings, 10); assert.deepEqual(file.feedback, { teach: 4 }); assert.doesNotMatch(text, /my sign|private remark|\d{10}/i);
  assert.equal(file.results.after.taught.asked, 15); assert.equal(file.results.again.taught.asked, 10); console.log("synthetic answers after teaching:", JSON.stringify(file.results.after), "median", file.medianMs, "ms");

  assert.deepEqual(await stored(), { local: ["signrelay-adapt-trial"], databases: ["signrelay-adapt-trial"] });
  page.on("dialog", dialog => dialog.accept()); await button("Stop and delete everything").click(); await page.getByText("Everything was deleted.").waitFor(); await title("About this trial"); await page.waitForTimeout(500);
  assert.deepEqual(await stored(), { local: [], databases: [] }, "nothing is left"); await page.reload(); await title("About this trial"); assert.deepEqual(await stored(), { local: [], databases: [] });
  await page.setViewportSize({ width: 390, height: 844 }); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "no sideways scrolling on a phone");
  assert.deepEqual(requests, [], "nothing may leave the site"); assert.deepEqual(problems, [], "no page errors");
  console.log("Adapt trial smoke passed: information, consent, words, teaching, mixed rounds, reload, correction, feedback, results file, complete deletion.");
} catch (error) { await shot("trial-failure"); console.error(problems.slice(0, 5)); throw error; }
finally { await browser.close(); }
