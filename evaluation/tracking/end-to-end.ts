/**
 * The same recordings offline and live, from first detection to the word.
 *   bundled: node end-to-end.mjs OFFLINE_PREFIX LIVE.json OUT.json
 * OFFLINE_PREFIX is geometry.py's output (every frame at 15 per second), LIVE.json is browser.mjs realtime.
 * Both go through the app's own segmenter and V3.1 with its strict policy.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { frameFeatures } from "../../lib/adapt/clip";
import { labelKey } from "../../lib/adapt/types";
import { AslV31Segmenter } from "../../lib/asl-v31-segmenter";
import { openEmbedder, openRecordings } from "../adapt/clips";

const [prefix, live, out] = process.argv.slice(2);
type Live = { file: string; label: string; signer: string; hands: Record<string, number[]>; extra: Record<string, { times: number[]; signs: { frames: number; data: string }[]; sourceFrames: number; medianTrackingMs: number; mode: string }> };
type Row = { file: string; analysed: number; withHands: number; first: number | null; gaps: number[]; signs: number; right: boolean; wrong: boolean };
const embedder = await openEmbedder(), recordings: Live[] = JSON.parse(readFileSync(live, "utf8")), STEP = 1000 / 15;

/** Hands disappearing between the first and last detection, in ms. */
const gaps = (seen: boolean[], times: number[]) => { const at = times.filter((_, i) => seen[i]), found: number[] = []; let last = at[0]; seen.forEach((yes, i) => { if (yes) { if (last !== undefined && times[i] - last > 2 * STEP + 5) found.push(Math.round(times[i] - last)); last = times[i]; } }); return found; };
async function word(clips: Float32Array[][], truth: string) {
  const words = []; for (const clip of clips) words.push((await embedder.embed(clip))?.general.accepted ?? null);
  return { signs: clips.length, right: words.some(item => item && labelKey(item) === labelKey(truth)), wrong: words.some(item => item && labelKey(item) !== labelKey(truth)) };
}
const table: Record<string, Row[]> = {};
for (const [name, shape] of Object.entries({ portrait: "portrait", "4:3 640x480": "4x3", "16:9 1280x720": "16x9", "16:9 1280x720, square crop": "16x9-square" })) {
  let offline; try { offline = openRecordings(`${prefix}-${shape}`); } catch { continue; }
  for (const item of recordings) {
    const clip = offline.clips.find(other => other.key === item.file); if (!clip) continue;
    const frames = offline.visionFrames(clip), seen = frames.map(frame => frame.hands.length > 0), times = frames.map(frame => frame.timestamp), segmenter = new AslV31Segmenter(), signs: Float32Array[][] = [];
    // Hands at rest before and after, as in the live run.
    const rest = frames[0] && { ...frames[0], hands: [] };
    for (const frame of [...Array.from({ length: 15 }, (_, i) => ({ ...rest, timestamp: i * STEP })), ...frames.map(frame => ({ ...frame, timestamp: frame.timestamp + 15 * STEP })), ...Array.from({ length: 13 }, (_, i) => ({ ...rest, timestamp: (15 + frames.length + i) * STEP }))]) {
      const found = segmenter.observe(frame.timestamp, frameFeatures(frame, clip.width / clip.height)).clip; if (found) signs.push(found);
    }
    (table[`offline, ${name}`] ??= []).push({ file: item.file, analysed: 1, withHands: seen.filter(Boolean).length / seen.length, first: seen.includes(true) ? times[seen.indexOf(true)] : null, gaps: gaps(seen, times), ...await word(signs, item.label) });
  }
}
for (const item of recordings) for (const [name, extra] of Object.entries(item.extra)) {
  const seen = item.hands[name].map(count => count > 0), signs = extra.signs.map(({ data }) => { const all = new Float32Array(new Uint8Array(Buffer.from(data, "base64")).buffer); return Array.from({ length: all.length / 258 }, (_, t) => all.subarray(t * 258, (t + 1) * 258)); });
  (table[`live, ${name}`] ??= []).push({ file: item.file, analysed: item.hands[name].length / (extra.sourceFrames / 2), withHands: seen.filter(Boolean).length / Math.max(1, seen.length), first: seen.includes(true) ? extra.times[seen.indexOf(true)] : null, gaps: gaps(seen, extra.times), ...await word(signs, item.label) });
}
const reference = new Map(table["offline, portrait"].map(row => [row.file, row])), pct = (values: boolean[]) => +(100 * values.filter(Boolean).length / values.length).toFixed(1), median = (values: number[]) => values.length ? Math.round([...values].sort((a, b) => a - b)[values.length >> 1]) : null;
const summary = Object.fromEntries(Object.entries(table).map(([name, rows]) => [name, { recordings: rows.length, framesAnalysedPct: Math.round(100 * rows.reduce((sum, row) => sum + Math.min(1, row.analysed), 0) / rows.length), framesWithHandsPct: Math.round(100 * rows.reduce((sum, row) => sum + row.withHands, 0) / rows.length),
  handsNeverSeenPct: pct(rows.map(row => row.first === null)), medianDelayToFirstDetectionMs: median(rows.flatMap(row => row.first !== null && reference.get(row.file)?.first != null ? [row.first - reference.get(row.file)!.first!] : [])),
  handsLostMidSignPct: pct(rows.map(row => row.gaps.length > 0)), medianReacquisitionMs: median(rows.flatMap(row => row.gaps)), signReachedEnginePct: pct(rows.map(row => row.signs > 0)), splitInTwoPct: pct(rows.map(row => row.signs > 1)), rightPct: pct(rows.map(row => row.right)), wrongPct: pct(rows.map(row => row.wrong)) }]));
writeFileSync(out, JSON.stringify({ summary, trackingMs: Object.fromEntries(Object.keys(recordings[0].extra).map(name => [name, median(recordings.map(item => item.extra[name].medianTrackingMs))])), mode: recordings[0].extra[Object.keys(recordings[0].extra)[0]].mode, rows: table }, null, 1));
console.table(summary);
