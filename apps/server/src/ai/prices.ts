import type { ProviderName, TokenUsage, UsageSlice } from "./types.ts";

export type Rates = {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite5m: number;
  cacheWrite1h: number;
};

export type ModelPrice = {
  provider: ProviderName;
  model: string;
  standard: Rates;
  longContext?: { aboveInputTokens: number; rates: Rates };
  batchDiscount: number;
};

export const pricesCheckedOn = "2026-11-24";

export const priceSources = {
  anthropic: "https://platform.claude.com/docs/en/about-claude/pricing",
  openai: "https://developers.openai.com/api/docs/pricing",
} as const;

function anthropicRates(input: number, output: number, cacheReadMultiplier: number): Rates {
  return {
    input,
    output,
    cacheRead: input * cacheReadMultiplier,
    cacheWrite5m: input * 1.25,
    cacheWrite1h: input * 2,
  };
}

function openaiRates(input: number, cachedInput: number, output: number): Rates {
  return { input, output, cacheRead: cachedInput, cacheWrite5m: input, cacheWrite1h: input };
}

export const priceTable: Record<string, ModelPrice> = {
  "claude-haiku-5-5": {
    provider: "anthropic",
    model: "claude-haiku-5-5",
    standard: anthropicRates(0.1, 0.5, 0.1),
    longContext: { aboveInputTokens: 100_000, rates: anthropicRates(0.5, 2.5, 0.1) },
    batchDiscount: 0.5,
  },
  "claude-sonnet-5-5": {
    provider: "anthropic",
    model: "claude-sonnet-5-5",
    standard: anthropicRates(2, 10, 0.05),
    batchDiscount: 0.5,
  },
  "claude-opus-5-5": {
    provider: "anthropic",
    model: "claude-opus-5-5",
    standard: anthropicRates(4, 20, 0.05),
    batchDiscount: 0.5,
  },
  "claude-sonnet-5": {
    provider: "anthropic",
    model: "claude-sonnet-5",
    standard: anthropicRates(2, 10, 0.1),
    batchDiscount: 0.5,
  },
  "claude-opus-5": {
    provider: "anthropic",
    model: "claude-opus-5",
    standard: anthropicRates(5, 25, 0.1),
    batchDiscount: 0.5,
  },
  "gpt-6-luna": {
    provider: "openai",
    model: "gpt-6-luna",
    standard: openaiRates(0.1, 0.01, 0.5),
    longContext: { aboveInputTokens: 272_000, rates: openaiRates(0.2, 0.02, 0.75) },
    batchDiscount: 0.5,
  },
  "gpt-6.2-sol": {
    provider: "openai",
    model: "gpt-6.2-sol",
    standard: openaiRates(2, 0.1, 10),
    longContext: { aboveInputTokens: 272_000, rates: openaiRates(4, 0.2, 15) },
    batchDiscount: 0.5,
  },
  "gpt-6.2-astra": {
    provider: "openai",
    model: "gpt-6.2-astra",
    standard: openaiRates(8, 0.4, 40),
    longContext: { aboveInputTokens: 272_000, rates: openaiRates(16, 0.8, 60) },
    batchDiscount: 0.5,
  },
  "fake-fast": { provider: "fake", model: "fake-fast", standard: anthropicRates(0.1, 0.5, 0.1), batchDiscount: 0.5 },
  "fake-smart": { provider: "fake", model: "fake-smart", standard: anthropicRates(2, 10, 0.1), batchDiscount: 0.5 },
  "fake-deep": { provider: "fake", model: "fake-deep", standard: anthropicRates(4, 20, 0.1), batchDiscount: 0.5 },
};

export const unpricedModelRates: Rates = anthropicRates(10, 50, 0.1);

export function isPriced(model: string) {
  return model in priceTable;
}

export function priceFor(model: string): ModelPrice {
  return priceTable[model] ?? { provider: "fake", model, standard: unpricedModelRates, batchDiscount: 1 };
}

export function promptTokens(usage: TokenUsage) {
  return usage.inputTokens + usage.cacheReadTokens + usage.cacheWrite5mTokens + usage.cacheWrite1hTokens;
}

export function ratesFor(model: string, usage: TokenUsage): Rates {
  const price = priceFor(model);
  if (price.longContext && promptTokens(usage) > price.longContext.aboveInputTokens) return price.longContext.rates;
  return price.standard;
}

export function costUsd(model: string, usage: TokenUsage, options: { batch?: boolean } = {}) {
  const rates = ratesFor(model, usage);
  const perToken =
    usage.inputTokens * rates.input +
    usage.outputTokens * rates.output +
    usage.cacheReadTokens * rates.cacheRead +
    usage.cacheWrite5mTokens * rates.cacheWrite5m +
    usage.cacheWrite1hTokens * rates.cacheWrite1h;
  const multiplier = options.batch ? priceFor(model).batchDiscount : 1;
  return (perToken / 1_000_000) * multiplier;
}

export function costOfSlices(slices: UsageSlice[]) {
  return slices.reduce((sum, slice) => sum + costUsd(slice.model, slice), 0);
}

export function worstCaseCostUsd(model: string, maxInputTokens: number, maxOutputTokens: number) {
  return costUsd(model, {
    inputTokens: 0,
    outputTokens: maxOutputTokens,
    cacheReadTokens: 0,
    cacheWrite5mTokens: maxInputTokens,
    cacheWrite1hTokens: 0,
  });
}

export function emptyUsage(): TokenUsage {
  return { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWrite5mTokens: 0, cacheWrite1hTokens: 0 };
}

export function sumUsage(slices: TokenUsage[]): TokenUsage {
  return slices.reduce(
    (total, slice) => ({
      inputTokens: total.inputTokens + slice.inputTokens,
      outputTokens: total.outputTokens + slice.outputTokens,
      cacheReadTokens: total.cacheReadTokens + slice.cacheReadTokens,
      cacheWrite5mTokens: total.cacheWrite5mTokens + slice.cacheWrite5mTokens,
      cacheWrite1hTokens: total.cacheWrite1hTokens + slice.cacheWrite1hTokens,
    }),
    emptyUsage(),
  );
}
