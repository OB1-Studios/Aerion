import { checkNumbers, missingPlaceholders, renderTemplate, TEMPLATE_ALLOW_LIST, toPlaceholders, type Evidence, type NumbersCheckResult, type RenderOptions } from "@ebo/core";
import { draftAction, flag, modelCall, workspace, type Db } from "@ebo/db";
import { and, count, eq, gte } from "drizzle-orm";
import { audit } from "./context";
import type { ModelCallRecord } from "./readers/types";
import { DRAFT_LIMITS } from "./send";

/**
 * Gemini writes, code checks. The model is sent the wording with every amount, date, name and
 * bank detail replaced by a placeholder; code fills the placeholders in from the records and
 * then checks every figure in the result. Nothing a model writes is saved here: a person
 * chooses to use it, and the check runs again then, and again before it is sent.
 */
export interface Writer {
  model: string;
  /** Rewrites `parts` as asked, keeping placeholders. `raw` has the same keys, or is null. */
  write(input: WriteRequest): Promise<{ raw: Record<string, unknown> | null; calls: ModelCallRecord[] }>;
}

export interface WriteRequest {
  task: "email" | "explain";
  /** Who it's for: "a client", "the bank", "the business owner". */
  reader: string;
  parts: Record<string, string>;
  /** Write in Urdu script instead of the text's own language. */
  urdu?: boolean;
  /** Placeholders the model may use. */
  placeholders: string[];
  instruction: string;
}

export type WriteProblem = { ok: false; problem: string };
export type WriteResult = {
  ok: true;
  text: Record<string, string>;
  check: NumbersCheckResult;
  /** Reasons besides the numbers that this can't be used. */
  blocked: string[];
  /** Facts the original had and this doesn't: worth a look, not a reason to block. */
  leftOut: string[];
  model: string;
};

export const REWRITE_INSTRUCTION_MAX = 300;
/** Model calls for writing, per workspace per day. */
export const WRITE_DAILY_LIMIT = 100;

const LINK_RE = /\b(?:https?:\/\/|www\.)\S+|\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+|\b(?:[a-z0-9-]+\.)+(?:com|net|org|io|me|co|pk|link|app|dev|info|biz|xyz|site|online)\b(?:\/\S*)?/gi;

export async function writeChecked(
  db: Db,
  writer: Writer,
  workspaceId: string,
  req: Omit<WriteRequest, "placeholders">,
  evidence: Evidence,
  opts: RenderOptions = {},
): Promise<WriteResult | WriteProblem> {
  const since = new Date(Date.now() - 86_400_000);
  const [used] = await db
    .select({ n: count() })
    .from(modelCall)
    .where(and(eq(modelCall.workspaceId, workspaceId), eq(modelCall.purpose, "draft"), gte(modelCall.createdAt, since)));
  if (Number(used?.n ?? 0) >= WRITE_DAILY_LIMIT) return { ok: false, problem: "This workspace has used today's AI writing. Try again tomorrow, or edit the text yourself." };

  const parts = Object.fromEntries(Object.entries(req.parts).map(([k, v]) => [k, toPlaceholders(v, evidence, opts)]));
  let raw: Record<string, unknown> | null;
  try {
    const res = await writer.write({ ...req, parts, placeholders: Object.keys(evidence) });
    raw = res.raw;
    if (res.calls.length) await db.insert(modelCall).values(res.calls.map((x) => ({ ...x, workspaceId })));
  } catch {
    raw = null;
  }
  if (!raw || !Object.keys(parts).every((k) => typeof raw[k] === "string" && raw[k].trim())) return { ok: false, problem: "Gemini is busy or didn't give a usable answer. Try again in a minute." };

  const written = Object.fromEntries(Object.keys(parts).map((k) => [k, (raw[k] as string).replace(/\r\n?/g, "\n").trim()]));
  const filled = Object.fromEntries(Object.entries(written).map(([k, v]) => [k, renderTemplate(v, evidence, opts)]));
  const text = Object.fromEntries(Object.entries(filled).map(([k, r]) => [k, r.text]));
  const all = Object.values(text).join("\n");

  const blocked: string[] = [];
  const unknown = [...new Set(Object.values(filled).flatMap((r) => r.unknown))];
  if (unknown.length || /\{\{|\}\}/.test(all)) blocked.push(`It refers to something the records don't have${unknown.length ? ` (${unknown.join(", ")})` : ""}.`);
  const known = `${Object.values(req.parts).join("\n")}\n${Object.values(evidence).map((v) => (v.type === "text" ? v.value : "")).join("\n")}`.toLowerCase();
  const links = [...new Set(all.match(LINK_RE) ?? [])].filter((l) => !known.includes(l.toLowerCase().replace(/[.,;:)]+$/, "")));
  if (links.length) blocked.push(`It adds a web or email address the original didn't have: ${links.join(", ")}.`);

  return {
    ok: true,
    text,
    check: checkNumbers(all, evidence, TEMPLATE_ALLOW_LIST),
    blocked,
    leftOut: missingPlaceholders(Object.values(parts).join("\n"), Object.values(written).join("\n")),
    model: writer.model,
  };
}

