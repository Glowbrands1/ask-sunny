"use client";

import * as React from "react";
import { Check, Clock, Loader2, MessageSquare, Send, Undo2, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label, Textarea } from "@/components/ui/field";
import { Notice } from "@/components/ui/feedback";
import { formatBusinessTime } from "@/lib/business-date";

/**
 * ============================================================================
 * THE HR APPROVAL PANEL — on the form card, for its creator and HR only
 * ============================================================================
 *
 * The server sends `hrApproval` with a form only to the manager who created it
 * and to HR (`hrApprovalViewFor`); anybody else's card never receives it, so
 * this panel cannot render for them.
 *
 *   HR, while the form waits    Approve · Send back for changes · Reject, a note
 *                               required for the last two; a note box for comments
 *   HR, sent back, once the     Approve and Send back for changes (again, a note
 *   manager has replied         required) beside Add note (Pau, via QA, 23 Nov 2026):
 *                               no need to wait for the manager to send it again
 *   the creator, a sender       the state, how long it has waited, and every note; while it
 *                               waits, a note that HR approves it before it is final and that
 *                               their edits reach HR (owner, 24 Nov 2026)
 */

export interface HrApprovalPanelView {
  state: "pending" | "changes_requested" | "rejected" | "approved";
  label: string;
  requestedAt: string | null;
  waiting: string | null;
  overdue: boolean;
  canDecide: boolean;
  canEdit: boolean;
  /** HR, on a form they sent back (replied to or not: owner, 24 Nov 2026): Approve sits beside Add note. */
  canApproveSentBack?: boolean;
  /** Pending, but HR approval is off or nobody can approve: the creator may finalize it themselves. */
  released?: boolean;
  /** A District Manager reading another manager's Corrective Action: no history, no notes, nothing to write. */
  notesPrivate?: boolean;
  history: { action: string; by: string; note: string | null; at: string }[];
  /**
   * CA_LEVEL_CHECK_ENABLED (HR meeting, 9 Dec 2026): on a Corrective Action, the person's earlier steps on HR's tracking
   * sheet and on file, and a flag when this form's level is not above them (`ca-level-check.ts`). HR only.
   */
  levelCheck?: {
    flag: string | null;
    summary: string;
    earlier: readonly { level: string; dateText: string | null; source: "hr_sheet" | "on_file"; what: string | null; counted: boolean }[];
  };
}

const STEP_LABEL: Record<string, string> = {
  coaching: "Coaching",
  verbal: "Verbal Warning",
  written: "Written Warning",
  final: "Final Written Warning",
  termination: "Termination",
};

/** The level check, on HR's panel: the flag first, then every earlier step and where it was found. */
function LevelCheck({ check }: { check: NonNullable<HrApprovalPanelView["levelCheck"]> }) {
  return (
    <div className="mt-2" data-testid="hr-level-check">
      <Notice tone={check.flag ? "attention" : "neutral"} title={check.flag ? "Check the level" : "Earlier steps"}>
        <p>{check.summary}</p>
        {check.earlier.length > 0 ? (
          <ul className="mt-1.5 space-y-0.5 text-xs">
            {check.earlier.map((step, index) => (
              <li key={`${step.source}-${step.dateText}-${index}`} className={step.counted ? "" : "text-subtle-foreground"}>
                {STEP_LABEL[step.level] ?? step.level}
                {step.dateText ? ` · ${step.dateText}` : ""}
                {` · ${step.source === "hr_sheet" ? "HR's tracking sheet" : "on file"}`}
                {step.what && step.source === "hr_sheet" ? ` · ${step.what}` : ""}
                {step.counted ? "" : " (not counted: older than 12 months, undated or a coaching)"}
              </li>
            ))}
          </ul>
        ) : null}
        <p className="mt-1.5 text-xs text-subtle-foreground">A suggestion from the steps: you decide the level. Nothing on the form was changed.</p>
      </Notice>
    </div>
  );
}

const ACTION_WORDS: Record<string, string> = {
  submitted: "sent it for approval",
  approved: "approved it",
  rejected: "rejected it",
  changes_requested: "sent it back for changes",
  edited: "edited the form",
  commented: "added a note",
  withdrawn: "withdrew it",
};

type Busy = null | "approve" | "reject" | "send_back" | "comment";

