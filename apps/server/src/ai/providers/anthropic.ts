import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { BetaUsage, MessageCreateParamsNonStreaming } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { GatewayError } from "../errors.ts";
import type { Provider, ProviderRequest, ProviderResult, UsageSlice } from "../types.ts";
import { renderSections, untrustedRule } from "../untrusted.ts";

export type ParsedReply = {
  model: string;
  stop_reason: string | null;
  parsed_output: unknown;
  usage: BetaUsage;
};

export type ParseCall = (params: MessageCreateParamsNonStreaming, options: { timeout: number }) => Promise<ParsedReply>;

const serverFallbackModels = new Set(["claude-opus-5-5", "claude-sonnet-5-5"]);
export const serverFallbackBeta = "server-side-fallback-2026-07-01";

export function buildAnthropicRequest(request: ProviderRequest): MessageCreateParamsNonStreaming {
  const params: MessageCreateParamsNonStreaming = {
    model: request.model,
    max_tokens: request.maxOutputTokens,
    thinking: { type: "adaptive" },
    system: [{ type: "text", text: `${request.system}\n\n${untrustedRule}`, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: renderSections(request.sections) }],
    output_config: { effort: request.effort, format: betaZodOutputFormat(request.output) },
  };
  if (request.cacheConversation) params.cache_control = { type: "ephemeral" };
  if (serverFallbackModels.has(request.model)) {
    params.betas = [serverFallbackBeta];
    params.fallbacks = "default";
  }
  return params;
}

function sliceFrom(model: string, usage: {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens: number | null;
  cache_creation_input_tokens: number | null;
  cache_creation: { ephemeral_5m_input_tokens: number; ephemeral_1h_input_tokens: number } | null;
}): UsageSlice {
  const write1h = usage.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  const write5m = usage.cache_creation?.ephemeral_5m_input_tokens ?? (usage.cache_creation_input_tokens ?? 0) - write1h;
  return {
    model,
    inputTokens: usage.input_tokens,
    outputTokens: usage.output_tokens,
    cacheReadTokens: usage.cache_read_input_tokens ?? 0,
    cacheWrite5mTokens: write5m,
    cacheWrite1hTokens: write1h,
  };
}

export function usageSlices(reply: Pick<ParsedReply, "model" | "usage">): UsageSlice[] {
  const iterations = (reply.usage.iterations ?? []).flatMap((iteration) =>
    iteration.type === "message" || iteration.type === "fallback_message"
      ? [sliceFrom(iteration.model ?? reply.model, iteration)]
      : [],
  );
  return iterations.length > 0 ? iterations : [sliceFrom(reply.model, reply.usage)];
}

function retryAfterMs(headers: Headers | undefined) {
  const value = headers?.get("retry-after");
  if (!value) return undefined;
  const seconds = Number(value);
  return Number.isFinite(seconds) ? seconds * 1000 : undefined;
}

export function mapAnthropicError(error: unknown): GatewayError {
  if (error instanceof GatewayError) return error;
  if (error instanceof Anthropic.RateLimitError) return new GatewayError("rate_limited", error.message, retryAfterMs(error.headers));
  if (error instanceof Anthropic.APIConnectionTimeoutError) return new GatewayError("timeout", error.message);
  if (error instanceof Anthropic.APIConnectionError) return new GatewayError("network", error.message);
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
    return new GatewayError("auth", error.message);
  }
  if (error instanceof Anthropic.OverloadedError) return new GatewayError("overloaded", error.message, retryAfterMs(error.headers));
  if (error instanceof Anthropic.InternalServerError) return new GatewayError("server", error.message);
  if (error instanceof Anthropic.APIError) {
    if (error.status === 408) return new GatewayError("timeout", error.message);
    if (typeof error.status === "number" && error.status >= 500) return new GatewayError("server", error.message);
    return new GatewayError("invalid_request", error.message);
  }
  if (error instanceof Anthropic.AnthropicError) return new GatewayError("schema", error.message);
  return new GatewayError("internal", error instanceof Error ? error.message : String(error));
}

export class AnthropicProvider implements Provider {
  readonly name = "anthropic" as const;

  constructor(private readonly parse: ParseCall) {}

  async complete(request: ProviderRequest): Promise<ProviderResult> {
    let reply: ParsedReply;
    try {
      reply = await this.parse(buildAnthropicRequest(request), { timeout: request.timeoutMs });
    } catch (error) {
      throw mapAnthropicError(error);
    }
    const usage = usageSlices(reply);
    if (reply.stop_reason === "refusal") throw new GatewayError("refusal", `Model declined ${request.taskId}`, undefined, usage);
    if (reply.stop_reason === "max_tokens") throw new GatewayError("truncated", `${request.taskId} hit max_tokens`, undefined, usage);
    if (reply.parsed_output == null) throw new GatewayError("schema", `${request.taskId} returned no parsable output`, undefined, usage);
    return { output: reply.parsed_output, model: reply.model, usage, stopReason: reply.stop_reason ?? "end_turn" };
  }
}

export function createAnthropicProvider() {
  const client = new Anthropic({ maxRetries: 0 });
  return new AnthropicProvider((params, options) => client.beta.messages.parse(params, options));
}
