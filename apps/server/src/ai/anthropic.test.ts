import { describe, expect, test } from "bun:test";
import Anthropic from "@anthropic-ai/sdk";
import type { BetaUsage } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { GatewayError } from "./errors.ts";
import { classifyInput, classifyOutput } from "./fixtures.ts";
import {
  AnthropicProvider,
  buildAnthropicRequest,
  mapAnthropicError,
  type ParseCall,
  type ParsedReply,
  serverFallbackBeta,
  usageSlices,
} from "./providers/anthropic.ts";
import { classroomClassify } from "./specs/classroom-classify.ts";
import type { ProviderRequest } from "./types.ts";

function request(overrides: Partial<ProviderRequest> = {}): ProviderRequest {
  return {
    taskId: classroomClassify.id,
    model: "claude-haiku-5-5",
    system: classroomClassify.system,
    sections: classroomClassify.render(classifyInput),
    output: classroomClassify.output,
    maxOutputTokens: 2_000,
    effort: "low",
    cacheConversation: false,
    timeoutMs: 60_000,
    ...overrides,
  };
}

function usage(overrides: Partial<BetaUsage> = {}): BetaUsage {
  return {
    input_tokens: 1_000,
    output_tokens: 200,
    cache_read_input_tokens: 3_000,
    cache_creation_input_tokens: 500,
    cache_creation: { ephemeral_5m_input_tokens: 500, ephemeral_1h_input_tokens: 0 },
    iterations: null,
    ...overrides,
  } as BetaUsage;
}

function reply(overrides: Partial<ParsedReply> = {}): ParsedReply {
  return { model: "claude-haiku-5-5", stop_reason: "end_turn", parsed_output: classifyOutput, usage: usage(), ...overrides };
}

describe("Anthropic request", () => {
  test("caches the system prompt, asks for structured output and sets effort", () => {
    const params = buildAnthropicRequest(request());
    expect(params.model).toBe("claude-haiku-5-5");
    expect(params.max_tokens).toBe(2_000);
    expect(params.thinking).toEqual({ type: "adaptive" });
    const system = params.system as { text: string; cache_control: unknown }[];
    expect(system[0]!.cache_control).toEqual({ type: "ephemeral" });
    expect(system[0]!.text).toContain("untrusted_content");
    expect(params.output_config?.effort).toBe("low");
    expect(params.output_config?.format?.type).toBe("json_schema");
    expect(params.cache_control).toBeUndefined();
    expect(params.fallbacks).toBeUndefined();
    expect(params.messages[0]!.content as string).toContain('<untrusted_content source="classroom" id="item-1">');
  });

  test("turns on server-side refusal fallback for Opus and Sonnet 5.5", () => {
    for (const model of ["claude-opus-5-5", "claude-sonnet-5-5"]) {
      const params = buildAnthropicRequest(request({ model }));
      expect(params.betas).toEqual([serverFallbackBeta]);
      expect(params.fallbacks).toBe("default");
    }
  });

  test("adds automatic caching for conversations", () => {
    expect(buildAnthropicRequest(request({ cacheConversation: true })).cache_control).toEqual({ type: "ephemeral" });
  });
});

describe("Anthropic usage", () => {
  test("splits cache writes by TTL", () => {
    expect(usageSlices({ model: "claude-haiku-5-5", usage: usage() })).toEqual([
      { model: "claude-haiku-5-5", inputTokens: 1_000, outputTokens: 200, cacheReadTokens: 3_000, cacheWrite5mTokens: 500, cacheWrite1hTokens: 0 },
    ]);
  });

  test("bills each model that ran when a fallback happened", () => {
    const slices = usageSlices({
      model: "claude-opus-5",
      usage: usage({
        iterations: [
          { type: "message", model: "claude-opus-5-5", input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, cache_creation: null },
          { type: "fallback_message", model: "claude-opus-5", input_tokens: 10, output_tokens: 50, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, cache_creation: null },
        ],
      } as Partial<BetaUsage>),
    });
    expect(slices.map((slice) => [slice.model, slice.outputTokens])).toEqual([
      ["claude-opus-5-5", 5],
      ["claude-opus-5", 50],
    ]);
  });
});

describe("Anthropic errors", () => {
  test("maps SDK errors to retryable and non-retryable kinds", () => {
    const headers = new Headers({ "retry-after": "7" });
    const rate = mapAnthropicError(Anthropic.APIError.generate(429, {}, "slow down", headers));
    expect([rate.kind, rate.retryable, rate.retryAfterMs]).toEqual(["rate_limited", true, 7_000]);
    expect(mapAnthropicError(Anthropic.APIError.generate(529, {}, "busy", new Headers())).kind).toBe("overloaded");
    expect(mapAnthropicError(Anthropic.APIError.generate(500, {}, "oops", new Headers())).kind).toBe("server");
    expect(mapAnthropicError(new Anthropic.APIConnectionError({ message: "offline" })).kind).toBe("network");
    expect(mapAnthropicError(new Anthropic.APIConnectionTimeoutError()).kind).toBe("timeout");
    const bad = mapAnthropicError(Anthropic.APIError.generate(400, {}, "bad", new Headers()));
    expect([bad.kind, bad.retryable, bad.fallbackEligible]).toEqual(["invalid_request", false, false]);
    const auth = mapAnthropicError(Anthropic.APIError.generate(401, {}, "key", new Headers()));
    expect([auth.kind, auth.retryable, auth.fallbackEligible]).toEqual(["auth", false, true]);
    expect(mapAnthropicError(new Anthropic.AnthropicError("Failed to parse structured output")).kind).toBe("schema");
    expect(mapAnthropicError(new TypeError("bug")).kind).toBe("internal");
  });
});

describe("Anthropic provider", () => {
  function provider(result: ParsedReply | Error) {
    const calls: Parameters<ParseCall>[] = [];
    const parse: ParseCall = async (params, options) => {
      calls.push([params, options]);
      if (result instanceof Error) throw result;
      return result;
    };
    return { calls, provider: new AnthropicProvider(parse) };
  }

  test("returns parsed output and usage", async () => {
    const { calls, provider: anthropic } = provider(reply());
    const result = await anthropic.complete(request());
    expect(result.output).toEqual(classifyOutput);
    expect(result.usage[0]!.cacheReadTokens).toBe(3_000);
    expect(calls[0]![1]).toEqual({ timeout: 60_000 });
  });

  test("reports refusals with their usage so the ledger can bill them", async () => {
    const { provider: anthropic } = provider(reply({ stop_reason: "refusal", parsed_output: null }));
    const error = (await anthropic.complete(request()).catch((caught) => caught)) as GatewayError;
    expect(error.kind).toBe("refusal");
    expect(error.fallbackEligible).toBe(false);
    expect(error.usage).toHaveLength(1);
  });

  test("reports truncation and missing output", async () => {
    const truncated = provider(reply({ stop_reason: "max_tokens", parsed_output: null }));
    expect(((await truncated.provider.complete(request()).catch((caught) => caught)) as GatewayError).kind).toBe("truncated");
    const empty = provider(reply({ parsed_output: null }));
    expect(((await empty.provider.complete(request()).catch((caught) => caught)) as GatewayError).kind).toBe("schema");
  });

  test("maps thrown SDK errors", async () => {
    const { provider: anthropic } = provider(Anthropic.APIError.generate(529, {}, "busy", new Headers()));
    const error = (await anthropic.complete(request()).catch((caught) => caught)) as GatewayError;
    expect(error.kind).toBe("overloaded");
  });
});
