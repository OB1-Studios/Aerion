import "server-only";
import { aiFromEnv } from "@ebo/ai";

/** How documents are read in this deployment. */
export function readerInfo(): { mode: "model" | "offline"; model: string | null; imageModel: string | null } {
  const ai = aiFromEnv();
  return ai ? { mode: "model", model: ai.model, imageModel: ai.imageModel } : { mode: "offline", model: null, imageModel: null };
}
