import { run, runStep, type Db } from "@ebo/db";
import { and, eq, inArray, lt } from "drizzle-orm";
import { audit } from "./context";

/** A run still "running" after this long was cut off: its process stopped part-way (a restart or a crash). */
export const ABANDONED_AFTER_MS = 15 * 60_000;

const REASON = "Stopped without finishing: the process running it restarted or crashed.";

/**
 * Marks cut-off runs, and their unfinished steps, as failed. Left as "running", such a run
 * would show as in progress for good and hold back the runs that new mail starts.
 */
export async function failAbandonedRuns(db: Db, now: Date = new Date()): Promise<number> {
  const cut = await db
    .update(run)
    .set({ status: "failed", finishedAt: now, error: REASON })
    .where(and(eq(run.status, "running"), lt(run.startedAt, new Date(now.getTime() - ABANDONED_AFTER_MS))))
    .returning({ id: run.id, workspaceId: run.workspaceId });
  if (!cut.length) return 0;
  const ids = cut.map((r) => r.id);
  await db
    .update(runStep)
    .set({ status: "failed", finishedAt: now, error: REASON })
    .where(and(inArray(runStep.runId, ids), eq(runStep.status, "running")));
  await audit(
    db,
    cut.map((r) => ({ workspaceId: r.workspaceId, actorType: "system" as const, action: "run.failed", objectType: "run", objectId: r.id, details: { reason: REASON } })),
  );
  return cut.length;
}