export function HrApprovalPanel({
  instanceId,
  view,
  call,
  onChanged,
}: {
  instanceId: string;
  view: HrApprovalPanelView;
  call: (url: string, init: RequestInit) => Promise<unknown>;
  onChanged: () => Promise<void> | void;
}) {
  const [note, setNote] = React.useState("");
  const [busy, setBusy] = React.useState<Busy>(null);
  const [error, setError] = React.useState<string | null>(null);

  async function act(action: Exclude<Busy, null>) {
    if (busy) return;
    const trimmed = note.trim();
    if ((action === "reject" || action === "send_back") && !trimmed) {
      setError(action === "reject" ? "Add a note saying why the form is rejected." : "Add a note saying what needs to change.");
      return;
    }
    if (action === "comment" && !trimmed) {
      setError("Write a note first.");
      return;
    }
    setBusy(action);
    setError(null);
    try {
      const apiAction =
        action === "approve" ? "hr_approve" : action === "reject" ? "hr_reject" : action === "send_back" ? "hr_send_back" : "hr_comment";
      await call(`/api/forms/instances/${instanceId}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: apiAction, ...(trimmed ? { note: trimmed } : {}) }),
      });
      setNote("");
      await onChanged();
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const tone = view.state === "approved" ? "outline" : view.state === "pending" ? "accent" : "outline";

  return (
    <section
      aria-label="HR approval"
      data-testid="hr-approval-panel"
      className="mt-3 rounded-[var(--radius-md)] border border-border bg-surface p-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={tone} size="sm">
          {view.label}
        </Badge>
        {view.waiting ? (
          <span className="inline-flex items-center gap-1 text-xs text-subtle-foreground">
            <Clock className="size-3.5" aria-hidden />
            {view.waiting}
          </span>
        ) : null}
        {view.overdue ? (
          <Badge tone="attention" size="sm">
            Overdue
          </Badge>
        ) : null}
      </div>

      {view.levelCheck ? <LevelCheck check={view.levelCheck} /> : null}

      {view.history.length > 0 ? (
        <ol className="mt-2 space-y-1.5 text-xs">
          {view.history.map((entry, index) => (
            <li key={`${entry.at}-${index}`} className="text-muted-foreground">
              <span className="font-medium text-foreground">{entry.by}</span> {ACTION_WORDS[entry.action] ?? entry.action}
              {formatBusinessTime(entry.at) ? <span className="text-subtle-foreground"> · {formatBusinessTime(entry.at)}</span> : null}
              {entry.note ? <p className="mt-0.5 whitespace-pre-wrap text-foreground">{entry.note}</p> : null}
            </li>
          ))}
        </ol>
      ) : null}

      {view.released ? (
        <p className="mt-2 text-xs text-muted-foreground">
          HR approval is not running right now, so this form is yours again: you can change it and finalize it.
        </p>
      ) : view.state === "pending" && !view.canDecide ? (
        <div className="mt-2" data-testid="hr-sent-note">
          <Notice tone="accent" title="Sent to HR for approval">
            {view.notesPrivate
              ? "HR has this form and has not approved it yet."
              : "This form will be approved by HR before it is final, and you will get a notification when HR decides."}
            {view.canEdit ? " You can still edit it: save your changes and HR sees the updated version." : ""}
          </Notice>
        </div>
      ) : null}
      {view.state === "changes_requested" || view.state === "rejected" ? (
        !view.canDecide ? (
          <p className="mt-2 text-xs text-muted-foreground">
            Make the changes on the form, save, then press Finalize and send for approval again.
          </p>
        ) : null
      ) : null}

      {view.notesPrivate ? (
        <p className="mt-2 text-xs text-subtle-foreground">HR&apos;s notes go to the manager who sent the form.</p>
      ) : (
      <div className="mt-3 space-y-2">
        <Label htmlFor={`hr-note-${instanceId}`} className="text-xs">
          {view.canDecide || view.canApproveSentBack ? "Note to the manager" : "Note"}
        </Label>
        <Textarea
          id={`hr-note-${instanceId}`}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          rows={3}
          maxLength={4000}
          placeholder={
            view.canDecide
              ? "Required to reject or send back. Optional to approve."
              : view.canApproveSentBack
                ? "Required to send back again. Optional to approve."
                : "Add a note"
          }
        />
        <div className="flex flex-wrap items-center gap-2">
          {view.canDecide ? (
            <>
              <Button variant="accent" size="sm" onClick={() => void act("approve")} disabled={busy !== null}>
                {busy === "approve" ? <Loader2 className="animate-spin" /> : <Check />}
                Approve
              </Button>
              <Button size="sm" onClick={() => void act("send_back")} disabled={busy !== null}>
                {busy === "send_back" ? <Loader2 className="animate-spin" /> : <Undo2 />}
                Send back for changes
              </Button>
              <Button variant="secondary" size="sm" onClick={() => void act("reject")} disabled={busy !== null}>
                {busy === "reject" ? <Loader2 className="animate-spin" /> : <X />}
                Reject
              </Button>
            </>
          ) : view.canApproveSentBack ? (
            <>
              <Button variant="accent" size="sm" onClick={() => void act("approve")} disabled={busy !== null} data-testid="hr-approve-sent-back">
                {busy === "approve" ? <Loader2 className="animate-spin" /> : <Check />}
                Approve
              </Button>
              <Button size="sm" onClick={() => void act("send_back")} disabled={busy !== null} data-testid="hr-send-back-again">
                {busy === "send_back" ? <Loader2 className="animate-spin" /> : <Undo2 />}
                Send back for changes
              </Button>
            </>
          ) : null}
          <Button variant="ghost" size="sm" onClick={() => void act("comment")} disabled={busy !== null}>
            {busy === "comment" ? <Loader2 className="animate-spin" /> : view.canDecide ? <MessageSquare /> : <Send />}
            Add note
          </Button>
        </div>
        {view.canDecide ? (
          <p className="text-xs text-subtle-foreground">
            You can edit the form above before approving. Approving finalizes it.
          </p>
        ) : view.canApproveSentBack ? (
          <p className="text-xs text-subtle-foreground">
            You sent this back for changes. You can approve it as it is now, whether or not the manager has replied; sending
            it back again needs a note. The manager is told in their bell either way.
          </p>
        ) : null}
      </div>
      )}

      {error ? (
        <Notice tone="attention" className="mt-2">
          {error}
        </Notice>
      ) : null}
    </section>
  );
}
