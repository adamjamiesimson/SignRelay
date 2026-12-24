import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import * as ort from "onnxruntime-web";
import { describe, expect, it } from "vitest";
import { assignHands, gatherFrame4, prepareClip4 } from "../engine-v4/web/clip4.mjs";
import { aspectOf, createV4, prepareInput, reembed, similarity } from "../engine-v4/web/runtime.mjs";

const hand = (x: number) => Array.from({ length: 21 }, (_, j) => ({ x: x + j * 0.002, y: 0.5 + j * 0.003, z: 0 }));
const label = (categoryName: string, score: number) => [{ categoryName, score }];
/** A frame with shoulders and pose wrists; `left`/`right` = x of the hand in slot 0 / slot 1. */
function frame(left?: number, right?: number) {
  const f = new Float32Array(258).fill(NaN);
  const put = (i: number, x: number, y: number) => f.set([x, y, 0], i * 3);
  [left, right].forEach((x, s) => { if (x !== undefined) hand(x).forEach((p, j) => put(s * 21 + j, p.x, p.y)); });
  put(49, 0.6, 0.4); put(50, 0.4, 0.4); put(53, 0.7, 0.5); put(54, 0.3, 0.5);
  return f;
}
const slots = (f: Float32Array) => [Number.isFinite(f[0]) ? f[0] : null, Number.isFinite(f[63]) ? f[63] : null].map(v => v === null ? null : Math.round(v * 100) / 100);

describe("V4 two-handed input", () => {
  it("keeps the second hand when both hands get the same label", () => {
    const f = gatherFrame4({ landmarks: [hand(0.3), hand(0.7)], handedness: [label("Left", 0.9), label("Left", 0.8)] }, null, null, 640, 640);
    expect(slots(f)).toEqual([0.3, 0.7]);
  });
  it("leaves a single hand and a normal pair as they were", () => {
    expect(slots(gatherFrame4({ landmarks: [hand(0.3)], handedness: [label("Right", 0.9)] }, null, null, 640, 640))).toEqual([null, 0.3]);
    expect(slots(gatherFrame4({ landmarks: [hand(0.3), hand(0.7)], handedness: [label("Right", 0.9), label("Left", 0.8)] }, null, null, 640, 640))).toEqual([0.7, 0.3]);
  });
  it("gives each hand the slot of its body side, also when labels are swapped or flicker", () => {
    const clip = Array.from({ length: 12 }, (_, t) => t % 5 === 4 ? frame(0.7, 0.3) : frame(0.3, 0.7));
    for (const f of assignHands(clip)) expect(slots(f)).toEqual([0.7, 0.3]);
  });
  it("keeps a still supporting hand", () => {
    const p = prepareClip4(Array.from({ length: 20 }, (_, t) => frame(0.7, 0.2 + t * 0.01)))!;
    let both = 0; for (let t = 0; t < 20; t++) both += p.valid[t * 55] * p.valid[t * 55 + 21];
    expect(both).toBe(20);
  });
  it("returns nothing without a hand", () => expect(prepareClip4([frame(), frame()])).toBeNull());
});

