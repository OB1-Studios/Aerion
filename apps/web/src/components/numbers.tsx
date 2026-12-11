import type { FoundNumber } from "@ebo/core";
import type { ReactNode } from "react";
import { evidenceLabel } from "@/lib/format";

/** One entry per number, however often the text repeats it. */
export function dedupe(found: FoundNumber[]): FoundNumber[] {
  return [...new Map(found.map((f) => [f.text, f])).values()];
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Marks every number the check found, green when it traces to the evidence and red when it doesn't. */
export function highlight(text: string, found: FoundNumber[]): ReactNode[] {
  const items = dedupe(found).sort((a, b) => b.text.length - a.text.length);
  if (!items.length || !text) return [text];
  const byText = new Map(items.map((f) => [f.text, f]));
  const re = new RegExp(items.map((f) => escapeRe(f.text)).join("|"), "g");
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(re)) {
    const f = byText.get(m[0])!;
    out.push(text.slice(last, m.index));
    out.push(
      <mark
        key={`${m.index}`}
        title={f.ok ? `From the records: ${f.matches.map(evidenceLabel).join(", ")}` : (f.why ?? "Not in the records")}
        className={f.ok ? "rounded bg-success/15 px-0.5 text-inherit" : "rounded bg-danger/20 px-0.5 text-inherit"}
      >
        {m[0]}
      </mark>,
    );
    last = m.index + m[0].length;
  }
  out.push(text.slice(last));
  return out;
}
