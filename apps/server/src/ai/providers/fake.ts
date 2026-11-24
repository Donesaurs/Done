import { GatewayError } from "../errors.ts";
import type { Provider, ProviderName, ProviderRequest, ProviderResult } from "../types.ts";
import { renderSections } from "../untrusted.ts";

export type FakeReply = unknown | ((request: ProviderRequest) => unknown);

type Step = { kind: "reply"; reply: FakeReply } | { kind: "error"; error: GatewayError };

export class FakeProvider implements Provider {
  readonly calls: ProviderRequest[] = [];
  private readonly scripts = new Map<string, Step[]>();
  private readonly defaults = new Map<string, FakeReply>();

  constructor(readonly name: ProviderName = "fake") {}

  reply(taskId: string, reply: FakeReply) {
    this.defaults.set(taskId, reply);
    return this;
  }

  once(taskId: string, reply: FakeReply) {
    this.queue(taskId).push({ kind: "reply", reply });
    return this;
  }

  fail(taskId: string, error: GatewayError, times = 1) {
    for (let index = 0; index < times; index += 1) this.queue(taskId).push({ kind: "error", error });
    return this;
  }

  async complete(request: ProviderRequest): Promise<ProviderResult> {
    this.calls.push(request);
    const step = this.scripts.get(request.taskId)?.shift();
    if (step?.kind === "error") throw step.error;
    const reply = step ? step.reply : this.defaults.get(request.taskId);
    if (reply === undefined) throw new GatewayError("invalid_request", `Fake provider has no reply for ${request.taskId}`);
    const output = typeof reply === "function" ? (reply as (request: ProviderRequest) => unknown)(request) : reply;
    const prompt = `${request.system}\n\n${renderSections(request.sections)}`;
    return {
      output,
      model: request.model,
      stopReason: "end_turn",
      usage: [
        {
          model: request.model,
          inputTokens: Math.ceil(prompt.length / 4),
          outputTokens: Math.ceil(JSON.stringify(output).length / 4),
          cacheReadTokens: 0,
          cacheWrite5mTokens: 0,
          cacheWrite1hTokens: 0,
        },
      ],
    };
  }

  private queue(taskId: string) {
    const existing = this.scripts.get(taskId);
    if (existing) return existing;
    const created: Step[] = [];
    this.scripts.set(taskId, created);
    return created;
  }
}