/** Asks the model to reword an email that hasn't gone yet. The email itself is not changed. */
export async function proposeRewrite(db: Db, writer: Writer, draftId: string, userId: string, instruction: string): Promise<WriteResult | WriteProblem> {
  const ask = instruction.replace(/\s+/g, " ").trim();
  if (!ask) return { ok: false, problem: "Say how the email should change." };
  if (ask.length > REWRITE_INSTRUCTION_MAX) return { ok: false, problem: `That's too long (${REWRITE_INSTRUCTION_MAX} characters at most).` };
  const [d] = await db.select().from(draftAction).where(eq(draftAction.id, draftId));
  if (!d?.subject || !d.bodyRendered || d.kind === "internal_task") return { ok: false, problem: "This email no longer exists." };
  if (!["draft", "blocked", "scheduled"].includes(d.status)) return { ok: false, problem: `This email has been ${d.status}, so it can't be changed.` };
  const [ws] = await db.select().from(workspace).where(eq(workspace.id, d.workspaceId));

  const r = await writeChecked(
    db,
    writer,
    d.workspaceId,
    { task: "email", reader: d.kind === "bank_email" ? "the bank" : "a client", parts: { subject: d.subject, body: d.bodyRendered }, instruction: ask },
    d.evidence ?? {},
    { grouping: ws?.numberGrouping },
  );
  if (!r.ok) return r;
  r.text.subject = r.text.subject!.replace(/\s+/g, " ").slice(0, DRAFT_LIMITS.subject);
  const caught = r.check.failures.map((f) => f.text);
  await audit(db, {
    workspaceId: d.workspaceId,
    actorType: "user",
    actorId: userId,
    action: caught.length || r.blocked.length ? "draft.rewrite_blocked" : "draft.rewrite_proposed",
    objectType: "draft_action",
    objectId: d.id,
    details: { template: d.template, instruction: ask, model: r.model, ...(caught.length ? { unmatched: caught } : {}), ...(r.blocked.length ? { reasons: r.blocked } : {}) },
  });
  return r;
}

const inUrdu = (r: WriteResult) => /\p{Script=Arabic}{2}/u.test(r.text.explanation ?? "");

/** Figures a flag's summary shows that its evidence doesn't hold as shown (a rounded estimate, say). Code wrote them, so they may be repeated. */
function ownFigures(summary: string, evidence: Evidence): Evidence {
  return Object.fromEntries(checkNumbers(summary, evidence, TEMPLATE_ALLOW_LIST).failures.map((x, i) => [`summary.figure_${i + 1}`, { type: "text" as const, value: x.text }]));
}

/** A flag in everyday words. The figures are the flag's own, filled in and checked by code. */
export async function explainFlag(db: Db, writer: Writer, workspaceId: string, flagId: string, language: "en" | "ur"): Promise<WriteResult | WriteProblem> {
  const [f] = await db.select().from(flag).where(and(eq(flag.workspaceId, workspaceId), eq(flag.id, flagId)));
  if (!f) return { ok: false, problem: "This problem no longer exists." };
  const explain = () => writeChecked(
    db,
    writer,
    workspaceId,
    {
      task: "explain",
      urdu: language === "ur",
      reader: "the business owner",
      parts: { explanation: f.summary },
      instruction: `Explain this in two or three short sentences: what it means and why it matters.`,
    },
    { ...ownFigures(f.summary, f.evidence), ...f.evidence },
  );
  const r = await explain();
  if (language === "en" || !r.ok || inUrdu(r)) return r;
  const again = await explain(); // Gemini sometimes answers in Roman Urdu
  return !again.ok || inUrdu(again) ? again : { ok: false, problem: "Gemini didn't answer in Urdu this time. Try again." };
}
