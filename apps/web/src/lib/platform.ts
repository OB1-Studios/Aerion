import "server-only";
import { aiFromEnv } from "@ebo/ai";
import { createVultrClient, platformStatus, vultrResources, type PlatformStatus } from "@ebo/vultr";

let cached: { at: number; status: PlatformStatus } | null = null;

/**
 * Live status of the Vultr resources running this deployment (VM, Managed PostgreSQL,
 * Object Storage, Serverless Inference usage), read through the Vultr API. Needs
 * VULTR_API_KEY plus the resource ids that `pnpm infra:apply` writes to the app's env.
 * Cached for a minute so the settings page doesn't call the API on every view.
 */
export async function vultrStatus(): Promise<PlatformStatus | null> {
  const key = process.env.VULTR_API_KEY;
  if (!key) return null;
  if (cached && Date.now() - cached.at < 60_000) return cached.status;
  const r = vultrResources(createVultrClient(key));
  const status = await platformStatus(r, {
    instanceId: process.env.VULTR_INSTANCE_ID,
    databaseId: process.env.VULTR_DATABASE_ID,
    objectStorageId: process.env.VULTR_OBJECT_STORAGE_ID,
    inferenceId: process.env.VULTR_INFERENCE_ID,
  });
  cached = { at: Date.now(), status };
  return status;
}

/** How documents are read in this deployment. */
export function readerInfo(): { mode: "model" | "offline"; model: string | null; imageModel: string | null } {
  const ai = aiFromEnv();
  return ai ? { mode: "model", model: ai.model, imageModel: ai.imageModel } : { mode: "offline", model: null, imageModel: null };
}

/**
 * People who run this deployment, from OPERATOR_EMAILS (comma-separated). Only they see the
 * hosting account's credit and inference spend; a business using Aerion never does.
 */
export function isOperator(u: { email?: string | null; isAnonymous?: boolean | null }): boolean {
  if (!u.email || u.isAnonymous) return false;
  const list = (process.env.OPERATOR_EMAILS ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return list.includes(u.email.toLowerCase());
}
