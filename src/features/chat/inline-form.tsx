"use client";

import { NOTICE_DATE_GATE, noticeDatesToClear } from "@/lib/forms/exit-submission-rules";
import { PRIOR_MSB_CA_NONE_KEY, PRIOR_MSB_CA_NONE_OPTION, PRIOR_MSB_CA_ROWS_KEY, refreshMsbObserved } from "@/lib/forms/msb-ca";
import * as React from "react";
import Link from "next/link";
import { AlertTriangle, Check, Download, ExternalLink, Loader2, PencilLine, Plus, Printer } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Label, Textarea } from "@/components/ui/field";
import { Notice } from "@/components/ui/feedback";
import { Dialog, DialogActions, DialogContent } from "@/components/ui/overlays";
import { FinalizedChangePanel } from "./finalized-change-panel";
import { FormEditHistory, type FormEditEntryView } from "@/features/forms/form-edit-history";
import { HrApprovalPanel, type HrApprovalPanelView } from "@/features/forms/hr-approval-panel";
import { FollowUpOwnerPicker } from "@/features/forms/follow-up-owner-picker";
import { downloadFormPdf, formsFetch, FormsFetchError, printFormPdf } from "@/features/forms/forms-fetch";
import { reloadIfAlreadyRevised } from "@/form-revisions/already-revised";
import { onFormUpdate } from "./form-update-events";
import {
  ResponsiveForm,
  type ResponsiveFormValues,
} from "@/features/forms/document/responsive-form";
import { useSession } from "@/lib/session/session-context";
import { asdNoFormMonitoringEnabled } from "@/lib/permissions";
import { checkboxGroupsForVariant, fieldsForVariant } from "@/lib/forms/document";
import { yearCheckWarnings } from "@/lib/forms/date-year-check";
import { blankBeforeSubmission, REQUIRED_FIELDS_BLANK } from "@/lib/forms/required-fields";
import { OFFER_PAY_BOX_KEYS } from "@/lib/forms/offer-pay-boxes";
import { FOLLOW_UP_DATE_KEY } from "@/lib/forms/follow-up-required";
import { planSummary } from "@/lib/forms/plan-summary";
import { manualStandingNotice } from "@/lib/forms/standing-notices";
import {
  POLICY_ACKNOWLEDGEMENT_REQUIRED,
  policyAcknowledgementWording,
  policyWordingEdited,
  unverifiedPolicyFields,
} from "@/lib/forms/policy-verification";
import type {
  FieldResponsibility,
  FormDocument,
  FormVariant,
} from "@/lib/forms/document";
import type { ChatFormInstanceRef } from "@/types";
import { displayLocator } from "@/lib/knowledge/locator";
import { NO_AUTOFILL } from "@/features/forms/document/autofill";

/**
 * ============================================================================
 * WHERE SUNNY'S PREFILL HAS GOT TO
 * ============================================================================
 *
 * The instance reference is persisted the instant the row exists — that is the
 * Remediation 1 invariant and it is not moving. But the drafting request that
 * follows it may run for up to two minutes, and rendering an editable form in
 * the meantime produced a second race:
 *
 *   the editor fetched the instance immediately, showing the SEEDED values;
 *   Sunny then wrote the real ones into the same row;
 *   the editor never refetched, so the screen kept the pre-draft version.
 *
 * Two failures in one. The manager sees an empty-looking form and concludes
 * Sunny did not fill it in — when the backend had succeeded — and if they start
 * typing, their edit and the assistant's write land on the same canonical
 * record in whatever order they happen to arrive.
 *
 * So the editor is told where prefill has got to, and it renders read-only
 * until that question has an answer.
 */
export type PrefillState =
  /** The drafting request is in flight. Read-only, and says so. */
  | { kind: "running" }
  /**
   * It finished. Reload the canonical instance, then allow editing. `notice`
   * is what the drafting route said it left out, shown with the form.
   */
  | { kind: "complete"; notice?: string }
  /** It failed. The form is real and editable; the warning explains. */
  | { kind: "failed"; message: string }
  /**
   * This tab did not start it — the conversation was reopened from storage.
   *
   * Whether a prefill is still running, finished, or died with the tab that
   * launched it is NOT knowable from here. The editor works it out from the
   * form's own event trail instead; see `prefillNoticeFor`.
   */
  | { kind: "unknown" };

/**
 * ============================================================================
 * THE REAL FORM, INSIDE THE CONVERSATION
 * ============================================================================
 *
 * THE POSTGRES ROW IS THE SOURCE OF TRUTH, AND THIS COMPONENT IS BUILT AROUND
 * THAT ONE SENTENCE. The chat message stores an id; every render fetches the
 * instance by that id; every save is a request whose response is what gets
 * displayed next. Nothing about the form's contents lives in IndexedDB.
 *
 * Why it has to work this way: a form is an HR record that outlives the browser
 * it was created in. It gets edited from Form Monitoring, finalized, revised and
 * read by people who were never in this conversation. A copy of its values in
 * chat would be stale the first time any of that happened — and stale in the
 * most dangerous direction, because it would look authoritative.
 *
 * ============================================================================
 * WHAT IT DOES WHEN THE SERVER SAYS NO
 * ============================================================================
 *
 *   404  the form is gone. Say so. Do NOT create another one — the manager
 *        asked for a form once, and silently making a second is how duplicate
 *        disciplinary records happen.
 *   403  no longer permitted. Say so, for the same reason.
 *   finalized  render it read-only, with "Edit as new draft": a revision that
 *        copies these answers into a new draft and points back at this one.
 *        The card then shows that draft. The finalized form is never written,
 *        and is replaced only when the draft is finalized.
 *   revised  read-only, and says a newer version replaced it.
 */

interface LoadedValueRow {
  fieldKey: string;
  value: string | null;
  checked: string[];
  filledBy: FieldResponsibility;
  /**
   * What the server recorded about where this value came from.
   *
   * `verified: true` is written ONLY by `provenanceFor` when `groundPolicy`
   * returned passages above the match floor — see `policy-grounding.ts`. A
   * manager's own edit goes through `saveInstanceValues`, which writes
   * `filled_by: "manager"` and leaves this empty. That difference is what lets
   * the notice below tell "no approved policy matched" from "somebody typed
   * something here", and it already travels on every GET.
   */
  provenance?: Record<string, unknown>;
}

interface LoadedInstance {
  instance: {
    id: string;
    templateKey?: string;
    templateName: string;
    templateVersion: number;
    templateVersionId: string;
    variantKey: string | null;
    employeeName: string;
    locationId: string | null;
    locationName: string | null;
    source: "manual" | "ask_sunny";
    status: "draft" | "finalized" | "revised";
    followUpDate: string | null;
    /** Who the creator handed the follow-up to (the owner, 27 Nov 2026); null or absent: the creator. */
    followUpOwner?: string | null;
    followedUpAt?: string | null;
    /** The finalized form this one revises, when it is a revision. */
    revisesInstanceId?: string | null;
  };
  version: { document: FormDocument; variants: FormVariant[] };
  values: LoadedValueRow[];
  /** The form's own audit trail. Used to answer the `unknown` case honestly. */
  events: { kind: string; actor: string; createdAt: string; detail?: Record<string, unknown> }[];
  /** CARD_CHANGE_PLAN_REBUILD_ENABLED: the Change something panel offers the Payroll deduction amount. */
  cardChangeAmount?: boolean;
  /**
   * HR APPROVAL (FORMS_HR_APPROVAL_ENABLED): the approval panel, sent by the server only to the form's creator and HR.
   * `finalizeToHr`: this reader's Finalize sends the form to HR instead ("Finalize and send for approval").
   */
  hrApproval?: HrApprovalPanelView;
  /** What somebody other than the creator changed on a Corrective Action; sent only to those who may read it. */
  editHistory?: readonly FormEditEntryView[];
  finalizeToHr?: boolean;
  /** HR, on someone else's form waiting for HR or sent back: this Finalize is HR's Approve (11 Dec 2026). */
  finalizeApproves?: boolean;
  /**
   * FOLLOW_UP_DATE_REQUIRED_ENABLED (HR, 9 Dec 2026): this draft cannot be finalized without a follow-up date (a
   * Corrective Action, exit form or offer letter); `hint` is the guidance shown under the date control.
   */
  followUpRequired?: { hint: string };
  /** MSB_MONTH_YEAR_ASKED_ENABLED: Observed keeps "For the month of ___ and year ___" as the scores change. */
  msbMonthYearAsked?: boolean;
}

