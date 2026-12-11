import { draftAction, flag, document, getDb, receivingAccount, transaction } from "@ebo/db";
import { and, count, eq, inArray } from "drizzle-orm";
import Link from "next/link";
import { Icon } from "@/components/icons";
import { Card, PageHeader } from "@/components/ui";
import { requireWorkspace } from "@/lib/session";
import { SECTIONS, toolHref, toolsFor, type Counts } from "@/lib/tools";

export const metadata = { title: "All tools" };

/** Every tool in the workspace on one page, in plain words. */
export default async function MorePage({ params }: { params: Promise<{ ws: string }> }) {
  const { ws: slug } = await params;
  const { ws, user } = await requireWorkspace(slug);
  const db = getDb();
  const n = (rows: Array<{ n: number }>) => Number(rows[0]?.n ?? 0);
  const [esfcas, flags, review, unmatched, drafts] = await Promise.all([
    db.select({ n: count() }).from(receivingAccount).where(and(eq(receivingAccount.workspaceId, ws.id), eq(receivingAccount.kind, "esfca"), eq(receivingAccount.active, true))).then(n),
    db.select({ n: count() }).from(flag).where(and(eq(flag.workspaceId, ws.id), inArray(flag.status, ["open", "actioned"]))).then(n),
    db.select({ n: count() }).from(document).where(and(eq(document.workspaceId, ws.id), eq(document.parseStatus, "needs_review"))).then(n),
    db.select({ n: count() }).from(transaction).where(and(eq(transaction.workspaceId, ws.id), eq(transaction.matchStatus, "unmatched"))).then(n),
    db.select({ n: count() }).from(draftAction).where(and(eq(draftAction.workspaceId, ws.id), inArray(draftAction.status, ["draft", "blocked"]))).then(n),
  ]);
  const counts: Counts = { flags, review, unmatched };
  const base = `/w/${slug}`;
  const tools = toolsFor({ kind: ws.kind, esfca: esfcas > 0 }).filter((t) => t.path !== "/more");
  const account = user.isAnonymous
    ? [{ href: "/signup", label: "Create an account", about: "Keep your own workspace after this demo.", icon: "user" as const }]
    : [
        { href: "/account", label: "Your account and sign-in", about: "Your password and two-factor sign-in.", icon: "user" as const },
        { href: "/workspaces", label: "Your workspaces", about: "Switch between businesses, or add another.", icon: "globe" as const },
      ];
  return (
    <>
      <PageHeader title="All tools" sub={`Everything Aerion can do.${drafts ? ` Right now, ${drafts} email${drafts === 1 ? " is" : "s are"} waiting for your approval.` : ""}`} />
      <div className="gap-6 lg:columns-2">
        {SECTIONS.map((sec) => {
          const rows = [...tools.filter((t) => t.section === sec.key).map((t) => ({ href: toolHref(base, t), label: t.label, about: t.about, icon: t.icon, n: t.count ? counts[t.count] : undefined })), ...(sec.key === "more" ? account.map((x) => ({ ...x, n: undefined })) : [])];
          return (
            <Card key={sec.key} title={sec.title} icon={sec.key === "more" ? "gear" : sec.icon} pad={false} className="mb-6 break-inside-avoid">
              <ul className="divide-y divide-line">
                {rows.map((r) => (
                  <li key={r.href}>
                    <Link href={r.href} className="group flex items-center gap-3.5 px-5 py-3 hover:bg-sunken/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent">
                      <Icon name={r.icon} className="size-5 shrink-0 text-muted group-hover:text-accent" />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold text-ink group-hover:text-accent">{r.label}</span>
                        <span className="block text-xs leading-relaxed text-muted">{r.about}</span>
                      </span>
                      {r.n ? <span className="text-xs tabular-nums text-muted">{r.n}</span> : null}
                      <Icon name="chevronRight" className="size-4 shrink-0 text-muted" />
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          );
        })}
      </div>
    </>
  );
}
