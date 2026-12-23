import * as ort from "onnxruntime-web/wasm";
import { EngineHost } from "../lib/adapt/host";
import { PROVIDERS } from "../lib/adapt/providers";
import type { AdaptRequest, AdaptResponse } from "../lib/adapt/session";

/** Runs personal matching off the main thread. Keeps nothing: the page owns storage. */
ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = "/workers/";

const host = new EngineHost(PROVIDERS);

self.onmessage = ({ data }: MessageEvent<AdaptRequest>) => {
  host.handle(data).then(result => self.postMessage({ id: data.id, result } satisfies AdaptResponse),
    error => self.postMessage({ id: data.id, error: error instanceof Error ? error.message : String(error) } satisfies AdaptResponse));
};
