import type { z } from "zod";

export const tiers = ["fast", "smart", "deep"] as const;
export type Tier = (typeof tiers)[number];

export const providerNames = ["anthropic", "openai", "fake"] as const;
export type ProviderName = (typeof providerNames)[number];

export const lanes = ["browser", "llm", "agent", "codex"] as const;
export type Lane = (typeof lanes)[number];

export type Effort = "low" | "medium" | "high";

export type TokenUsage = {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWrite5mTokens: number;
  cacheWrite1hTokens: number;
};

export type UsageSlice = TokenUsage & { model: string };

export type PromptSection = {
  text: string;
  untrusted?: { source: string; id: string };
};

export type ProposalDraft = {
  kind: "calendar_block" | "task" | "reply" | "reschedule";
  title: string;
  payload: Record<string, unknown>;
};

export type TaskSpec<Input = unknown, Output = unknown> = {
  id: string;
  version: number;
  engine: "llm";
  tier: Tier;
  effort: Effort;
  lane: Lane;
  system: string;
  input: z.ZodType<Input>;
  output: z.ZodType<Output>;
  render: (input: Input) => PromptSection[];
  check?: (output: Output, input: Input) => string[];
  budget: { maxInputTokens: number; maxOutputTokens: number; maxCostUsd: number };
  approval: "none" | "proposal";
  toProposals?: (output: Output, input: Input) => ProposalDraft[];
  idempotencyKey?: (input: Input) => string;
  cacheConversation?: boolean;
  timeoutMs?: number;
};

export type ProviderRequest = {
  taskId: string;
  model: string;
  system: string;
  sections: PromptSection[];
  output: z.ZodType;
  maxOutputTokens: number;
  effort: Effort;
  cacheConversation: boolean;
  timeoutMs: number;
};

export type ProviderResult = {
  output: unknown;
  model: string;
  usage: UsageSlice[];
  stopReason: string;
};

export interface Provider {
  readonly name: ProviderName;
  complete(request: ProviderRequest): Promise<ProviderResult>;
}
