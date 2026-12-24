// Minimal check registry. Each area file exports `area(name, options, define)`.
// `defect` marks a confirmed, still-open defect: the check states the correct
// behaviour and is expected to fail. If it starts passing, the run fails until
// the marker is removed, so the register can't quietly go stale.
export function area(name, define) {
  const checks = [];
  define((title, options, run) => { if (typeof options === "function") { run = options; options = {}; } checks.push({ title, ...options, run }); });
  return { name, checks };
}
