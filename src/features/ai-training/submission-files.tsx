"use client";

import { useRef, useState, useTransition } from "react";
import { FileText, Paperclip, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/field";
import {
  AI_TRAINING_FILE_ACCEPT,
  AI_TRAINING_FILE_HINT,
  AI_TRAINING_MAX_FILES,
  FILE_TYPES,
  extensionOf,
  formatBytes,
  validateAttachment,
  type SubmissionFile,
} from "@/lib/ai-training/files";
import { getSupabaseBrowserClient } from "@/lib/supabase/browser-client";

import { finishSubmissionFile, openSubmissionFile, prepareSubmissionFile } from "./actions";

/**
 * "ATTACH A FILE (OPTIONAL)" on a lesson submission (Pau, 7 Dec 2026: "I can
 * see the option to submit, but I cannot attach a document."). The files are
 * chosen here and uploaded when the person presses Submit or Save: each goes
 * from the browser straight to private storage through a one-time address the
 * server made, then the server checks what arrived.
 */

export type Attachment = { kind: "kept"; file: SubmissionFile } | { kind: "new"; key: string; file: File };

export function useAttachments(initial: SubmissionFile[] = []) {
  const [items, setItems] = useState<Attachment[]>(() => initial.map((file) => ({ kind: "kept", file })));
  return { items, setItems, reset: () => setItems(initial.map((file) => ({ kind: "kept", file }))) };
}

/** Uploads the new files, in order, and returns every file the submission keeps. Throws a plain message. */
export async function uploadAttachments(items: Attachment[]): Promise<{ path: string; name: string }[]> {
  const out: { path: string; name: string }[] = [];
  for (const item of items) {
    if (item.kind === "kept") {
      out.push({ path: item.file.path, name: item.file.name });
      continue;
    }
    const { file } = item;
    const prepared = await prepareSubmissionFile({ name: file.name, size: file.size });
    if (!prepared.ok) throw new Error(prepared.message);
    const ext = extensionOf(file.name) ?? "";
    let failed = false;
    try {
      const { error } = await getSupabaseBrowserClient()
        .storage.from(prepared.value!.bucket)
        .uploadToSignedUrl(prepared.value!.path, prepared.value!.token, file, { contentType: FILE_TYPES[ext]?.mime });
      failed = Boolean(error);
    } catch {
      failed = true;
    }
    // Storage's own error text can echo paths; the person is told only what failed.
    if (failed) throw new Error(`"${file.name}" could not be uploaded. Nothing was submitted; check your connection and try again.`);
    const checked = await finishSubmissionFile({ path: prepared.value!.path, name: file.name });
    if (!checked.ok) throw new Error(checked.message);
    out.push({ path: checked.value!.path, name: checked.value!.name });
  }
  return out;
}

export function AttachmentPicker({
  id,
  items,
  onChange,
  disabled,
}: {
  id: string;
  items: Attachment[];
  onChange: (items: Attachment[]) => void;
  disabled?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const full = items.length >= AI_TRAINING_MAX_FILES;

  return (
    <div>
      <Label htmlFor={id}>Attach a file (optional)</Label>
      <input
        ref={input}
        id={id}
        type="file"
        multiple
        accept={AI_TRAINING_FILE_ACCEPT}
        className="sr-only"
        disabled={disabled || full}
        onChange={(e) => {
          const chosen = Array.from(e.target.files ?? []);
          e.target.value = "";
          const next = [...items];
          const problems: string[] = [];
          for (const file of chosen) {
            if (next.length >= AI_TRAINING_MAX_FILES) {
              problems.push(`Attach ${AI_TRAINING_MAX_FILES} files at most.`);
              break;
            }
            const bad = validateAttachment(file.name, file.size);
            if (bad) problems.push(bad);
            else next.push({ kind: "new", key: `${file.name}-${file.size}-${file.lastModified}-${Math.random()}`, file });
          }
          setProblem(problems.length ? problems.join(" ") : null);
          onChange(next);
        }}
      />
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <Button type="button" variant="secondary" size="sm" disabled={disabled || full} onClick={() => input.current?.click()}>
          <Paperclip aria-hidden /> Choose files
        </Button>
        <span className="text-xs text-muted-foreground">{AI_TRAINING_FILE_HINT}</span>
      </div>
      {items.length ? (
        <ul className="mt-2 space-y-1" aria-label="Attached files">
          {items.map((item, index) => {
            const { name, size } = item.file;
            return (
              <li key={item.kind === "new" ? item.key : item.file.path} className="flex items-center gap-2 text-sm">
                <FileText aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 truncate">{name}</span>
                {size ? <span className="shrink-0 text-xs text-muted-foreground">{formatBytes(size)}</span> : null}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={disabled}
                  aria-label={`Remove ${name}`}
                  onClick={() => onChange(items.filter((_, i) => i !== index))}
                >
                  <X aria-hidden /> Remove
                </Button>
              </li>
            );
          })}
        </ul>
      ) : null}
      {problem ? <p className="mt-1 text-sm text-status-failed" role="alert">{problem}</p> : null}
    </div>
  );
}

/** A submission's attached files, each opened through a one-hour link (its author and the reviewers only). */
export function AttachedFiles({ submissionId, files }: { submissionId: string; files: SubmissionFile[] }) {
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!files.length) return null;
  return (
    <div className="mt-2">
      <ul className="space-y-1" aria-label="Attached files">
        {files.map((file) => (
          <li key={file.path}>
            <button
              type="button"
              disabled={pending}
              className="inline-flex items-center gap-1 text-sm break-all underline underline-offset-2"
              onClick={() => {
                setProblem(null);
                // Opened first, filled in after: a window opened after an await is blocked as a pop-up.
                const opened = typeof window !== "undefined" ? window.open("about:blank", "_blank") : null;
                start(async () => {
                  const result = await openSubmissionFile({ submissionId, path: file.path });
                  if (result.ok && result.value) {
                    if (opened) opened.location.href = result.value;
                    else window.location.href = result.value;
                  } else {
                    opened?.close();
                    setProblem(result.ok ? "The file could not be opened." : result.message);
                  }
                });
              }}
            >
              <Paperclip aria-hidden className="size-3.5 shrink-0" />
              {file.name}
              {file.size ? <span className="text-xs text-muted-foreground no-underline"> ({formatBytes(file.size)})</span> : null}
            </button>
          </li>
        ))}
      </ul>
      {problem ? <p className="mt-1 text-sm text-status-failed" role="alert">{problem}</p> : null}
    </div>
  );
}
