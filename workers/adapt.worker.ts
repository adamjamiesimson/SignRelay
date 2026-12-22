import * as ort from "onnxruntime-web/wasm";
import { loadAslV31Embedder } from "../lib/adapt/asl-v31-embedder";
import { AdaptEngine } from "../lib/adapt/engine";
import type { AdaptReplies, AdaptRequest, AdaptResponse } from "../lib/adapt/session";

/** Runs personal matching off the main thread. Keeps nothing: the page owns storage. */
ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = "/workers/";

const engine = new AdaptEngine();
let work: Promise<unknown> = Promise.resolve();

async function handle(request: AdaptRequest): Promise<AdaptReplies[keyof AdaptReplies]> {
  switch (request.type) {
    case "start": return start(request.loadNetwork);
    case "configure": return engine.configure(request.config);
    case "recognise": return engine.recognise(request.clip, request.external);
    case "assess": return engine.assess(request.clip, request.target, request.rawEnds);
    case "guide": return engine.guide(request.target);
    case "review": return engine.review();
  }
}

async function start(loadNetwork: boolean): Promise<AdaptReplies["start"]> {
  if (!loadNetwork) return { network: false };
  try { engine.setEmbedder(await loadAslV31Embedder()); return { network: true }; }
  // Landmark matching still works without the network, so this is not fatal.
  catch (error) { return { network: false, problem: error instanceof Error ? error.message : String(error) }; }
}

self.onmessage = ({ data }: MessageEvent<AdaptRequest>) => {
  // In order, except that a slow model download must not hold up landmark matching.
  const run = data.type === "start" ? handle(data) : work.then(() => handle(data));
  if (data.type !== "start") work = run.catch(() => {});
  run.then(result => self.postMessage({ id: data.id, result } satisfies AdaptResponse),
    error => self.postMessage({ id: data.id, error: error instanceof Error ? error.message : String(error) } satisfies AdaptResponse));
};
