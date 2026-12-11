import { describe, expect, it } from "vitest";
import { aiFromEnv, geminiClient, inferenceClient, InferenceError, modelReaders, retryAfterMs, type ChatOptions, type InferenceClient } from "../src";

const ctx = { workspaceName: "Ravi Code Works", legalName: "Ravi Code Works (Pvt) Ltd", ibans: ["PK41DEMO0001004470005678"], receivedOn: "2026-10-28" };
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
const photo = { id: "d", name: "IMG-20261027-WA0004.jpg", mimeType: "image/jpeg", text: null, bytes: PNG, kindHint: null };
const LINES = ["Shalimar Bank Ltd", "Inward Remittance Credit Advice", "Advice No. : ADV-ESF-261027-4404", "Value Date : 27-10-2026", "Beneficiary : Ravi Code Works (Pvt) Ltd", "Beneficiary Account : PK41 DEMO 0001 0044 7000 5678", "Amount Remitted : USD 6,400.00"];
const seen = (legible: string, lines = LINES) => JSON.stringify({ lines, legible });
const classify = (kind: string) => JSON.stringify({ kind, confidence: "high", workspace_match: "yes", reason: "x" });
const extract = JSON.stringify({ fields: { amount: "6,400.00", currency: "USD" }, evidence: { amount: { quote: "USD 6,400.00", confidence: "high" }, currency: { quote: "USD", confidence: "high" } }, notes: null });

function fake(replies: Array<string | Error>): InferenceClient & { sent: ChatOptions[] } {
  const sent: ChatOptions[] = [];
  return {
    baseUrl: "fake",
    sent,
    async chat(opts) {
      sent.push(opts);
      const r = replies.shift();
      if (r == null) throw new Error("no more replies");
      if (r instanceof Error) throw r;
      return { content: r, model: opts.model, inputTokens: 1000, outputTokens: 100, latencyMs: 1 };
    },
    async models() {
      return [];
    },
  };
}
const read = (client: InferenceClient, doc: Parameters<ReturnType<typeof modelReaders>["document"]["read"]>[0] = photo) =>
  modelReaders({ client, model: "text", imageModel: "eyes", imageUsdPerMillion: { input: 1, output: 10 } }).document.read(doc, ctx);

describe("reading a picture", () => {
  it("copies the text out first, then classifies and extracts from that text", async () => {
    const client = fake([seen("yes"), classify("credit_advice"), extract]);
    const res = await read(client);
    expect(res.transcript).toEqual({ text: LINES.join("\n"), legible: "yes", model: "eyes" });
    expect(res.extraction?.fields.amount).toBe("6400.00");
    expect(res.classification).toMatchObject({ kind: "credit_advice", workspaceMatch: "yes" });
    expect(res.calls.map((c) => [c.purpose, c.model, c.costUsd])).toEqual([
      ["transcribe", "eyes", "0.002000"],
      ["classify", "text", "0.000000"],
      ["extract", "text", "0.000000"],
    ]);
    // Only the first call carries the picture.
    expect(client.sent.map((s) => s.messages.flatMap((m) => m.media ?? []).length)).toEqual([1, 0, 0]);
    expect(client.sent[2]!.messages[1]!.content).toContain("Amount Remitted : USD 6,400.00");
  });

  it("owns up to anything it couldn't read", async () => {
    expect((await read(fake([seen("yes", ["Amount : USD 6,[?]00.00"]), classify("other")]))).transcript?.legible).toBe("partly");
    expect((await read(fake([seen("definitely"), classify("other")]))).transcript?.legible).toBe("partly");
  });

  it("a picture with no readable text comes back unread, without more calls", async () => {
    const client = fake([seen("no", [])]);
    const res = await read(client);
    expect(res.transcript).toBeUndefined();
    expect(res.extraction).toBeNull();
    expect(client.sent).toHaveLength(1);
  });

  it("the everyday model reads it when the picture model is too slow or busy", async () => {
    const client = fake([new Error("timed out"), seen("yes"), classify("credit_advice"), extract]);
    const res = await read(client);
    expect(client.sent.slice(0, 2).map((s) => [s.model, s.giveUpAfterMs])).toEqual([["eyes", 40_000], ["text", undefined]]);
    expect(res.transcript).toMatchObject({ model: "text" });
    expect(res.extraction?.fields.amount).toBe("6400.00");
    expect(res.calls.map((c) => c.ok)).toEqual([false, true, true, true]);
  });

  it("a person's word for what it is beats a vague classification, never a specific one", async () => {
    expect((await read(fake([seen("yes"), classify("screenshot"), extract]), { ...photo, kindHint: "credit_advice" })).classification.kind).toBe("credit_advice");
    expect((await read(fake([seen("yes"), classify("eprc"), extract]), { ...photo, kindHint: "credit_advice" })).classification.kind).toBe("eprc");
  });

  it("a model that goes away half way keeps the transcript for the layout rules", async () => {
    const res = await read(fake([seen("yes"), new Error("HTTP 503")]));
    expect(res.model).toBe("offline-rules (model unavailable)");
    expect(res.transcript?.text).toContain("6,400.00");
    expect(res.classification.kind).toBe("credit_advice");
  });

  it("falls back to a person when the model is down, and never sends a picture without a model that sees", async () => {
    const down = await read(fake([new Error("HTTP 503")]));
    expect(down).toMatchObject({ extraction: null, model: "offline-rules (model unavailable)" });
    const client = fake([]);
    expect((await modelReaders({ client, model: "text" }).document.read(photo, ctx)).extraction).toBeNull();
    expect(client.sent).toHaveLength(0);
  });
});

