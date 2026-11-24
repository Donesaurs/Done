import { describe, expect, test } from "bun:test";
import { costUsd, emptyUsage, priceFor, worstCaseCostUsd } from "./prices.ts";
import { defaultRouting } from "./routing.ts";
import { builtInSpecs } from "./specs/index.ts";
import type { ProviderName } from "./types.ts";

const million = 1_000_000;

describe("price table", () => {
  test("matches the published Anthropic rates", () => {
    expect(priceFor("claude-opus-5-5").standard).toEqual({ input: 4, output: 20, cacheRead: 0.2, cacheWrite5m: 5, cacheWrite1h: 8 });
    expect(priceFor("claude-sonnet-5-5").standard).toEqual({ input: 2, output: 10, cacheRead: 0.1, cacheWrite5m: 2.5, cacheWrite1h: 4 });
    const haiku = priceFor("claude-haiku-5-5").standard;
    expect(haiku.input).toBe(0.1);
    expect(haiku.output).toBe(0.5);
    expect(haiku.cacheRead).toBeCloseTo(0.01, 10);
    expect(haiku.cacheWrite5m).toBeCloseTo(0.125, 10);
  });

  test("matches the published OpenAI rates", () => {
    expect(priceFor("gpt-6.2-sol").standard).toMatchObject({ input: 2, cacheRead: 0.1, output: 10 });
    expect(priceFor("gpt-6.2-astra").standard).toMatchObject({ input: 8, cacheRead: 0.4, output: 40 });
    expect(priceFor("gpt-6-luna").standard).toMatchObject({ input: 0.1, cacheRead: 0.01, output: 0.5 });
  });

  test("unknown models are priced conservatively instead of throwing", () => {
    expect(priceFor("some-new-model").standard.output).toBe(50);
  });
});

describe("cost calculator", () => {
  test("charges each token class at its rate", () => {
    const cost = costUsd("claude-sonnet-5-5", {
      inputTokens: million,
      outputTokens: million,
      cacheReadTokens: million,
      cacheWrite5mTokens: million,
      cacheWrite1hTokens: million,
    });
    expect(cost).toBeCloseTo(2 + 10 + 0.1 + 2.5 + 4, 10);
  });

  test("switches Haiku 5.5 to long-context rates above 100K prompt tokens, cache included", () => {
    const short = costUsd("claude-haiku-5-5", { ...emptyUsage(), inputTokens: 100_000 });
    const long = costUsd("claude-haiku-5-5", { ...emptyUsage(), inputTokens: 1_000, cacheReadTokens: 100_000 });
    expect(short).toBeCloseTo(0.01, 10);
    expect(long).toBeCloseTo((1_000 * 0.5 + 100_000 * 0.05) / million, 10);
  });

  test("applies the batch discount", () => {
    const usage = { ...emptyUsage(), inputTokens: million, outputTokens: million };
    expect(costUsd("claude-opus-5-5", usage, { batch: true })).toBeCloseTo(12, 10);
  });
});

describe("spec budgets", () => {
  for (const spec of builtInSpecs) {
    for (const provider of ["anthropic", "openai"] as ProviderName[]) {
      const model = defaultRouting.models[provider]?.[spec.tier];
      test(`${spec.id} worst case on ${model} stays under its cap`, () => {
        expect(model).toBeDefined();
        const worst = worstCaseCostUsd(model!, spec.budget.maxInputTokens, spec.budget.maxOutputTokens);
        expect(worst).toBeLessThanOrEqual(spec.budget.maxCostUsd);
      });
    }
  }
});
