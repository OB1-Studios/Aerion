"use client";

import { useRef } from "react";
import { useFormStatus } from "react-dom";
import { Icon } from "./icons";

/** One button: pick a photo or file (on a phone, take one) and it's uploaded and read at once. */
export function QuickUpload({ action }: { action: (form: FormData) => Promise<void> }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <form action={action}>
      <input type="hidden" name="read" value="on" />
      <input ref={ref} type="file" name="files" multiple accept=".pdf,.csv,.txt,.svg,image/*" aria-label="Add a photo or document" className="sr-only" tabIndex={-1} onChange={(e) => e.currentTarget.files?.length && e.currentTarget.form?.requestSubmit()} />
      <Pick onClick={() => ref.current?.click()} />
    </form>
  );
}

function Pick({ onClick }: { onClick: () => void }) {
  const { pending } = useFormStatus();
  return (
    <button type="button" disabled={pending} aria-busy={pending || undefined} onClick={onClick} className="btn btn-primary h-11 px-5 text-[15px]">
      <Icon name="upload" className="size-5" /> {pending ? "Uploading…" : "Add a photo or document"}
    </button>
  );
}
