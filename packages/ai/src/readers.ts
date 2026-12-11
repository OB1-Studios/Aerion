import { weekday } from "@ebo/core";
import type { DocumentKind } from "@ebo/db";
import {
  classifyOffline,
  offlineDocumentReader,
  offlineIntentReader,
  readIntentsOffline,
  workspaceMatch,
  type Classification,
  type DocumentInput,
  type DocumentReader,
  type Intent,
  type IntentReader,
  type ModelCallRecord,
  type Readers,
  type Transcript,
} from "@ebo/engine";
import { parseJsonObject, type ChatMessage, type ChatOptions, type ChatResult, type InferenceClient } from "./client";
import { extractionSchema, FIELDS, MT103_FIELDS, normalizeExtraction, type FieldSpec } from "./fields";
import { CLASSIFY_KINDS, CLASSIFY_SYSTEM, classifyMessage, EXTRACT_SYSTEM, extractMessage, INTENT_SYSTEM, intentMessage, PROMPT_VERSIONS, TRANSCRIBE_MESSAGE, TRANSCRIBE_SYSTEM } from "./prompts";

export interface ModelReaderOptions {
  client: InferenceClient;
  /** Model for extraction and email intents. */
  model: string;
  /** Smaller model for classification (defaults to `model`). */
  classifyModel?: string;
  /** "object" (default): JSON mode plus the schema in the prompt. "schema": strict json_schema, where the model supports it. */
  jsonMode?: "object" | "schema";
  /** USD per million tokens, for the cost column of the run timeline (0 if unknown). */
  usdPerMillionInput?: number;
  usdPerMillionOutput?: number;
  /** Model that can see pictures. Without it, photos and scans wait for a person unread. */
  imageModel?: string;
  imageUsdPerMillion?: { input: number; output: number };
}

/** Files Gemini can look at when they have no text layer. */
const PICTURE_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "application/pdf"]);

/**
 * How long the picture model gets. On a free key on 2026-12-11, gemini-3.8-flash took 14 to 46
 * seconds a photo and read even poor ones right; 3.5-flash-lite took 2 to 5 and got digits wrong on
 * the poor ones. A person confirms every picture either way.
 */
const PICTURE_PATIENCE_MS = 40_000;

/** What a person may call a picture that a model mistook for something with no fields to apply. */
const HINTED_KINDS = new Set<DocumentKind>(["credit_advice", "pasted_text", "eprc"]);

/** Layouts code reads itself (build kit decision 1): CSV exports never go to a model. */
const CODE_KINDS = new Set<DocumentKind>(["payoneer_export", "marketplace_export", "statement"]);

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/**
 * Document and email readers backed by a model (Gemini). Every call is recorded
 * (tokens, cost, time). If the model can't be reached or returns unusable JSON twice, the
 * reader falls back to the offline rules so a run never stops on the model; the failed
 * calls still show on the timeline.
 */
