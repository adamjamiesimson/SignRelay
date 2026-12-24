export const DOWNLOAD_TIMEOUT_MS = 300000;
export const DOWNLOAD_IDLE_TIMEOUT_MS = 45000;

type DownloadOptions = { signal?: AbortSignal; timeoutMs?: number; idleMs?: number; maxBytes?: number;
  /** How often to carry on after the connection was lost. A host that supports ranges only sends what is missing. */
  retries?: number };
/** What arrived before the connection was lost. */
type Partial = { chunks: Uint8Array[]; size: number; etag: string | null };
/** Not worth trying again: the answer would be the same. */
class FinalError extends Error {}
/** Hosts mark the compressed copy of a file in its tag. */
const version = (etag: string | null) => etag?.replace(/^W\//, "").replace(/-(br|gzip)"$/, '"') ?? null;

/** Download completely before constructing a runtime. Incomplete bytes never
 * enter the model cache. A progressing slow connection gets five minutes;
 * a silent/disconnected stream times out independently of model inference.
 */
export async function downloadModelBytes(url: string, options: DownloadOptions = {}) {
  const partial: Partial = { chunks: [], size: 0, etag: null };
  for (let attempt = 0; ; attempt++) {
    try { return await attemptDownload(url, options, partial); }
    catch (error) {
      if (options.signal?.aborted || error instanceof FinalError || attempt >= (options.retries ?? 0)) throw error;
      await waitToRetry(1000 * 3 ** attempt, options.signal);
    }
  }
}

function waitToRetry(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const stop = () => { clearTimeout(timer); reject(signal?.reason); };
    const timer = setTimeout(() => { signal?.removeEventListener("abort", stop); resolve(); }, ms);
    signal?.addEventListener("abort", stop, { once: true });
  });
}

async function attemptDownload(url: string, options: DownloadOptions, partial: Partial) {
  const controller = new AbortController();
  const abort = () => controller.abort(options.signal?.reason);
  options.signal?.throwIfAborted();
  options.signal?.addEventListener("abort", abort, { once: true });
  const timeout = setTimeout(() => controller.abort(new Error("Model download deadline exceeded")), options.timeoutMs ?? DOWNLOAD_TIMEOUT_MS);
  let idle: ReturnType<typeof setTimeout>;
  const progress = () => {
    clearTimeout(idle);
    idle = setTimeout(() => controller.abort(new Error("Model download stopped making progress")), options.idleMs ?? DOWNLOAD_IDLE_TIMEOUT_MS);
  };
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  const cancelReader = () => { void reader?.cancel(controller.signal.reason).catch(() => {}); };
  controller.signal.addEventListener("abort", cancelReader, { once: true });
  try {
    progress();
    const response = await fetch(url, { signal: controller.signal, ...(partial.size ? { headers: { Range: `bytes=${partial.size}-` } } : {}) });
    if (!response.ok || !response.body) {
      if (response.status === 416) Object.assign(partial, { chunks: [], size: 0, etag: null });
      throw new (response.status >= 400 && response.status < 500 && response.status !== 416 && response.status !== 429 ? FinalError : Error)(`Model download failed (${response.status})`);
    }
    // Carry on only with the same version of the file, from the right place.
    const continues = response.status === 206 && response.headers.get("content-range")?.startsWith(`bytes ${partial.size}-`)
      && version(response.headers.get("etag")) === partial.etag && !response.headers.get("content-encoding");
    if (!continues) Object.assign(partial, { chunks: [], size: 0, etag: version(response.headers.get("etag")) });
    if (response.status === 206 && !continues) throw new Error("Model download could not continue");
    reader = response.body.getReader();
    const already = partial.size;
    const maxBytes = options.maxBytes ?? 128 * 1024 * 1024;
    const expected = Number(response.headers.get("content-length")) || 0;
    if (expected + already > maxBytes) throw new FinalError("Model exceeds download size limit");
    while (true) {
      const { value, done } = await reader.read();
      controller.signal.throwIfAborted();
      if (done) break;
      partial.size += value.byteLength;
      if (partial.size > maxBytes) throw new FinalError("Model exceeds download size limit");
      partial.chunks.push(value); progress();
    }
    const { size, chunks } = partial;
    if (!size || (expected && !response.headers.get("content-encoding") && size !== expected + already)) {
      throw new Error("Model download was incomplete");
    }
    const bytes = new Uint8Array(size); let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return bytes;
  } finally {
    controller.abort();
    if (reader) { void reader.cancel().catch(() => {}); reader.releaseLock(); }
    clearTimeout(timeout); clearTimeout(idle!);
    controller.signal.removeEventListener("abort", cancelReader);
    options.signal?.removeEventListener("abort", abort);
  }
}
