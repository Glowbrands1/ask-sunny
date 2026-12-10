"use client";

import * as React from "react";
import { FileSpreadsheet, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";

/**
 * HR'S TRACKING SPREADSHEET, UPLOADED FROM FORM MONITORING (Pau, 10 Dec 2026: "so when coleen updates it, sunny or
 * bubble can reference to it"). Shown to HR approvers and administrators only (the page decides). It says when the
 * sheet was last uploaded; choosing a file uploads it at once (`POST /api/forms/hr-tracking`), and its rows replace
 * the earlier upload's, so the AI reads the new lines from the next question on. A refusal is shown in the server's
 * own words, and nothing is changed.
 */
export interface HrTrackingUploadStatus {
  readonly importedAt: string | null;
  readonly rows: number;
}

function when(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString("en-US", { month: "2-digit", day: "2-digit", year: "numeric" });
}

export function HrTrackingUpload({ status, assistantName }: { status: HrTrackingUploadStatus | null; assistantName: string }) {
  const [current, setCurrent] = React.useState(status);
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const input = React.useRef<HTMLInputElement>(null);

  async function upload(file: File) {
    setBusy(true);
    setMessage(null);
    try {
      const body = new FormData();
      body.set("file", file);
      const response = await fetch("/api/forms/hr-tracking", { method: "POST", body, credentials: "same-origin" });
      const read = (await response.json().catch(() => ({}))) as { rows?: number; error?: string };
      if (!response.ok) throw new Error(read.error ?? "The spreadsheet could not be uploaded. Nothing was changed.");
      setCurrent({ importedAt: new Date().toISOString(), rows: read.rows ?? 0 });
      setMessage({ tone: "ok", text: `Uploaded ${read.rows ?? 0} rows. ${assistantName} reads them from your next question.` });
    } catch (error) {
      setMessage({ tone: "error", text: (error as Error).message });
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <section aria-label="HR tracking spreadsheet" className="mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-border bg-card px-4 py-3 text-sm">
      <FileSpreadsheet className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="font-medium">HR tracking spreadsheet</p>
        <p className="text-muted-foreground">
          {current && current.rows > 0
            ? `Last uploaded ${when(current.importedAt)}: ${current.rows} rows ${assistantName} can look up (CAs, exits, offers, transfers from before ${assistantName}).`
            : `Not uploaded yet. Upload it so ${assistantName} can see each employee's earlier CAs, exits, offers and transfers.`}
        </p>
        {message ? (
          <p role={message.tone === "error" ? "alert" : "status"} className={message.tone === "error" ? "text-destructive" : "text-foreground"}>
            {message.text}
          </p>
        ) : null}
      </div>
      <input
        ref={input}
        type="file"
        accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        className="sr-only"
        aria-label="Choose the HR tracking spreadsheet"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void upload(file);
        }}
      />
      <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={() => input.current?.click()}>
        {busy ? <Loader2 className="animate-spin" aria-hidden /> : null}
        {busy ? "Uploading…" : current && current.rows > 0 ? "Upload the latest" : "Upload spreadsheet"}
      </Button>
    </section>
  );
}
