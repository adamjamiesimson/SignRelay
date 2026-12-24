// A first visit, as someone who has never seen the product.
import { area } from "./suite.mjs";
import { assert, pause, until } from "./harness.mjs";

const step = app => app.evaluate("document.querySelector('.guide')?.dataset.step ?? null");
const reach = (app, name) => until(async () => await step(app) === name, `The introduction did not reach "${name}"`);
const choose = async (app, value) => {
  await until(() => app.evaluate(`!!document.querySelector('.guide input[value=${value}]')`), `No choice "${value}"`);
  await app.evaluate(`document.querySelector('.guide input[value=${value}]').click()`);
};
const requests = app => app.evaluate("window.__qa.constraints.length");
async function toCamera(app) {
  await app.open(); await app.click("Start signing"); await reach(app, "intro");
  await app.click("Begin"); await choose(app, "read"); await app.click("Continue"); await reach(app, "language");
  await app.click("Continue with ASL"); await reach(app, "camera");
}

export default area("onboarding", check => {
  check("the whole introduction with a camera, ending in the translator", { app: { firstRun: true } }, async app => {
    await toCamera(app);
    assert.equal(await requests(app), 0, "The camera was requested before the person agreed");
    await app.click("Turn on camera"); await reach(app, "position"); await app.click("Continue anyway");
    await reach(app, "hands"); await app.click("Continue anyway"); await reach(app, "practice");
    await app.suggest("Yes"); await app.click("Add to transcript: Yes");
    await until(() => app.sees("/read from your own hands/"), "Practice success is not acknowledged");
    await app.click("Continue"); await reach(app, "transcript"); await app.click("Continue"); await reach(app, "voice");
    await app.click("Continue"); await reach(app, "signs"); await app.click("Continue");
    await until(async () => await step(app) === null, "The introduction did not finish");
    assert.deepEqual(await app.words(), ["Yes"]); assert.equal(await app.camera(), "active");
    await app.reload(); await app.click("Start signing"); await app.active();
    assert.equal(await step(app), null, "A finished introduction came back");
  });

  check("the whole introduction without a camera leaves no example words behind", { app: { firstRun: true } }, async app => {
    await toCamera(app); await app.click("Continue without camera"); await reach(app, "practice");
    await app.click("Add to transcript: Yes"); await app.click("Continue"); await reach(app, "transcript");
    await app.click("Continue"); await reach(app, "voice"); await app.click("Continue"); await reach(app, "signs"); await app.click("Continue");
    await until(async () => await step(app) === null, "The introduction did not finish");
    assert.deepEqual(await app.words(), []); assert.equal(await requests(app), 0);
    assert.equal(await app.has("Undo"), false, "Undo would bring an example word back");
  });

  check("a refresh at every step keeps the place", { app: { firstRun: true } }, async app => {
    await toCamera(app); await app.click("Continue without camera");
    for (const name of ["practice", "transcript", "voice", "signs"]) {
      await reach(app, name); await app.reload(); await app.click("Start signing"); await reach(app, name);
      await app.click(name === "practice" ? "Skip this example" : "Continue");
    }
    await until(async () => await step(app) === null, "The introduction did not finish");
  });

  check("a blocked camera leaves a way forward", { app: { firstRun: true } }, async app => {
    await toCamera(app); await app.evaluate("window.__qa.cameraError = 'NotAllowedError'");
    await app.click("Turn on camera"); await until(() => app.has("Try again"), "No retry after a refusal");
    await app.click("Continue without camera"); await reach(app, "practice");
  });

  check("example words from a replay left early never reach the real transcript", async app => {
    await app.start(); await app.click("Pause camera"); await app.click("Replay the introduction");
    await reach(app, "intro"); await app.click("Begin"); await choose(app, "read"); await app.click("Continue"); await app.click("Continue with ASL");
    await reach(app, "camera"); await app.click("Continue without camera"); await reach(app, "practice");
    await app.click("Add to transcript: Yes"); await app.click("SignRelay, back to the start page");
    await app.click("Start signing"); await app.active();
    if (await app.has("Undo")) await app.click("Undo");
    assert.deepEqual(await app.words(), []);
    // One more step back would be the state with the example in it.
    await app.add("Real"); await app.selectWord("Real"); await app.click("Remove Real");
    for (let i = 0; i < 4 && await app.has("Undo"); i++) { await app.click("Undo"); assert.ok(!(await app.words()).includes("Yes"), "Undo brought an example into the real transcript"); }
  });

  check("replaying the introduction keeps the real transcript", async app => {
    await app.start(); await app.add("Hello"); await app.click("Replay the introduction"); await reach(app, "intro");
    await app.click("Close introduction"); await until(async () => await step(app) === null, "The replay did not close");
    assert.deepEqual(await app.words(), ["Hello"]);
  });

  check("a returning visitor's camera starts with one click", async app => {
    await app.start(); assert.equal(await requests(app), 1);
    await pause(200); assert.equal(await app.evaluate("window.__qa.liveTracks()"), 1);
  });
});
