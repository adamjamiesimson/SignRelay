// Automated accessibility checks. They find some barriers; they can't show that
// there are none. That takes people who use assistive technology or sign.
import { existsSync, readFileSync } from "node:fs";
import { area } from "./suite.mjs";
import { assert, pause, until } from "./harness.mjs";

const AXE = "node_modules/axe-core/axe.min.js"; // npm install --no-save axe-core@4.10.3
const focused = app => app.evaluate("(e => !e || e === document.body ? null : e.getAttribute('aria-label') || e.textContent.trim().slice(0, 60) || e.id || e.tagName)(document.activeElement)");
const axe = async app => {
  await app.evaluate(readFileSync(AXE, "utf8") + ";0");
  return app.evaluate("axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }).then(r => r.violations.map(v => v.id + ': ' + v.nodes.slice(0, 3).map(n => n.target.join(' ')).join(', ')))");
};

export default area("accessibility", check => {
  check("axe finds nothing in states other suites skip", async app => {
    if (!existsSync(AXE)) return { skipped: "axe-core is not installed" };
    const found = {};
    const look = async name => { await pause(250); const problems = await axe(app); if (problems.length) found[name] = problems; };
    for (const theme of ["light", "dark"]) {
      await app.open(); await app.evaluate(`localStorage.setItem('signrelay.theme.v1', '${theme}')`); await app.reload(); await app.click("Start signing"); await app.active();
      await app.suggest("Hello"); await look(`${theme} suggestion`); await app.click("Add to transcript: Hello"); await look(`${theme} added`);
      await app.selectWord("Hello"); await look(`${theme} word actions`); await app.click("Edit Hello"); await look(`${theme} editing`); await app.key("Enter");
      await app.click("Settings"); await look(`${theme} settings`); await app.key("Escape");
      await app.evaluate("window.__qa.tracks.at(-1).stop()"); await until(async () => await app.camera() === "error", "No camera error"); await look(`${theme} camera error`);
    }
    assert.deepEqual(found, {});
  });

  check("a whole conversation works with the keyboard alone", async app => {
    await app.open();
    const tabTo = async name => { for (let i = 0; i < 60; i++) { if ((await focused(app))?.startsWith(name)) return; await app.key("Tab"); } throw new Error(`Tab never reaches "${name}"`); };
    await tabTo("Start signing"); await app.key("Enter"); await app.active();
    await app.suggest("Hello"); await app.key("Enter"); await until(async () => (await app.words()).length === 1, "Enter did not add the suggestion");
    await app.suggest("Wrong"); await app.key("Escape"); await pause(100); assert.deepEqual(await app.words(), ["Hello"]);
    await tabTo("Hello"); await app.key("Enter"); await until(async () => await focused(app) === "Edit Hello", "Focus does not move to the word's actions");
    await app.key("Enter"); await until(() => app.evaluate("document.activeElement.className === 'entry-editor'"), "No editor");
    await app.key("a", { modifiers: 2, keyCode: 65 }); await app.type("Hi"); await app.key("Enter"); await until(async () => (await app.words())[0] === "Hi", "Edit not kept");
    await tabTo("Speak"); await app.key("Enter"); await until(async () => (await app.heard()).at(-1) === "Hi", "Speak did not work");
    await tabTo("Save & clear"); await app.key("Enter"); await until(async () => !(await app.words()).length, "Not cleared");
    assert.notEqual(await focused(app), null, "Focus is lost after Save & clear: the button it was on is now disabled");
  });

  check("a finished suggestion is announced, because it needs an answer", async app => {
    await app.start(); await app.suggest("Hello"); await pause(200);
    const heard = await app.evaluate("window.__qa.announcements");
    assert.ok(heard.some(text => /hello/i.test(text) && !/confirmed|added/i.test(text)), `Live regions said: ${heard.join(" | ")}`);
  });

  check("settings hold focus and give it back", async app => {
    await app.start(); await app.evaluate(`(${app.button("Settings")}).focus()`); await app.key("Enter");
    await until(() => app.evaluate("!!document.querySelector('dialog[open]')?.contains(document.activeElement)"), "Focus is not in the dialog");
    for (let i = 0; i < 40; i++) { await app.key("Tab"); assert.ok(await app.evaluate("document.activeElement === document.body || document.querySelector('dialog[open]').contains(document.activeElement)"), "Tab leaves the open dialog"); }
    await app.key("Escape"); await until(async () => await focused(app) === "Settings", "Focus does not return to Settings");
  });

  check("a problem moves neither focus nor meaning away silently", async app => {
    await app.start(); await app.evaluate("window.__qa.tracks.at(-1).stop()"); await until(async () => await app.camera() === "error", "No camera error"); await pause(100);
    assert.ok((await app.evaluate("window.__qa.announcements")).some(text => /disconnected/i.test(text)), "The camera failure is not announced");
  });

  check("every recognition state differs in words, not only in colour", async app => {
    const seen = {}; const note = async name => { seen[name] = (await app.text(".recognition-state")).trim(); };
    await app.start(); await note("ready");
    await app.suggest("Hello"); await note("suggestion"); await app.click("Add to transcript: Hello"); await note("added");
    await app.click("Pause camera"); await note("off");
    await app.evaluate("window.__qa.cameraError = 'NotAllowedError'"); await app.click("Start camera"); await until(async () => await app.camera() === "denied", "Not denied"); await note("blocked");
    assert.equal(new Set(Object.values(seen)).size, Object.keys(seen).length, JSON.stringify(seen)); return seen;
  });

  check("reduced motion leaves nothing moving", async app => {
    await app.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
    await app.start(); await app.add("Hello"); await app.suggest("Water"); await pause(300);
    assert.deepEqual(await app.evaluate("document.getAnimations().filter(a => a.playState === 'running').map(a => a.animationName || a.transitionProperty)"), []);
  });

  check("high contrast keeps suggested and added words apart, and switches readable", async app => {
    await app.send("Emulation.setEmulatedMedia", { features: [{ name: "forced-colors", value: "active" }] });
    await app.start(); await app.add("Hello"); await app.suggest("Water"); await pause(700);
    const line = selector => app.evaluate(`(() => { const e = document.querySelector('${selector}'); return [getComputedStyle(e), getComputedStyle(e, '::after'), getComputedStyle(e, '::before')].map(s => [s.borderBottomStyle, s.textDecorationLine === 'none' ? '' : s.textDecorationStyle, s.content !== 'none' && s.content !== 'normal' ? s.backgroundImage.slice(0, 60) + s.backgroundColor + s.borderTopStyle : ''].join('/')).join('|'); })()`);
    const suggested = await line(".candidate-bar .relay-word"), added = await line(".transcript-entry .relay-word");
    assert.notEqual(suggested, added); return { suggested, added };
  });

  check("targets are at least 24 px on a phone", async app => {
    await app.viewport(390, 844); await app.start(); await app.add("I"); await app.suggest("Water");
    const small = await app.evaluate(`[...document.querySelectorAll('button, a[href], input, select, summary')].filter(e => e.checkVisibility() && !e.closest('.sr-only')).map(e => { const t = ['checkbox','radio'].includes(e.type) ? e.closest('label') ?? e : e, r = t.getBoundingClientRect(); return [(e.getAttribute('aria-label') || e.textContent).trim().slice(0, 30), Math.round(r.width), Math.round(r.height)]; }).filter(([, w, h]) => w && h && (w < 24 || h < 24))`);
    assert.deepEqual(small, []);
  });

  check("page titles and language are set", async app => {
    const titles = [];
    for (const path of ["/", "/languages", "/models", "/how-it-works", "/privacy", "/terms"]) { await app.open(path); titles.push(await app.evaluate("document.title")); assert.ok(await app.evaluate("document.documentElement.lang"), `${path} has no language`); }
    assert.equal(new Set(titles).size, titles.length, titles.join(" | "));
  });
});
