/**
 * Gemini writes, code checks: the model never sees the figures, a wrong one is caught, nothing
 * changes until a person accepts the wording, and a later run keeps it.
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { auditEvent, createDb, createPool, draftAction, flag, localStorage, modelCall, purgeWorkspace, type Db } from "@ebo/db";
import { seedOffice, seedReferenceData } from "@ebo/db/seed";
import { and, eq } from "drizzle-orm";
import { defaultDeps, editDraft, explainFlag, proposeRewrite, runWorkspace, type EngineDeps, type Writer, type WriteRequest } from "../src/index";

const url = process.env.DATABASE_URL ?? "postgres://ebo:ebo@localhost:54329/ebo";
const pool = createPool(url, 4);
const dbUp = await pool.query("select 1").then(
  () => true,
  () => false,
);

const tag = Math.random().toString(36).slice(2, 8);
const storage = localStorage(mkdtempSync(join(tmpdir(), "ebo-rewrite-")));
let db: Db;
let deps: EngineDeps;
let wsId = "";
let seen: WriteRequest | null = null;

const draft = async () => (await db.select().from(draftAction).where(and(eq(draftAction.workspaceId, wsId), eq(draftAction.template, "T5"))))[0]!;
const call = { purpose: "draft" as const, model: "test-gemini", inputTokens: 10, outputTokens: 10, costUsd: "0", latencyMs: 1, ok: true };
/** A stand-in Gemini that changes the text it's given. */
const writer = (change: (s: string, key: string) => string): Writer => ({
  model: "test-gemini",
  async write(req) {
    seen = req;
    return { raw: Object.fromEntries(Object.entries(req.parts).map(([k, v]) => [k, change(v, k)])), calls: [call] };
  },
});
const rewrite = async (w: Writer, ask = "Make it warmer") => proposeRewrite(db, w, (await draft()).id, "test-user", ask);

describe.skipIf(!dbUp)("rewording with a model", () => {
  beforeAll(async () => {
    db = createDb(pool);
    deps = defaultDeps({ db, storage });
    await seedReferenceData(db);
    wsId = (await seedOffice(db, storage, { slug: `test-${tag}-rewrite` })).workspaceId;
    const r = await runWorkspace(deps, wsId, { kind: "weekly" });
    expect(r.status, r.error).toBe("succeeded");
  }, 60_000);

  afterAll(async () => {
    if (dbUp && wsId) await purgeWorkspace(db, storage, wsId);
    await pool.end();
  });

  it("shows the model placeholders in place of the figures, names and references", async () => {
    const d = await draft();
    const r = await rewrite(writer((s) => s));
    expect(seen!.parts.body).toContain("{{unexplained}}");
    expect(JSON.stringify(seen!.parts)).not.toMatch(/\d|Al Noor/);
    // Unchanged wording comes back as the same email, filled in.
    expect(r.ok && r.text).toEqual({ subject: d.subject, body: d.bodyRendered });
    expect(r.ok && r.check.ok).toBe(true);
  });

  it.each([
    ["a wrong amount", (s: string) => s.replace("{{unexplained}}", "USD 500.00"), "500.00"],
    ["the right amount in another currency", (s: string) => s.replace("{{unexplained}}", "EUR 750.00"), "EUR 750.00"],
    ["an amount in words", (s: string) => `${s}\nThat is seven hundred dollars.`, "seven hundred"],
    ["a made-up deadline", (s: string) => `${s}\nPlease pay by 30 November 2026.`, "30 November 2026"],
  ])("catches %s", async (_what, change, caught) => {
    const before = await draft();
    const r = await rewrite(writer((s, k) => (k === "body" ? change(s) : s)));
    expect(r.ok && r.check.failures.map((f) => f.text)).toContain(caught);
    expect(await draft()).toMatchObject({ subject: before.subject, bodyRendered: before.bodyRendered, status: "draft" });
    const log = await db.select().from(auditEvent).where(and(eq(auditEvent.workspaceId, wsId), eq(auditEvent.action, "draft.rewrite_blocked")));
    expect(log.some((x) => ((x.details as { unmatched?: string[] }).unmatched ?? []).includes(caught))).toBe(true);
  });

  it("refuses made-up placeholders, new links and unusable replies", async () => {
    const odd = await rewrite(writer((s) => `${s} {{invoice.discount}}`));
    expect(odd.ok && odd.blocked).toEqual([expect.stringContaining("invoice.discount")]);
    const link = await rewrite(writer((s) => `${s} Pay at pay-here.example.com or write to x@evil.example.`));
    expect(link.ok && link.blocked).toEqual([expect.stringContaining("x@evil.example")]);
    expect((await rewrite({ model: "m", write: async () => ({ raw: { subject: "Hi" }, calls: [] }) })).ok).toBe(false);
    expect((await rewrite({ model: "m", write: () => Promise.reject(new Error("down")) })).ok).toBe(false);
    expect((await rewrite(writer((s) => s), "  ")).ok).toBe(false);
  });

  it("keeps an accepted rewrite on later runs, and records the calls", async () => {
    const r = await rewrite(writer((s) => s.replace("Best regards", "Warm regards")));
    if (!r.ok) throw new Error(r.problem);
    const d = await draft();
    const saved = await editDraft(db, d.id, "test-user", { subject: r.text.subject!, body: r.text.body! }, r.model);
    expect(saved.ok && saved.check.ok).toBe(true);
    expect((await runWorkspace(deps, wsId, { kind: "manual" })).status).toBe("succeeded");
    const after = await draft();
    expect(after).toMatchObject({ model: "test-gemini", status: "draft", bodyRendered: r.text.body, sendDecision: { mode: "approve" } });
    expect(after.bodyRendered).toContain("Warm regards");
    expect((await db.select().from(modelCall).where(and(eq(modelCall.workspaceId, wsId), eq(modelCall.purpose, "draft")))).length).toBeGreaterThan(5);
  });

  it("explains every flag without a figure the flag doesn't have", async () => {
    const flags = await db.select().from(flag).where(eq(flag.workspaceId, wsId));
    expect(flags.length).toBeGreaterThan(5);
    for (const f of flags) {
      const r = await explainFlag(db, writer((s) => s), wsId, f.id, "en");
      expect(r.ok && r.text.explanation, f.kind).toBe(f.summary);
      expect(r.ok && r.check.failures, f.kind).toEqual([]);
    }
    expect((await explainFlag(db, writer((s) => s), wsId, flags[0]!.id, "ur")).ok).toBe(false); // English, or Roman Urdu, isn't Urdu
    const urdu = await explainFlag(db, writer((s) => `یہ ایک مسئلہ ہے۔ ${s}`), wsId, flags[0]!.id, "ur");
    expect(urdu.ok && urdu.check.ok).toBe(true);
    const wrong = await explainFlag(db, writer((s) => `یہ رقم ہے ${s} ۷۵۰`), wsId, flags[0]!.id, "ur");
    expect(wrong.ok && wrong.check.ok).toBe(false);
  });
});
