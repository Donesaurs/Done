import { costUsd } from "./prices.ts";
import { defaultRouting } from "./routing.ts";
import type { ProviderName, Tier, TokenUsage } from "./types.ts";

export type TaskAssumption = {
  task: string;
  perMonth: number;
  tier: Tier;
  requests: number;
  uncachedInput: number;
  cacheRead: number;
  cacheWrite: number;
  visibleOutput: number;
  thinking: number;
  retryFactor: number;
  batchable: boolean;
  note: string;
};

export const assumptions: TaskAssumption[] = [
  {
    task: "Chat turn",
    perMonth: 450,
    tier: "smart",
    requests: 2,
    uncachedInput: 3_200,
    cacheRead: 9_000,
    cacheWrite: 3_000,
    visibleOutput: 800,
    thinking: 1_600,
    retryFactor: 1.05,
    batchable: false,
    note: "totals for 2 requests (answer plus one tool round): ~3K system and tools, ~2.5K today and free slots, ~2K history, each sent twice; ~400 visible and ~800 thinking tokens per request at effort low",
  },
  {
    task: "Quick capture parse",
    perMonth: 300,
    tier: "fast",
    requests: 1,
    uncachedInput: 1_500,
    cacheRead: 0,
    cacheWrite: 0,
    visibleOutput: 150,
    thinking: 200,
    retryFactor: 1,
    batchable: false,
    note: "only when the rules do not match",
  },
  {
    task: "Briefing and wrap-up text",
    perMonth: 60,
    tier: "fast",
    requests: 1,
    uncachedInput: 3_000,
    cacheRead: 0,
    cacheWrite: 0,
    visibleOutput: 200,
    thinking: 400,
    retryFactor: 1.05,
    batchable: false,
    note: "facts collected by code",
  },
  {
    task: "Wrap-up reschedule",
    perMonth: 60,
    tier: "smart",
    requests: 1,
    uncachedInput: 5_000,
    cacheRead: 0,
    cacheWrite: 0,
    visibleOutput: 400,
    thinking: 600,
    retryFactor: 1.05,
    batchable: false,
    note: "only on days with missed blocks",
  },
  {
    task: "Classroom classify",
    perMonth: 90,
    tier: "fast",
    requests: 1,
    uncachedInput: 2_500,
    cacheRead: 0,
    cacheWrite: 0,
    visibleOutput: 250,
    thinking: 300,
    retryFactor: 1.05,
    batchable: false,
    note: "post text plus attachment excerpts",
  },
  {
    task: "Study guide",
    perMonth: 9,
    tier: "deep",
    requests: 1,
    uncachedInput: 30_000,
    cacheRead: 0,
    cacheWrite: 0,
    visibleOutput: 8_000,
    thinking: 6_000,
    retryFactor: 1.2,
    batchable: true,
    note: "30-page PDF sent as extracted text (~25K tokens); guide plus 20 to 30 cards",
  },
  {
    task: "Study schedule",
    perMonth: 9,
    tier: "smart",
    requests: 1,
    uncachedInput: 6_000,
    cacheRead: 0,
    cacheWrite: 0,
    visibleOutput: 600,
    thinking: 900,
    retryFactor: 1.05,
    batchable: false,
    note: "free slots computed by code",
  },
  {
    task: "Work inbox line",
    perMonth: 180,
    tier: "fast",
    requests: 1,
    uncachedInput: 1_500,
    cacheRead: 0,
    cacheWrite: 0,
    visibleOutput: 100,
    thinking: 150,
    retryFactor: 1,
    batchable: false,
    note: "one line per new item",
  },
  {
    task: "PR pre-review",
    perMonth: 60,
    tier: "smart",
    requests: 1,
    uncachedInput: 12_000,
    cacheRead: 0,
    cacheWrite: 0,
    visibleOutput: 1_200,
    thinking: 3_000,
    retryFactor: 1.05,
    batchable: false,
    note: "~9K-token diff plus context",
  },
  {
    task: "Draft reply",
    perMonth: 60,
    tier: "smart",
    requests: 1,
    uncachedInput: 4_000,
    cacheRead: 0,
    cacheWrite: 0,
    visibleOutput: 400,
    thinking: 800,
    retryFactor: 1,
    batchable: false,
    note: "thread plus the person's notes",
  },
  {
    task: "Research document (format step)",
    perMonth: 9,
    tier: "smart",
    requests: 1,
    uncachedInput: 10_000,
    cacheRead: 0,
    cacheWrite: 0,
    visibleOutput: 2_500,
    thinking: 1_500,
    retryFactor: 1.05,
    batchable: false,
    note: "the research itself runs in Hermes on the subscription",
  },
  {
    task: "Weekly review",
    perMonth: 4,
    tier: "smart",
    requests: 1,
    uncachedInput: 15_000,
    cacheRead: 0,
    cacheWrite: 0,
    visibleOutput: 2_000,
    thinking: 1_500,
    retryFactor: 1,
    batchable: true,
    note: "aggregates by code",
  },
];

export function usageOf(task: TaskAssumption): TokenUsage {
  return {
    inputTokens: task.uncachedInput,
    cacheReadTokens: task.cacheRead,
    cacheWrite5mTokens: task.cacheWrite,
    cacheWrite1hTokens: 0,
    outputTokens: task.visibleOutput + task.thinking,
  };
}

export function monthlyCost(task: TaskAssumption, model: string, options: { batch?: boolean } = {}) {
  const perOccurrence = costUsd(model, usageOf(task), { batch: options.batch && task.batchable });
  return perOccurrence * task.retryFactor * task.perMonth;
}

export type Scenario = {
  name: string;
  tierFor: (task: TaskAssumption) => Tier;
  batch?: boolean;
  split?: { task: string; share: number; tier: Tier };
};

export const scenarios: Scenario[] = [
  { name: "Recommended tier mix", tierFor: (task) => task.tier },
  { name: "Mix, study guides and weekly review in Batch", tierFor: (task) => task.tier, batch: true },
  {
    name: "Mix, half of chat turns routed to fast",
    tierFor: (task) => task.tier,
    split: { task: "Chat turn", share: 0.5, tier: "fast" },
  },
  { name: "Everything on smart", tierFor: () => "smart" },
  { name: "Everything on fast", tierFor: () => "fast" },
  { name: "Everything on deep", tierFor: () => "deep" },
];

export function scenarioTotal(scenario: Scenario, provider: ProviderName) {
  const modelFor = (tier: Tier) => defaultRouting.models[provider]![tier]!;
  return assumptions.reduce((sum, task) => {
    const full = monthlyCost(task, modelFor(scenario.tierFor(task)), { batch: scenario.batch });
    const split = scenario.split;
    if (!split || split.task !== task.task) return sum + full;
    const moved = monthlyCost(task, modelFor(split.tier), { batch: scenario.batch });
    return sum + full * (1 - split.share) + moved * split.share;
  }, 0);
}
