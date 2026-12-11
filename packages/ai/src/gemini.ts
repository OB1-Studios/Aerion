import { ApiError, GoogleGenAI, MediaResolution, ThinkingLevel, type Content, type Part } from "@google/genai";
import { DEFAULT_MAX_TOKENS, InferenceError, type ChatMessage, type InferenceClient } from "./client";

/**
 * Gemini through Google's own SDK, behind the same InferenceClient the readers already use.
 * An API key uses the Gemini API; a project uses Agent Platform (Vertex AI) with the machine's
 * Google credentials. `generateContent` keeps no conversation on Google's side.
 */
export type GeminiOptions = ({ apiKey: string } | { project: string; location: string }) & {
  timeoutMs?: number;
  /** Attempts for rate limits, server errors and dropped connections (with backoff). */
  maxAttempts?: number;
  /** First backoff; it doubles each time. */
  retryDelayMs?: number;
  fetch?: typeof fetch;
};

const THINKING = { minimal: ThinkingLevel.MINIMAL, low: ThinkingLevel.LOW, medium: ThinkingLevel.MEDIUM, high: ThinkingLevel.HIGH } as const;

function toContent(m: ChatMessage): Content {
  const media: Part[] = (m.media ?? []).map((x) => ({ inlineData: { mimeType: x.mimeType, data: Buffer.from(x.data).toString("base64") } }));
  return { role: m.role === "assistant" ? "model" : "user", parts: [...media, { text: m.content }] };
}

/** How long a "too many requests" reply asks us to wait, up to a minute (free keys get 15 requests a minute per model). */
export function retryAfterMs(message: string): number {
  const s = /"retryDelay"\s*:\s*"([\d.]+)s"/.exec(message)?.[1] ?? /retry in ([\d.]+)s/i.exec(message)?.[1];
  return s ? Math.min(60_000, Math.ceil(Number(s) * 1000) + 500) : 0;
}

export function geminiClient(o: GeminiOptions): InferenceClient {
  const httpOptions = { timeout: o.timeoutMs ?? 60_000, ...(o.fetch ? { fetch: o.fetch } : {}) };
  const ai = "apiKey" in o ? new GoogleGenAI({ vertexai: false, apiKey: o.apiKey, httpOptions }) : new GoogleGenAI({ vertexai: true, project: o.project, location: o.location, httpOptions });
  const attempts = o.maxAttempts ?? 3;

  async function retrying<T>(fn: () => Promise<T>, tries = attempts): Promise<T> {
    let last: InferenceError | null = null;
    let wait = 0;
    for (let i = 0; i < tries; i++) {
      if (i) await new Promise((r) => setTimeout(r, Math.max(wait, (o.retryDelayMs ?? 1000) * 2 ** (i - 1))));
      try {
        return await fn();
      } catch (err) {
        const status = err instanceof ApiError ? err.status : null;
        wait = status === 429 ? retryAfterMs((err as Error).message) : 0;
        last = new InferenceError(`Gemini: ${(err as Error).message}`.slice(0, 400), status);
        if (status != null && status !== 429 && status < 500) break; // a bad request won't get better
      }
    }
    throw last ?? new InferenceError("Gemini: request failed", null);
  }

  return {
    baseUrl: "apiKey" in o ? "gemini-api" : `agent-platform/${o.location}`,
    async chat(opts) {
      const started = Date.now();
      const system = opts.messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
      const res = await retrying(() =>
        ai.models.generateContent({
          model: opts.model,
          contents: opts.messages.filter((m) => m.role !== "system").map(toContent),
          config: {
            ...(opts.giveUpAfterMs ? { httpOptions: { timeout: opts.giveUpAfterMs }, abortSignal: AbortSignal.timeout(opts.giveUpAfterMs) } : {}),
            ...(system ? { systemInstruction: system } : {}),
            maxOutputTokens: opts.maxTokens ?? DEFAULT_MAX_TOKENS, // thinking counts against this
            ...(opts.thinking ? { thinkingConfig: { thinkingLevel: THINKING[opts.thinking] } } : {}),
            ...(opts.messages.some((m) => m.media?.length) ? { mediaResolution: MediaResolution.MEDIA_RESOLUTION_HIGH } : {}),
            ...(opts.json ? { responseMimeType: "application/json" } : {}),
            ...(opts.json?.mode === "schema" ? { responseJsonSchema: opts.json.schema } : {}),
          },
        }),
        opts.giveUpAfterMs ? 1 : attempts,
      );
      const u = res.usageMetadata;
      const first = res.candidates?.[0];
      if (!first) throw new InferenceError(`Gemini: no reply${res.promptFeedback?.blockReason ? ` (blocked: ${res.promptFeedback.blockReason})` : ""}`, null);
      return {
        content: (first.content?.parts ?? []).flatMap((p) => (p.text && !p.thought ? [p.text] : [])).join(""),
        model: res.modelVersion ?? opts.model,
        inputTokens: u?.promptTokenCount ?? 0,
        outputTokens: (u?.candidatesTokenCount ?? 0) + (u?.thoughtsTokenCount ?? 0), // thinking is billed as output
        latencyMs: Date.now() - started,
        truncated: first.finishReason === "MAX_TOKENS",
      };
    },
    async models() {
      const out: string[] = [];
      for await (const m of await retrying(() => ai.models.list())) if (m.name) out.push(m.name.replace(/^.*models\//, ""));
      return out;
    },
  };
}
