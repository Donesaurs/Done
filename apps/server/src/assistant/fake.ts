import type { AskEngine, PlanLimits, TurnOutcome, TurnRequest } from "./engine.ts";

export class FakeEngine implements AskEngine {
  readonly name = "fake";
  calls: TurnRequest[] = [];

  constructor(private readonly reply: (req: TurnRequest) => string | Error = () => "ok") {}

  status() {
    return { ready: true, error: null };
  }

  close() {}

  async planLimits(): Promise<PlanLimits> {
    return { planType: "test", shortWindow: { usedPercent: 5, windowMinutes: 300, resetsAt: null }, weekly: { usedPercent: 10, windowMinutes: 10080, resetsAt: null }, checkedAt: Date.now() };
  }

  async run(req: TurnRequest): Promise<TurnOutcome> {
    this.calls.push(req);
    const out = this.reply(req);
    if (out instanceof Error) throw out;
    for (const part of out.match(/.{1,8}/gs) ?? []) req.onDelta?.(part);
    return { threadId: req.threadId ?? `thread-${this.calls.length}`, text: out, model: "fake", firstTokenMs: 1, totalMs: 2, usage: { inputTokens: 10, cachedInputTokens: 5, outputTokens: 3 } };
  }
}
