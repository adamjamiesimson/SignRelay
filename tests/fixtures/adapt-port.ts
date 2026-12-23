import { vi } from "vitest";
import { EngineHost } from "../../lib/adapt/host";
import type { ProviderSource } from "../../lib/adapt/provider";
import type { AdaptRequest } from "../../lib/adapt/session";

/** The real engine behind a worker-shaped port, so messages are cloned as in a browser. */
export function adaptPort(options: { silent?: boolean; sources?: ProviderSource[] } = {}) {
  const host = new EngineHost(options.sources ?? []);
  const self = { onmessage: null as ((event: MessageEvent) => void) | null, onerror: null as ((event: ErrorEvent) => void) | null, terminate: vi.fn(), sent: [] as AdaptRequest["type"][],
    postMessage(raw: AdaptRequest) {
      const request = structuredClone(raw); self.sent.push(request.type);
      if (options.silent) return;
      void host.handle(request).then(result => self.onmessage?.({ data: structuredClone({ id: request.id, result }) } as MessageEvent));
    } };
  return self;
}
