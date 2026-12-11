"use client";

import { useActionState, useEffect, useRef } from "react";
import { Icon } from "@/components/icons";
import { highlight } from "@/components/numbers";
import { SubmitButton } from "@/components/submit-button";
import { Card, Notice } from "@/components/ui";
import { evidenceLabel } from "@/lib/format";
import { WRITE_START, type WriteState } from "@/lib/writing";

const PRESETS: Array<[label: string, instruction: string]> = [
  ["Warmer", "Make it warmer and friendlier, without losing the point."],
  ["Firmer", "Make it firmer and more direct, but still polite."],
  ["Shorter", "Make it as short as it can be."],
];

/** Gemini rewords the email; code fills in the values and checks every figure before it can be used. */
export function RewritePanel({ rewrite, accept }: { rewrite: (prev: WriteState, form: FormData) => Promise<WriteState>; accept: (form: FormData) => Promise<void> }) {
  const [state, action, busy] = useActionState(rewrite, WRITE_START);
  const r = state.result;
  const shown = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (r) shown.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [r]);
  const bad = r?.ok ? r.check.failures : [];
  const blocked = r?.ok ? bad.length > 0 || r.blocked.length > 0 : false;
  return (
    <Card title="Reword it with Gemini" icon="sparkle" sub="Gemini changes the words. Amounts, names and bank details stay hidden from it: code fills them in, then checks every figure.">
      <form action={action}>
        <fieldset disabled={busy} className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <input key={state.asked} name="custom" defaultValue={state.asked} maxLength={300} aria-label="How should it change?" placeholder="How should it change? e.g. ask if they need anything from us" autoComplete="off" className="input min-w-0 flex-[1_1_16rem]" />
            <button className="btn btn-primary">{busy ? "Gemini is writing…" : "Reword"}</button>
          </div>
          <div className="flex flex-wrap gap-2">
            {PRESETS.map(([label, instruction]) => (
              <button key={label} name="preset" value={instruction} className="btn btn-secondary">
                {label}
              </button>
            ))}
          </div>
        </fieldset>
      </form>

      <div ref={shown} aria-live="polite" className={`scroll-mt-4 ${busy ? "opacity-50" : ""}`}>
        {r && !r.ok ? (
          <div className="mt-4">
            <Notice tone="amber">{r.problem}</Notice>
          </div>
        ) : null}
        {r?.ok ? (
          <div className={`mt-4 overflow-hidden rounded-xl border-2 ${blocked ? "border-danger" : "border-success"}`}>
            <div className={`flex items-start gap-3 px-4 py-3 ${blocked ? "bg-danger/10" : "bg-success/10"}`}>
              <Icon name={blocked ? "alert" : "checkCircle"} className={`mt-0.5 size-6 shrink-0 ${blocked ? "text-danger" : "text-success"}`} />
              <div className="min-w-0 text-sm text-ink">
                <p className={`text-base font-semibold ${blocked ? "text-danger" : "text-success"}`}>{blocked ? "Blocked by the check" : "Every figure matches your records"}</p>
                {[...new Map(bad.map((f) => [f.text, f])).values()].map((f) => (
                  <p key={f.text}>
                    <b className="font-semibold">{f.text}</b>: {f.why ?? "not in your records"}.
                  </p>
                ))}
                {r.blocked.map((b) => (
                  <p key={b}>{b}</p>
                ))}
                {blocked ? <p className="mt-1">Your email hasn&apos;t changed, and this version can&apos;t be sent.</p> : null}
                {!blocked && r.leftOut.length ? <p>It leaves out: {r.leftOut.map((k) => evidenceLabel(k).toLowerCase()).join(", ")}.</p> : null}
              </div>
            </div>
            <div className="space-y-3 px-4 py-4 text-sm leading-relaxed text-ink">
              <p className="font-semibold">{highlight(r.text.subject ?? "", r.check.found)}</p>
              <div className="whitespace-pre-wrap break-words">{highlight(r.text.body ?? "", r.check.found)}</div>
            </div>
            {!blocked ? (
              <form action={accept} className="border-t border-line px-4 py-3">
                <input type="hidden" name="subject" value={r.text.subject ?? ""} />
                <input type="hidden" name="body" value={r.text.body ?? ""} />
                <SubmitButton pendingText="Saving…">Use this version</SubmitButton>
              </form>
            ) : null}
          </div>
        ) : null}
      </div>
    </Card>
  );
}
