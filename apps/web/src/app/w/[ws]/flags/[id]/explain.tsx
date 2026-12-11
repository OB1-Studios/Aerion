"use client";

import { useActionState } from "react";
import { highlight } from "@/components/numbers";
import { WRITE_START, type WriteState } from "@/lib/writing";

/** The flag in plain words, in English or Urdu. Shown only if every figure matches the records. */
export function ExplainPanel({ explain }: { explain: (prev: WriteState, form: FormData) => Promise<WriteState> }) {
  const [state, action, busy] = useActionState(explain, WRITE_START);
  const r = state.result;
  const fine = r?.ok && r.check.ok && !r.blocked.length;
  return (
    <form action={action} className="mt-4 border-t border-line pt-4">
      <div className="flex flex-wrap items-center gap-2">
        <button name="language" value="en" disabled={busy} className="btn btn-secondary">
          Explain it simply
        </button>
        <button name="language" value="ur" lang="ur" disabled={busy} className="btn btn-secondary">
          اردو میں سمجھائیں
        </button>
        {busy ? <span className="text-sm text-muted">Gemini is writing…</span> : null}
      </div>
      <div aria-live="polite" className={busy ? "opacity-50" : undefined}>
        {r?.ok && fine ? (
          <div className="mt-3">
            <p lang={state.asked} dir={state.asked === "ur" ? "rtl" : undefined} className={`text-ink ${state.asked === "ur" ? "text-lg leading-loose" : "text-[15px] leading-relaxed"}`}>
              {highlight(r.text.explanation ?? "", r.check.found)}
            </p>
            <p className="mt-2 text-xs text-muted">Worded by Gemini. The figures come from your records, and code checked each one.</p>
          </div>
        ) : r ? (
          <p className="mt-3 text-sm text-muted">{r.ok ? "Gemini's explanation had something that isn't in your records, so it isn't shown." : r.problem}</p>
        ) : null}
      </div>
    </form>
  );
}
