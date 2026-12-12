import { getDb, modelCall, run } from "@ebo/db";
import { and, count, desc, eq, sql } from "drizzle-orm";
import Link from "next/link";
import { Badge, Card, Empty, PageHeader, Stat, Table, cx } from "@/components/ui";
import { clock } from "@/lib/format";
import { requireWorkspace } from "@/lib/session";

export const metadata = { title: "AI usage" };

/** What each kind of call is for, in words. */
const PURPOSE: Record<string, { label: string; does: string }> = {
  transcribe: { label: "Copy text from photos", does: "Gemini copies the text out of a photo or scan; a person confirms before it's booked." },
  classify: { label: "Sort documents", does: "Which kind of document it is: a credit advice, an ePRC, a wallet export." },
  extract: { label: "Read fields", does: "Amounts, dates and references, each quoted from the text and checked by code." },
  reread: { label: "Read again", does: "A second reading when the first failed a check." },
  intent: { label: "Understand emails", does: "What a client's email says: a payment claim, a promise to pay, a question." },
  draft: { label: "Reword and explain", does: "Rewording emails and explaining problems, with every figure hidden from it and checked by code." },
  assistant: { label: "Ask your books", does: "Which question was asked; code computes the answer from the records." },
  benchmark: { label: "Reading benchmark", does: "Scoring the readers against known answers." },
};

const usd = (v: string | number | null | undefined) => {
  const n = Number(v ?? 0);
  return `$${n.toFixed(n !== 0 && n < 0.01 ? 4 : 2)}`;
};
const num = (v: number | null | undefined) => new Intl.NumberFormat("en-US").format(v ?? 0);

/** Where the model runs in this deployment, from its settings (no secrets). */
function provider(): string {
  if (process.env.GOOGLE_GENAI_USE_VERTEXAI === "true" && process.env.GOOGLE_CLOUD_PROJECT) return "Google Gemini on Vertex AI (Google Cloud), through the app's own service account";
  if (process.env.GEMINI_API_KEY) return "Google Gemini, with a Google AI Studio key";
  return "No model set up: built-in rules read the documents";
}

