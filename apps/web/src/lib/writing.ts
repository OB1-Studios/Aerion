import type { WriteProblem, WriteResult } from "@ebo/engine";

/** What a form that asks Gemini to write shows back. */
export interface WriteState {
  /** What the person typed or chose, kept in the form. */
  asked: string;
  result: WriteResult | WriteProblem | null;
}

export const WRITE_START: WriteState = { asked: "", result: null };
