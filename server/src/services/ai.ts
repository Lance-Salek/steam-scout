import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";
import { config } from "../config.js";

let client: Anthropic | null = null;

function getClient(): Anthropic {
  if (!config.anthropic.enabled) throw new Error("ANTHROPIC_API_KEY is not set");
  client ??= new Anthropic({ apiKey: config.anthropic.apiKey, timeout: 90_000, maxRetries: 2 });
  return client;
}

/** Models that accept the server-side refusal fallback parameter. */
const FALLBACK_MODELS = new Set([
  "claude-fable-5-2",
  "claude-fable-5-1",
  "claude-opus-5-5",
  "claude-opus-5",
  "claude-sonnet-5-5",
]);

interface StructuredRequest<Schema extends z.ZodType> {
  schema: Schema;
  system: string;
  messages: Anthropic.Beta.BetaMessageParam[];
  effort: "low" | "medium" | "high";
  maxTokens?: number;
}

/**
 * One Messages API call whose reply is constrained to a Zod schema. Callers catch
 * errors and fall back to the non-AI path, so this only needs to throw clearly.
 */
export async function generateStructured<Schema extends z.ZodType>(
  request: StructuredRequest<Schema>,
): Promise<z.infer<Schema>> {
  const model = config.anthropic.model;
  const useFallback = FALLBACK_MODELS.has(model);

  const response = await getClient().beta.messages.parse({
    model,
    max_tokens: request.maxTokens ?? 8000,
    system: request.system,
    messages: request.messages,
    output_config: { effort: request.effort, format: betaZodOutputFormat(request.schema) },
    ...(useFallback ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
  });

  if (response.stop_reason === "refusal") throw new Error("The model declined this request");
  if (response.stop_reason === "max_tokens") throw new Error("The model ran out of output tokens");
  if (!response.parsed_output) throw new Error("The model returned no structured output");
  return response.parsed_output;
}
