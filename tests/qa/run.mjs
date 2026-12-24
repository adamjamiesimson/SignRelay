// Independent QA suite runner.
//   npm run qa -- /path/to/chrome [--area transcript,camera] [--extended] [--jobs 2] [--out outputs/qa]
// Needs an export of the site in out/ (npm run build). CHROME can name the browser instead.
// Exit code 1: a check failed, or a check marked with an open defect now passes.
import { mkdirSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { openApp } from "./harness.mjs";

const args = process.argv.slice(2), executable = !args.length || args[0].startsWith("--") ? process.env.CHROME : args.shift();
if (!executable) throw new Error("Usage: node tests/qa/run.mjs <chrome> [--area a,b] [--extended] [--jobs n] [--out dir]");
const option = name => { const at = args.indexOf(`--${name}`); return at < 0 ? undefined : args[at + 1]; };
const FAST = ["transcript", "speech", "recognition", "camera", "onboarding", "personal", "storage", "session", "privacy", "offline", "responsive", "accessibility"];
const EXTENDED = ["performance", "soak"];
const names = option("area")?.split(",") ?? (args.includes("--extended") ? [...FAST, ...EXTENDED] : FAST);
const out = option("out") ?? "outputs/qa";
mkdirSync(out, { recursive: true });
const only = option("only") && new RegExp(option("only"), "i");

const results = [];
const work = [];
for (const name of names) work.push((await import(`./${name}.mjs`)).default);
async function runArea({ name, checks }) {
  for (const { title, app: options, defect, limitMs = 90000, run } of checks) {
    if (only && !only.test(title)) continue;
    const started = Date.now(); let app, error, evidence, timer;
    try {
      app = await openApp(executable, options);
      evidence = await Promise.race([run(app, { executable, out }), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`Check exceeded ${limitMs} ms`)), limitMs); })]);
    } catch (failure) {
      error = failure;
      if (app) await app.screenshot().then(png => writeFileSync(join(out, `${name}-${title.replace(/[^a-z0-9]+/gi, "-").slice(0, 60)}.png`), png)).catch(() => {});
    } finally { clearTimeout(timer); await app?.close(); }
    const status = error ? (defect ? "known defect" : "FAIL") : defect ? "FIXED? remove the marker" : "pass";
    results.push({ area: name, title, status, defect, ms: Date.now() - started, error: error?.message?.slice(0, 600), evidence });
    console.log(`${status === "pass" ? "✓" : status === "known defect" ? "•" : "✗"} ${name}: ${title}${defect ? ` [${defect}]` : ""} (${((Date.now() - started) / 1000).toFixed(1)} s)${error ? `\n    ${error.message.split("\n").slice(0, 3).join(" ")}` : ""}${evidence && !error ? `\n    ${JSON.stringify(evidence).slice(0, 400)}` : ""}`);
  }
}
// Timing areas run alone, after everything else.
const alone = work.filter(item => EXTENDED.includes(item.name)), queue = work.filter(item => !EXTENDED.includes(item.name));
const jobs = Number(option("jobs") ?? Math.max(1, Math.min(3, availableParallelism() - 1)));
await Promise.all(Array.from({ length: jobs }, async () => { while (queue.length) await runArea(queue.shift()); }));
for (const item of alone) await runArea(item);
writeFileSync(join(out, "results.json"), JSON.stringify(results, null, 2) + "\n");
const bad = results.filter(({ status }) => status !== "pass" && status !== "known defect");
console.log(`\n${results.filter(r => r.status === "pass").length} passed, ${results.filter(r => r.status === "known defect").length} known defects, ${bad.length} need attention. Details: ${join(out, "results.json")}`);
process.exitCode = bad.length ? 1 : 0;
