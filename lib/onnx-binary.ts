import { downloadModelBytes } from "./model-download";

/** ONNX Runtime asks for its program only once a model is there. Asking at the same time lets a slow connection fetch both
 * at once. Never fails: without these bytes the runtime fetches the file itself, and reports a failure. */
export function onnxBinary(file: string) {
  let pending: Promise<void> | undefined;
  return (env: { wasm: { wasmBinary?: ArrayBufferLike | Uint8Array } }) => pending ??= downloadModelBytes(`/workers/${file}`, { maxBytes: 32 * 1024 * 1024, retries: 2 })
    .then(bytes => { env.wasm.wasmBinary = bytes; })
    .catch(() => { pending = undefined; });
}