const ask: ChatOptions = { model: "gemini-x", messages: [{ role: "system", content: "S" }, { role: "user", content: "U", media: [{ mimeType: "image/png", data: PNG }] }, { role: "assistant", content: "A" }, { role: "user", content: "again" }], json: { mode: "schema", name: "n", schema: { type: "object" } }, thinking: "low", maxTokens: 50 };

describe("the Gemini client", () => {
  const reply = { candidates: [{ content: { role: "model", parts: [{ text: "hidden", thought: true }, { text: '{"a":' }, { text: "1}" }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 7, candidatesTokenCount: 3, thoughtsTokenCount: 5 }, modelVersion: "gemini-x-001" };
  function gemini(...responses: Array<[number, unknown]>) {
    const calls: Array<{ url: string; key: string | null; body: Record<string, any> }> = [];
    const fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), key: new Headers(init?.headers).get("x-goog-api-key"), body: JSON.parse(String(init?.body ?? "{}")) });
      const [status, body] = responses[Math.min(calls.length, responses.length) - 1]!;
      return Response.json(body, { status });
    }) as typeof globalThis.fetch;
    return { calls, client: geminiClient({ apiKey: "k", fetch, retryDelayMs: 1 }) };
  }

  it("sends the system prompt, the picture and JSON settings the way Gemini expects", async () => {
    const { calls, client } = gemini([200, reply]);
    expect(await client.chat(ask)).toMatchObject({ content: '{"a":1}', model: "gemini-x-001", inputTokens: 7, outputTokens: 8, truncated: false });
    const { url, key, body } = calls[0]!;
    expect(url).toContain("/models/gemini-x:generateContent");
    expect(url).not.toContain("key=");
    expect(key).toBe("k");
    expect(body.systemInstruction.parts).toEqual([{ text: "S" }]);
    expect(body.contents.map((c: { role: string }) => c.role)).toEqual(["user", "model", "user"]);
    expect(body.contents[0].parts).toEqual([{ inlineData: { mimeType: "image/png", data: "iVBORw==" } }, { text: "U" }]);
    expect(body.generationConfig).toMatchObject({ maxOutputTokens: 50, responseMimeType: "application/json", responseJsonSchema: { type: "object" }, thinkingConfig: { thinkingLevel: "LOW" }, mediaResolution: "MEDIA_RESOLUTION_HIGH" });
    expect(body.generationConfig).not.toHaveProperty("temperature");
  });

  it("retries a rate limit, but not a bad request", async () => {
    const busy = gemini([429, { error: { code: 429, message: "slow down" } }], [200, reply]);
    expect((await busy.client.chat(ask)).content).toBe('{"a":1}');
    expect(busy.calls).toHaveLength(2);
    const bad = gemini([400, { error: { code: 400, message: "bad schema" } }]);
    await expect(bad.client.chat(ask)).rejects.toMatchObject({ status: 400 });
    await expect(bad.client.chat(ask)).rejects.toBeInstanceOf(InferenceError);
    expect(bad.calls).toHaveLength(2); // one per chat
  });

  it("waits as long as a rate limit asks, up to a minute", () => {
    expect(retryAfterMs('{"error":{"details":[{"retryDelay":"32s"}]}}')).toBe(32_500);
    expect(retryAfterMs("Please retry in 7.25s.")).toBe(7_750);
    expect(retryAfterMs('"retryDelay": "86400s"')).toBe(60_000);
    expect(retryAfterMs("slow down")).toBe(0);
  });

  it("gives up after one attempt when there's something else to try", async () => {
    const busy = gemini([429, { error: { code: 429, message: "slow down" } }], [200, reply]);
    await expect(busy.client.chat({ ...ask, giveUpAfterMs: 1000 })).rejects.toMatchObject({ status: 429 });
    expect(busy.calls).toHaveLength(1);
  });

  it("says when a prompt was blocked", async () => {
    await expect(gemini([200, { promptFeedback: { blockReason: "SAFETY" } }]).client.chat(ask)).rejects.toThrow("blocked: SAFETY");
  });
});

describe("choosing the model from the environment", () => {
  it("prefers Gemini, then an OpenAI-compatible server, then none", () => {
    expect(aiFromEnv({})).toBeNull();
    expect(aiFromEnv({ GEMINI_API_KEY: "", VULTR_INFERENCE_API_KEY: "" })).toBeNull();
    expect(aiFromEnv({ GEMINI_API_KEY: "k", VULTR_INFERENCE_API_KEY: "v" })).toMatchObject({ provider: "gemini", model: "gemini-3.5-flash-lite", imageModel: "gemini-3.8-flash" });
    expect(aiFromEnv({ VULTR_INFERENCE_API_KEY: "v" })).toMatchObject({ provider: "openai-compatible", imageModel: null });
    expect(aiFromEnv({ GOOGLE_GENAI_USE_VERTEXAI: "true", GOOGLE_CLOUD_PROJECT: "p" })?.client.baseUrl).toBe("agent-platform/global");
  });

  it("an OpenAI-compatible server is never sent a picture", async () => {
    await expect(inferenceClient({ apiKey: "k" }).chat(ask)).rejects.toThrow("can't be sent pictures");
  });
});