export function modelReaders(o: ModelReaderOptions): Readers {
  const textPrice = { input: o.usdPerMillionInput ?? 0, output: o.usdPerMillionOutput ?? 0 };

  /** One JSON call with one retry that tells the model what was wrong (build kit section 2, step 4). */
  async function jsonCall<T>(
    purpose: ModelCallRecord["purpose"],
    model: string,
    messages: ChatMessage[],
    parse: (raw: Record<string, unknown>) => T,
    schema: { name: string; schema: Record<string, unknown> } | null,
    log: ModelCallRecord[],
    call: { maxTokens?: number; thinking?: ChatOptions["thinking"]; giveUpAfterMs?: number; price?: { input: number; output: number } } = {},
  ): Promise<T> {
    const price = call.price ?? textPrice;
    const cost = (r: Pick<ChatResult, "inputTokens" | "outputTokens">) => ((r.inputTokens * price.input + r.outputTokens * price.output) / 1_000_000).toFixed(6);
    let convo = messages;
    let lastError = "";
    for (let attempt = 0; attempt < 2; attempt++) {
      const started = Date.now();
      let res: ChatResult;
      try {
        res = await o.client.chat({ model, messages: convo, maxTokens: call.maxTokens, thinking: call.thinking, giveUpAfterMs: call.giveUpAfterMs, json: o.jsonMode === "schema" && schema ? { mode: "schema", ...schema } : { mode: "object" } });
      } catch (err) {
        log.push({ purpose, model, inputTokens: 0, outputTokens: 0, costUsd: "0", latencyMs: Date.now() - started, ok: false, error: (err as Error).message.slice(0, 500) });
        throw err;
      }
      try {
        const value = parse(parseJsonObject(res.content));
        log.push({ purpose, model: res.model, inputTokens: res.inputTokens, outputTokens: res.outputTokens, costUsd: cost(res), latencyMs: res.latencyMs, ok: true });
        return value;
      } catch (err) {
        lastError = res.truncated ? `cut off at the token limit (${(err as Error).message})` : (err as Error).message;
        log.push({ purpose, model: res.model, inputTokens: res.inputTokens, outputTokens: res.outputTokens, costUsd: cost(res), latencyMs: res.latencyMs, ok: false, error: `unusable reply: ${lastError}`.slice(0, 500) });
        convo = [...messages, { role: "assistant", content: res.content.slice(0, 4000) }, { role: "user", content: `That reply could not be used (${lastError}). Reply again with only the JSON object, matching the schema.` }];
      }
    }
    throw new Error(`unusable reply twice: ${lastError}`);
  }

  /** The text in a picture, copied out by the model; null when there is none to read. */
  async function transcribeWith(doc: DocumentInput, imageModel: string, log: ModelCallRecord[], call: { giveUpAfterMs?: number; price?: { input: number; output: number } }): Promise<Transcript | null> {
    return jsonCall(
      "transcribe",
      imageModel,
      [
        { role: "system", content: TRANSCRIBE_SYSTEM },
        { role: "user", content: TRANSCRIBE_MESSAGE, media: [{ mimeType: doc.mimeType!, data: doc.bytes! }] },
      ],
      (raw): Transcript | null => {
        if (!Array.isArray(raw.lines)) throw new Error('"lines" is not a list');
        const text = raw.lines.filter((l): l is string => typeof l === "string").join("\n").trim();
        if (!text || raw.legible === "no") return null;
        // Anything but a clear "yes" counts as partly, and so does a [?] the model owns up to.
        return { text, legible: raw.legible === "yes" && !text.includes("[?]") ? "yes" : "partly", model: imageModel };
      },
      null,
      log,
      { thinking: "low", ...call },
    );
  }

  /** The stronger model reads pictures best but can be slow or busy; then the everyday one reads it. */
  async function transcribe(doc: DocumentInput, imageModel: string, log: ModelCallRecord[]): Promise<Transcript | null> {
    if (imageModel === o.model) return transcribeWith(doc, imageModel, log, {});
    try {
      return await transcribeWith(doc, imageModel, log, { giveUpAfterMs: PICTURE_PATIENCE_MS, price: o.imageUsdPerMillion });
    } catch {
      return transcribeWith(doc, o.model, log, {});
    }
  }

  const document: DocumentReader = {
    name: "model",
    async read(original, ctx) {
      const offline = classifyOffline(original, ctx);
      const picture = !original.text && !!o.imageModel && !!original.bytes?.length && PICTURE_TYPES.has(original.mimeType ?? "");
      // CSVs are parsed by code; without a text layer or a model that can see, there is nothing to send.
      if (CODE_KINDS.has(offline.kind) || (!original.text && !picture)) return offlineDocumentReader.read(original, ctx);
      const log: ModelCallRecord[] = [];
      let doc: DocumentInput & { text: string } = { ...original, text: original.text ?? "" };
      let transcript: Transcript | undefined;
      try {
        if (picture) {
          const read = await transcribe(original, o.imageModel!, log);
          if (!read) return { ...(await offlineDocumentReader.read(original, ctx)), model: o.imageModel!, promptVersion: PROMPT_VERSIONS.transcribe, calls: log };
          transcript = read;
          doc = { ...original, text: read.text };
        }
        const classification = await jsonCall(
          "classify",
          o.classifyModel ?? o.model,
          [
            { role: "system", content: CLASSIFY_SYSTEM },
            { role: "user", content: classifyMessage(doc.name, doc.text, ctx, picture) },
          ],
          (raw): Classification => {
            const kind = String(raw.kind ?? "");
            if (!(kind in CLASSIFY_KINDS)) throw new Error(`unknown kind "${kind}"`);
            const confidence = raw.confidence === "high" || raw.confidence === "medium" ? raw.confidence : "low";
            // Whether the document is ours is checked by code too: the model's opinion can only lower it.
            const byCode = workspaceMatch(doc.text, ctx);
            const byModel = raw.workspace_match === "yes" || raw.workspace_match === "no" ? raw.workspace_match : "unsure";
            return { kind: kind as DocumentKind, confidence, workspaceMatch: byCode === "yes" && byModel !== "no" ? "yes" : byCode === "yes" ? "unsure" : "no", reason: String(raw.reason ?? "").slice(0, 300) };
          },
          null,
          log,
        );
        // A person confirms every picture, so when they said what it is, that beats "some screenshot".
        if (picture && doc.kindHint && HINTED_KINDS.has(doc.kindHint) && !HINTED_KINDS.has(classification.kind)) classification.kind = doc.kindHint;
        const spec: FieldSpec | undefined = classification.kind === "other" ? (/MT103|:32A:/.test(doc.text) ? MT103_FIELDS : undefined) : FIELDS[classification.kind];
        if (!spec) return { classification, extraction: null, model: o.model, promptVersion: PROMPT_VERSIONS.classify, calls: log, transcript };
        const schema = extractionSchema(spec);
        const { extraction } = await jsonCall(
          "extract",
          o.model,
          [
            { role: "system", content: EXTRACT_SYSTEM },
            { role: "user", content: extractMessage(classification.kind, schema, doc.text, ctx) },
          ],
          (raw) => normalizeExtraction(classification.kind, spec, raw),
          { name: `extract_${classification.kind}`, schema },
          log,
        );
        return { classification, extraction, model: o.model, promptVersion: `${PROMPT_VERSIONS.extract}.${classification.kind}`, calls: log, transcript };
      } catch {
        // A picture already copied out still has text the layout rules can try.
        const fallback = await offlineDocumentReader.read(transcript ? doc : original, ctx);
        return { ...fallback, model: `${fallback.model} (model unavailable)`, calls: [...log, ...fallback.calls], transcript };
      }
    },
  };

  const intent: IntentReader = {
    name: "model",
    async read(msg, ctx) {
      // Forwarded senders and UETRs are found by code; the model reads what the sender is saying.
      const rules = readIntentsOffline(msg);
      if (!msg.body?.trim()) return offlineIntentReader.read(msg, ctx);
      const log: ModelCallRecord[] = [];
      try {
        const result = await jsonCall(
          "intent",
          o.model,
          [
            { role: "system", content: INTENT_SYSTEM },
            { role: "user", content: intentMessage(msg.from, msg.subject, msg.body, msg.receivedOn, WEEKDAYS[weekday(msg.receivedOn)]!) },
          ],
          (raw) => {
            if (!Array.isArray(raw.intents)) throw new Error('"intents" is not a list');
            const intents: Intent[] = raw.intents.flatMap((x): Intent[] => {
              const it = x as Record<string, unknown>;
              const kind = String(it.kind ?? "other") as Intent["kind"];
              if (!["payment_claim", "promise_to_pay", "dispute", "bank_detail_change", "remittance_advice", "question", "other"].includes(kind)) return [];
              const amount = typeof it.amount === "string" && /^-?\d+(\.\d{1,2})?$/.test(it.amount.replace(/,/g, "")) ? it.amount.replace(/,/g, "") : null;
              const date = typeof it.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(it.date) ? it.date : null;
              const numbers = Array.isArray(it.invoice_numbers) ? it.invoice_numbers.filter((n): n is string => typeof n === "string").map((n) => n.toUpperCase().replace(/\s+/g, "-")) : [];
              return [{ kind, invoiceNumbers: numbers, amount, currency: typeof it.currency === "string" && /^[A-Z]{3}$/.test(it.currency) ? it.currency : null, date: kind === "payment_claim" ? (date ?? msg.receivedOn) : date, quote: String(it.quote ?? "").slice(0, 500) }];
            });
            return {
              intents,
              mentionsNewBankDetails: raw.mentions_new_bank_details === true || rules.mentionsNewBankDetails,
              forwardedFrom: rules.forwardedFrom,
              uetr: rules.uetr,
              requestsActionFromUs: typeof raw.requests_action_from_us === "string" ? raw.requests_action_from_us.slice(0, 300) : null,
            };
          },
          null,
          log,
          // Hidden reasoning counts: most demo emails take 150 to 450 tokens in all, the forwarded
          // bank-details one about 1,200. A model that starts repeating itself stops here.
          { maxTokens: 3000 },
        );
        return { result, model: o.model, promptVersion: PROMPT_VERSIONS.intent, calls: log };
      } catch {
        const fallback = await offlineIntentReader.read(msg, ctx);
        return { ...fallback, model: `${fallback.model} (model unavailable)`, calls: [...log, ...fallback.calls] };
      }
    },
  };

  return { document, intent };
}
