// Layout at real window sizes and at 200 % and 400 % zoom (a smaller viewport is what zoom gives a page).
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { area } from "./suite.mjs";
import { assert, pause, until } from "./harness.mjs";

const SIZES = [[320, 568], [375, 667], [390, 844], [430, 932], [844, 390], [768, 1024], [1024, 768], [1366, 768], [1440, 900], [1920, 1080], [2560, 1440], /* 200 % and 400 % of 1366x768 */ [683, 384], [342, 192]];
const LONG = "Antidisestablishmentarianism-Donaudampfschifffahrt";

/** Problems a person would see: sideways scrolling, controls outside the page, covered controls and cut-off labels. */
const inspect = `(() => {
  const problems = [], root = document.documentElement, dialog = document.querySelector('dialog[open]'), scope = dialog ?? document;
  if (root.scrollWidth > innerWidth + 1) problems.push('page scrolls sideways by ' + (root.scrollWidth - innerWidth) + ' px');
  const name = e => (e.getAttribute('aria-label') || e.textContent || e.tagName).trim().slice(0, 40);
  const controls = [...scope.querySelectorAll('button, a[href], input, select, summary')].filter(e => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && e.getClientRects().length && !e.closest('.sr-only') && !e.classList.contains('skip-link'));
  for (const e of controls) {
    const target = ['checkbox', 'radio'].includes(e.type) ? e.closest('label') ?? e : e, r = target.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    let clipper = target.parentElement; while (clipper && !/auto|scroll/.test(getComputedStyle(clipper).overflowX)) clipper = clipper.parentElement;
    if (!clipper && (r.right > innerWidth + 1 || r.left < -1)) problems.push('off screen: ' + name(e));
    if (target.scrollWidth > target.clientWidth + 2 && getComputedStyle(target).overflowX !== 'visible' && target.clientWidth) problems.push('cut off: ' + name(target));
    target.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    const s = target.getBoundingClientRect(), x = Math.min(innerWidth - 2, Math.max(1, s.left + s.width / 2)), y = s.top + s.height / 2;
    if (y > 0 && y < innerHeight) { const top = document.elementFromPoint(x, y); if (top && !target.contains(top) && !top.contains(target) && !top.closest('label')?.contains(target)) problems.push('covered: ' + name(e) + ' by ' + (top.className || top.tagName)); }
    else problems.push('unreachable: ' + name(e));
  }
  scrollTo({ top: 0, left: 0, behavior: 'instant' });
  return [...new Set(problems)];
})()`;

async function everySize(app, out, screen, prepare) {
  const found = [];
  for (const [width, height] of SIZES) {
    await app.viewport(width, height); await pause(120); await prepare?.();
    const problems = await app.evaluate(inspect);
    if (problems.length) { found.push(`${width}x${height}: ${problems.join("; ")}`); writeFileSync(join(out, `responsive-${screen}-${width}x${height}.png`), await app.screenshot()); }
  }
  assert.deepEqual(found, []);
}

export default area("responsive", check => {
  for (const path of ["/", "/languages", "/models", "/how-it-works", "/privacy", "/terms", "/roadmap"])
    check(`${path} fits every size`, async (app, { out }) => { await app.open(path); await everySize(app, out, `page${path.replace(/\W/g, "-")}`); });

  check("the translator fits every size, with a long suggestion", async (app, { out }) => {
    await app.start(); for (const word of ["Hello", LONG]) await app.add(word); await app.suggest(LONG + "s");
    await everySize(app, out, "translator");
  });
  check("word actions fit every size", async (app, { out }) => { await app.start(); await app.add(LONG); await app.selectWord(LONG); await everySize(app, out, "word"); });
  check("settings fit every size", async (app, { out }) => { await app.start(); await app.click("Settings"); await everySize(app, out, "settings"); });
  check("My signs and History fit every size", async (app, { out }) => {
    await app.start(); await app.add(LONG); await app.click("Save & clear");
    for (const tab of ["signs", "history"]) { await app.evaluate(`document.querySelector('#tab-${tab}').click()`); await everySize(app, out, tab); }
  });
  check("the camera error fits every size", async (app, { out }) => {
    await app.open(); await app.evaluate("window.__qa.cameraError = 'NotReadableError'"); await app.click("Start signing");
    await until(async () => await app.camera() === "error", "No error"); await everySize(app, out, "camera-error");
  });
  check("the introduction fits every size", { app: { firstRun: true } }, async (app, { out }) => {
    await app.open(); await app.click("Start signing");
    for (const [name, leave] of [["intro", () => app.click("Begin")], ["purpose", async () => { await app.evaluate("document.querySelector('.guide input[value=read]').click()"); await app.click("Continue"); }],
      ["language", () => app.click("Continue with ASL")], ["camera", () => app.click("Continue without camera")], ["practice", () => app.click("Add to transcript: Yes").then(() => app.click("Continue"))], ["transcript", () => app.click("Continue")], ["voice", () => app.click("Continue")], ["signs", () => {}]]) {
      await until(async () => await app.evaluate("document.querySelector('.guide')?.dataset.step") === name, `Did not reach ${name}`); await pause(400);
      await everySize(app, out, `guide-${name}`); await app.viewport(1280, 860); await leave();
    }
  });
  check("the bar and the tabs keep one row at normal text size", async (app) => {
    await app.start(); const rows = [];
    for (const kind of ["", "private "]) {
    if (kind) { await app.viewport(1280, 860); await app.click("Settings"); await app.click("Start a private session"); await app.click("Close settings"); }
    for (const [w, h] of [...SIZES.filter(([w]) => w !== 342), [360, 740], [375, 667], [760, 900]]) { await app.viewport(w, h); await pause(100);
      const wrapped = await app.evaluate("['.workspace-bar', '.panel-tabs', '.speech-controls'].filter(s => { const e = document.querySelector(s), tops = [...e.children].filter(c => c.getClientRects().length).map(c => { const r = c.getBoundingClientRect(); return r.top + r.height / 2; }); return Math.max(...tops) - Math.min(...tops) > 12; })");
      if (wrapped.length) rows.push(`${kind}${w}x${h}: ${wrapped.join(", ")}`); }
    }
    assert.deepEqual(rows, []);
  });
  check("text at 200 % stays readable", async (app, { out }) => {
    await app.start(); await app.add("Hello"); await app.suggest("Water");
    await app.evaluate("document.documentElement.style.fontSize = '200%'");
    const found = [];
    for (const [w, h] of [[390, 844], [1366, 768]]) { await app.viewport(w, h); await pause(150); const p = await app.evaluate(inspect); if (p.length) { found.push(`${w}x${h}: ${p.join("; ")}`); writeFileSync(join(out, `responsive-text200-${w}.png`), await app.screenshot()); } }
    assert.deepEqual(found, []);
  });
});
