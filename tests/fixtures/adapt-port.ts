import { vi } from "vitest";
import { AdaptEngine } from "../../lib/adapt/engine";
import type { AdaptRequest } from "../../lib/adapt/session";

/** The real engine behind a worker-shaped port, so messages are cloned as in a browser. */
export function adaptPort(options: { silent?: boolean } = {}) {
  const engine = new AdaptEngine();
  const self = { onmessage: null as ((event: MessageEvent) => void) | null, onerror: null as ((event: ErrorEvent) => void) | null, terminate: vi.fn(), sent: [] as AdaptRequest["type"][],
    postMessage(raw: AdaptRequest) {
      const request = structuredClone(raw); self.sent.push(request.type);
      if (options.silent) return;
      void answer(request).then(result => self.onmessage?.({ data: structuredClone({ id: request.id, result }) } as MessageEvent));
    } };
  async function answer(request: AdaptRequest) {
    switch (request.type) {
      case "start": return { network: false };
      case "configure": return engine.configure(request.config);
      case "recognise": return engine.recognise(request.clip, request.external);
      case "assess": return engine.assess(request.clip, request.target, request.rawEnds);
      case "guide": return engine.guide(request.target);
      case "review": return engine.review();
    }
  }
  return self;
}
