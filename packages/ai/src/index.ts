import type { AskPlanner, Readers, Writer } from "@ebo/engine";
import { modelAskPlanner } from "./ask";
import { LIST_PRICES } from "./catalog";
import { inferenceClient, type InferenceClient } from "./client";
import { geminiClient } from "./gemini";
import { modelReaders } from "./readers";
import { modelWriter } from "./write";

export * from "./ask";
export * from "./bench";
export * from "./catalog";
export * from "./client";
export * from "./fields";
export * from "./gemini";
export * from "./prompts";
export * from "./readers";
export * from "./write";

/** Text: classifying, extracting, emails and questions. Pictures go to a stronger model. */
export const DEFAULT_MODEL = "gemini-3.5-flash-lite";
export const DEFAULT_IMAGE_MODEL = "gemini-3.8-flash";

type Env = Record<string, string | undefined>;
type Price = { input: number; output: number };

export interface AiConfig {
  provider: "gemini" | "openai-compatible";
  client: InferenceClient;
  model: string;
  classifyModel?: string;
  /** Null when the provider can't be sent pictures. */
  imageModel: string | null;
  jsonMode: "object" | "schema";
  price: Price;
  imagePrice: Price;
}

const FREE: Price = { input: 0, output: 0 };

/**
 * The model this deployment reads with, or null for the built-in rules only.
 *
 * Gemini, with either:
 *   GEMINI_API_KEY                    a Gemini API key (AI Studio)
 *   GOOGLE_GENAI_USE_VERTEXAI=true    Agent Platform (Vertex AI) on the machine's Google credentials,
 *   GOOGLE_CLOUD_PROJECT, _LOCATION     with the project and location (default "global")
 * and optionally:
 *   GEMINI_MODEL, GEMINI_CLASSIFY_MODEL, GEMINI_IMAGE_MODEL
 *   GEMINI_JSON_MODE                  "object" (default) or "schema"
 *
 * Or any OpenAI-compatible server, such as a self-hosted Gemma (text only):
 *   VULTR_INFERENCE_API_KEY, _URL, _MODEL, _CLASSIFY_MODEL, _JSON_MODE, _USD_PER_M_IN, _USD_PER_M_OUT
 */
export function aiFromEnv(env: Env = process.env): AiConfig | null {
  const gemini = geminiFromEnv(env);
  if (gemini) {
    const model = env.GEMINI_MODEL || DEFAULT_MODEL;
    const imageModel = env.GEMINI_IMAGE_MODEL || DEFAULT_IMAGE_MODEL;
    return {
      provider: "gemini",
      client: gemini,
      model,
      classifyModel: env.GEMINI_CLASSIFY_MODEL || undefined,
      imageModel,
      jsonMode: env.GEMINI_JSON_MODE === "schema" ? "schema" : "object",
      price: LIST_PRICES[model] ?? FREE,
      imagePrice: LIST_PRICES[imageModel] ?? FREE,
    };
  }
  const apiKey = env.VULTR_INFERENCE_API_KEY;
  const model = env.VULTR_INFERENCE_MODEL || "minimax-m3.1-flash";
  if (!apiKey) return null;
  return {
    provider: "openai-compatible",
    client: inferenceClient({ apiKey, baseUrl: env.VULTR_INFERENCE_URL || undefined }),
    model,
    classifyModel: env.VULTR_INFERENCE_CLASSIFY_MODEL || undefined,
    imageModel: null,
    jsonMode: env.VULTR_INFERENCE_JSON_MODE === "schema" ? "schema" : "object",
    price: {
      input: Number(env.VULTR_INFERENCE_USD_PER_M_IN ?? 0) || LIST_PRICES[model]?.input || 0,
      output: Number(env.VULTR_INFERENCE_USD_PER_M_OUT ?? 0) || LIST_PRICES[model]?.output || 0,
    },
    imagePrice: FREE,
  };
}

function geminiFromEnv(env: Env): InferenceClient | null {
  // Compose passes an unset variable as "", hence truthiness throughout.
  if (env.GOOGLE_GENAI_USE_VERTEXAI === "true" && env.GOOGLE_CLOUD_PROJECT) return geminiClient({ project: env.GOOGLE_CLOUD_PROJECT, location: env.GOOGLE_CLOUD_LOCATION || "global" });
  return env.GEMINI_API_KEY ? geminiClient({ apiKey: env.GEMINI_API_KEY }) : null;
}

/** Readers backed by the configured model, or null (the caller keeps the offline rules). */
export function readersFromEnv(env: Env = process.env): (Readers & { model: string }) | null {
  const ai = aiFromEnv(env);
  if (!ai) return null;
  const readers = modelReaders({
    client: ai.client,
    model: ai.model,
    classifyModel: ai.classifyModel,
    jsonMode: ai.jsonMode,
    usdPerMillionInput: ai.price.input,
    usdPerMillionOutput: ai.price.output,
    imageModel: ai.imageModel ?? undefined,
    imageUsdPerMillion: ai.imagePrice,
  });
  return { ...readers, model: ai.model };
}

/** The question planner for Ask (W29) on the same model, or null: then the built-in rules alone choose the query. */
export function askPlannerFromEnv(env: Env = process.env): AskPlanner | null {
  const ai = aiFromEnv(env);
  if (!ai) return null;
  return modelAskPlanner({ client: ai.client, model: ai.model, jsonMode: ai.jsonMode, usdPerMillionInput: ai.price.input, usdPerMillionOutput: ai.price.output });
}

/** The email writer on the same model, or null: then people edit emails by hand. */
export function writerFromEnv(env: Env = process.env): Writer | null {
  const ai = aiFromEnv(env);
  return ai ? modelWriter({ client: ai.client, model: ai.model, usdPerMillionInput: ai.price.input, usdPerMillionOutput: ai.price.output }) : null;
}
