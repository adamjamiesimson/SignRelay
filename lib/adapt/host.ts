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

  private sources: readonly ProviderSource[];

  /** @param choose the models for a configuration by name, or always the same ones. */
  constructor(private choose: readonly ProviderSource[] | ((configuration?: string) => readonly ProviderSource[])) { this.sources = typeof choose === "function" ? choose() : choose; }

  /** Answers in order, except that a slow model download must not hold up landmark matching. */
  handle(request: AdaptRequest): Promise<AdaptReplies[keyof AdaptReplies]> {
    if (request.type === "start") return this.start(request.loadNetwork, request.configuration);
    if (request.type === "upgrade") return this.upgrade();
    if (request.type === "review") return this.unhurried(() => this.engine.reviewSteps());
    if (request.type === "insights") return this.unhurried(() => this.engine.insightSteps(request.noted));
    const run = this.work.then(() => this.answer(request));
    this.work = run.catch(() => {});
    return run;
  }

  private async answer(request: Exclude<AdaptRequest, { type: "start" | "upgrade" | "review" | "insights" }>): Promise<AdaptReplies[keyof AdaptReplies]> {
    const { engine } = this;
    switch (request.type) {
      case "configure": {
        const result = await engine.configure(request.config);
        if (result.state.pending && await this.loadOlder(request.config.examples)) return { ...result, state: engine.state };
        return { ...this.settle(result), ...(this.better && request.config.examples.some(example => example.clip) ? { upgrade: true } : {}) };
      }
      case "backfill": return this.settle(await engine.backfill(request.count));
      case "recognise": return engine.recognise(request.clip, request.external);
      case "assess": return engine.assess(request.clip, request.target, request.rawEnds, request.secondHandLost);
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

  private async start(loadNetwork: boolean, configuration?: string): Promise<AdaptReplies["start"]> {
    if (typeof this.choose === "function") this.sources = this.choose(configuration);
    if (!loadNetwork) return { network: false };
    const { provider, problems } = await loadProvider(this.sources.filter(source => !source.whenTaught));
    if (provider) { this.current = provider; this.engine.setProviders([provider], this.better?.model); }
    // Landmark matching still works without a model, so this is not fatal.
    return { network: !!provider, ...(provider ? { model: provider.name } : {}), ...(problems.length ? { problem: problems.join(" ") } : {}) };
  }

  /** A model that is only worth its download once something was taught, and has not been tried yet. */
  private get better() { return this.current && this.sources.find(source => source.whenTaught && !this.tried.has(source.model)); }

  /** Loads it beside the one that is matching, which goes on until every recording has moved. When it fails, nothing changes. */
  private async upgrade(): Promise<AdaptReplies["upgrade"]> {
    const source = this.better;
    if (!source) return { state: this.engine.state };
    this.tried.add(source.model);
    const { provider, problems } = await loadProvider([source], [this.current!]);
    // In turn with everything else, so that no answer mixes two models.
    const swap = this.work.then(() => {
      if (!provider) { this.engine.setProviders([this.current!]); return; }
      this.close(this.older, provider); this.older = this.current; this.current = provider;
      this.engine.setProviders([provider, this.older!]);
    });
    this.work = swap.catch(() => {});
    await swap;
    return { state: this.settle({ state: this.engine.state }).state, ...(problems.length ? { problem: problems.join(" ") } : {}) };
  }

  private close(provider: EmbeddingProvider | null, keeping: EmbeddingProvider) { if (provider && keeping.words !== provider) provider.close?.(); }

  /** The model most of the waiting recordings were last matched with, if this build still has it. */
  private async loadOlder(examples: PersonalExample[]): Promise<boolean> {
    if (!this.current || this.older) return false;
    const { model } = this.current, source = this.sources.find(item => !item.whenTaught && item.model !== model && !this.tried.has(item.model) && examples.some(example => example.embedding?.model === item.model || example.previous?.model === item.model));
    if (!source) return false;
    this.tried.add(source.model);
    this.older = (await loadProvider([source])).provider;
    if (this.older) this.engine.setProviders([this.current, this.older]);
    return !!this.older;
  }

  /** Once every recording has moved, one model is enough. */
  private settle<T extends { state: { pending: number } }>(result: T): T {
    if (this.older && !result.state.pending) { this.engine.setProviders([this.current!]); this.close(this.older, this.current!); this.older = null; return { ...result, state: this.engine.state }; }
    return result;
  }
}
