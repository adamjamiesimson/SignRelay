import { AdaptEngine } from "./engine";
import { loadProvider, type EmbeddingProvider, type ProviderSource } from "./provider";
import type { AdaptReplies, AdaptRequest } from "./session";
import type { PersonalExample } from "./types";

/** Shorter than a camera frame, so a sign is never kept waiting noticeably. */
const SLICE_MS = 12;

/**
 * Runs one engine for a page and looks after its models: it loads the newest one that works and,
 * only while saved signs are still moving to it, the older one they were matched with before.
 */
export class EngineHost {
  readonly engine = new AdaptEngine();
  private current: EmbeddingProvider | null = null;
  private older: EmbeddingProvider | null = null;
  private tried = new Set<string>();
  private work: Promise<unknown> = Promise.resolve();

  constructor(private sources: readonly ProviderSource[]) {}

  /** Answers in order, except that a slow model download must not hold up landmark matching. */
  handle(request: AdaptRequest): Promise<AdaptReplies[keyof AdaptReplies]> {
    if (request.type === "start") return this.start(request.loadNetwork);
    if (request.type === "review") return this.unhurried(() => this.engine.reviewSteps());
    if (request.type === "insights") return this.unhurried(() => this.engine.insightSteps(request.noted));
    const run = this.work.then(() => this.answer(request));
    this.work = run.catch(() => {});
    return run;
  }

  private async answer(request: Exclude<AdaptRequest, { type: "start" | "review" | "insights" }>): Promise<AdaptReplies[keyof AdaptReplies]> {
    const { engine } = this;
    switch (request.type) {
      case "configure": {
        const result = await engine.configure(request.config);
        if (result.state.pending && await this.loadOlder(request.config.examples)) return { ...result, state: engine.state };
        return this.settle(result);
      }
      case "backfill": return this.settle(await engine.backfill(request.count));
      case "recognise": return engine.recognise(request.clip, request.external);
      case "assess": return engine.assess(request.clip, request.target, request.rawEnds);
      case "guide": return engine.guide(request.target);
    }
  }

  /** Advice about all signs, a slice at a time. Everything else goes first, and it starts over when the signs change. */
  private async unhurried<T>(begin: () => Generator<void, T>): Promise<T> {
    await this.work;
    for (let { version } = this.engine, steps = begin(); ;) {
      for (const until = performance.now() + SLICE_MS; performance.now() < until;) { const step = steps.next(); if (step.done) return step.value; }
      await new Promise(resolve => setTimeout(resolve));
      await this.work;
      if (version !== this.engine.version) { version = this.engine.version; steps = begin(); }
    }
  }

  private async start(loadNetwork: boolean): Promise<AdaptReplies["start"]> {
    if (!loadNetwork) return { network: false };
    const { provider, problems } = await loadProvider(this.sources);
    if (provider) { this.current = provider; this.engine.setProviders([provider]); }
    // Landmark matching still works without a model, so this is not fatal.
    return { network: !!provider, ...(provider ? { model: provider.name } : {}), ...(problems.length ? { problem: problems.join(" ") } : {}) };
  }

  /** The model most of the waiting recordings were last matched with, if this build still has it. */
  private async loadOlder(examples: PersonalExample[]): Promise<boolean> {
    if (!this.current || this.older) return false;
    const { model } = this.current, source = this.sources.find(item => item.model !== model && !this.tried.has(item.model) && examples.some(example => example.embedding?.model === item.model || example.previous?.model === item.model));
    if (!source) return false;
    this.tried.add(source.model);
    this.older = (await loadProvider([source])).provider;
    if (this.older) this.engine.setProviders([this.current, this.older]);
    return !!this.older;
  }

  /** Once every recording has moved, one model is enough. */
  private settle<T extends { state: { pending: number } }>(result: T): T {
    if (this.older && !result.state.pending) { this.engine.setProviders([this.current!]); this.older.close?.(); this.older = null; return { ...result, state: this.engine.state }; }
    return result;
  }
}
