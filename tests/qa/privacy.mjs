// What leaves the device during ordinary use, compared with app/privacy.
import { area } from "./suite.mjs";
import { assert, pause, until } from "./harness.mjs";

export default area("privacy", check => {
  check("a whole session sends nothing but requests for the site's own files", { app: { recognition: "real", tracking: "real" }, limitMs: 60000 }, async app => {
    await app.start(); await app.autoSpeak(true);
    await until(() => app.evaluate("window.__qa.frames > 20"), "Recognition did not run");
    await app.suggest("Zebrafish"); await app.click("Add to transcript: Zebrafish");
    await app.selectWord("Zebrafish"); await app.click("Edit Zebrafish"); await app.type(" Quokka"); await app.key("Enter");
    await app.click("Speak"); await app.click("Copy").catch(() => {});
    await app.evaluate("document.querySelector('#tab-signs').click()");
    await app.click("Settings"); await app.key("Escape"); await app.evaluate("document.querySelector('#tab-transcript').click()");
    await app.click("Save & clear"); await app.language("lse"); await pause(1500); await app.language("asl"); await pause(500);
    const outside = app.requests.filter(({ url }) => !/^(data|blob):/.test(url) && !url.startsWith(app.origin));
    assert.deepEqual(outside.map(r => r.url), [], "Requests to other hosts");
    const sending = app.requests.filter(({ method, body }) => !["GET", "HEAD"].includes(method) || body);
    assert.deepEqual(sending, [], "Requests that carry data");
    assert.deepEqual(app.requests.filter(({ url }) => /zebrafish|quokka/i.test(decodeURIComponent(url))), []);
    return { requests: app.requests.length, stored: await app.evaluate("Object.keys(localStorage).sort()") };
  });

  check("the microphone is never requested", async app => {
    await app.start();
    const asked = await app.evaluate("window.__qa.constraints");
    assert.ok(asked.length && asked.every(c => !c.audio), JSON.stringify(asked));
  });

  check("every stored item is listed in the privacy policy", async app => {
    await app.start(); await app.add("Hello"); await app.autoSpeak(true); await app.language("bsl"); await app.language("asl"); await app.active(); await app.add("Again"); await pause(200);
    const stored = await app.evaluate("(async () => [...Object.keys(localStorage), ...Object.keys(sessionStorage), ...(await indexedDB.databases()).map(d => d.name), ...await caches.keys()])()");
    // A build is stored under its version, which the policy cannot know.
    const named = name => name.replace(/^(signrelay-app-)[0-9a-f]{16}$/, "$1");
    const policy = await (await fetch(`${app.origin}/privacy`)).text();
    assert.deepEqual(stored.filter(name => !policy.includes(named(name))), [], "Stored but not in the policy");
    return { stored };
  });

  check("scripts, styles and fonts come from the site itself", async app => {
    for (const path of ["/", "/privacy", "/how-it-works", "/models", "/languages"]) await app.open(path);
    assert.deepEqual(app.requests.filter(({ url }) => !/^(data|blob):/.test(url) && !url.startsWith(app.origin)).map(r => r.url), []);
  });
});
