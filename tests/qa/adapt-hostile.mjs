// SignRelay Adapt with damaged files, two tabs and lost storage. Needs an export with /adapt-lab:
//   SIGNRELAY_INCLUDE_PRIVATE_CAPTURE=1 npm run build && node scripts/serve-export.mjs --port 3000
//   node tests/qa/adapt-hostile.mjs http://127.0.0.1:3000
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const origin = process.argv[2] ?? "http://127.0.0.1:3000", { chromium } = createRequire(import.meta.url)("playwright");
const browser = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
const context = await browser.newContext({ permissions: ["camera"], acceptDownloads: true }); context.setDefaultTimeout(8000);
const problems = [], outside = [];
const open = async () => { const page = await context.newPage(); page.on("pageerror", e => problems.push(String(e))); page.on("dialog", d => d.accept());
  page.on("request", r => { if (!r.url().startsWith(origin) && !/^(blob|data):/.test(r.url())) outside.push(r.url()); }); await page.goto(`${origin}/adapt-lab`); await page.getByRole("navigation", { name: "Personal signs" }).waitFor(); return page; };
const tab = (page, name) => page.getByRole("navigation", { name: "Personal signs" }).getByRole("button", { name, exact: true }).click();
const load = async (page, text, mode = "Add to my signs") => { await page.locator('input[type="file"]').setInputFiles({ name: "backup.json", mimeType: "application/json", buffer: Buffer.from(text) }); await page.getByRole("button", { name: mode }).click(); await page.waitForTimeout(400);
  return (await page.locator("section [role=status]").last().textContent()).trim(); };
const results = []; const check = async (name, run) => { try { const seen = await run(); results.push(true); console.log(`✓ ${name}${seen ? `: ${JSON.stringify(seen).slice(0, 300)}` : ""}`); } catch (e) { results.push(false); console.log(`✗ ${name}\n    ${e.message.split("\n").slice(0, 6).join(" ").slice(0, 500)}`); } };
try {
  const page = await open(); await tab(page, "Settings");
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download backup" }).click()]);
  const { readFileSync } = await import("node:fs"); const empty = JSON.parse(readFileSync(await download.path(), "utf8"));
  await check("an empty backup has a readable shape", () => Object.keys(empty));
  for (const [name, text] of [["not JSON", "hello"], ["an empty file", ""], ["null", "null"], ["a list", "[]"], ["another app's file", '{"format":"other","signs":[]}'], ["a future version", JSON.stringify({ ...empty, version: 9999, schemaVersion: 9999 })],
    ["signs that are not a list", JSON.stringify({ ...empty, signs: "x" })], ["a polluted prototype", JSON.stringify(empty).replace("{", '{"__proto__":{"polluted":1},')], ["damaged signs", JSON.stringify({ ...empty, signs: [null, 1, {}, { label: "<img src=x onerror=window.__xss=1>", language: "asl", examples: [{}] }] })],
    ["a cut-off encrypted file", '{"format":"signrelay-personal-signs","encrypted":true,"data":"AA=="}']])
    await check(`${name} is refused or imports nothing, with a message`, async () => { const message = await load(page, text); assert.ok(message, "No message"); assert.equal(await page.evaluate(() => ({}).polluted ?? window.__xss ?? null), null); await page.getByRole("button", { name: "Cancel" }).click({ timeout: 500 }).catch(() => {}); return message; });
  await check("profiles made in one tab appear in another without a reload or a lost write", async () => {
    const other = await open(); await tab(other, "Settings");
    await page.getByPlaceholder("New profile name").fill("Ada"); await page.getByRole("button", { name: "Add profile" }).click(); await page.getByText("Profile created.").waitFor();
    await other.getByPlaceholder("New profile name").fill("Ben"); await other.getByRole("button", { name: "Add profile" }).click(); await other.getByText("Profile created.").waitFor(); await other.reload(); await tab(other, "Settings");
    const names = await other.getByLabel("Active profile").locator("option").allTextContents(); await other.close(); assert.ok(names.includes("Ada") && names.includes("Ben"), names.join()); return names;
  });
  await check("deleting everything in one tab is respected by another", async () => {
    const other = await open(); await tab(other, "Settings"); await page.getByRole("button", { name: "Delete all personal data" }).click(); await page.getByText("All personal learning data was deleted.").waitFor(); await other.waitForTimeout(800);
    const names = await other.getByLabel("Active profile").locator("option").allTextContents(); await other.close(); assert.ok(!names.includes("Ada"), `The other tab still shows ${names.join()}`);
  });
  await check("a profile name with markup is shown as text", async () => { await page.reload(); await tab(page, "Settings"); await page.getByPlaceholder("New profile name").fill("<b onclick=1>x</b>"); await page.getByRole("button", { name: "Add profile" }).click(); await page.waitForTimeout(400); assert.equal(await page.locator("select b, [onclick]").count(), 0); });
  await check("no page errors and no requests to other sites", () => { assert.deepEqual(problems, []); assert.deepEqual(outside, []); });
} finally { await browser.close(); }
process.exitCode = results.every(Boolean) ? 0 : 1;