type SaveState =
  | { kind: "clean" }
  | { kind: "dirty" }
  | { kind: "saving" }
  | { kind: "saved" }
  | { kind: "error"; message: string };

type ActionState =
  | { kind: "idle" }
  | { kind: "busy"; what: "follow-up" | "finalize" | "pdf" | "print" | "revise" }
  | { kind: "error"; message: string };

type LoadState =
  | { kind: "loading" }
  | { kind: "ready"; loaded: LoadedInstance }
  | { kind: "gone"; message: string };

/*
 * ============================================================================
 * "NO SUCH FORM." READ AS "THE FORM IS LOST" — AND IT USUALLY IS NOT
 * ============================================================================
 *
 * Production feedback, October 2026: a district manager created a Corrective
 * Action Form in a conversation on a shared salon computer. Weeks later a Salon
 * Director signed in on the same browser, the conversation came up from this
 * device's history, and the card said only "No such form." The record was
 * intact; it was simply not theirs to open, which is the rule
 * `instance-scope.ts` enforces.
 *
 * The server answers a form this account may not see exactly as it answers a
 * missing one — on purpose, so a guessed id learns nothing — so the card cannot
 * say which it is either. It names every case instead, which is true whichever
 * it is and tells the person what to do about the likeliest one.
 */
const NOT_VISIBLE_MESSAGE = "No such form.";

function goneExplanation(message: string): string {
  if (message.trim() !== NOT_VISIBLE_MESSAGE) return message;
  return "This form can't be opened with the account you're signed in with. It may have been created by someone else on this device or for a salon you don't cover, or it may have been removed. If someone else created it, they can still open it when they're signed in.";
}

function splitValues(rows: LoadedValueRow[]): ResponsiveFormValues {
  const values: Record<string, string> = {};
  const checked: Record<string, string[]> = {};
  for (const row of rows) {
    if (row.value !== null) values[row.fieldKey] = row.value;
    if (row.checked.length) checked[row.fieldKey] = row.checked;
  }
  return { values, checked };
}

