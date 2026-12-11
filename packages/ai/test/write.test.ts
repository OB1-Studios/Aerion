import { describe, expect, it } from "vitest";
import { modelWriter, type ChatOptions, type InferenceClient } from "../src/index";

const req = { task: "email" as const, reader: "a client", parts: { subject: "{{invoice.number}}", body: "You owe {{balance}}." }, placeholders: ["invoice.number", "balance"], instruction: "Warmer" };
const client = (...replies: Array<string | Error>) => {
  const sent: ChatOptions[] = [];
  const c: InferenceClient = {
    baseUrl: "test",
    models: async () => [],
    async chat(o) {
      sent.push(o);
      const r = replies.shift()!;
      if (r instanceof Error) throw r;
      return { content: r, model: o.model, inputTokens: 1000, outputTokens: 100, latencyMs: 5 };
    },
  };
  return { c, sent };
};

describe("the email writer", () => {
  it("sends the text, the placeholders and the request, and returns the reworded parts", async () => {
    const { c, sent } = client('{"subject":"{{invoice.number}}","body":"A gentle nudge about {{balance}}."}');
    const r = await modelWriter({ client: c, model: "gemini-3.5-flash-lite" }).write(req);
    expect(r.raw).toEqual({ subject: "{{invoice.number}}", body: "A gentle nudge about {{balance}}." });
    expect(r.calls).toMatchObject([{ purpose: "draft", ok: true, costUsd: "0.000550" }]);
    expect(sent[0]!.messages[1]!.content).toContain("{{balance}}");
    expect(sent[0]!.messages[1]!.content).toContain('"Warmer"');
  });

  it("asks once more when the reply isn't usable, then gives up", async () => {
    const again = client("Sure! Here it is.", '{"subject":"s","body":"b"}');
    expect((await modelWriter({ client: again.c, model: "m" }).write(req)).raw).toEqual({ subject: "s", body: "b" });
    const never = client('{"subject":"s"}', '{"subject":"s"}');
    const r = await modelWriter({ client: never.c, model: "m" }).write(req);
    expect(r.raw).toBeNull();
    expect(r.calls.map((x) => x.ok)).toEqual([false, false]);
  });

  it("records a failed call", async () => {
    const { c, sent } = client(new Error("HTTP 429"));
    const r = await modelWriter({ client: c, model: "m" }).write(req);
    expect(r).toMatchObject({ raw: null, calls: [{ ok: false, error: "HTTP 429" }] });
    expect(sent).toHaveLength(1);
  });
});
