import "server-only";

import { getSupabaseAdmin } from "@/lib/supabase/server";

import type { FormsActor } from "./access";
import { accountNames } from "./follow-up-owner";
import { formLabels } from "./form-snapshot";
import { CORRECTIVE_ACTION_KEY, UNSENT_CA_LABEL, awaitingHr, hrApprovalEnabled, isCreatorOrSender, isUnsentCorrectiveAction } from "./hr-approval-rules";
import { opensAsAdmin, instanceListFilterFor, visibleInstances } from "./instance-scope";
import { listInstances, loadInstance, recordFormEdits, type InstanceRow, type LoadedInstance } from "./instances";

/**
 * ============================================================================
 * A DISTRICT MANAGER REVIEWS CORRECTIVE ACTION DRAFTS BEFORE THEY GO TO HR (1 Jan 2027)
 * ============================================================================
 *
 * A District Manager: "I'm unable to view CAs unless they have already been finalized. This prevents me from viewing them
 * prior to HR if any edits need done." Who may see an unsent draft is `mayNotSeeUnsentCa` (`instance-scope.ts`). Here:
 * the drafts listed for the District Manager, who last edited each one, and what somebody other than its creator changed
 * on it, kept on the form for the creator and HR. Nothing here rings anybody's bell.
 */
export interface CaDraftRow {
  id: string;
  line: string;
  label: string;
  createdByName: string;
  lastEditedByName: string | null;
  lastEditedAt: string | null;
}

const MAX_DRAFTS = 100;
const READ_BACK = 200;

/** The Corrective Action drafts not sent to HR at a District Manager's salons, their own included, newest first. */
export async function listDistrictCaDrafts(actor: FormsActor): Promise<CaDraftRow[]> {
  if (!hrApprovalEnabled() || !actor.verified || actor.role !== "district_manager") return [];
  const filter = { ...(instanceListFilterFor(actor) ?? {}), onlyUnsentTemplate: CORRECTIVE_ACTION_KEY };
  const rows = visibleInstances(actor, await listInstances(READ_BACK, filter)).filter(isUnsentCorrectiveAction).slice(0, MAX_DRAFTS);
  const details = await caDraftDetails(rows);
  return rows.map((row) => ({
    id: row.id,
    line: `${row.templateName} for ${row.employeeName}${row.locationName ? ` at ${row.locationName}` : ""}`,
    label: UNSENT_CA_LABEL,
    ...details.get(row.id)!,
  }));
}

export interface CaDraftDetail {
  createdByName: string;
  lastEditedByName: string | null;
  lastEditedAt: string | null;
}

/** A name for an account id: never the id itself. */
export function nameOr(names: ReadonlyMap<string, string>, id: string | null | undefined): string {
  return (id && names.get(id)) || "Unknown user";
}

/** Who made each unsent Corrective Action, and who last edited it and when (the form's own history). By form id. */
export async function caDraftDetails(rows: readonly InstanceRow[]): Promise<Map<string, CaDraftDetail>> {
  const drafts = hrApprovalEnabled() ? rows.filter(isUnsentCorrectiveAction) : [];
  const details = new Map<string, CaDraftDetail>();
  if (drafts.length === 0) return details;
  const last = new Map<string, { actor: string; at: string }>();
  try {
    const { data } = await getSupabaseAdmin()
      .from("form_instance_events")
      .select("instance_id, actor, created_at")
      .in("instance_id", drafts.map((row) => row.id))
      .in("kind", ["created", "drafted", "edited"])
      .order("created_at", { ascending: false })
      .limit(1000);
    for (const event of (data ?? []) as { instance_id: string; actor: string; created_at: string }[]) {
      if (!last.has(event.instance_id)) last.set(event.instance_id, { actor: event.actor, at: event.created_at });
    }
  } catch {
    // The drafts are still listed; who edited them last is left out.
  }
  const names = await accountNames([...drafts.map((row) => row.createdBy), ...[...last.values()].map((entry) => entry.actor)]);
  for (const row of drafts) {
    const edit = last.get(row.id);
    details.set(row.id, {
      createdByName: nameOr(names, row.createdBy),
      lastEditedByName: edit ? nameOr(names, edit.actor) : null,
      lastEditedAt: edit?.at ?? null,
    });
  }
  return details;
}

