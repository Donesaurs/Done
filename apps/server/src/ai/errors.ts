import type { UsageSlice } from "./types.ts";

export const errorKinds = [
  "rate_limited",
  "overloaded",
  "server",
  "network",
  "timeout",
  "auth",
  "invalid_request",
  "refusal",
  "truncated",
  "schema",
  "input_too_large",
  "budget_blocked",
  "unknown_task",
  "no_provider",
  "internal",
] as const;
export type ErrorKind = (typeof errorKinds)[number];

const retryableKinds = new Set<ErrorKind>(["rate_limited", "overloaded", "server", "network", "timeout"]);
const fallbackKinds = new Set<ErrorKind>(["rate_limited", "overloaded", "server", "network", "timeout", "auth"]);

export class GatewayError extends Error {
  constructor(
    readonly kind: ErrorKind,
    message: string,
    readonly retryAfterMs?: number,
    readonly usage: UsageSlice[] = [],
  ) {
    super(message);
    this.name = "GatewayError";
  }

  get retryable() {
    return retryableKinds.has(this.kind);
  }

  get fallbackEligible() {
    return fallbackKinds.has(this.kind);
  }
}

export function asGatewayError(error: unknown): GatewayError {
  if (error instanceof GatewayError) return error;
  const message = error instanceof Error ? error.message : String(error);
  return new GatewayError("internal", message);
}