export default async function AiUsagePage({ params }: { params: Promise<{ ws: string }> }) {
  const { ws: slug } = await params;
  const { ws } = await requireWorkspace(slug);
  const db = getDb();
  const mine = eq(modelCall.workspaceId, ws.id);
  const okCount = sql<number>`count(*) filter (where ${modelCall.ok})`.mapWith(Number);
  const tokensIn = sql<number>`coalesce(sum(${modelCall.inputTokens}), 0)`.mapWith(Number);
  const tokensOut = sql<number>`coalesce(sum(${modelCall.outputTokens}), 0)`.mapWith(Number);
  const cost = sql<string>`coalesce(sum(${modelCall.costUsd}), 0)::text`;
  const avgMs = sql<number>`coalesce(round(avg(${modelCall.latencyMs}) filter (where ${modelCall.ok})), 0)`.mapWith(Number);

  const [[totals], byPurpose, byModel, recent, [runsWithAi]] = await Promise.all([
    db.select({ n: count(), ok: okCount, tokensIn, tokensOut, cost, avgMs }).from(modelCall).where(mine),
    db.select({ purpose: modelCall.purpose, n: count(), ok: okCount, tokensIn, tokensOut, cost, avgMs }).from(modelCall).where(mine).groupBy(modelCall.purpose).orderBy(desc(count())),
    db.select({ model: modelCall.model, n: count(), cost }).from(modelCall).where(mine).groupBy(modelCall.model).orderBy(desc(count())),
    db
      .select({ c: modelCall, runClock: run.clockAt })
      .from(modelCall)
      .leftJoin(run, eq(run.id, modelCall.runId))
      .where(mine)
      .orderBy(desc(modelCall.createdAt))
      .limit(25),
    db.select({ n: sql<number>`count(distinct ${modelCall.runId})`.mapWith(Number) }).from(modelCall).where(and(mine, sql`${modelCall.runId} is not null`)),
  ]);
  const t = totals ?? { n: 0, ok: 0, tokensIn: 0, tokensOut: 0, cost: "0", avgMs: 0 };
  const base = `/w/${slug}`;

  return (
    <>
      <PageHeader
        title="AI usage"
        sub="Every call Aerion made to Google Gemini for this workspace: what it was for, how many tokens, what it cost and how long it took. Gemini reads and rewords; code checks every figure before anything is booked or sent."
      />

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Gemini calls" value={num(t.n)} hint={t.n ? `${num(t.ok)} succeeded` : "None yet"} icon="sparkle" />
        <Stat label="Tokens" value={num(t.tokensIn + t.tokensOut)} hint={`${num(t.tokensIn)} in · ${num(t.tokensOut)} out`} icon="chart" />
        <Stat label="Cost" value={usd(t.cost)} hint={`over ${num(runsWithAi?.n ?? 0)} run${runsWithAi?.n === 1 ? "" : "s"} and other actions`} icon="card" />
        <Stat label="Average time" value={t.avgMs ? `${(t.avgMs / 1000).toFixed(1)} s` : "—"} hint="per successful call" icon="history" />
      </div>

      <Card title="Where the model runs" className="mb-6">
        <p className="text-sm text-ink">{provider()}.</p>
        {byModel.length ? (
          <p className="mt-2 flex flex-wrap gap-2 text-xs text-muted">
            {byModel.map((m) => (
              <Badge key={m.model} tone="blue">
                {m.model}: {num(m.n)} call{m.n === 1 ? "" : "s"}, {usd(m.cost)}
              </Badge>
            ))}
          </p>
        ) : null}
      </Card>

      <Card title="What Gemini does here" pad={false} className="mb-6">
        {byPurpose.length ? (
          <Table head={["For", "Calls", "Tokens in / out", "Cost", "Avg time"]} num={[1, 2, 3, 4]} phoneHidden={[2, 4]}>
            {byPurpose.map((p) => {
              const info = PURPOSE[p.purpose] ?? { label: p.purpose, does: "" };
              return (
                <tr key={p.purpose}>
                  <td>
                    <div className="font-medium text-ink">{info.label}</div>
                    <div className="text-xs text-muted">{info.does}</div>
                  </td>
                  <td className="tabular-nums">
                    {num(p.n)}
                    {p.ok < p.n ? <span className="ml-1 text-xs text-danger">({num(p.n - p.ok)} failed)</span> : null}
                  </td>
                  <td className="whitespace-nowrap tabular-nums text-muted">
                    {num(p.tokensIn)} / {num(p.tokensOut)}
                  </td>
                  <td className="tabular-nums">{usd(p.cost)}</td>
                  <td className="tabular-nums text-muted">{p.avgMs ? `${(p.avgMs / 1000).toFixed(1)} s` : "—"}</td>
                </tr>
              );
            })}
          </Table>
        ) : (
          <div className="p-4">
            <Empty>No Gemini calls yet. Press &ldquo;Run now&rdquo; on the Run history page, or add a photo of a bank advice.</Empty>
          </div>
        )}
      </Card>

      <Card title="Latest calls" pad={false}>
        {recent.length ? (
          <Table dense head={["When", "For", "Model", "Tokens", "Cost", "Time"]} num={[3, 4, 5]} phoneHidden={[2, 3]}>
            {recent.map(({ c, runClock }) => (
              <tr key={c.id}>
                <td className="whitespace-nowrap text-xs text-muted">
                  {c.runId ? (
                    <Link href={`${base}/runs/${c.runId}`} className="hover:text-accent" title={runClock ? `Run as of ${clock(runClock, ws.timezone)}` : undefined}>
                      {clock(c.createdAt, ws.timezone)}
                    </Link>
                  ) : (
                    clock(c.createdAt, ws.timezone)
                  )}
                </td>
                <td>{PURPOSE[c.purpose]?.label ?? c.purpose}</td>
                <td className="max-w-40 truncate text-xs">{c.model}</td>
                <td className="tabular-nums text-xs">
                  {num(c.inputTokens)}+{num(c.outputTokens)}
                </td>
                <td className="tabular-nums text-xs">{usd(c.costUsd)}</td>
                <td className={cx("tabular-nums text-xs", !c.ok && "text-danger")}>{c.ok ? `${(c.latencyMs / 1000).toFixed(1)} s` : "failed"}</td>
              </tr>
            ))}
          </Table>
        ) : (
          <div className="p-4">
            <Empty>Nothing yet.</Empty>
          </div>
        )}
      </Card>
    </>
  );
}
