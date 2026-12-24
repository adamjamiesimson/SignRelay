import { afterEach, describe, expect, it, vi } from "vitest";
import { downloadModelBytes } from "../lib/model-download";
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("interruptible model download (separate from inference)", () => {
  it("allows a progressing slow stream beyond the inference deadline", async () => {
    vi.useFakeTimers();
    let stream!: ReadableStreamDefaultController<Uint8Array>;
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(new ReadableStream({ start(controller) { stream = controller; } }))));
    const task = downloadModelBytes("/model", { timeoutMs: 300000, idleMs: 45000 });
    for (let i = 0; i < 4; i++) {
      await vi.advanceTimersByTimeAsync(30000); stream.enqueue(new Uint8Array([i]));
      await vi.advanceTimersByTimeAsync(0);
    }
    stream.close(); await expect(task).resolves.toEqual(new Uint8Array([0, 1, 2, 3]));
    expect(vi.getTimerCount()).toBe(0);
  });
  it("cancels an idle body and clears timers instead of hanging forever", async () => {
    vi.useFakeTimers(); const cancel = vi.fn();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(new ReadableStream({ cancel }))));
    const task = downloadModelBytes("/model", { idleMs: 100 });
    const assertion = expect(task).rejects.toThrow("stopped making progress");
    await vi.advanceTimersByTimeAsync(101); await assertion;
    expect(cancel).toHaveBeenCalledOnce(); expect(vi.getTimerCount()).toBe(0);
  });
  it("aborts on a camera/language reset and allows a new complete download", async () => {
    const cancel = vi.fn(), controller = new AbortController();
    const fetch = vi.fn().mockResolvedValueOnce(new Response(new ReadableStream({ cancel })))
      .mockResolvedValueOnce(new Response(new Uint8Array([1, 2])));
    vi.stubGlobal("fetch", fetch);
    const task = downloadModelBytes("/model", { signal: controller.signal });
    const assertion = expect(task).rejects.toMatchObject({ name: "AbortError" });
    await Promise.resolve(); controller.abort(); await assertion;
    expect(cancel).toHaveBeenCalledOnce(); await expect(downloadModelBytes("/model")).resolves.toEqual(new Uint8Array([1, 2]));
  });
  it("rejects truncated, oversized, empty and interrupted downloads", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(new Uint8Array([1]), { headers: { "content-length": "3" } })));
    await expect(downloadModelBytes("/model")).rejects.toThrow("incomplete");
    await expect(downloadModelBytes("/model", { maxBytes: 2 })).rejects.toThrow("size limit");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(new Uint8Array())));
    await expect(downloadModelBytes("/model")).rejects.toThrow("incomplete");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(new ReadableStream({ start(controller) { controller.error(new Error("connection interrupted")); } }))));
    await expect(downloadModelBytes("/model")).rejects.toThrow("connection interrupted");
  });
});

describe("carrying on after the connection was lost", () => {
  /** Sends `sent` bytes of a file and then breaks off, like a dropped connection. */
  const broken = (sent: number[], headers: Record<string, string>) => new Response(new ReadableStream<Uint8Array>({
    start(controller) { controller.enqueue(new Uint8Array(sent)); setTimeout(() => controller.error(new TypeError("network error")), 5); } }), { headers });
  const run = async (task: Promise<Uint8Array>) => { const settled = task.then(value => ({ value, error: null }), error => ({ value: null, error })); await vi.advanceTimersByTimeAsync(10000); return settled; };

  it("asks only for the missing part, also when the first part came compressed", async () => {
    vi.useFakeTimers();
    const fetch = vi.fn().mockResolvedValueOnce(broken([1, 2], { etag: '"v1-br"', "content-encoding": "br" }))
      .mockResolvedValueOnce(new Response(new Uint8Array([3, 4]), { status: 206, headers: { etag: '"v1"', "content-range": "bytes 2-3/4", "content-length": "2" } }));
    vi.stubGlobal("fetch", fetch);
    expect((await run(downloadModelBytes("/model", { retries: 2 }))).value).toEqual(new Uint8Array([1, 2, 3, 4]));
    expect(fetch.mock.calls[1][1].headers).toEqual({ Range: "bytes=2-" }); expect(vi.getTimerCount()).toBe(0);
  });
  it("starts again when the file has changed in between, and never joins two versions", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(broken([1, 2], { etag: '"v1"' }))
      .mockResolvedValueOnce(new Response(new Uint8Array([8, 9]), { status: 206, headers: { etag: '"v2"', "content-range": "bytes 2-3/4" } }))
      .mockResolvedValueOnce(new Response(new Uint8Array([6, 7, 8, 9]), { headers: { etag: '"v2"' } })));
    expect((await run(downloadModelBytes("/model", { retries: 2 }))).value).toEqual(new Uint8Array([6, 7, 8, 9]));
  });
  it("starts again with a host that ignores ranges", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(broken([1, 2], { etag: '"v1"' })).mockResolvedValueOnce(new Response(new Uint8Array([1, 2, 3]), { headers: { etag: '"v1"' } })));
    expect((await run(downloadModelBytes("/model", { retries: 2 }))).value).toEqual(new Uint8Array([1, 2, 3]));
  });
  it("gives up after the allowed attempts, and at once when the file does not exist", async () => {
    vi.useFakeTimers();
    const lost = vi.fn().mockRejectedValue(new TypeError("network error")); vi.stubGlobal("fetch", lost);
    expect((await run(downloadModelBytes("/model", { retries: 2 }))).error).toBeInstanceOf(TypeError); expect(lost).toHaveBeenCalledTimes(3);
    const missing = vi.fn().mockResolvedValue(new Response("", { status: 404 })); vi.stubGlobal("fetch", missing);
    expect((await run(downloadModelBytes("/model", { retries: 2 }))).error?.message).toContain("404"); expect(missing).toHaveBeenCalledTimes(1);
  });
});