export function InlineForm({
  reference,
  prefill: prefillFromParent,
  onStartAnother,
  onReplaced,
}: {
  reference: ChatFormInstanceRef;
  prefill: PrefillState;
  /** Begins a NEW request. Never reuses this instance — see the button below. */
  onStartAnother?: () => void;
  /**
   * The card now shows a different record — the new draft opened from this
   * finalized form, or the newer version of a revised one. The parent persists
   * the pointer so a refresh reopens that record.
   */
  onReplaced?: (reference: ChatFormInstanceRef) => void;
}) {
  const { role, user, can } = useSession();
  /*
   * ==========================================================================
   * THE RECORD THIS CARD SHOWS, WHICH A REVISION MOVES
   * ==========================================================================
   *
   * "Edit as new draft" opens a revision, and from then on the card is about
   * the draft. `onReplaced` persists that on the message; this holds it until
   * the persisted pointer arrives, and only while the parent's pointer is
   * still the one it replaced — so a newer pointer from the parent always wins.
   */
  const [replaced, setReplaced] = React.useState<{ from: string; to: ChatFormInstanceRef } | null>(null);
  const current = replaced && replaced.from === reference.instanceId ? replaced.to : reference;
  const instanceId = current.instanceId;
  /* The prefill the parent watched was the ORIGINAL's; a revision is a copy. */
  const prefill: PrefillState = current === reference ? prefillFromParent : { kind: "complete" };
  const [load, setLoad] = React.useState<LoadState>({ kind: "loading" });
  const [edits, setEdits] = React.useState<ResponsiveFormValues>({ values: {}, checked: {} });
  const [save, setSave] = React.useState<SaveState>({ kind: "clean" });
  /*
   * BUMPED WHEN A CHAT TURN CORRECTED THIS FORM ("change her new location to
   * salon 24"), so the fetch below re-reads the canonical instance. See
   * `form-update-events.ts`.
   */
  const [externalRevision, setExternalRevision] = React.useState(0);
  React.useEffect(
    () => onFormUpdate(instanceId, () => setExternalRevision((value) => value + 1)),
    [instanceId],
  );
  /*
   * THE FOLLOW-UP DATE IS INSTANCE METADATA, NOT A FIELD ON THIS TEMPLATE.
   *
   * The published Coaching Form has no follow-up field at all — which is why a
   * model narrating "I will check in on [Follow-Up Date]" into Details was
   * putting one fact under two authorities, and why that sentence is now
   * stripped before anything is stored. The date lives on `form_instances` and
   * is set through its own route, so it gets its own control.
   *
   * It starts EMPTY unless the server already holds one. There is no
   * deterministic product rule for a default here, so inventing "today + 14"
   * would be exactly the kind of manufactured HR fact this workstream removed.
   */
  const [followUp, setFollowUp] = React.useState("");
  const [action, setAction] = React.useState<ActionState>({ kind: "idle" });
  /*
   * THE ACKNOWLEDGEMENT DIALOG. Open only while the manager is being asked;
   * their answer is passed straight into the request rather than stored, so a
   * previous "Finalize anyway" cannot silently authorise a later one.
   */
  const [confirmingPolicy, setConfirmingPolicy] = React.useState(false);
  /*
   * BLANK FIELDS AT FINALIZE (Pau, 25 Nov 2026: "dont just auto reject it, add a pop up that there are missing fields
   * and highlight it"). The fields the server refused as blank: the pop-up lists them and says why, and each stays
   * outlined on the form until it is filled. `missingOpen` is the pop-up itself.
   */
  const [refusedBlank, setRefusedBlank] = React.useState<readonly { key: string; label: string }[]>([]);
  const [missingOpen, setMissingOpen] = React.useState(false);
  /* "Show me the blank fields" scrolls a moment later; a card that closes first cancels it (CI, 28 Nov 2026). */
  const missingScroll = React.useRef<number | null>(null);
  React.useEffect(
    () => () => {
      if (missingScroll.current !== null) window.clearTimeout(missingScroll.current);
    },
    [],
  );
  /*
   * STILL BLANK, read live from what is on screen with the server's own rule (`required-fields.ts`), so a field's
   * outline goes the moment it is filled in. Only fields the server named are outlined.
   */
  const stillBlank = React.useMemo(() => {
    if (refusedBlank.length === 0 || load.kind !== "ready") return new Set<string>();
    const keys = new Set([...Object.keys(edits.values), ...Object.keys(edits.checked)]);
    const rows = [...keys].map((key) => ({ fieldKey: key, value: edits.values[key] ?? null, checked: edits.checked[key] ?? [] }));
    const blankNow = new Set(
      blankBeforeSubmission(load.loaded.version.document, load.loaded.instance.variantKey, rows, { reEvaluation: true }).map(
        (part) => part.key,
      ),
    );
    return new Set(refusedBlank.map((part) => part.key).filter((key) => blankNow.has(key)));
  }, [refusedBlank, edits, load]);

  /*
   * FINALIZE IS ASKED ONCE, TOO. It freezes an HR record — afterwards the only
   * way to change it is a new draft that replaces it — and in live QA a single
   * click did that with no chance to stop. When the policy dialog above is
   * going to open anyway it is the confirmation, so the manager is never asked
   * twice.
   */
  const [confirmingFinalize, setConfirmingFinalize] = React.useState(false);
  /** The optional "Note to HR" typed beside "Finalize and send for approval"; sent with it, cleared once sent. */
  const [hrNote, setHrNote] = React.useState("");

  const call = React.useCallback(
    <T,>(url: string, init: RequestInit = {}) => formsFetch<T>(url, role, user.name, init),
    [role, user.name],
  );

  /*
   * ==========================================================================
   * FETCHED ON MOUNT, AND FETCHED AGAIN THE MOMENT PREFILL SETTLES
   * ==========================================================================
   *
   * `prefill.kind` is in the dependency list, which is the fix: when it moves
   * from `running` to `complete` or `failed` the canonical instance is read
   * again, so the screen shows what Sunny actually wrote rather than the
   * seeded values this component first loaded.
   *
   * THE RELOAD IS A GET, NOT THE DRAFT RESPONSE. The drafting endpoint does
   * return the values it accepted, and copying those into React would be
   * quicker and wrong: `applyAssistantDraft` re-filters them, the policy guard
   * can withhold a field the model wrote, and a value the server refused would
   * sit on screen looking saved. The canonical read stays the only authority.
   *
   * After a refresh this is still the only path there is: the conversation
   * reloads from IndexedDB carrying an id, and the values come from the server.
   * Local edits are deliberately reset by a fresh load.
   */
  React.useEffect(() => {
    let cancelled = false;

    void (async () => {
      try {
        const loaded = await call<LoadedInstance>(`/api/forms/instances/${instanceId}`);
        if (cancelled) return;
        setLoad({ kind: "ready", loaded });
        setEdits(splitValues(loaded.values));
        setSave({ kind: "clean" });
        // Server value, or blank. Never a generated one.
        setFollowUp(loaded.instance.followUpDate ?? "");
        setAction({ kind: "idle" });
      } catch (error) {
        if (cancelled) return;
        setLoad({ kind: "gone", message: (error as Error).message });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [call, instanceId, prefill.kind, externalRevision]);

  if (load.kind === "loading") {
    return (
      <div className="mt-4 flex items-center gap-2 rounded-[var(--radius-md)] border border-border bg-surface-muted px-4 py-3 text-xs text-muted-foreground">
        <Loader2 className="size-3.5 animate-spin" aria-hidden />
        Opening {current.templateName}…
      </div>
    );
  }

  if (load.kind === "gone") {
    return (
      <Notice tone="attention" className="mt-4">
        <span className="font-semibold text-foreground">This form is not available</span>
        <p className="mt-0.5">
          {goneExplanation(load.message)} Ask Sunny has not created another one — if you still
          need this form, start a new conversation about it.
        </p>
      </Notice>
    );
  }

  const { loaded } = load;

  /*
   * NOT EDITABLE WHILE SUNNY IS STILL WRITING. A finalized form is read-only
   * because its values are frozen; a prefilling one is read-only because the
   * manager and the assistant would otherwise be writing to the same canonical
   * record at the same time, in whatever order the requests happen to land.
   */
  const finalized = loaded.instance.status !== "draft";
  /* FOLLOW_UP_DATE_REQUIRED_ENABLED: the server says this draft needs a follow-up date; a refusal outlines the control until one is typed. */
  const followUpRequired = finalized ? null : loaded.followUpRequired ?? null;
  const followUpRefused = !finalized && followUp === "" && refusedBlank.some((part) => part.key === FOLLOW_UP_DATE_KEY);
  const revised = loaded.instance.status === "revised";
  const newerVersion = revised ? newerVersionOf(loaded.events) : null;
  /* Whether the form's own body carries an agreed follow-up timeframe. */
  const hasTimeframeField = fieldsForVariant(
    loaded.version.document,
    loaded.instance.variantKey,
  ).some((field) => field.semantics === "follow_up_timeframe");
  const prefilling = prefill.kind === "running";
  /*
   * HR APPROVAL: while a form waits for HR, HR, its creator and its senders may still edit it (`canEdit`; owner, 24 Nov
   * 2026), and HR reads the updated version. Anybody else's card is read-only.
   * `toHr`: this Finalize sends the form to HR, so the button and the confirmation say so.
   */
  const hrApproval = loaded.hrApproval ?? null;
  // A Corrective Action with HR is also read by its District Managers (Pau, 1 Jan 2027).
  const hrReaders = loaded.instance.templateKey === "dpoa" ? "your District Manager, and HR" : "and HR";
  const heldForHr = hrApproval?.state === "pending" && !hrApproval.canEdit && hrApproval.released !== true;
  const hrReviewing = hrApproval?.state === "pending" && hrApproval.canEdit;
  const toHr = loaded.finalizeToHr === true;
  // HR's Finalize on someone else's form with HR approves it (11 Dec 2026): the button and the confirmation say so.
  const approves = !toHr && loaded.finalizeApproves === true;
  const readOnly = finalized || prefilling || heldForHr;
  const notice = prefillNoticeFor(prefill, loaded);
  const reviewNotice = reviewConversationNoticeFor(loaded, prefilling);
  const policyNotice = policyVerificationNoticeFor(loaded, prefilling);
  /*
   * WHERE THE QUOTED POLICY CAME FROM (owner decision, 22 Oct 2026), read off
   * the stored provenance so a refresh or a reopened draft says it too: a
   * manual no owner has confirmed. See `standing-notices.ts`.
   */
  const manualNotice = prefilling ? null : manualStandingNotice(loaded.values);
  /*
   * THE SAME RULE THE SERVER APPLIES, with no `ask_sunny` gating — a corrective
   * form started by hand in the old Create a Form screen (since removed; its
   * instances are still opened here) has unsourced policy fields too, and
   * the server will refuse to finalize it. The NOTICE above stays gated to
   * assistant-drafted forms so a blank manual form is not nagged the moment it
   * opens; the DIALOG is not, because meeting a refusal with no way past it is
   * worse than being asked.
   */
  const unresolvedPolicy = unverifiedPolicyFields(
    loaded.version.document,
    loaded.instance.variantKey,
    loaded.values,
  );
  const policyWording = policyAcknowledgementWording(
    unresolvedPolicy,
    loaded.events,
    Boolean(loaded.instance.revisesInstanceId),
  );
  const policySources = storedPolicySources(loaded.values);
  const variant =
    loaded.version.variants.find((entry) => entry.key === loaded.instance.variantKey) ?? null;

  /** Closes the pop-up and brings the first outlined field into view. */
  function showMissing() {
    setMissingOpen(false);
    if (missingScroll.current !== null) window.clearTimeout(missingScroll.current);
    missingScroll.current = window.setTimeout(() => {
      missingScroll.current = null;
      const first = document.querySelector<HTMLElement>("[data-missing-field]");
      first?.scrollIntoView?.({ behavior: "smooth", block: "center" });
      first?.querySelector<HTMLElement>("input:not([disabled]), textarea:not([disabled]), button:not([disabled])")?.focus({ preventScroll: true });
    }, 50);
  }

  /*
   * ONE WRITE PER KEYSTROKE, READ FROM THE LATEST EDITS.
   *
   * Copying the `edits` closed over by this render, twice in the same click
   * (tick None, then clear the prior-CA rows), let the second copy win, and
   * that copy still had the box unticked. Production, 4 Dec 2026: click, the
   * label, and Space all left "None in the last 3 months" aria-checked false,
   * so the PDF printed an empty CA row. A recipe runs against the state the
   * previous recipe just wrote. "Saved" must never survive a keystroke — it
   * would be describing the previous state of the form.
   */
  function update(recipe: (current: ResponsiveFormValues) => ResponsiveFormValues) {
    setEdits((current) => {
      const next = recipe(current);
      if (load.kind !== "ready") return next;
      return refreshMsbObserved(load.loaded.version.document, load.loaded.instance.variantKey, current, next, undefined, {
        monthYearAsked: load.loaded.msbMonthYearAsked === true,
      });
    });
    setSave({ kind: "dirty" });
  }

  /** Re-reads the canonical instance. Every action ends here. */
  async function reload() {
    const loaded = await call<LoadedInstance>(`/api/forms/instances/${instanceId}`);
    setLoad({ kind: "ready", loaded });
    setEdits(splitValues(loaded.values));
    setFollowUp(loaded.instance.followUpDate ?? "");
    setSave({ kind: "clean" });
    return loaded;
  }

  /**
   * The follow-up date, through its own canonical route.
   *
   * `PUT /api/forms/instances/[id]/follow-up` validates the calendar date,
   * refuses an archived or already-completed follow-up, and records
   * `follow_up_started` or `follow_up_date_changed` so the history says which
   * happened. None of that is re-implemented here.
   */
  async function saveFollowUp() {
    if (action.kind === "busy") return;
    setAction({ kind: "busy", what: "follow-up" });
    try {
      await call(`/api/forms/instances/${instanceId}/follow-up`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ date: followUp }),
      });
      await reload();
      setAction({ kind: "idle" });
    } catch (error) {
      setAction({ kind: "error", message: (error as Error).message });
    }
  }

  /**
   * FINALIZE — and never with unsaved edits in the box.
   *
   * Finalizing freezes the values the SERVER holds. A manager who typed into
   * Details and then finalized without saving would freeze the version without
   * their change and have no way to correct it but a revision. So the control
   * is disabled while the editor is dirty, and this is the second guard.
   *
   * The button calls `requestFinalize`, which asks first. Where `finalize`
   * would stop anyway — unsaved changes, or the policy acknowledgement that is
   * itself a confirmation — it goes straight there instead.
   */
  /*
   * "CHECK THE YEAR" (QA2, 21 Nov 2026; a real exit form finalized with a notice date of 2020-11-20 beside a 2026 form):
   * the exit date lines more than a year from the form's date, said above Finalize and in its confirmation. A warning,
   * never a block. See `lib/forms/date-year-check.ts`.
   */
  const yearWarnings = finalized
    ? []
    : yearCheckWarnings(fieldsForVariant(loaded.version.document, loaded.instance.variantKey), edits.values, edits.values.form_date);
  const yearWarningText = yearWarnings.map((warning) => `${warning.label} is ${warning.value}`).join("; ");

  function requestFinalize() {
    if (action.kind === "busy") return;
    if (save.kind === "dirty" || save.kind === "saving" || unresolvedPolicy.length > 0) {
      void finalize();
      return;
    }
    setConfirmingFinalize(true);
  }

  async function finalize(acknowledgeUnverifiedPolicy = false) {
    if (action.kind === "busy") return;
    if (save.kind === "dirty" || save.kind === "saving") {
      setAction({
        kind: "error",
        message: "Save your changes first — finalizing freezes what the server holds.",
      });
      return;
    }

    /*
     * ========================================================================
     * AN UNVERIFIED POLICY IS ASKED ABOUT, NOT WAVED THROUGH AND NOT BLOCKED
     * ========================================================================
     *
     * Finalizing freezes an HR record. Doing that to a corrective action whose
     * policy nobody sourced — silently, on one click — is how a form nobody
     * checked becomes a form nobody can un-issue.
     *
     * THE SERVER IS THE GUARANTEE, not this. `finalizeInstance` refuses an
     * unacknowledged finalize outright and answers 409, so a client that
     * skipped this dialog would still be refused. What the dialog adds is a
     * way THROUGH that refusal for the manager who has read the manual
     * themselves — without it they would meet a dead end.
     *
     * Both read the same rule from `policy-verification.ts`, which is what
     * stops the dialog opening on forms the server would wave through, or
     * failing to open on ones it would refuse.
     */
    if (!acknowledgeUnverifiedPolicy && unresolvedPolicy.length > 0) {
      setConfirmingPolicy(true);
      return;
    }

    setConfirmingPolicy(false);
    setConfirmingFinalize(false);
    setAction({ kind: "busy", what: "finalize" });
    try {
      await call(`/api/forms/instances/${instanceId}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        // The canonical follow-up date, or none. Never a generated one.
        body: JSON.stringify({
          action: "finalize",
          followUpDate: followUp || null,
          ...(acknowledgeUnverifiedPolicy ? { acknowledgeUnverifiedPolicy: true } : {}),
          // HR APPROVAL: the "Note to HR", only when this Finalize sends the form to HR.
          ...(toHr && hrNote.trim() ? { note: hrNote.trim() } : {}),
        }),
      });
      setHrNote("");
      setRefusedBlank([]);
      await reload();
      setAction({ kind: "idle" });
    } catch (error) {
      /*
       * THE SERVER'S REFUSAL OPENS THE DIALOG TOO. If this card's copy of the
       * form is behind the server's, the check above can pass and the server
       * still refuse — and showing that refusal as an error is the dead end the
       * dialog exists to prevent. Re-read the form so the dialog names the
       * fields the server named, then ask.
       */
      /*
       * BLANK FIELDS ARE A POP-UP, NOT AN ERROR LINE: it says which fields and why, and the form outlines them.
       */
      if (error instanceof FormsFetchError && error.code === REQUIRED_FIELDS_BLANK && error.missing.length > 0) {
        await reload().catch(() => null);
        setRefusedBlank(error.missing);
        setAction({ kind: "idle" });
        setMissingOpen(true);
        return;
      }
      if (
        error instanceof FormsFetchError &&
        error.code === POLICY_ACKNOWLEDGEMENT_REQUIRED &&
        !acknowledgeUnverifiedPolicy
      ) {
        await reload().catch(() => null);
        setAction({ kind: "idle" });
        setConfirmingPolicy(true);
        return;
      }
      setAction({ kind: "error", message: (error as Error).message });
    }
  }

  /**
   * The PDF comes from the server, from the pinned template version and the
   * stored values — never from what this component happens to be holding.
   * `downloadFormPdf` fetches it with the Forms headers, because a plain link
   * carries none and would download a JSON error instead of a record.
   */
  async function downloadPdf() {
    if (action.kind === "busy") return;
    setAction({ kind: "busy", what: "pdf" });
    try {
      await downloadFormPdf(instanceId, role, user.name);
      setAction({ kind: "idle" });
    } catch (error) {
      setAction({ kind: "error", message: (error as Error).message });
    }
  }

  /** Print: the same server PDF, opened in a new tab to print (Pau, via QA, 23 Nov 2026). */
  async function printPdf() {
    if (action.kind === "busy") return;
    setAction({ kind: "busy", what: "print" });
    try {
      await printFormPdf(instanceId, role, user.name);
      setAction({ kind: "idle" });
    } catch (error) {
      setAction({ kind: "error", message: (error as Error).message });
    }
  }

  /** Points this card at another record, and asks the parent to persist it. */
  function showRecord(id: string, templateName: string) {
    const next: ChatFormInstanceRef = {
      instanceId: id,
      proposalId: current.proposalId,
      templateName,
    };
    setReplaced({ from: reference.instanceId, to: next });
    onReplaced?.(next);
  }

  /**
   * ==========================================================================
   * EDIT AS NEW DRAFT — A REVISION, NEVER AN EDIT OF THE FINALIZED FORM
   * ==========================================================================
   *
   * `POST {action: "revise"}` copies these answers (signatures excepted) into
   * a new draft that points back at this form, and marks this one revised.
   * What was finalized stays exactly as it was. The card then shows the
   * draft, editable, with the same Save and Finalize as any other.
   */
  async function openRevision() {
    if (action.kind === "busy") return;
    setAction({ kind: "busy", what: "revise" });
    try {
      const result = await call<{ instance: { id: string; templateName?: string } }>(
        `/api/forms/instances/${instanceId}`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "revise" }),
        },
      );
      setAction({ kind: "idle" });
      showRecord(result.instance.id, result.instance.templateName || loaded.instance.templateName);
    } catch (error) {
      // REVISED_FORM_POINTS_TO_NEWER_ENABLED: replaced elsewhere since this card loaded; it re-reads and shows the link.
      reloadIfAlreadyRevised(error, instanceId);
      setAction({ kind: "error", message: (error as Error).message });
    }
  }

  async function submit() {
    if (save.kind === "saving") return;
    setSave({ kind: "saving" });
    try {
      const result = await call<LoadedInstance>(
        `/api/forms/instances/${instanceId}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          /*
           * AND WHAT THE CARD LOADED (audit, 28 Nov 2026): the server writes only what the manager changed from it, so
           * a field HR or a chat edit changed after this card opened is not put back to the old value.
           */
          body: JSON.stringify({ values: edits.values, checked: edits.checked, base: splitValues(loaded.values) }),
        },
      );
      /*
       * The response carries the RELOADED instance, so what is displayed after
       * a save is what the server stored — including any value it rejected
       * because the template does not let a person write it.
       */
      /*
       * AND THE LOADED FORM WITH IT, not just the text boxes. Who wrote each
       * value — and so whether its policy is verified — is read off `loaded`,
       * and keeping the pre-save copy is how Finalize came to skip the dialog
       * on a form the server then refused.
       */
      setLoad({ kind: "ready", loaded: result });
      /*
       * OFFER_PAY_BOXES_ENABLED (HR, 9 Dec 2026): a pay box the server refused (not an amount, or the wrong box) keeps
       * what the manager typed on screen, and the reason is said; it is not saved and never printed.
       */
      const payRefused = ((result as { rejected?: { key: string; reason: string }[] }).rejected ?? []).filter((entry) => OFFER_PAY_BOX_KEYS.has(entry.key));
      const stored = splitValues(result.values);
      setEdits(payRefused.length === 0 ? stored : { ...stored, values: { ...stored.values, ...Object.fromEntries(payRefused.map((entry) => [entry.key, edits.values[entry.key] ?? ""])) } });
      setSave(payRefused.length === 0 ? { kind: "saved" } : { kind: "error", message: payRefused.map((entry) => entry.reason).join(" ") });
      setAction({ kind: "idle" });
    } catch (error) {
      /*
       * THE MANAGER'S TYPING SURVIVES A FAILED SAVE. `edits` is untouched here
       * on purpose: they may have spent five minutes on the details field, and
       * discarding it to show a clean error would be the worst possible
       * response to a network blip.
       */
      setSave({ kind: "error", message: (error as Error).message });
    }
  }

  return (
    <div className="mt-4 min-w-0 rounded-[var(--radius-md)] border border-border bg-surface-muted p-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-[13px] font-semibold text-foreground">
          {loaded.instance.templateName}
        </p>
        {/*
          THE BADGE REPORTS STATUS, NOT EDITABILITY, AND THE TWO ARE NOT THE
          SAME THING. `readOnly` is now true while Sunny is prefilling as well
          as when a form is frozen — driving the label from it would put
          "Finalized" on an unsigned draft, which is a false statement about an
          HR record and exactly the kind of thing nobody re-reads.
        */}
        <Badge tone={finalized ? "outline" : "accent"} size="sm">
          {revised ? "Revised" : finalized ? "Finalized" : "Draft"}
        </Badge>
        {hrApproval && !finalized ? (
          <span className="text-xs text-subtle-foreground">{hrApproval.label}</span>
        ) : null}
        {!finalized && loaded.instance.revisesInstanceId ? (
          <span className="text-xs text-subtle-foreground">New draft of a finalized form</span>
        ) : null}
      </div>

      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
        <dt className="text-subtle-foreground">Employee</dt>
        <dd className="min-w-0 text-foreground">{loaded.instance.employeeName}</dd>
        <dt className="text-subtle-foreground">Salon</dt>
        <dd className="min-w-0 text-foreground">
          {/*
            THE ID, OR NOTHING. `location_name` is only set when a caller
            supplied one, and chat deliberately supplies none: the only source
            of a salon display name in this app is `PRODUCTION_SALONS`, which is
            seeded demo data. See docs/chat-phase-3.md.
          */}
          {loaded.instance.locationName ?? (
            <span className="font-mono text-[11px]">
              {loaded.instance.locationId ?? "—"}
            </span>
          )}
        </dd>
      </dl>

      {notice ? (
        <Notice tone={notice.tone} className="mt-3">
          {notice.text}
        </Notice>
      ) : null}

      {/*
        WHAT TO DO WITH A PERFORMANCE PLAN, ON THE PLAN ITSELF.

        A plan is not finished when Sunny stops writing: it is finished after
        the conversation with the employee, which is also when it is signed.
        Saying so here rather than in the chat prose means it survives a
        refresh and is still there when the form is reopened next week.
      */}
      {reviewNotice ? (
        <Notice tone="neutral" className="mt-3">
          {reviewNotice}
        </Notice>
      ) : null}

      {/*
        THE POLICY FIELDS ARE BLANK, AND THE FORM SAYS SO.

        Read off the stored record rather than off the drafting response, so it
        survives a refresh and shows on a form reopened next week. See
        `policyVerificationNoticeFor`.
      */}
      {policyNotice ? (
        <Notice tone="attention" className="mt-3">
          {policyNotice}
        </Notice>
      ) : null}

      {manualNotice ? (
        <Notice tone="attention" className="mt-3">
          {manualNotice}
        </Notice>
      ) : null}


      {/*
        WHERE THE POLICY CAME FROM, WITH ITS PAGE.

        Read off the value's own stored provenance — which `provenanceFor`
        writes only from a retrieval above the match floor — so it survives a
        refresh and cannot name a document nobody read. It is the answer to
        "which manual is this, and where in it", months after the fact.
      */}
      {policySources.length > 0 ? (
        <div className="mt-3 rounded-[var(--radius-sm)] border border-border bg-surface p-3">
          <p className="eyebrow">Policy source</p>
          <ul className="mt-1 space-y-0.5">
            {policySources.map((source) => (
              <li key={`${source.documentId}-${source.locator}`} className="text-xs text-foreground">
                {source.documentTitle}
                {source.locator ? ` — ${source.locator}` : ""}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="mt-4 min-w-0 border-t border-border pt-4">
        <ResponsiveForm
          document={loaded.version.document}
          variant={variant}
          values={edits}
          missing={readOnly ? undefined : stillBlank}
          readOnly={readOnly}
          onValue={(key, value) =>
            update((current) => ({ ...current, values: { ...current.values, [key]: value } }))
          }
          onToggle={(key, option) => {
            /*
             * A YES / NO HOLDS ONE ANSWER: ticking one unticks the other, and
             * ticking the ticked one clears it back to unanswered. The save
             * route refuses both at once as well — see `enforcePersonEdit`.
             */
            const single = checkboxGroupsForVariant(
              loaded.version.document,
              loaded.instance.variantKey,
            ).some((group) => group.key === key && group.single);
            update((current) => {
              const ticks = current.checked[key] ?? [];
              const next = ticks.includes(option)
                ? ticks.filter((entry) => entry !== option)
                : single
                  ? [option]
                  : [...ticks, option];
              /*
               * Unticking "Submitted & Fulfilled Notice" clears the two notice
               * dates: they are only entered with it ticked (Pau, 25 Nov 2026;
               * `exit-submission-rules.ts`, which the save route applies too).
               *
               * Ticking "None in the last 3 months" clears the prior-CA rows in
               * this same write. A second write from the checkbox used the
               * pre-tick snapshot and turned the box straight back off.
               */
              const cleared =
                key === NOTICE_DATE_GATE.group
                  ? Object.fromEntries(noticeDatesToClear(next, current.values).map((date) => [date, ""]))
                  : {};
              const turningNoneOn =
                key === PRIOR_MSB_CA_NONE_KEY &&
                option === PRIOR_MSB_CA_NONE_OPTION &&
                !ticks.includes(option);
              return {
                ...current,
                values: {
                  ...current.values,
                  ...cleared,
                  ...(turningNoneOn ? { [PRIOR_MSB_CA_ROWS_KEY]: "" } : {}),
                },
                checked: { ...current.checked, [key]: next },
              };
            });
          }}
        />
      </div>

      {prefilling ? (
        <p className="mt-4 flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" aria-hidden />
          Editing opens as soon as Sunny is finished.
        </p>
      ) : (
        <div className="mt-4 min-w-0 space-y-3 border-t border-border pt-4">
          {/*
            ==================================================================
            THE FOLLOW-UP DATE IS A DATE CONTROL, NOT A SENTENCE
            ==================================================================
            The published Coaching Form has no follow-up field, so this is
            instance metadata with its own route. It is here rather than in the
            form body because putting it in both would let the two disagree the
            moment a manager moved it — which is what "[Follow-Up Date]" in
            Details was already doing.
          */}
          <div
            className={
              followUpRefused
                ? "flex min-w-0 flex-wrap items-end gap-2 rounded-[var(--radius-sm)] outline outline-2 outline-offset-4 outline-status-failed"
                : "flex min-w-0 flex-wrap items-end gap-2"
            }
            {...(followUpRefused ? { "data-missing-field": FOLLOW_UP_DATE_KEY } : {})}
          >
            <div className="min-w-0 space-y-1">
              <Label htmlFor={`follow-up-${instanceId}`}>
                {followUpRequired ? "Follow-up date (required)" : "Follow-up date"}
              </Label>
              <Input
                {...NO_AUTOFILL}
                id={`follow-up-${instanceId}`}
                type="date"
                className="min-w-0"
                value={followUp}
                disabled={finalized || action.kind === "busy"}
                onChange={(event) => setFollowUp(event.target.value)}
                aria-describedby={`follow-up-hint-${instanceId}`}
                {...(followUpRequired ? { required: true } : {})}
                {...(followUpRefused ? { "aria-invalid": true } : {})}
              />
            </div>
            {!finalized && followUp !== (loaded.instance.followUpDate ?? "") ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void saveFollowUp()}
                disabled={action.kind === "busy"}
              >
                {action.kind === "busy" && action.what === "follow-up" ? (
                  <Loader2 className="animate-spin" />
                ) : null}
                Set date
              </Button>
            ) : null}
            {finalized && !loaded.instance.followUpDate ? (
              <span className="text-xs text-subtle-foreground">No follow-up recorded.</span>
            ) : null}
          </div>
          {/*
            WHO DOES THE FOLLOW-UP (the owner, 27 Nov 2026): once the form has a follow-up date, its creator can hand it to
            someone with access to this salon (e.g. the DM), on a draft or a filed form, until it is marked done.
          */}
          {loaded.instance.followUpDate && !loaded.instance.followedUpAt ? (
            <FollowUpOwnerPicker
              formId={instanceId}
              ownerName={null}
              ownerId={loaded.instance.followUpOwner ?? null}
              send={call}
              disabled={action.kind === "busy"}
              onChanged={() => void reload()}
            />
          ) : null}
          {/*
            ONE THING PER CONTROL. The date here is the calendar day the
            follow-up is scheduled, and drives Form Monitoring. Where the form
            itself carries an agreed timeframe ("within 2 weeks" — the
            Follow-Up Coaching Form's Next Follow-Up), that is the expectation
            and this is the booking, and the hint says so instead of the two
            reading as the same field twice.
          */}
          <p
            id={`follow-up-hint-${instanceId}`}
            className={followUpRefused ? "text-xs font-medium text-status-failed" : "text-xs text-subtle-foreground"}
          >
            {followUpRequired
              ? followUpRequired.hint
              : hasTimeframeField
                ? "The day the follow-up is scheduled, once you've picked one. The agreed timeframe stays in Next Follow-Up above."
                : "The day the follow-up is scheduled, once you've picked one."}
          </p>

          {revised ? (
            <p className="text-xs text-subtle-foreground">
              This form was revised: a newer version replaces it. Its values stay exactly as they
              were finalized.
            </p>
          ) : finalized ? (
            <p className="text-xs text-subtle-foreground">
              This form is finalized, so its values are frozen. To change it, edit it as a new
              draft: every answer and the follow-up are carried over, and this one stays on file
              unchanged until the new draft is finalized and replaces it.
            </p>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <Button
                size="sm"
                onClick={() => void submit()}
                disabled={save.kind === "saving" || save.kind === "clean"}
              >
                {save.kind === "saving" ? <Loader2 className="animate-spin" /> : null}
                {save.kind === "saving" ? "Saving…" : "Save changes"}
              </Button>

              {/* "Saved" appears only after the server said so. */}
              {save.kind === "saved" ? (
                <span className="flex items-center gap-1 text-xs text-status-ready">
                  <Check className="size-3.5" aria-hidden />
                  Saved
                </span>
              ) : null}
              {save.kind === "dirty" ? (
                <span className="text-xs text-muted-foreground">Unsaved changes</span>
              ) : null}
              {save.kind === "error" ? (
                <span className="flex items-center gap-1 text-xs text-status-attention">
                  <AlertTriangle className="size-3.5 shrink-0" aria-hidden />
                  {save.message} Your changes are still here — try again.
                </span>
              ) : null}
            </div>
          )}

          {/*
            ==================================================================
            FINALIZING FREEZES THE VERSION THE SERVER HOLDS
            ==================================================================
            Disabled while the editor is dirty, and refused again in `finalize`.
            A manager who typed into Details and finalized without saving would
            freeze the version WITHOUT their change, and the only way back is a
            revision.
          */}
          {finalized ? (
            <div className="flex flex-wrap items-center gap-2">
              {!revised ? (
                <Button
                  variant="accent"
                  size="sm"
                  onClick={() => void openRevision()}
                  disabled={action.kind === "busy"}
                >
                  {action.kind === "busy" && action.what === "revise" ? (
                    <Loader2 className="animate-spin" />
                  ) : (
                    <PencilLine />
                  )}
                  Edit as new draft
                </Button>
              ) : newerVersion ? (
                <Button
                  variant="accent"
                  size="sm"
                  onClick={() => showRecord(newerVersion, loaded.instance.templateName)}
                  disabled={action.kind === "busy"}
                >
                  <PencilLine />
                  Open newer version
                </Button>
              ) : null}
              {!revised ? <FinalizedChangePanel instanceId={instanceId} templateName={loaded.instance.templateName} employeeName={loaded.instance.employeeName} current={edits} call={call} onOpened={showRecord} amountBox={loaded.cardChangeAmount === true && fieldsForVariant(loaded.version.document, loaded.instance.variantKey).some((field) => field.key === "payroll_deduct_amount")} /> : null}
              <Button size="sm" onClick={() => void downloadPdf()} disabled={action.kind === "busy"}>
                {action.kind === "busy" && action.what === "pdf" ? (
                  <Loader2 className="animate-spin" />
                ) : (
                  <Download />
                )}
                Download PDF
              </Button>
              <Button variant="secondary" size="sm" onClick={() => void printPdf()} disabled={action.kind === "busy"} data-testid="form-print">
                {action.kind === "busy" && action.what === "print" ? <Loader2 className="animate-spin" /> : <Printer />}
                Print
              </Button>
              {/* ASD_NO_FORM_MONITORING: no link into a page the reader cannot open. */}
              {!asdNoFormMonitoringEnabled() || can("view_form_monitoring") ? (
              <Button variant="secondary" size="sm" asChild>
                <Link href="/forms/monitoring">
                  <ExternalLink />
                  View in Form Monitoring
                </Link>
              </Button>
              ) : null}
              {onStartAnother ? (
                <Button variant="ghost" size="sm" onClick={onStartAnother}>
                  <Plus />
                  Start another
                </Button>
              ) : null}
            </div>
          ) : heldForHr || hrReviewing ? (
            /* HR APPROVAL: no Finalize while the form waits — HR decides in the approval panel below; edits still save. */
            null
          ) : (
            <>
            {yearWarnings.length > 0 ? (
              <p data-testid="year-check" className="flex items-start gap-1 text-xs text-status-attention">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                Check the year: {yearWarningText}.
              </p>
            ) : null}
            {toHr ? (
              /* HR APPROVAL: an optional note that reaches HR with the form, in their bell and the approval history. */
              <div className="space-y-1.5">
                <Label htmlFor={`hr-send-note-${instanceId}`} className="text-xs">
                  Note to HR (optional)
                </Label>
                <Textarea
                  id={`hr-send-note-${instanceId}`}
                  value={hrNote}
                  onChange={(event) => setHrNote(event.target.value)}
                  rows={2}
                  maxLength={4000}
                  placeholder="Anything HR should know about this form"
                  disabled={action.kind === "busy"}
                />
              </div>
            ) : null}
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="accent"
                size="sm"
                onClick={requestFinalize}
                disabled={action.kind === "busy" || save.kind === "dirty" || save.kind === "saving"}
              >
                {action.kind === "busy" && action.what === "finalize" ? (
                  <Loader2 className="animate-spin" />
                ) : null}
                {toHr ? "Finalize and send for approval" : approves ? "Approve and finalize" : "Finalize"}
              </Button>
              <span className="text-xs text-subtle-foreground">
                {approves
                  ? "Approves this form as HR and freezes these values. The person who sent it is told it was approved."
                  : toHr
                  ? loaded.instance.revisesInstanceId
                    ? `Sends this form to HR. It is finalized, and replaces the finalized original, when HR approves it; until then only you, the person who started it, ${hrReaders} can see it.`
                    : `Sends this form to HR. It is finalized when HR approves it; until then only you, the person who started it, ${hrReaders} can see it.`
                  : loaded.instance.revisesInstanceId
                  ? "Freezes these values and replaces the finalized original. Signatures are signed on paper afterwards."
                  : "Freezes these values. Signatures are signed on paper afterwards."}
              </span>
            </div>
            </>
          )}

          {hrApproval ? (
            <HrApprovalPanel
              instanceId={instanceId}
              view={hrApproval}
              call={(url, init) => call(url, init)}
              onChanged={async () => {
                await reload();
              }}
            />
          ) : null}

          {loaded.editHistory ? <FormEditHistory entries={loaded.editHistory} /> : null}

          {!readOnly && stillBlank.size > 0 ? (
            <p data-testid="missing-fields-reminder" className="flex items-start gap-1 text-xs font-medium text-status-failed">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              {stillBlank.size === 1 ? "1 field is" : `${stillBlank.size} fields are`} still blank, outlined in red above.
            </p>
          ) : null}

          {action.kind === "error" ? (
            <p className="flex items-start gap-1 text-xs text-status-attention">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              {action.message}
            </p>
          ) : null}
        </div>
      )}

      {/*
        THE ACKNOWLEDGEMENT, IN THE PATTERN THE REST OF FORMS ALREADY USES.

        It names the fields, because "are you sure?" on its own is a dialog
        people learn to dismiss without reading — the same reason the delete
        confirmation in Form Monitoring states the employee, the form and the
        status.
      */}
      <Dialog
        open={confirmingPolicy}
        onOpenChange={(open) => {
          if (!open) setConfirmingPolicy(false);
        }}
      >
        {confirmingPolicy ? (
          <DialogContent
            title={policyWording.title}
            description={policyWording.message}
          >
            <dl className="space-y-3 text-[13px]">
              <div>
                <dt className="eyebrow">Not verified</dt>
                <dd className="mt-0.5 text-foreground">
                  {unresolvedPolicy
                    .map((field) => `${field.label}${field.filled ? " (entered by hand)" : " (blank)"}`)
                    .join(", ")}
                </dd>
              </div>
              <div>
                <dt className="eyebrow">Form</dt>
                <dd className="mt-0.5 text-foreground">
                  {loaded.instance.templateName} · {loaded.instance.employeeName}
                </dd>
              </div>
            </dl>

            <DialogActions>
              <Button variant="ghost" onClick={() => setConfirmingPolicy(false)}>
                Go back and review
              </Button>
              <Button
                variant="primary"
                onClick={() => void finalize(true)}
                disabled={action.kind === "busy"}
              >
                {action.kind === "busy" && action.what === "finalize" ? (
                  <Loader2 className="animate-spin" />
                ) : null}
                Finalize anyway
              </Button>
            </DialogActions>
          </DialogContent>
        ) : null}
      </Dialog>

      {/*
        BLANK FIELDS (Pau, 25 Nov 2026: "pls add a note as to why dont just auto reject it, add a pop up that there are
        missing fields and highlight it"). Says why the form cannot go yet, lists what is blank, and "Show me" closes it
        onto the first outlined field.
      */}
      <Dialog
        open={missingOpen}
        onOpenChange={(open) => {
          if (!open) setMissingOpen(false);
        }}
      >
        {missingOpen ? (
          <DialogContent
            title="Some fields are still blank"
            description={`${loaded.instance.templateName} · ${loaded.instance.employeeName}`}
          >
            <div data-testid="missing-fields-dialog" className="space-y-3 text-[13px] leading-relaxed">
              <p className="text-muted-foreground">
                {toHr
                  ? "This form can't be sent for approval yet. "
                  : "This form can't be finalized yet. "}
                Every field has to be filled in first, so HR receives a complete record and nothing on it has to be
                chased up later. Signatures aren&apos;t needed here: they are signed by hand, in person.
              </p>
              <div>
                <p className="eyebrow">Still blank ({refusedBlank.length})</p>
                <ul className="mt-1 list-disc space-y-0.5 pl-5 text-foreground">
                  {refusedBlank.map((part) => (
                    <li key={part.key}>
                      {part.label}
                      {/* FOLLOW_UP_DATE_REQUIRED_ENABLED: what to enter, in HR's guidance. */}
                      {part.key === FOLLOW_UP_DATE_KEY && loaded.followUpRequired ? ` — ${loaded.followUpRequired.hint}` : null}
                    </li>
                  ))}
                </ul>
              </div>
              <p className="text-muted-foreground">
                They are outlined in red on the form. Fill them in, save, then {toHr ? "send it again" : "finalize again"}.
              </p>
            </div>
            <DialogActions>
              <Button variant="primary" onClick={showMissing}>
                Show me the blank fields
              </Button>
            </DialogActions>
          </DialogContent>
        ) : null}
      </Dialog>

      {/*
        THE ORDINARY CONFIRMATION, worded the way the finalized card is: a
        finalized form is changed by editing it as a new draft, never reopened.
      */}
      <Dialog
        open={confirmingFinalize}
        onOpenChange={(open) => {
          if (!open) setConfirmingFinalize(false);
        }}
      >
        {confirmingFinalize ? (
          <DialogContent
            title={toHr ? "Send this form for HR approval?" : approves ? "Approve this form?" : "Finalize this form?"}
            description={`${loaded.instance.templateName} · ${loaded.instance.employeeName}`}
          >
            <p className="text-[13px] leading-relaxed text-muted-foreground">
              {approves
                ? "You approve it as HR and its values are frozen. The person who sent it gets a notification that HR approved it."
                : toHr
                ? "This form will be reviewed and approved by HR before it is final. HR approves it, sends it back for changes, or rejects it, and you get a notification either way. You can still edit it while HR has it; HR sees the updated version."
                : loaded.instance.revisesInstanceId
                ? "Its values are frozen and it replaces the finalized original. To change it afterwards, edit it as a new draft. Signatures are signed on paper."
                : "Its values are frozen. To change it afterwards, edit it as a new draft. Signatures are signed on paper."}
            </p>
            {yearWarnings.length > 0 ? (
              <p data-testid="year-check-confirm" className="flex items-start gap-1 text-[13px] text-status-attention">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                Check the year: {yearWarningText}.
              </p>
            ) : null}
            <DialogActions>
              <Button variant="ghost" onClick={() => setConfirmingFinalize(false)}>
                Keep editing
              </Button>
              <Button
                variant="primary"
                onClick={() => void finalize()}
                disabled={action.kind === "busy"}
              >
                {action.kind === "busy" && action.what === "finalize" ? (
                  <Loader2 className="animate-spin" />
                ) : null}
                {toHr ? "Yes, send to HR" : approves ? "Yes, approve" : "Yes, finalize"}
              </Button>
            </DialogActions>
          </DialogContent>
        ) : null}
      </Dialog>
    </div>
  );
}


/**
 * ============================================================================
 * WHAT TO SAY ABOUT PREFILL, INCLUDING WHEN IT CANNOT BE KNOWN
 * ============================================================================
 *
 * The first three cases are states this tab watched happen. The fourth is the
 * one that needed thinking about.
 *
 * AFTER A REFRESH, THIS TAB KNOWS NOTHING. The conversation reopens from
 * IndexedDB with an instance id and no memory of the request that was in
 * flight. So the form's OWN AUDIT TRAIL is read instead: `applyAssistantDraft`
 * records a `drafted` event, so its absence on an `ask_sunny` form means the
 * assistant never got as far as writing.
 *
 * THE HONEST LIMIT, STATED RATHER THAN PAPERED OVER: the absence of that event
 * cannot distinguish STILL RUNNING from PERMANENTLY FAILED. Both look
 * identical from here, and telling them apart would need somewhere to record
 * that a request started — a schema change this phase does not have.
 *
 * So the wording claims neither. It says prefill has not completed, which is
 * the only thing that is certainly true, and the form stays editable because a
 * manager who reopened a real draft must be able to work on it. What it must
 * never do is let a stale read be mistaken for a finished one.
 */
/**
 * ============================================================================
 * A DRAFT WITH NO POLICY ON IT MUST NOT READ AS A FINISHED ONE
 * ============================================================================
 *
 * QA's complaint was about the reference platform, and it was exactly right:
 * a corrective action form was presented as READY while its Direct policy
 * field said "[Verify exact policy language from official manual]". Two claims
 * on one screen, one of them false.
 *
 * Ask Sunny does not produce that string — `drafted-text.ts` strips a bracketed
 * placeholder before anything is stored, and `policy-grounding.ts` withholds a
 * policy value that no approved source backs. But the honest half of the
 * reference's behaviour was missing here too: the manager was told nothing at
 * all. The drafting route's grounding notice is returned to the browser and
 * discarded, so the form simply came back with two empty fields and no reason.
 *
 * ============================================================================
 * READ OFF THE RECORD, NOT OFF THE RESPONSE
 * ============================================================================
 *
 * The drafting response is gone the moment the tab reloads, and this is
 * precisely the state that has to survive: a form reopened next week with its
 * policy fields still blank is still a form that cannot be issued. So the test
 * is on the STORED INSTANCE — this version marks fields as policy-grounded,
 * the assistant drafted this form, and those fields are empty — which is the
 * same conclusion the notice was drawing, taken from something durable.
 *
 * WHAT IT DELIBERATELY DOES NOT DO. It does not block finalizing. A manager who
 * has checked the manual themselves and typed the policy in is exactly who this
 * form is for, and the moment they do the fields are no longer empty and the
 * notice goes. Refusing them the button on the strength of a heuristic would be
 * the guard overreaching; telling them what is missing is the guard's job.
 *
 * ONLY WHILE THE FIELDS ARE ACTUALLY EMPTY, and only on an assistant-drafted
 * form. A form filled in by hand on the old Create a Form screen has not been
 * promised a policy lookup and does not need to be told one did not happen.
 */
interface StoredPolicySource {
  documentId: string;
  documentTitle: string;
  locator: string;
}

/**
 * The approved documents behind this form's policy fields, de-duplicated.
 *
 * FROM THE VALUE'S OWN PROVENANCE, which `provenanceFor` writes only when
 * `groundPolicy` returned passages above the match floor. So this can never
 * name a manual nobody read, and it survives a refresh — "which policy is this
 * and what page" has an answer months later, which is the whole reason the
 * provenance is stored rather than reported once and dropped.
 */
export function storedPolicySources(values: LoadedValueRow[]): StoredPolicySource[] {
  const seen = new Map<string, StoredPolicySource>();

  for (const row of values) {
    if (row.provenance?.verified !== true) continue;
    const sources = row.provenance.sources;
    if (!Array.isArray(sources)) continue;

    for (const entry of sources as Record<string, unknown>[]) {
      const documentTitle = String(entry?.documentTitle ?? "").trim();
      if (documentTitle === "") continue;
      const documentId = String(entry?.documentId ?? documentTitle);
      const locator = displayLocator(String(entry?.locator ?? ""));
      seen.set(`${documentId}|${locator}`, { documentId, documentTitle, locator });
    }
  }

  return [...seen.values()];
}

export function policyVerificationNoticeFor(
  loaded: LoadedInstance,
  prefilling: boolean,
): string | null {
  // Nothing to report while Sunny is still writing — the fields are empty
  // because it has not got to them yet.
  if (prefilling) return null;
  if (loaded.instance.source !== "ask_sunny") return null;
  /* A revision carries the drafted values — and their provenance — over. */
  if (!loaded.events.some((event) => event.kind === "drafted") && !loaded.instance.revisesInstanceId) {
    return null;
  }

  const grounded = fieldsForVariant(loaded.version.document, loaded.instance.variantKey).filter(
    (field) => field.policyGrounded,
  );
  if (grounded.length === 0) return null;

  /*
   * ==========================================================================
   * UNVERIFIED IS NOT THE SAME AS BLANK, AND TESTING FOR BLANK WAS WRONG
   * ==========================================================================
   *
   * The first version of this asked whether the field was EMPTY. That made the
   * warning disappear the moment anybody typed into it — including the exact
   * case it exists for: a manager typing "Dress Code Violation" into Policy
   * Violated by hand, which is not a policy, is in no manual, and is precisely
   * the value the drafting guard had just refused to write. The form then read
   * as complete, and nothing on screen said the manual had never answered.
   *
   * So the test is VERIFICATION, which the row already carries. A policy field
   * stands verified only when its provenance says so, and that flag is written
   * in one place — `provenanceFor`, from a retrieval above the match floor. A
   * manager's edit writes `filled_by: "manager"` and no provenance at all, so
   * their text is reported as theirs rather than as the manual's.
   *
   * WHAT IT DOES NOT DO IS STOP THEM. A manager who has read the manual and
   * typed the policy in is exactly who this form is for; the notice tells them
   * the app cannot vouch for it, and Finalize stays available.
   */
  const rows = new Map(loaded.values.map((row) => [row.fieldKey, row]));
  const verified = (key: string) => rows.get(key)?.provenance?.verified === true;
  const filled = (key: string) => (rows.get(key)?.value ?? "").trim() !== "";

  const unresolved = grounded.filter((field) => !verified(field.key));
  if (unresolved.length === 0) return null;

  /*
   * A DRAFT THAT WROTE NOTHING AT ALL. "No approved policy matched what you
   * described" is wrong when nothing was described: production, 20 Oct 2026,
   * "create ca for Wren Halvorsen" drafted zero fields, and the form was then
   * filled by hand — policy wording pasted in with no section or page.
   */
  const draftedNothing = !loaded.values.some(
    (row) => row.filledBy === "ai" && ((row.value ?? "").trim() !== "" || row.checked.length > 0),
  );
  if (draftedNothing) {
    return "You didn't tell Sunny what happened, so it had nothing to draft this form from and couldn't cite the policy manual. Tell Sunny in the chat what happened and it will redraft this form with the manual's section and page cited. If you complete it by hand instead, confirm the exact policy, section and page in the official manual before you issue it.";
  }

  const blank = unresolved.filter((field) => !filled(field.key));
  const byHand = unresolved.filter((field) => filled(field.key));
  const quote = (fields: typeof grounded) =>
    fields.map((field) => `“${field.label}”`).join(" and ");

  /*
   * EVERY UNVERIFIED FIELD IS A PERSON'S CHANGE TO WORDING SUNNY WROTE. Woven
   * matched the policy; the wording is what changed (HR, 22 Oct 2026). See
   * `policyWordingEdited`.
   */
  if (
    policyWordingEdited(
      unresolved.map((field) => ({ key: field.key, filled: filled(field.key) })),
      loaded.events,
      Boolean(loaded.instance.revisesInstanceId),
    )
  ) {
    return `You edited the policy wording: ${quote(byHand)} ${byHand.length === 1 ? "was" : "were"} changed by hand, so Ask Sunny can't confirm ${byHand.length === 1 ? "it matches" : "they match"} the policy manual. Check the wording against the official manual before you issue this form.`;
  }

  const parts = [
    blank.length > 0
      ? `${quote(blank)} ${blank.length === 1 ? "is" : "are"} blank because Woven does not see a matching policy in the knowledge base`
      : null,
    byHand.length > 0
      ? `${quote(byHand)} ${byHand.length === 1 ? "was" : "were"} entered by hand and ${byHand.length === 1 ? "has" : "have"} not been checked against the manual`
      : null,
  ].filter((part): part is string => part !== null);

  return `Policy verification is still required: ${parts.join(", and ")}. Woven does not see this policy in the knowledge base, so it cannot be verified — confirm the exact policy in the official manual before you issue this form.`;
}

/**
 * ============================================================================
 * WHAT ASK SUNNY SAYS BACK ONCE A PERFORMANCE PLAN IS DRAFTED
 * ============================================================================
 *
 * A coaching record documents a conversation that already happened. A
 * PERFORMANCE PLAN is written before one: the employee fills in their own
 * section, the plan of action is agreed together, and both signatures go on
 * afterwards. A manager who signs a drafted plan at their desk has skipped the
 * thing the document is for — so the closing line says so.
 *
 * AND IT SAYS WHAT THE PLAN CAME OUT AS, in the form's own words. See
 * `lib/forms/plan-summary.ts`: every phrase is copied from a value stored
 * against this instance or from an option label the template declares. There
 * is no second drafting pass and nothing is read from the original
 * conversation, so the sentence cannot say something the page below it does
 * not.
 *
 * IT IS DERIVED FROM WHAT WAS JUST FETCHED, on every render. Edit the plan and
 * the summary follows, because it is a reading of the form rather than a copy
 * of it.
 */
export function reviewConversationNoticeFor(
  loaded: LoadedInstance,
  prefilling: boolean,
): string | null {
  /* While Sunny is still writing there is nothing final to summarise. */
  if (prefilling) return null;
  if (loaded.instance.status !== "draft") return null;

  const values: Record<string, string> = {};
  const checked: Record<string, string[]> = {};
  for (const row of loaded.values) {
    if (row.value !== null) values[row.fieldKey] = row.value;
    if (row.checked.length > 0) checked[row.fieldKey] = row.checked;
  }

  return planSummary({
    templateName: loaded.instance.templateName,
    employeeName: loaded.instance.employeeName,
    document: loaded.version.document,
    variantKey: loaded.instance.variantKey,
    values,
    checked,
  });
}

function prefillNoticeFor(
  prefill: PrefillState,
  loaded: LoadedInstance,
): { tone: "attention" | "neutral"; text: string } | null {
  if (prefill.kind === "running") {
    return {
      tone: "neutral",
      text: "Draft created. Sunny is filling it in from your conversation…",
    };
  }

  /*
   * A revision is a copy of a finalized form, not something Sunny prefilled —
   * whatever happened to the original's prefill is not news about this one.
   */
  if (loaded.instance.revisesInstanceId) return null;

  if (prefill.kind === "failed") {
    return { tone: "attention", text: prefill.message };
  }

  /*
   * Pau, 23 Nov 2026: "rmeove this" — the box under the Salon line that strung
   * together the policy-requirement, draft-left-out and follow-up notices after a
   * draft completed. A completed draft shows no notice on the card.
   */
  if (prefill.kind === "complete") return null;

  /* unknown — reopened from storage. Read the form's own history. */
  if (loaded.instance.source !== "ask_sunny") return null;
  if (loaded.events.some((event) => event.kind === "drafted")) return null;

  return {
    tone: "attention",
    text: "Sunny's prefill has not completed for this draft. You can complete it yourself below — if Sunny does finish, reopening this form will show what it wrote.",
  };
}

/** The revision a revised form points to, from its own `revised` event. */
function newerVersionOf(events: LoadedInstance["events"]): string | null {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index]!;
    if (event.kind !== "revised" && event.kind !== "reevaluated") continue;
    const revisionId = event.detail?.revisionId;
    if (typeof revisionId === "string" && revisionId !== "") return revisionId;
  }
  return null;
}