describe("V4.1 depth unit (clip4-3)", () => {
  const deep = () => { const f = frame(0.7); f[2] = 0.2; return f; };
  it("converts z from image widths to the longer side and leaves the frames alone", () => {
    const clip = [deep(), deep(), deep()], a = prepareInput(clip, "clip4-2", undefined)!, b = prepareInput(clip, "clip4-3", aspectOf(1080, 1920))!;
    expect(a.x[2]).toBeCloseTo(0.2, 6); expect(b.x[2]).toBeCloseTo(0.2 * 0.5625, 6);
    expect(b.x[0]).toBe(a.x[0]); expect(b.x[1]).toBe(a.x[1]); expect(clip[0][2]).toBeCloseTo(0.2, 6);
  });
  it("changes nothing for landscape cameras", () => {
    expect(aspectOf(1280, 720)).toBe(1);
    expect(prepareInput([deep(), deep()], "clip4-3", 1)!.x).toEqual(prepareInput([deep(), deep()], "clip4-2", undefined)!.x);
  });
  it("refuses to guess the camera's shape", () => {
    for (const aspect of [undefined, 0, 1.78, NaN]) expect(() => prepareInput([deep()], "clip4-3", aspect)).toThrow("aspect");
  });
  it("does not move a stored example whose camera is unknown", async () => {
    const model = { contract: "clip4-3", embeddingId: "new", recognize: async () => ({ embedding: Float32Array.of(0, 1), embeddingId: "new" }) };
    const old = { embeddingId: "old", clip: [deep()], embedding: Float32Array.of(1, 0) };
    const { moved, lost } = await reembed([old, { ...old, aspect: 0.75 }], model);
    expect(lost).toEqual([old]); expect(moved).toHaveLength(1);
  });
});

describe("V4 embedding identity", () => {
  const e = (embeddingId: string, clip?: Float32Array[]) => ({ embeddingId, clip, embedding: Float32Array.of(1, 0) });
  it("never compares two embedding spaces, even of the same size", () => {
    expect(similarity(e("a"), e("a"))).toBe(1);
    expect(() => similarity(e("a"), e("b"))).toThrow("Cannot compare embeddings");
    expect(() => similarity({ embedding: Float32Array.of(1) }, { embedding: Float32Array.of(1) })).toThrow("unknown model");
  });
  it("migrates by recomputing from the clip and reports examples it cannot move", async () => {
    const model = { embeddingId: "new", recognize: async () => ({ embedding: Float32Array.of(0, 1), embeddingId: "new" }) };
    const old = e("old", [frame(0.7)]), bare = e("old"), current = e("new");
    const { moved, lost } = await reembed([old, bare, current], model);
    expect(moved.map((m: { embeddingId: string }) => m.embeddingId)).toEqual(["new", "new"]);
    expect(lost).toEqual([bare]); expect(old.embeddingId).toBe("old");
  });
  it("refuses a model whose bytes do not match the pinned hash", async () => {
    const meta = { classes: ["A", "B"], unknown_index: 2, embedding: { id: "x", size: 1 }, input: { contract: "clip4-2", tmax: 48, points: 55 }, model_sha256: "00", prototypes_b64: Buffer.from(Float32Array.of(1, 1).buffer).toString("base64") };
    await expect(createV4({}, { model: new Uint8Array(4), meta: JSON.stringify(meta), policy: "{}" }, "00")).rejects.toThrow("integrity");
  });
});

describe("V4 licence-clean candidate", () => {
  const read = (f: string) => readFileSync(`engine-v4/models/v4.0-l1/${f}`), frozen = JSON.parse(readFileSync("docs/sprint-05-v4/FREEZE.json", "utf8")).models.L;
  it("is the frozen model, runs, and answers under its own embedding id", async () => {
    for (const f of ["model.onnx", "meta.json", "policy.json"]) expect(createHash("sha256").update(read(f)).digest("hex")).toBe(frozen[f]);
    const files = { model: new Uint8Array(read("model.onnx")), meta: read("meta.json").toString(), policy: read("policy.json").toString() };
    ort.env.wasm.numThreads = 1;
    const model = await createV4(ort, files, frozen["model.onnx"], { executionProviders: ["wasm"] });
    const r = (await model.recognize(Array.from({ length: 20 }, (_, t) => frame(0.7, 0.2 + t * 0.01))))!;
    expect(r.embeddingId).toMatch(/^asl-v4\.0-l1:/); expect(r.embedding.length).toBe(640); expect(r.accepted).toBeNull();
    expect(await model.recognize([frame(), frame()])).toBeNull();
  }, 30_000);
  it("the committed candidate is the licence-clean track", () => expect(JSON.parse(read("meta.json").toString()).track).toBe("L"));
});