/* ------------------------------------------------------------------ the edit history --- */

export interface FormEditChange {
  readonly field: string;
  readonly label: string;
  readonly from: string;
  readonly to: string;
}
export interface FormEditEntry {
  readonly by: string;
  readonly at: string;
  readonly changes: readonly { readonly label: string; readonly from: string; readonly to: string }[];
}

const text = (row: { value: string | null; checked: string[] } | undefined) => (row ? (row.checked?.length ? row.checked.join(", ") : (row.value ?? "")) : "").trim();

/** What differs between two reads of one form, by the labels the form prints. */
export function changesBetween(before: LoadedInstance, after: LoadedInstance): FormEditChange[] {
  const labels = formLabels(after);
  const was = new Map(before.values.map((row) => [row.fieldKey, row]));
  const now = new Map(after.values.map((row) => [row.fieldKey, row]));
  return [...new Set([...was.keys(), ...now.keys()])].flatMap((field) => {
    const from = text(was.get(field));
    const to = text(now.get(field));
    return from === to ? [] : [{ field, label: labels[field] ?? field, from, to }];
  });
}

/** An edit whose changes are kept: a Corrective Action not yet approved, changed by somebody other than its creator. */
function keepsChanges(before: LoadedInstance, actor: { id: string; hrApprover?: boolean }): boolean {
  const { instance } = before;
  if (!hrApprovalEnabled() || instance.templateKey !== CORRECTIVE_ACTION_KEY || instance.status !== "draft") return false;
  if (instance.createdBy === actor.id) return false;
  // HR's edit of a form with them goes in the approval history only (owner, 23 Nov 2026: no leaks).
  return !(actor.hrApprover === true && awaitingHr(instance.hrApprovalState) && !isCreatorOrSender(actor, instance));
}

/** Records what this save changed. `before` is the form as it was read before it. A failure never fails the save. */
export async function recordReviewEdit(before: LoadedInstance, actor: { id: string; hrApprover?: boolean }): Promise<void> {
  if (!keepsChanges(before, actor)) return;
  try {
    const after = await loadInstance(before.instance.id);
    if (!after) return;
    await recordFormEdits(before.instance.id, actor.id, changesBetween(before, after));
  } catch {
    console.warn(`ca-draft-review: an edit of form ${before.instance.id} was saved, but what changed could not be recorded.`);
  }
}

/** The edit history for the form's creator, whoever sent it, HR, administrators and District Managers; nobody else. */
export async function editHistoryFor(actor: FormsActor, loaded: LoadedInstance): Promise<FormEditEntry[]> {
  const { instance } = loaded;
  if (!hrApprovalEnabled() || instance.templateKey !== CORRECTIVE_ACTION_KEY || !actor.verified) return [];
  if (!(isCreatorOrSender(actor, instance) || actor.hrApprover === true || opensAsAdmin(actor) || actor.role === "district_manager")) return [];
  const edits = loaded.events.filter((event) => event.kind === "edited" && event.detail.via === REVIEW_EDIT && Array.isArray(event.detail.changes));
  if (edits.length === 0) return [];
  const names = await accountNames(edits.map((event) => event.actor));
  return edits
    .map((event) => ({
      by: nameOr(names, event.actor),
      at: event.createdAt,
      changes: (event.detail.changes as FormEditChange[]).map(({ label, from, to }) => ({ label, from, to })),
    }))
    .reverse();
}

/** The same form without the recorded changes: they are served by `editHistoryFor`, to the people it names. */
export function withoutReviewChanges<L extends { events?: LoadedInstance["events"] }>(loaded: L): L {
  if (!loaded.events?.some((event) => event.detail?.via === REVIEW_EDIT)) return loaded;
  return { ...loaded, events: loaded.events.filter((event) => event.detail?.via !== REVIEW_EDIT) };
}

/** The event detail's `via` for these edits (`recordFormEdits`). */
const REVIEW_EDIT = "review_edit";
