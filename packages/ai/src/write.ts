import type { ModelCallRecord, Writer, WriteRequest } from "@ebo/engine";
import { LIST_PRICES } from "./catalog";
import { parseJsonObject, type ChatMessage, type InferenceClient } from "./client";

/** Bumped whenever the writing prompt changes. */
export const WRITE_PROMPT_VERSION = "write-3";

const TASK: Record<WriteRequest["task"], string> = {
  email: "You reword business emails for a small Pakistani IT exporter. Keep the same purpose and the same sign-off; change the wording as asked. Plain text, no markdown, and nothing that wasn't said or asked for.",
  explain: "You explain a bookkeeping problem to the owner of a small Pakistani IT business who is not an accountant. Short, everyday words; say what it is and why it matters. This is a note on a screen, not a letter: no greeting or sign-off. Use only what the text says: don't guess the cause, and don't add tax or legal rules. Plain text, no markdown.",
};

/** Said in Urdu as well: asked only in English, Gemini often answered in Roman letters. */
const URDU = `
Write in simple, everyday Urdu, in the Urdu alphabet (اردو رسم الخط): every Urdu word in Urdu letters, never in Latin ones ("یہ رقم باقی ہے", not "yeh raqam baqi hai"). Only the placeholders stay in Latin letters, exactly as they are. Write no digits of your own.
جواب صرف اردو رسم الخط میں لکھیں۔
`;

export const writeSystem = (task: WriteRequest["task"], urdu = false) => `${TASK[task]}
${urdu ? URDU : ""}
Values from the records appear as placeholders like {{invoice.balance}}. Code fills them in after you, then checks every figure.
- Keep the placeholders, spelled exactly the same, wherever you mention that value. Never write a value in place of a placeholder, and never make up a placeholder.
- A placeholder may stand for several lines, such as bank details. Keep one that is on its own line on its own line.
- Don't write amounts, dates or counts of your own, in digits or in words. The one exception: if the request itself states a figure, write it in digits exactly as the request does. Code decides whether it may stay.
- Don't add links, email addresses, bank details, discounts, threats, deadlines or promises unless the request asks for them.

Reply with one JSON object with the same keys you were given, and nothing else.`;

export function writeMessage(r: WriteRequest): string {
  return [`It is for ${r.reader}.`, `Placeholders you may use: ${r.placeholders.map((p) => `{{${p}}}`).join(" ")}`, `Text to rework (JSON):\n${JSON.stringify(r.parts)}`, `Request: ${JSON.stringify(r.instruction)}${r.urdu ? " (جواب اردو رسم الخط میں)" : ""}`].join("\n\n");
}

export interface ModelWriterOptions {
  client: InferenceClient;
  model: string;
  usdPerMillionInput?: number;
  usdPerMillionOutput?: number;
}

/** Writes with the configured model. One retry when the reply isn't the JSON asked for; every call is recorded. */
export function modelWriter(o: ModelWriterOptions): Writer {
  const inRate = o.usdPerMillionInput ?? LIST_PRICES[o.model]?.input ?? 0;
  const outRate = o.usdPerMillionOutput ?? LIST_PRICES[o.model]?.output ?? 0;
  return {
    model: o.model,
    async write(req) {
      const calls: ModelCallRecord[] = [];
      const messages: ChatMessage[] = [
        { role: "system", content: writeSystem(req.task, req.urdu) },
        { role: "user", content: writeMessage(req) },
      ];
      for (let attempt = 0; attempt < 2; attempt++) {
        const started = Date.now();
        try {
          const res = await o.client.chat({ model: o.model, messages, maxTokens: 4000, giveUpAfterMs: 30_000, json: { mode: "object" } });
          const call = { purpose: "draft" as const, model: res.model, inputTokens: res.inputTokens, outputTokens: res.outputTokens, costUsd: ((res.inputTokens * inRate + res.outputTokens * outRate) / 1_000_000).toFixed(6), latencyMs: res.latencyMs };
          try {
            const raw = parseJsonObject(res.content);
            const lost = Object.keys(req.parts).filter((k) => typeof raw[k] !== "string");
            if (lost.length) throw new Error(`missing: ${lost.join(", ")}`);
            calls.push({ ...call, ok: true });
            return { raw, calls };
          } catch (err) {
            calls.push({ ...call, ok: false, error: `unusable reply: ${(err as Error).message}`.slice(0, 500) });
          }
        } catch (err) {
          calls.push({ purpose: "draft", model: o.model, inputTokens: 0, outputTokens: 0, costUsd: "0", latencyMs: Date.now() - started, ok: false, error: (err as Error).message.slice(0, 500) });
          break; // the client has already retried
        }
      }
      return { raw: null, calls };
    },
  };
}
