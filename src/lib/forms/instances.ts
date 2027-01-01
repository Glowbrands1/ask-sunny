import "server-only";

import { recordToday } from "@/lib/business-today";

import { createHash } from "node:crypto";

import { actionPlanSentencesEnabled } from "@/lib/config/chat-quality-flags";
import { ROLE_LABEL } from "@/lib/permissions";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import type { Role } from "@/types";

import { isProposalId } from "./proposal-id";

import {
  checkboxGroupsForVariant,
  fieldsForVariant,
  parseFormDocument,
  parseFormVariants,
  type FieldResponsibility,
  type FormDocument,
} from "./document";
import { refuseUnverifiedPolicyValues } from "./policy-grounding";
import {
  POLICY_ACKNOWLEDGEMENT_MESSAGE,
  policyAcknowledgementWording,
  unverifiedPolicyFields,
  blankPolicyFields,
} from "./policy-verification";
import {
  draftableCheckboxGroups,
  draftableFields,
  enforcePersonEdit,
  enforceResponsibilities,
  type DraftValues,
} from "./responsibility";
import { selectStatedFacts } from "./employment-change";
import { needsFollowUp } from "./follow-up";
import {
  LEGACY_PREVIOUS_ACTION_DATE_KEY,
  LEGACY_PREVIOUS_ACTION_KEY,
  NO_PRIOR_ACTIONS_FOUND,
  PRIOR_ACTIONS_KEY,
  legacyPriorActions,
} from "./prior-actions";
import { offerPayQuestion, withOfferPayLine } from "./offer-letter-library";
import { applyRequiredClosings } from "./required-closing";
import { offeredOffenseKeys } from "./offense-keys";
import { caSalesPolicyEnabled, allFieldsRequiredEnabled, exitAllFieldsRequiredEnabled, followUpDateRequiredEnabled, requiredFieldsAtFinalizeEnabled } from "@/lib/config/chat-quality-flags";
import { missingFollowUpDate } from "./follow-up-required";
import { collapseToTwoSentences } from "./action-plan-sentences";
import { isIsoCalendarDate } from "./form-date-answer";
import { refreshedActionPlan } from "./ca-action-plan";
import {
  exitSubmissionProblems,
  isNoticeDateField,
  NOTICE_DATE_GATE,
  NOTICE_DATE_LOCKED_NOTE,
  noticeDatesLocked,
  noticeDatesToClear,
  isExitDocument,
  PERMANENT_ADDRESS_INCOMPLETE_MESSAGE,
} from "./exit-submission-rules";
import { blankBeforeSubmission, blankBeforeSubmissionMessage, blankRequiredFields, requiredFieldsMessage } from "./required-fields";
import { OFFER_PAY_BOX_KEYS, offerPayBoxRefusal, offerPaySubmissionIssue } from "./offer-pay-boxes";
import {
  PRIOR_MSB_CA_NONE_KEY,
  PRIOR_MSB_CA_ROWS_KEY,
  isMsbCaDocument,
  msbCaSubmissionIssue,
  parsePriorMsbCaRows,
  priorMsbCaNoneChecked,
  scrubMsbCaDraft,
  serializePriorMsbCaRows,
  withDerivedFieldValues,
} from "./msb-ca";
import { getCurrentVersion, getVersion, type TemplateVersionRow } from "./repository";
import { HELD_FOR_HR, asHrApprovalState, heldForHr, withoutHeldForHr, type HrApprovalState } from "./hr-approval-rules";
import { editableDraftNow, inHrEditScope } from "./hr-edit-scope";
import { noteWritten } from "./recorded-writes";
import { hrHoldLive, releaseStaleHold } from "./hr-approval-approvers";
import { COACHING_PERMISSION } from "./hr-coaching-hidden";

/** The form's own Date line — the same day as `form_instances.form_date`. */
const FORM_DATE_KEY = "form_date";

/**
 * THE FORMS THEMSELVES — one employee, one conversation, one record.
 *
 * Two rules are enforced by the database and relied on here rather than
 * re-checked: a finalized form's values cannot be edited, and the version a
 * form was filled from cannot be deleted or rewritten. So "what did this say
 * when it was signed" always has an answer.
 *
 * Everything a person or the assistant submits passes through the
 * responsibility guards on the way in. That is the only path into
 * `form_instance_values`, which is what makes "the assistant never fills a
 * signature" a property of the system rather than a promise about a prompt.
 */

export type InstanceStatus = "draft" | "finalized" | "revised";
export type InstanceSource = "manual" | "ask_sunny";

export interface InstanceRow {
  id: string;
  templateId: string;
  templateKey: string;
  templateName: string;
  templateShortName: string;
  layoutFamily: string;
  templateVersionId: string;
  templateVersion: number;
  variantKey: string | null;
  employeeName: string;
  employeeRole: string | null;
  locationId: string | null;
  locationName: string | null;
  createdBy: string;
  createdByRole: string | null;
  source: InstanceSource;
  status: InstanceStatus;
  formDate: string;
  followUpDate: string | null;
  followedUpAt: string | null;
  followedUpBy: string | null;
  finalizedAt: string | null;
  exportedAt: string | null;
  revisesInstanceId: string | null;
  createdAt: string;
  updatedAt: string;
  /**
   * HR approval (`hr-approval-rules.ts`): null for a form that never went to HR. Read from the overview view, which
   * carries it once migration 20261123001000 is applied; before that it is always null.
   */
  hrApprovalState: HrApprovalState | null;
  hrApprovalRequestedAt: string | null;
  /** Who last sent it to HR (anyone who may edit the draft may); they see it while it waits, as its creator does. */
  hrApprovalRequestedBy: string | null;
  /** Everyone who has ever sent it to HR, first send first; each keeps seeing it while it waits. */
  hrApprovalSenders: string[];
  /**
   * Who does the follow-up, when the creator handed it to someone else (the owner, 27 Nov 2026; migration
   * 20261127003000). Null: the creator, as before. See `follow-up-owner.ts`.
   */
  followUpOwner?: string | null;
  /**
   * The template's `required_permission`, as `form_instance_overview` carries it (migration 20261123001000). Says
   * which forms are coaching forms (`hr-coaching-hidden.ts`). Absent on a row built without it.
   */
  requiredPermission?: string | null;
}

export interface InstanceValueRow {
  fieldKey: string;
  value: string | null;
  checked: string[];
  filledBy: FieldResponsibility;
  provenance: Record<string, unknown>;
}

export interface InstanceEventRow {
  kind: string;
  actor: string;
  detail: Record<string, unknown>;
  createdAt: string;
}

function mapInstance(row: Record<string, unknown>): InstanceRow {
  return {
    id: String(row.id),
    templateId: String(row.template_id),
    templateKey: String(row.template_key ?? ""),
    templateName: String(row.template_name ?? ""),
    templateShortName: String(row.template_short_name ?? ""),
    layoutFamily: String(row.layout_family ?? ""),
    templateVersionId: String(row.template_version_id),
    templateVersion: Number(row.template_version ?? 0),
    variantKey: (row.variant_key as string | null) ?? null,
    employeeName: String(row.employee_name),
    employeeRole: (row.employee_role as string | null) ?? null,
    locationId: (row.location_id as string | null) ?? null,
    locationName: (row.location_name as string | null) ?? null,
    createdBy: String(row.created_by),
    createdByRole: (row.created_by_role as string | null) ?? null,
    source: row.source as InstanceSource,
    status: row.status as InstanceStatus,
    formDate: String(row.form_date),
    followUpDate: (row.follow_up_date as string | null) ?? null,
    followedUpAt: (row.followed_up_at as string | null) ?? null,
    followedUpBy: (row.followed_up_by as string | null) ?? null,
    finalizedAt: (row.finalized_at as string | null) ?? null,
    exportedAt: (row.exported_at as string | null) ?? null,
    revisesInstanceId: (row.revises_instance_id as string | null) ?? null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    hrApprovalState: asHrApprovalState(row.hr_approval_state),
    hrApprovalRequestedAt: (row.hr_approval_requested_at as string | null | undefined) ?? null,
    hrApprovalRequestedBy: (row.hr_approval_requested_by as string | null | undefined) ?? null,
    hrApprovalSenders: Array.isArray(row.hr_approval_senders) ? (row.hr_approval_senders as unknown[]).map(String) : [],
    followUpOwner: typeof row.follow_up_owner === "string" && row.follow_up_owner.length > 0 ? row.follow_up_owner : null,
    requiredPermission: typeof row.required_permission === "string" && row.required_permission.length > 0 ? row.required_permission : null,
  };
}

function mapValue(row: Record<string, unknown>): InstanceValueRow {
  return {
    fieldKey: String(row.field_key),
    value: (row.value as string | null) ?? null,
    checked: Array.isArray(row.checked) ? (row.checked as string[]) : [],
    filledBy: row.filled_by as FieldResponsibility,
    provenance: (row.provenance as Record<string, unknown>) ?? {},
  };
}

/** The same ticks, in any order. */
function sameOptions(a: readonly string[], b: readonly string[]): boolean {
  const left = new Set(a);
  const right = new Set(b);
  return left.size === right.size && [...left].every((key) => right.has(key));
}

async function recordEvent(
  instanceId: string,
  kind: string,
  actor: string,
  detail: Record<string, unknown> = {},
): Promise<void> {
  const supabase = getSupabaseAdmin();
  const { error } = await supabase
    .from("form_instance_events")
    .insert({ instance_id: instanceId, kind, actor, detail });
  if (error) throw new Error(`Could not record the ${kind} event: ${error.message}`);
}

/* -------------------------------------------------------------- reading --- */

/**
 * ============================================================================
 * WHAT A CALLER MAY SEE, NARROWED BEFORE THE LIMIT RATHER THAN AFTER IT
 * ============================================================================
 *
 * THE DEFECT THIS EXISTS FOR. `listInstances` ordered the WHOLE COMPANY by
 * recency, took the first 200, and the route filtered that page down to the
 * caller's own salon. Confidential enough — no foreign row ever reached the
 * browser — and wrong as a history:
 *
 *   22 salons file forms. 200 newer records exist elsewhere. A salon's own
 *   still-relevant record is number 201 by date. It never enters the page, so
 *   the filter cannot return it, and its manager opens Form Monitoring to find
 *   their own history has silently lost rows.
 *
 * A filter cannot return something the query never fetched. So the narrowing
 * moves into the query, and the limit applies to the VISIBLE result set.
 *
 * NOT SOLVED BY RAISING 200. That trades a wrong answer for a later wrong
 * answer and a bigger payload; the ordering of filter and limit is the bug.
 */
export interface InstanceListFilter {
  /**
   * Salon ids this caller may see. `undefined` means unrestricted (global or
   * preview); an EMPTY ARRAY means no location-bearing row qualifies, which is
   * how district and region fail closed.
   */
  locationIds?: string[];
  /**
   * Also include rows with NO salon that this actor created. The narrow
   * exception for an absent location — see `instance-scope.ts`.
   */
  ownNullLocationCreatedBy?: string;
  /**
   * Also read this actor's own rows that DO name a salon, wherever it is. The
   * caller re-checks each with `actorMaySeeInstance`, which keeps only the
   * salons their stored scope still covers — see `ownFormStillInScope`.
   */
  ownCreatedBy?: string;
  /**
   * Only rows whose employee name contains ANY of these words, case-insensitive.
   * Used by chat's Form Monitoring lookup, so a person's older forms are found
   * by name rather than lost behind the newest `limit` rows. Each word must be
   * letters only: it is interpolated into a PostgREST filter, and anything else
   * is dropped rather than escaped.
   */
  employeeNameWords?: string[];
  /**
   * Only rows whose form date (`form_date`) is on or after / on or before this
   * day, as YYYY-MM-DD. Used by the AI's forms lookup so "who got a CA this
   * month?" reads every form in the month rather than the newest `limit` rows
   * and filtering after. Anything not shaped YYYY-MM-DD is ignored.
   */
  formDateFrom?: string;
  formDateTo?: string;
  /**
   * Only rows whose form (template) name contains ANY of these words,
   * case-insensitive ("corrective", "coach"). Letters only, as `employeeNameWords`.
   */
  templateNameWords?: string[];
  /**
   * HR APPROVAL: leave out every form waiting for HR (pending, sent back, rejected) except those this account created
   * or sent.
   * Set by `instanceListFilterFor` for everyone but HR while FORMS_HR_APPROVAL_ENABLED is on. Leaves `locationIds`
   * as it is, so an unrestricted reader stays unrestricted otherwise.
   */
  hideAwaitingHrExceptCreatedBy?: string;
  /** With the filter above, forms of this template are not left out either (`districtManagerReadsWithHr`). */
  hideAwaitingHrExceptTemplate?: string;
  /** With `hideAwaitingHrExceptCreatedBy`: leave out drafts of this template never sent to HR, except that account's. */
  hideUnsentTemplateExceptOwn?: string;
  /** Only drafts of this template never sent to HR (`listDistrictCaDrafts`). */
  onlyUnsentTemplate?: string;
  /**
   * HR'S LISTS LEAVE OUT OTHER PEOPLE'S COACHING FORMS (HR, 9 Dec 2026; `hr-coaching-hidden.ts`): leave out every
   * coaching form except those this account created or owns the follow-up of. Set only for Form Monitoring's list, for
   * an HR approver who is not an administrator, while FORMS_HR_COACHING_HIDDEN_ENABLED is on. Never set for a search
   * by employee or for the AI's readers.
   */
  hideCoachingExceptFor?: string;
}

export async function listInstances(
  limit = 200,
  filter?: InstanceListFilter,
): Promise<InstanceRow[]> {
  const supabase = getSupabaseAdmin();

  const nameWords = (filter?.employeeNameWords ?? []).filter((word) => /^[a-z]+$/i.test(word));
  if (filter?.employeeNameWords && nameWords.length === 0) return [];
  const templateWords = (filter?.templateNameWords ?? []).filter((word) => /^[a-z]+$/i.test(word));
  if (filter?.templateNameWords && templateWords.length === 0) return [];
  const isoDay = (value: string | undefined) => (value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null);
  const dateFrom = isoDay(filter?.formDateFrom);
  const dateTo = isoDay(filter?.formDateTo);
  /* An account id is a UUID or a `demo:` label; anything else would be interpolated into a PostgREST filter, so it reads nothing. */
  const hideAwaitingHrRaw = filter?.hideAwaitingHrExceptCreatedBy;
  if (hideAwaitingHrRaw !== undefined && !/^[A-Za-z0-9:_-]{1,120}$/.test(hideAwaitingHrRaw)) return [];
  const hideAwaitingHrFor = hideAwaitingHrRaw;
  const shownWithHr = filter?.hideAwaitingHrExceptTemplate;
  if (shownWithHr !== undefined && !/^[a-z0-9-]{1,60}$/.test(shownWithHr)) return [];
  const hideUnsent = filter?.hideUnsentTemplateExceptOwn;
  const onlyUnsent = filter?.onlyUnsentTemplate;
  if ([hideUnsent, onlyUnsent].some((key) => key !== undefined && !/^[a-z0-9-]{1,60}$/.test(key))) return [];
  const hideCoachingRaw = filter?.hideCoachingExceptFor;
  if (hideCoachingRaw !== undefined && !/^[A-Za-z0-9:_-]{1,120}$/.test(hideCoachingRaw)) return [];
  const hideCoachingFor = hideCoachingRaw;

  /*
   * QA's f072 (20 Nov 2026): "lucia ramirez" never found a form stored as "Lucía Ramírez": ilike compares the letters as
   * stored. The overview's employee_name_folded (lower(unaccent(employee_name)), migration 20261120002000) is matched as
   * well. Until that migration is applied, a read that names the missing column is read again as before.
   */
  let foldedColumn = true;
  /** The view and name filters, applied identically to every read below. */
  function scoped() {
    let query = supabase.from("form_instance_overview").select("*");
    if (nameWords.length > 0) {
      const columns = foldedColumn ? ["employee_name", "employee_name_folded"] : ["employee_name"];
      query = query.or(columns.flatMap((column) => nameWords.map((word) => `${column}.ilike.*${word}*`)).join(","));
    }
    if (templateWords.length > 0) {
      query = query.or(templateWords.map((word) => `template_name.ilike.*${word}*`).join(","));
    }
    if (dateFrom) query = query.gte("form_date", dateFrom);
    if (dateTo) query = query.lte("form_date", dateTo);
    if (hideAwaitingHrFor) {
      query = query.or(
        `hr_approval_state.is.null,hr_approval_state.eq.approved,created_by.eq."${hideAwaitingHrFor}",hr_approval_senders.cs.{"${hideAwaitingHrFor}"}${shownWithHr ? `,template_key.eq.${shownWithHr}` : ""}`,
      );
    }
    if (hideUnsent && hideAwaitingHrFor) {
      query = query.or(`template_key.is.null,template_key.neq.${hideUnsent},status.neq.draft,hr_approval_state.neq.none,created_by.eq."${hideAwaitingHrFor}"`);
    }
    if (onlyUnsent) query = query.eq("template_key", onlyUnsent).eq("status", "draft").is("hr_approval_state", null);
    if (hideCoachingFor) {
      query = query.or(
        `required_permission.is.null,required_permission.neq.${COACHING_PERMISSION},created_by.eq."${hideCoachingFor}",follow_up_owner.eq."${hideCoachingFor}"`,
      );
    }
    // No archived shelf (Pau, 23 Nov 2026): a form is Draft or Finalized, and every one is listed.
    return query;
  }

  async function readAll(): Promise<InstanceRow[]> {
    /* Unrestricted: global actors and preview. One ordered, bounded read. */
    if (!filter || filter.locationIds === undefined) {
      const { data, error } = await scoped()
        .order("created_at", { ascending: false })
        .limit(limit);
      if (error) throw new Error(`Could not read form history: ${error.message}`);
      return (data ?? []).map(mapInstance);
    }

    /*
     * TWO BOUNDED READS, MERGED SERVER-SIDE.
     *
     * Each is ordered and limited independently, so at most `2 * limit` rows are
     * ever read — the top `limit` of the union is always contained in the union
     * of the two tops. Neither is a company-wide scan, and nothing extra reaches
     * the browser: the merge is limited again before it is returned.
     *
     * The salon query is SKIPPED ENTIRELY on an empty id list rather than issued
     * as `in.()`, which PostgREST does not accept — and which would be an odd way
     * to express "nothing qualifies" even if it did.
     */
    const reads = [];

    if (filter.locationIds.length > 0) {
      reads.push(
        scoped()
          .in("location_id", filter.locationIds)
          .order("created_at", { ascending: false })
          .limit(limit),
      );
    }

    if (filter.ownNullLocationCreatedBy) {
      reads.push(
        scoped()
          .is("location_id", null)
          .eq("created_by", filter.ownNullLocationCreatedBy)
          .order("created_at", { ascending: false })
          .limit(limit),
      );
    }

    if (filter.ownCreatedBy) {
      reads.push(
        scoped()
          .not("location_id", "is", null)
          .eq("created_by", filter.ownCreatedBy)
          .order("created_at", { ascending: false })
          .limit(limit),
      );
    }

    if (reads.length === 0) return [];

    const results = await Promise.all(reads);

    // Merge, de-duplicate (a row cannot match both predicates, but the union is
    // written to be correct rather than to rely on that), sort, then bound.
    const byId = new Map<string, InstanceRow>();
    for (const result of results) {
      if (result.error) throw new Error(`Could not read form history: ${result.error.message}`);
      for (const row of result.data ?? []) {
        const mapped = mapInstance(row as Record<string, unknown>);
        byId.set(mapped.id, mapped);
      }
    }

    return [...byId.values()]
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0))
      .slice(0, limit);

  }

  try {
    return await readAll();
  } catch (error) {
    /* Before migration 20261120002000 is applied, the folded column is missing: read again by the stored name only. */
    if (foldedColumn && nameWords.length > 0 && String(error).includes("employee_name_folded")) {
      foldedColumn = false;
      return readAll();
    }
    throw error;
  }
}

export interface LoadedInstance {
  instance: InstanceRow;
  version: TemplateVersionRow;
  values: InstanceValueRow[];
  events: InstanceEventRow[];
}

export async function loadInstance(id: string): Promise<LoadedInstance | null> {
  const supabase = getSupabaseAdmin();

  const { data: row, error } = await supabase
    .from("form_instance_overview")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`Could not read that form: ${error.message}`);
  if (!row) return null;

  const instance = mapInstance(row);
  const version = await getVersion(instance.templateVersionId);
  if (!version) throw new Error("The template version this form was filled from is missing.");

  const [values, events] = await Promise.all([
    supabase.from("form_instance_values").select("*").eq("instance_id", id),
    supabase
      .from("form_instance_events")
      .select("*")
      .eq("instance_id", id)
      .order("created_at", { ascending: true }),
  ]);
  if (values.error) throw new Error(`Could not read the values: ${values.error.message}`);
  if (events.error) throw new Error(`Could not read the history: ${events.error.message}`);

  const mapped = (values.data ?? []).map(mapValue);
  /*
   * THE DATE LINE IS THE FORM'S DATE. `writeValues` keeps the instance's
   * column in step with it; a row written before it did is read as the line
   * says, so the PDF, a redraft and the reopened form never disagree with
   * what the form shows.
   */
  const dated = mapped.find((entry) => entry.fieldKey === FORM_DATE_KEY)?.value;
  if (isIsoCalendarDate(dated)) instance.formDate = dated;

  return {
    instance,
    version,
    values: mapped,
    events: (events.data ?? []).map((event) => ({
      kind: String(event.kind),
      actor: String(event.actor),
      detail: (event.detail as Record<string, unknown>) ?? {},
      createdAt: String(event.created_at),
    })),
  };
}

/* -------------------------------------------------------------- writing --- */

export interface NewInstance {
  templateKey: string;
  variantKey: string | null;
  employeeName: string;
  employeeRole?: string | null;
  locationId?: string | null;
  locationName?: string | null;
  createdBy: string;
  createdByRole?: string | null;
  /** The signed-in person's name. Offer letters sign off with it. */
  createdByName?: string | null;
  source: InstanceSource;
  formDate?: string;
  /** The chat card this form was created from; recorded so a repeated press finds it. */
  proposalId?: string;
  /**
   * Set only when the conversation-and-proposal duplicate check is on.
   * Absent, the card id is the one it has always been.
   */
  conversationKey?: string | null;
}

/**
 * ============================================================================
 * THE SAME CHAT CARD, PRESSED TWICE, IS ONE DRAFT
 * ============================================================================
 *
 * The browser stops a second click while a create is in flight, and marks the
 * card created the instant the row exists. What it cannot stop is a create
 * whose RESPONSE was lost — a dropped connection, a timeout, a reload — or the
 * same card pressed in a second tab: the row exists, the browser does not
 * know, and the next press files a second disciplinary record.
 *
 * KEYED ON THE CARD, NOT ON THE PERSON. Every proposal card carries a
 * `proposalId`, recorded on the form's `created` event. A press of the SAME
 * card returns the draft it already made. A NEW request — a second incident
 * for the same employee, minutes later — is a new card with a new id and
 * always files a new draft. (A first version matched form, person and
 * location inside ten minutes, which handed a manager documenting two
 * separate incidents the first draft back. Release review caught it.)
 *
 * NARROW ON PURPOSE. Only the caller's own drafts (never another manager's,
 * so nothing is revealed that they could not already open), only drafts (a
 * finalized form is never handed back for editing), only assistant-created
 * ones, only the same person and location, and only inside
 * `DUPLICATE_DRAFT_WINDOW_HOURS`, which bounds the lookup rather than defining
 * the duplicate. A create without a card id is never matched.
 */
export const DUPLICATE_DRAFT_WINDOW_HOURS = 24;

export async function findRecentAssistantDraft(input: {
  templateKey: string;
  employeeName: string;
  createdBy: string;
  locationId: string | null;
  proposalId: string;
  now?: Date;
}): Promise<InstanceRow | null> {
  if (!isProposalId(input.proposalId)) return null;
  const supabase = getSupabaseAdmin();
  const { data: template, error: templateError } = await supabase
    .from("form_templates")
    .select("id")
    .eq("key", input.templateKey)
    .maybeSingle();
  if (templateError || !template) return null;

  const since = new Date((input.now ?? new Date()).getTime() - DUPLICATE_DRAFT_WINDOW_HOURS * 3_600_000);
  const { data, error } = await withoutHeldForHr(
    supabase
    .from("form_instances")
    .select("id, employee_name, location_id, created_at")
    .eq("template_id", template.id)
    .eq("created_by", input.createdBy)
    .eq("source", "ask_sunny")
    .eq("status", "draft")
    )
    .gte("created_at", since.toISOString())
    .order("created_at", { ascending: false })
    .limit(25);
  // A guard that cannot read is no guard: the create goes ahead as before.
  if (error || !Array.isArray(data)) return null;

  const wanted = input.employeeName.trim().replace(/\s+/g, " ").toLowerCase();
  const candidates = (data as { id: unknown; employee_name: unknown; location_id: unknown }[])
    .filter(
      (row) =>
        String(row.employee_name ?? "").trim().replace(/\s+/g, " ").toLowerCase() === wanted &&
        (row.location_id ?? null) === (input.locationId ?? null),
    )
    .map((row) => String(row.id));
  if (candidates.length === 0) return null;

  const { data: events, error: eventsError } = await supabase
    .from("form_instance_events")
    .select("instance_id, detail")
    .in("instance_id", candidates)
    .eq("kind", "created");
  if (eventsError || !Array.isArray(events)) return null;
  const same = (events as { instance_id: unknown; detail: unknown }[]).find(
    (event) => (event.detail as { proposalId?: unknown } | null)?.proposalId === input.proposalId,
  );
  if (!same) return null;
  const loaded = await loadInstance(String(same.instance_id));
  return loaded?.instance ?? null;
}

/**
 * Starts a form from the template's CURRENT published version.
 *
 * The version id is copied onto the form at creation and never re-resolved.
 * Publishing a new template version tomorrow leaves this form pointing at what
 * it was started from, which is the whole point of versioning.
 */
/**
 * ============================================================================
 * ONE CARD, ONE ROW — EVEN WHEN TWO PRESSES ARRIVE AT ONCE
 * ============================================================================
 *
 * `findRecentAssistantDraft` returns the draft a card already made, but it is
 * a read before a write: two presses that arrive together (a double click, a
 * retry racing the first request) both read "none" and both insert. QA, 22 Oct
 * 2026. So a form created from a chat card is created under an id DERIVED from
 * the card — the same person, form and card always give the same id — and the
 * table's own primary key refuses the second insert. That refusal returns the
 * row the first one made. No other create is affected: without a card id the
 * database chooses the id, as before.
 */
export function cardInstanceId(
  createdBy: string,
  templateKey: string,
  proposalId: string,
  conversationKey?: string | null,
): string {
  const conversation = conversationKey?.trim() ?? "";
  const material = conversation
    ? `form-card\u0000${createdBy}\u0000${templateKey}\u0000${proposalId}\u0000${conversation}`
    : `form-card\u0000${createdBy}\u0000${templateKey}\u0000${proposalId}`;
  const bytes = Buffer.from(createHash("sha256").update(material).digest().subarray(0, 16));
  // An RFC 4122 shape (version 5, variant 10xx), so the column accepts it as a uuid.
  bytes[6] = (bytes[6]! & 0x0f) | 0x50;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Postgres' unique_violation: here, the card's row already exists. */
const UNIQUE_VIOLATION = "23505";

/**
 * Starts a form, or — for a second create of the same chat card — returns the
 * row the first one made, marked `reused`. See `cardInstanceId`.
 */
/** The signed-in role, as the letter prints it. An unknown role is not a title. */
export function creatorRoleTitle(role: string | null | undefined): string | null {
  if (!role || !(role in ROLE_LABEL)) return null;
  return ROLE_LABEL[role as Role];
}

export async function createInstance(input: NewInstance): Promise<InstanceRow & { reused?: true }> {
  const supabase = getSupabaseAdmin();

  const { data: template, error: templateError } = await supabase
    .from("form_templates")
    .select("id, active")
    .eq("key", input.templateKey)
    .maybeSingle();
  if (templateError) throw new Error(`Could not read the template: ${templateError.message}`);
  if (!template) throw new Error(`No form template called "${input.templateKey}".`);
  if (!template.active) throw new Error("That form template is not active.");

  const version = await getCurrentVersion(String(template.id));
  if (!version) throw new Error("That template has no published version yet.");

  const cardId = isProposalId(input.proposalId)
    ? cardInstanceId(input.createdBy, input.templateKey, input.proposalId, input.conversationKey)
    : null;
  const { data, error } = await supabase
    .from("form_instances")
    .insert({
      ...(cardId ? { id: cardId } : {}),
      template_id: template.id,
      template_version_id: version.id,
      variant_key: input.variantKey,
      employee_name: input.employeeName,
      employee_role: input.employeeRole ?? null,
      location_id: input.locationId ?? null,
      location_name: input.locationName ?? null,
      created_by: input.createdBy,
      created_by_role: input.createdByRole ?? null,
      source: input.source,
      status: "draft",
      ...(input.formDate ? { form_date: input.formDate } : {}),
    })
    .select("id")
    .single();
  if (cardId && (error as { code?: string } | null)?.code === UNIQUE_VIOLATION) {
    const existing = await loadInstance(cardId);
    if (existing) return { ...existing.instance, reused: true };
  }
  if (error || !data) throw new Error(`Could not start the form: ${error?.message}`);

  /*
   * `system` FIELDS ARE FILLED FROM THE RECORD, HERE, AT CREATION.
   *
   * The form says "Ask Sunny fills this" against Employee Name, Date, Job Title
   * and Location, and it used to be lying: nothing wrote them, so a manager who
   * had just typed the employee's name on the previous screen was asked to type
   * it again onto a line marked as automatic. The field list hid it; the
   * document made it obvious the moment the page had a blank rule where a name
   * belonged.
   *
   * The mapping below is EXPLICIT and small. It is not inference from a label —
   * "location" meaning the salon is a fact about how these nine templates were
   * authored, not a rule that would hold for a field somebody adds tomorrow. A
   * key that is not in this map, or is in it but is not a `system` field in this
   * version, is left alone for whoever the template says owns it.
   */
  const fromRecord: Record<string, string | null | undefined> = {
    employee_name: input.employeeName,
    employee_role: input.employeeRole,
    job_title: input.employeeRole,
    location: input.locationName,
    // FORM_DATE_BUSINESS_TODAY_ENABLED: the business date, not UTC's (`lib/business-today.ts`).
    form_date: input.formDate ?? recordToday(),
    date: input.formDate ?? recordToday(),
    // Offer letters sign off as the person who started the form. Other
    // templates have neither field, so the keys are unused there.
    signer_name: input.createdByName?.trim() || null,
    signer_title: creatorRoleTitle(input.createdByRole),
  };

  const seeded: Record<string, string> = {};
  for (const field of fieldsForVariant(version.document, input.variantKey ?? null)) {
    if (field.fixedValue) {
      seeded[field.key] = field.fixedValue;
      continue;
    }
    if (field.responsibility === "system") {
      const value = fromRecord[field.key];
      if (typeof value === "string" && value.trim() !== "") {
        seeded[field.key] = value;
        continue;
      }
    }
    /*
     * A template may start a line with the role's own wording (an offer
     * letter's pay line, its hours). The record wins when it has the value.
     * The person filling the form can change a default before it is sent.
     */
    if (!seeded[field.key] && typeof field.defaultValue === "string" && field.defaultValue.trim() !== "") {
      seeded[field.key] = field.defaultValue;
    }
  }
  if (Object.keys(seeded).length > 0) {
    await writeValues(String(data.id), { values: seeded, checked: {} }, "system");
  }

  await recordEvent(String(data.id), "created", input.createdBy, {
    templateKey: input.templateKey,
    templateVersion: version.version,
    variantKey: input.variantKey,
    source: input.source,
    seededFromRecord: Object.keys(seeded),
    ...(isProposalId(input.proposalId) ? { proposalId: input.proposalId } : {}),
    ...(input.conversationKey?.trim() ? { conversationKey: input.conversationKey.trim() } : {}),
  });

  const loaded = await loadInstance(String(data.id));
  if (!loaded) throw new Error("The form vanished immediately after being created.");
  return loaded.instance;
}

/*
 * Port from Ask Bubbles (HR, 8 Dec 2026): an offer letter's pay the chat wrote that reads neither hourly nor yearly is
 * not saved; it goes back as refused with the question, so the reply asks the manager instead of guessing.
 */
function holdUnclearOfferPay(templateKey: string, result: { values: Record<string, string>; rejected: { key: string; reason: string }[] }): void {
  const ask = offerPayQuestion(templateKey, result.values);
  if (!ask) return;
  delete result.values.pay_line;
  result.rejected.push({ key: "pay_line", reason: `The pay does not say per hour or per year. Ask the manager exactly: "${ask}" Do not guess.` });
}

async function writeValues(
  instanceId: string,
  accepted: DraftValues,
  filledBy: FieldResponsibility,
  provenance: Record<string, Record<string, unknown>> = {},
  options: { viaHrApproval?: boolean } = {},
): Promise<void> {
  const supabase = getSupabaseAdmin();
  const rows = [
    ...Object.entries(accepted.values).map(([fieldKey, value]) => ({
      instance_id: instanceId,
      field_key: fieldKey,
      value,
      checked: [],
      filled_by: filledBy,
      provenance: provenance[fieldKey] ?? {},
      updated_at: new Date().toISOString(),
    })),
    ...Object.entries(accepted.checked).map(([fieldKey, checked]) => ({
      instance_id: instanceId,
      field_key: fieldKey,
      value: null,
      checked,
      filled_by: filledBy,
      provenance: provenance[fieldKey] ?? {},
      updated_at: new Date().toISOString(),
    })),
  ];
  if (rows.length === 0) return;
  const touchesNoticeDates =
    Object.keys(accepted.values).some(isNoticeDateField) || Object.prototype.hasOwnProperty.call(accepted.checked, NOTICE_DATE_GATE.group);

  /*
   * HR's edit of a form waiting for them goes through the one function the value guard lets past the hold
   * (migration 20261123001000); every other writer is refused there while the form is pending.
   */
  const { error } = options.viaHrApproval || inHrEditScope(instanceId)
    ? await supabase.rpc("form_hr_approval_write_values", {
        p_instance_id: instanceId,
        p_rows: rows.map(({ field_key, value, checked, filled_by, provenance: rowProvenance }) => ({
          field_key,
          value,
          checked,
          filled_by,
          provenance: rowProvenance,
        })),
      })
    : await supabase.from("form_instance_values").upsert(rows, { onConflict: "instance_id,field_key" });
  if (error) throw new Error(`Could not save the form: ${error.message}`);
  noteWritten(instanceId, rows);

  /*
   * ONE DATE EVERYWHERE. QA follow-up, 22 Oct 2026 (ported from Ask Bubbles):
   * `form_instances.form_date` — what the Forms Register lists, the PDF prints
   * and the drafting route dates the form by — was set once at creation, so a
   * Date changed on the card or in chat changed only the Date line. Whatever
   * writes the line now moves the column with it. A blank or malformed line
   * moves nothing.
   */
  const date = accepted.values[FORM_DATE_KEY];
  if (isIsoCalendarDate(date)) {
    const { error: dateError } = await supabase.from("form_instances").update({ form_date: date }).eq("id", instanceId);
    if (dateError) throw new Error(`Could not save the form's date: ${dateError.message}`);
  }

  /*
   * THE NOTICE DATES ONLY STAND WITH "SUBMITTED & FULFILLED NOTICE" TICKED (Pau, 25 Nov 2026; `exit-submission-rules.ts`).
   * Whoever wrote — the card, the chat, a draft, HR — a write that leaves the box unticked clears both dates, so the
   * form can never say notice was not fulfilled and still carry a notice date.
   */
  if (touchesNoticeDates) {
    const { data, error: readError } = await supabase
      .from("form_instance_values")
      .select("field_key, value, checked")
      .eq("instance_id", instanceId)
      .in("field_key", [NOTICE_DATE_GATE.group, ...NOTICE_DATE_GATE.fields]);
    if (readError) throw new Error(`Could not save the form: ${readError.message}`);
    const stored = (data ?? []) as { field_key: string; value: string | null; checked: string[] | null }[];
    const ticks = stored.find((row) => row.field_key === NOTICE_DATE_GATE.group)?.checked ?? [];
    const dates = Object.fromEntries(stored.map((row) => [row.field_key, row.value]));
    const clear = noticeDatesToClear(ticks, dates);
    if (clear.length > 0) {
      await writeValues(instanceId, { values: Object.fromEntries(clear.map((key) => [key, ""])), checked: {} }, filledBy, {}, options);
    }
  }
}

/**
 * ============================================================================
 * THE MANAGER'S OWN STATEMENTS, PUT ON THE FORM
 * ============================================================================
 *
 * On a demotion, transfer or exit form the facts — statuses, pay, the new
 * title and salon, voluntary or involuntary, every yes/no — are `manager`
 * fields the model cannot write. What fills them is the manager's own words,
 * read deterministically by `employment-change.ts` from the same notes the
 * draft is written from.
 *
 * Written as `system` (Ask Sunny filling a line from what it was told) with
 * provenance saying so, and ONLY into empty fields — see `selectStatedFacts`.
 * A template with none of these fields gets nothing written and no event.
 */
/**
 * Whether the form will hold Termination on its warning level after this write: ticked in this write, else already
 * stored (batch G8; Pau's written approval, 15 Nov 2026, QA relay). The Action Plan's closing follows it.
 */
function terminationTicked(loaded: LoadedInstance, checked?: Readonly<Record<string, readonly string[]>> | null): boolean {
  const written = checked?.warning_type;
  if (written) return written.includes("termination");
  return loaded.values.some((row) => row.fieldKey === "warning_type" && row.checked.includes("termination"));
}

export async function applyStatedFacts(
  instanceId: string,
  stated: DraftValues,
  actor: string,
  /**
   * The keys a statement may reach. Defaults to the employment change facts;
   * the Corrective Action Form's payroll-deduct answer passes its own one key.
   */
  allowedKeys?: ReadonlySet<string>,
  /** Saved as the facts' provenance: the manager's statement, or Woven (the exit form's Permanent Address, `exit-woven-address.ts`). */
  source: "manager_statement" | "woven" = "manager_statement",
): Promise<string[]> {
  const loaded = await loadInstance(instanceId);
  if (!loaded || !editableDraftNow(loaded.instance)) return [];

  const selected = selectStatedFacts({
    document: parseFormDocument(loaded.version.document),
    variantKey: loaded.instance.variantKey,
    stated,
    existing: loaded.values,
    ...(allowedKeys ? { keys: allowedKeys } : {}),
  });
  const keys = [...Object.keys(selected.values), ...Object.keys(selected.checked)];
  if (keys.length === 0) return [];

  const provenance = Object.fromEntries(keys.map((key) => [key, { source }]));
  await writeValues(instanceId, selected, "system", provenance);
  await recordEvent(instanceId, "drafted", actor, { statedFacts: keys });
  return keys;
}

/**
 * What the person changed on the card: the submitted values that differ from the values the card loaded. A value they
 * left as loaded is not theirs to write, so whatever is stored now (HR's edit, a chat edit) stands.
 */
export function touchedSinceLoad(submitted: Partial<DraftValues>, base: Partial<DraftValues>): Partial<DraftValues> {
  const baseValues = base.values ?? {};
  const baseChecked = base.checked ?? {};
  const values = Object.fromEntries(
    Object.entries(submitted.values ?? {}).filter(([key, value]) => (baseValues[key] ?? "") !== value),
  );
  const checked = Object.fromEntries(
    Object.entries(submitted.checked ?? {}).filter(([key, ticks]) => !sameOptions(baseChecked[key] ?? [], ticks)),
  );
  return { values, checked };
}

/**
 * Writes a fixed policy and each metric's below-average line when they differ
 * from what is stored. No write when the document has neither. Returns whether
 * a row changed.
 */
async function persistDerivedFields(
  instanceId: string,
  document: FormDocument,
  variantKey: string | null,
  rows: readonly { fieldKey: string; value: string | null }[],
): Promise<boolean> {
  const current: Record<string, string> = {};
  for (const row of rows) current[row.fieldKey] = row.value ?? "";
  const derived = withDerivedFieldValues(document, variantKey, current);
  const updates: Record<string, string> = {};
  for (const field of fieldsForVariant(document, variantKey)) {
    if (!field.compares && !field.fixedValue) continue;
    const next = derived[field.key] ?? "";
    if ((current[field.key] ?? "") !== next) updates[field.key] = next;
  }
  if (Object.keys(updates).length === 0) return false;
  await writeValues(instanceId, { values: updates, checked: {} }, "system");
  return true;
}

/** A person's edit. Hand-filled lines and signatures are refused. */
export async function saveInstanceValues(
  instanceId: string,
  submitted: Partial<DraftValues>,
  actor: string,
  /**
   * Where the manager's edit came from, for the event row (batch G5, QA's condition 4; Pau's standing approval, 15 Nov
   * 2026): "chat" when the agent loop wrote a value the manager stated in chat. Absent: the event is as before.
   */
  options: {
    readonly via?: "chat";
    /**
     * HR, or the form's creator or a sender, editing a form that waits for HR (`mayEditWhileWithHr`): written through
     * `form_hr_approval_write_values`, the one path the database lets past the hold. Only the route that has checked
     * the actor may edit it sets it.
     */
    readonly pastHrHold?: boolean;
    /**
     * HR editing a form that is with them in any state (pending, sent back, rejected) that is not their own: the edit
     * is recorded in the approval history only, never the general one (owner, 23 Nov 2026: no leaks). The route sets
     * it after checking the actor is an approver and neither the creator nor a sender.
     */
    readonly hrHistoryOnly?: boolean;
    /**
     * The values as the card LOADED them (audit, 28 Nov 2026). The card's Save sends every value on the form; without
     * this, a field someone else changed after the card opened (HR's edit, a chat edit, a second tab) read as "changed"
     * and was written back to the old value as the manager's. With it, only what the person changed from what they
     * loaded is written; everything else stays as it is stored now. Absent: every submitted value counts, as before.
     */
    readonly base?: Partial<DraftValues>;
  } = {},
): Promise<{
  rejected: { key: string; reason: string }[];
  /** What was stored, after any required closing was re-attached. */
  values: Record<string, string>;
}> {
  const loaded = await loadInstance(instanceId);
  if (!loaded) throw new Error("That form no longer exists.");
  if (loaded.instance.status !== "draft") {
    throw new Error("This form is finalized. Create a revision to change it.");
  }
  // The card's checked edit (`pastHrHold`), or the chat's, inside its scope for this form (`hr-edit-scope.ts`).
  const hrEdit = (options.pastHrHold === true || inHrEditScope(instanceId)) && heldForHr(loaded.instance.hrApprovalState);
  if (heldForHr(loaded.instance.hrApprovalState) && !hrEdit) {
    // Held only while the hold is live; otherwise (flag off, no approver left) the form goes back to a plain draft.
    if (await hrHoldLive()) throw new HeldForHrError();
    await releaseStaleHold(instanceId);
  }

  const document = parseFormDocument(loaded.version.document);
  const result = enforcePersonEdit(document, loaded.instance.variantKey, options.base ? touchedSinceLoad(submitted, options.base) : submitted);
  /*
   * OFFER_PAY_BOXES_ENABLED (HR, 9 Dec 2026): an offer letter's pay box takes an amount. Anything else, or an amount in
   * the wrong box ($45,000 per hour), is refused with the reason and never printed. See `offer-pay-boxes.ts`.
   */
  for (const key of OFFER_PAY_BOX_KEYS) {
    const refusal = key in result.values ? offerPayBoxRefusal(key, result.values[key]) : null;
    if (!refusal) continue;
    delete result.values[key];
    result.rejected.push({ key, reason: refusal });
  }
  /*
   * A NOTICE DATE TYPED WHILE "SUBMITTED & FULFILLED NOTICE" IS UNTICKED IS REFUSED, and said so (Pau, 25 Nov 2026).
   * The box as it will stand after this save: what was sent, else what is stored.
   */
  if (isExitDocument(document, loaded.instance.variantKey)) {
    const ticks =
      result.checked[NOTICE_DATE_GATE.group] ??
      loaded.values.find((row) => row.fieldKey === NOTICE_DATE_GATE.group)?.checked ??
      [];
    if (noticeDatesLocked(ticks)) {
      for (const key of NOTICE_DATE_GATE.fields) {
        if ((result.values[key] ?? "").trim() === "") continue;
        delete result.values[key];
        result.rejected.push({ key, reason: NOTICE_DATE_LOCKED_NOTE });
      }
    }
  }
  /*
   * A CLOSING THE VERSION REQUIRES IS RE-ATTACHED TO THE MANAGER'S EDIT TOO.
   * Deleting it in the textarea, or typing after it, does not take it off the
   * record — see `required-closing.ts`. Nothing else they typed is changed.
   */
  if (isMsbCaDocument(document, loaded.instance.variantKey)) {
    const noneTicks =
      result.checked[PRIOR_MSB_CA_NONE_KEY] ??
      loaded.values.find((row) => row.fieldKey === PRIOR_MSB_CA_NONE_KEY)?.checked ??
      [];
    if (priorMsbCaNoneChecked(noneTicks)) {
      result.values[PRIOR_MSB_CA_ROWS_KEY] = "";
    } else if (PRIOR_MSB_CA_ROWS_KEY in result.values) {
      result.values[PRIOR_MSB_CA_ROWS_KEY] = serializePriorMsbCaRows(parsePriorMsbCaRows(result.values[PRIOR_MSB_CA_ROWS_KEY]));
    }
  }
  const values = withOfferPayLine(loaded.instance.templateKey, applyRequiredClosings(document, loaded.instance.variantKey, result.values, { terminationTicked: terminationTicked(loaded, result.checked) }));

  /*
   * ==========================================================================
   * A FIELD THE MANAGER DID NOT CHANGE IS NOT RE-WRITTEN AS THEIRS
   * ==========================================================================
   *
   * The card's Save sends EVERY value on the form, not just the edited ones.
   * Writing them all as `manager` stripped the provenance off the policy
   * citation Ask Sunny had verified, so one unrelated edit to Observation left
   * the form unverifiable and Finalize refused it — production, 21 Oct 2026,
   * a Verbal CA citing Standards of Conduct from the JBA Policy Manual.
   *
   * So a value identical to the stored one keeps its row exactly as it is:
   * who wrote it and where it came from. Only what actually changed becomes
   * the manager's.
   */
  const stored = new Map(loaded.values.map((row) => [row.fieldKey, row]));
  const changedValues = Object.fromEntries(
    Object.entries(values).filter(([key, value]) => (stored.get(key)?.value ?? "") !== value),
  );
  const changedChecked = Object.fromEntries(
    Object.entries(result.checked).filter(
      ([key, checked]) => !sameOptions(stored.get(key)?.checked ?? [], checked),
    ),
  );

  // `writeValues` moves `form_instances.form_date` with the Date line.
  await writeValues(instanceId, { values: changedValues, checked: changedChecked }, "manager", {}, { viaHrApproval: hrEdit });
  const merged = loaded.values.map((row) => ({
    fieldKey: row.fieldKey,
    value: Object.prototype.hasOwnProperty.call(changedValues, row.fieldKey) ? changedValues[row.fieldKey] ?? null : row.value,
  }));
  for (const [key, value] of Object.entries(changedValues)) {
    if (!merged.some((row) => row.fieldKey === key)) merged.push({ fieldKey: key, value });
  }
  await persistDerivedFields(instanceId, document, loaded.instance.variantKey, merged);
  /*
   * FORM_EDIT_TOUCHES_UPDATED_AT_ENABLED (batch G2; QA's live run part 2: the card's "Save changes" left updated_at
   * where it was). Edited with Pau's standing approval, 15 Nov 2026. A manager's save that writes any value moves the
   * form's updated_at, as F8's chat edits do (the touch trigger fires only on the instance row). The values are already
   * saved, so a failed touch is logged as a warning (the instance id only), never a failed save. Off: as before.
   */
  if ((Object.keys(changedValues).length > 0 || Object.keys(changedChecked).length > 0) && (await import("@/lib/config/chat-quality-flags")).formEditTouchesUpdatedAtEnabled()) {
    const { error } = await getSupabaseAdmin().from("form_instances").update({ updated_at: new Date().toISOString() }).eq("id", instanceId);
    if (error) console.warn(`instances: the save to form ${instanceId} was written, but its updated_at could not be moved.`);
  }
  /*
   * HR's edit of a waiting form is recorded in the approval history only (`recordHrEdit`), which only the creator and
   * HR read: the form's general history is served to every reader once it is approved, and naming HR there would tell
   * them it went through HR (owner, 23 Nov 2026).
   */
  /*
   * A SENT-BACK FORM THE MANAGER EDITS IS THEIR REPLY (owner, 24 Nov 2026: "yeh" to editing alone counting): recorded
   * in the approval history, and HR is told, whichever path saved it. Only a real change counts.
   */
  if (
    loaded.instance.hrApprovalState === "changes_requested" &&
    options.hrHistoryOnly !== true &&
    (Object.keys(changedValues).length > 0 || Object.keys(changedChecked).length > 0)
  ) {
    await (await import("./hr-approval")).recordSentBackEdit(loaded.instance, actor);
  }
  if (!hrEdit && options.hrHistoryOnly !== true) {
    await recordEvent(instanceId, "edited", actor, {
      fields: Object.keys(changedValues).length,
      groups: Object.keys(changedChecked).length,
      rejected: result.rejected,
      ...(options.via ? { via: options.via } : {}),
    });
  }

  return { rejected: result.rejected, values };
}

/**
 * The assistant's draft, after the guard.
 *
 * `filled_by: "ai"` is recorded on every value this writes, so Form Monitoring
 * can answer "did Ask Sunny write this, or did a manager?" per field rather
 * than per form.
 */
export async function applyAssistantDraft(
  instanceId: string,
  draft: Partial<DraftValues>,
  actor: string,
  provenance: Record<string, Record<string, unknown>> = {},
): Promise<{
  accepted: DraftValues;
  rejected: { key: string; reason: string }[];
  /** Policy-quoting keys the write refused for want of verified provenance. */
  policyRefused: string[];
}> {
  const loaded = await loadInstance(instanceId);
  if (!loaded) throw new Error("That form no longer exists.");
  if (loaded.instance.status !== "draft") {
    throw new Error("This form is finalized. Create a revision to change it.");
  }

  const document = parseFormDocument(loaded.version.document);
  const result = enforceResponsibilities(document, loaded.instance.variantKey, draft);
  // MSB CA: a draft must not cite a policy manual. Other forms are unchanged.
  result.values = scrubMsbCaDraft(document, loaded.instance.variantKey, result.values);

  /*
   * ==========================================================================
   * A POLICY QUOTATION WITHOUT VERIFIED PROVENANCE IS NEVER WRITTEN
   * ==========================================================================
   *
   * The caller is expected to have run `dropUngroundedPolicy` already, and the
   * route does. This runs anyway, at the write, because the previous version of
   * that route wrote first and filtered afterwards — and the filtering did not
   * work: it tried to blank the fields by writing empty strings, and
   * `enforceResponsibilities` drops empty strings, so the invented policy
   * quotation stayed in `form_instance_values`.
   *
   * The ordering is fixed upstream. This is what makes the property hold even
   * if a future caller gets the ordering wrong again: a `policyGrounded` field
   * reaches this table only with provenance that says it was verified. Absent
   * provenance is refusal.
   *
   * The refusals are reported on the event rather than swallowed, so "Ask Sunny
   * proposed a policy quotation and it was withheld" is visible in the audit
   * trail instead of the record simply never mentioning it.
   */
  const fields = fieldsForVariant(document, loaded.instance.variantKey);
  holdUnclearOfferPay(loaded.instance.templateKey, result);
  const refused = refuseUnverifiedPolicyValues(fields, result.values, provenance);
  /*
   * THE VERSION'S REQUIRED CLOSINGS, AT THE WRITE — after every guard, which
   * is the only place they can go: the narrative guard removes a sentence
   * naming corrective action or termination, so the Action Plan's closing is
   * put on here, by code, on whatever survived. See `required-closing.ts`.
   */
  const guarded = {
    ...refused,
    values: withOfferPayLine(loaded.instance.templateKey, applyRequiredClosings(document, loaded.instance.variantKey, refused.values, { terminationTicked: terminationTicked(loaded, draft.checked) })),
  };

  await writeValues(
    instanceId,
    { values: guarded.values, checked: result.checked },
    "ai",
    provenance,
  );
  await recordEvent(instanceId, "drafted", actor, {
    fields: Object.keys(guarded.values),
    rejected: result.rejected,
    ...(guarded.refused.length > 0 ? { policyRefused: guarded.refused } : {}),
  });

  return {
    accepted: { values: guarded.values, checked: result.checked },
    rejected: result.rejected,
    policyRefused: guarded.refused,
  };
}

/**
 * ============================================================================
 * A REVISION OF A DRAFT, REQUESTED IN CHAT
 * ============================================================================
 *
 * The keys in `draft` are written exactly as `applyAssistantDraft` writes them
 * — the assistant's guard, `filled_by: "ai"`. The keys in `cleared` are
 * emptied, and only because the manager asked for that field to be removed;
 * `chat-revision.ts` decides that, and this refuses any key the assistant
 * could not have written in the first place.
 *
 * EVERY OTHER VALUE ON THE FORM IS LEFT EXACTLY AS IT IS, by construction:
 * the upsert names only these keys. That is what a redraft lost before — it
 * was a new form, drafted from scratch.
 */
export async function applyAssistantRevision(
  instanceId: string,
  draft: Partial<DraftValues>,
  cleared: readonly string[],
  actor: string,
): Promise<{ accepted: DraftValues; cleared: string[]; rejected: { key: string; reason: string }[] }> {
  const loaded = await loadInstance(instanceId);
  if (!loaded) throw new Error("That form no longer exists.");
  if (loaded.instance.status !== "draft") {
    throw new Error("This form is finalized. Create a revision to change it.");
  }

  const document = parseFormDocument(loaded.version.document);
  const result = enforceResponsibilities(document, loaded.instance.variantKey, draft);
  result.values = scrubMsbCaDraft(document, loaded.instance.variantKey, result.values);
  const fields = fieldsForVariant(document, loaded.instance.variantKey);
  holdUnclearOfferPay(loaded.instance.templateKey, result);
  const refused = refuseUnverifiedPolicyValues(fields, result.values, {});
  // A redraft keeps the version's required closings, exactly as a first draft does.
  const guarded = {
    ...refused,
    values: withOfferPayLine(loaded.instance.templateKey, applyRequiredClosings(document, loaded.instance.variantKey, refused.values, { terminationTicked: terminationTicked(loaded, draft.checked) })),
  };

  const writable = new Set([
    ...draftableFields(document, loaded.instance.variantKey).map((field) => field.key),
    ...draftableCheckboxGroups(document, loaded.instance.variantKey).map((group) => group.key),
  ]);
  const groupKeys = new Set(
    checkboxGroupsForVariant(document, loaded.instance.variantKey).map((group) => group.key),
  );
  const emptied = cleared.filter(
    (key) => writable.has(key) && !(key in guarded.values) && !(key in result.checked),
  );

  await writeValues(instanceId, { values: guarded.values, checked: result.checked }, "ai");
  if (emptied.length > 0) {
    /*
     * A FIELD EMPTIED ON THE MANAGER'S REQUEST WAS NOT WRITTEN BY THEM. This
     * used to be stamped `manager`, so the record said the manager authored a
     * value — an empty one — that the app had written. It is the app's write,
     * made because they asked, and the provenance says exactly that.
     */
    await writeValues(
      instanceId,
      {
        values: Object.fromEntries(emptied.filter((key) => !groupKeys.has(key)).map((key) => [key, ""])),
        checked: Object.fromEntries(emptied.filter((key) => groupKeys.has(key)).map((key) => [key, []])),
      },
      "system",
      Object.fromEntries(emptied.map((key) => [key, { source: "cleared_on_request", via: "chat_revision" }])),
    );
  }
  await recordEvent(instanceId, "drafted", actor, {
    revision: true,
    fields: [...Object.keys(guarded.values), ...Object.keys(result.checked)],
    cleared: emptied,
    rejected: result.rejected,
  });

  return {
    accepted: { values: guarded.values, checked: result.checked },
    cleared: emptied,
    rejected: result.rejected,
  };
}

/**
 * Thrown when a policy-dependent form is finalized without anybody having
 * verified its policy, and without the manager saying they did it themselves.
 *
 * A TYPED ERROR rather than a boolean return, because every caller has to
 * handle it: the route turns it into a 409 the browser can open a dialog on,
 * and a caller that forgot would otherwise report success on a form that was
 * never finalized.
 */
export class UnverifiedPolicyError extends Error {
  readonly fields: string[];

  constructor(fields: string[], message: string = POLICY_ACKNOWLEDGEMENT_MESSAGE) {
    super(message);
    this.name = "UnverifiedPolicyError";
    this.fields = fields;
  }
}


/** Thrown when somebody but HR writes to a form waiting for HR approval. */
export class HeldForHrError extends Error {
  readonly code = HELD_FOR_HR;
  constructor() {
    super("This form is waiting for HR approval. The person who started it, whoever sent it, or HR can change it on the form itself; HR sees the changes.");
    this.name = "HeldForHrError";
  }
}

/** Thrown when a field the version marks `required` is blank at Finalize. See `required-fields.ts`. */
export class RequiredFieldsBlankError extends Error {
  readonly fields: { key: string; label: string }[];

  constructor(fields: { key: string; label: string }[], message: string = requiredFieldsMessage(fields)) {
    super(message);
    this.name = "RequiredFieldsBlankError";
    this.fields = fields;
  }
}

export interface FinalizeOptions {
  /**
   * The manager has been shown the unverified-policy warning and chosen to
   * continue. Recorded on the event; never inferred, and never defaulted true.
   */
  readonly acknowledgeUnverifiedPolicy?: boolean;
  /**
   * HR approving a form that waits for them (`hr-approval.ts`): the only way a held form is finalized, and the
   * update marks it approved in the same write.
   */
  readonly fromHrApproval?: boolean;
  /** With `fromHrApproval`: the HR account that approved, stored on the form's private approval columns only. */
  readonly hrDecidedBy?: string;
  /**
   * FOLLOW_UP_DATE_REQUIRED_ENABLED (HR, 9 Dec 2026): the follow-up date this Finalize (or send for approval) would save.
   * Absent: not checked (HR's approval keeps the date the manager sent).
   */
  readonly followUpDate?: string | null;
}

/**
 * WHAT FINALIZE CHECKS BEFORE IT FREEZES ANYTHING: required fields, and an unverified policy the manager has not
 * acknowledged. Shared with "Finalize and send for approval" (`hr-approval.ts`), so a form sent to HR has passed exactly
 * what Finalize would have asked of it, while the manager can still fix it.
 */
export function finalizePreflight(
  before: LoadedInstance,
  options: FinalizeOptions = {},
): { unverified: string[]; blankPolicy: string[] } {
  /*
   * FOLLOW_UP_DATE_REQUIRED_ENABLED (HR, 9 Dec 2026: "the manager submitting either the corrective action or the exit form
   * they should always be the one to put in the follow-up date"): a Corrective Action, exit form or offer letter with no
   * follow-up date is refused like a blank required field, before the policy acknowledgement, and in the same refusal
   * as any blank field. See `follow-up-required.ts`.
   */
  const followUpMissing =
    followUpDateRequiredEnabled() && options.followUpDate !== undefined ? missingFollowUpDate(before.instance, options.followUpDate) : null;
  if (followUpMissing) {
    try {
      finalizePreflight(before, { ...options, followUpDate: undefined });
    } catch (error) {
      if (error instanceof RequiredFieldsBlankError) {
        throw new RequiredFieldsBlankError([...error.fields, followUpMissing.field], `${error.message} ${followUpMissing.message}`);
      }
      if (!(error instanceof UnverifiedPolicyError)) throw error;
    }
    throw new RequiredFieldsBlankError([followUpMissing.field], followUpMissing.message);
  }
  // A required field left blank is refused while the record is still a draft the manager can fix.
  /*
   * ALL_FIELDS_REQUIRED_ENABLED (Pau, 25 Nov 2026): every field the creator fills, not only the ones a version marks
   * `required`; the Re-Evaluation section only on a re-evaluation. See `required-fields.ts` blankBeforeSubmission.
   */
  /*
   * EXIT_ALL_FIELDS_REQUIRED_ENABLED holds the exit form to it on its own (Pau, 25 Nov 2026: "every field must be
   * completed or the form will not submit to HR"). With either flag, its Permanent Address must also be a full mailing
   * address with the ZIP (`exit-submission-rules.ts`).
   */
  const exitForm = isExitDocument(parseFormDocument(before.version.document), before.instance.variantKey);
  if (allFieldsRequiredEnabled() || (exitForm && exitAllFieldsRequiredEnabled())) {
    const blank = blankBeforeSubmission(parseFormDocument(before.version.document), before.instance.variantKey, before.values, {
      reEvaluation: before.events.some((event) => event.kind === "created" && event.detail?.kind === "reevaluated"),
      variant: variantsOf(before.version).find((entry) => entry.key === before.instance.variantKey) ?? null,
    });
    if (blank.length > 0) throw new RequiredFieldsBlankError(blank, blankBeforeSubmissionMessage(blank));
  }
  if (exitForm && (allFieldsRequiredEnabled() || exitAllFieldsRequiredEnabled())) {
    const incomplete = exitSubmissionProblems(parseFormDocument(before.version.document), before.instance.variantKey, before.values);
    if (incomplete.length > 0) throw new RequiredFieldsBlankError(incomplete, PERMANENT_ADDRESS_INCOMPLETE_MESSAGE);
  }
  const msbDocument = parseFormDocument(before.version.document);
  if (isMsbCaDocument(msbDocument, before.instance.variantKey)) {
    const formDate = before.values.find((row) => row.fieldKey === "form_date")?.value || before.instance.formDate;
    const msb = msbCaSubmissionIssue(msbDocument, before.instance.variantKey, before.values, formDate);
    if (msb) throw new RequiredFieldsBlankError(msb.fields, msb.message);
  }
  // An offer letter with the two pay boxes: exactly one, holding an amount (HR, 9 Dec 2026; `offer-pay-boxes.ts`).
  const offerPay = offerPaySubmissionIssue(parseFormDocument(before.version.document), before.values);
  if (offerPay) throw new RequiredFieldsBlankError(offerPay.fields, offerPay.message);
  const blankRequired = !requiredFieldsAtFinalizeEnabled() ? [] : blankRequiredFields(parseFormDocument(before.version.document), before.instance.variantKey, before.values);
  if (blankRequired.length > 0) throw new RequiredFieldsBlankError(blankRequired);

  const unverifiedFields = unverifiedPolicyFields(
    parseFormDocument(before.version.document),
    before.instance.variantKey,
    before.values,
  );
  const unverified = unverifiedFields.map((field) => field.key);
  // POLICY_GATE_NONBLOCKING_ENABLED: a blank policy field is not held for, but the record says it was blank (empty when off).
  const blankPolicy = blankPolicyFields(parseFormDocument(before.version.document), before.instance.variantKey, before.values).map(
    (field) => field.key,
  );

  if (unverified.length > 0 && options.acknowledgeUnverifiedPolicy !== true) {
    throw new UnverifiedPolicyError(unverified, policyAcknowledgementWording(unverifiedFields, before.events, Boolean(before.instance.revisesInstanceId))
        .message);
  }
  return { unverified, blankPolicy };
}

/**
 * "FOR THE BOX WITH PREVIOUS COACHING/CA, IF NONE FOUND ADD N/A" (Pau, 25 Nov 2026; ALL_FIELDS_REQUIRED_ENABLED). At
 * Finalize and at "Finalize and send for approval", a Corrective Action whose history box is still blank — no step the
 * manager stated, no form on file the draft found — is written "N/A" by the app, with provenance saying so, rather than
 * refused. Anything already in the box is left exactly as it is. Returns the form as it now stands.
 */
export async function fillNoPriorActionsFound(before: LoadedInstance, actor: string): Promise<LoadedInstance> {
  if (!allFieldsRequiredEnabled() || !editableDraftNow(before.instance)) return before;
  const onForm = fieldsForVariant(parseFormDocument(before.version.document), before.instance.variantKey).some(
    (field) => field.key === PRIOR_ACTIONS_KEY,
  );
  if (!onForm) return before;
  if ((before.values.find((row) => row.fieldKey === PRIOR_ACTIONS_KEY)?.value ?? "").trim() !== "") return before;
  /*
   * NOT WHEN THE FORMS ON FILE COULD NOT BE READ (audit, 28 Nov 2026): "N/A" says nothing was found, and nothing was
   * looked at. The box stays blank, so the submission check names it and the manager fills it in.
   */
  if (priorFormsWereUnavailable(before)) return before;
  await writeValues(before.instance.id, { values: { [PRIOR_ACTIONS_KEY]: NO_PRIOR_ACTIONS_FOUND }, checked: {} }, "system", {
    [PRIOR_ACTIONS_KEY]: { source: "no_prior_actions_found" },
  });
  await recordEvent(before.instance.id, "drafted", actor, { noPriorActionsFound: [PRIOR_ACTIONS_KEY] });
  return (await loadInstance(before.instance.id)) ?? before;
}

/** Whether a draft of this form could not read the forms on file (`prior-forms-unavailable.ts`). */
export function priorFormsWereUnavailable(loaded: Pick<LoadedInstance, "events">): boolean {
  return loaded.events.some((event) => event.kind === "drafted" && Array.isArray(event.detail?.priorFormsUnavailable));
}

export async function finalizeInstance(
  instanceId: string,
  actor: string,
  followUpDate: string | null,
  options: FinalizeOptions = {},
): Promise<InstanceRow> {
  /*
   * ==========================================================================
   * THE CHECK HAPPENS BEFORE THE UPDATE, WHICH IS THE WHOLE POINT
   * ==========================================================================
   *
   * Finalizing freezes an HR record: the database refuses later edits and the
   * only way back is a revision. So a form that should have prompted for an
   * acknowledgement must not be frozen and then complained about — the refusal
   * has to arrive while the record is still a draft the manager can act on.
   *
   * IT IS NOT A BLOCK. A manager who has read the manual themselves passes
   * `acknowledgeUnverifiedPolicy` and files today; what changes is that the
   * record then says who decided that. See `policy-verification.ts`.
   */
  let before = await loadInstance(instanceId);
  if (!before) throw new Error("That form no longer exists.");
  if (await persistDerivedFields(instanceId, parseFormDocument(before.version.document), before.instance.variantKey, before.values)) {
    before = (await loadInstance(instanceId)) ?? before;
  }
  // A form waiting for HR is finalized only by HR's approval.
  // While the hold is live (flag on, an approver exists); otherwise the creator's Finalize finalizes it, clearing the state.
  if (heldForHr(before.instance.hrApprovalState) && options.fromHrApproval !== true && (await hrHoldLive())) {
    throw new HeldForHrError();
  }
  const checked = options.fromHrApproval === true ? before : await fillNoPriorActionsFound(before, actor);
  // The follow-up date is checked on the manager's Finalize; HR's approval keeps the one sent with the form.
  const { unverified, blankPolicy } = finalizePreflight(checked, options.fromHrApproval === true ? options : { ...options, followUpDate });

  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("form_instances")
    .update({
      status: "finalized",
      finalized_at: new Date().toISOString(),
      follow_up_date: followUpDate,
      /*
       * HR APPROVAL: approved in the same write that finalizes it. A form HR sent back or rejected that is finalized
       * without them (only possible with FORMS_HR_APPROVAL_ENABLED off) leaves the approval flow, so it is not hidden
       * as still waiting.
       */
      ...(options.fromHrApproval === true
        ? { hr_approval_state: "approved", hr_approval_decided_at: new Date().toISOString(), hr_approval_decided_by: options.hrDecidedBy ?? actor }
        : before.instance.hrApprovalState && before.instance.hrApprovalState !== "approved"
          ? { hr_approval_state: null }
          : {}),
    })
    .eq("id", instanceId)
    .eq("status", "draft")
    .select("id")
    .single();
  if (error || !data) throw new Error(`Could not finalize the form: ${error?.message}`);

  const loaded = await loadInstance(instanceId);
  if (!loaded) throw new Error("The finalized form could not be read back.");

  /*
   * ==========================================================================
   * WHAT THE RECORD SAYS ABOUT ITS OWN POLICY, AT THE MOMENT OF APPROVAL
   * ==========================================================================
   *
   * `refuseUnverifiedPolicyValues` means Ask Sunny cannot write a policy value
   * it did not retrieve — so an unverified one on a finalized form is,
   * necessarily, a PERSON'S. That is a legitimate thing for a manager to do
   * and a material fact about the record, and the `finalized` event used to
   * carry only the follow-up date. Six months later, "was this policy
   * reference checked against the manual, or typed from memory?" had no
   * answer.
   *
   * TWO KEYS, DELIBERATELY. `unverifiedPolicy` is a fact read off the stored
   * rows; `policyVerificationOverride` is a DECISION a named person made after
   * being shown the warning. Collapsing them would lose which of the two an
   * auditor is looking at.
   *
   * The per-value record — `filled_by` and `provenance` on each row — is
   * untouched and remains the finer-grained answer.
   */
  await recordEvent(instanceId, "finalized", actor, {
    followUpDate,
    ...(unverified.length > 0
      ? { unverifiedPolicy: unverified, policyVerificationOverride: true }
      : {}),
    /* POLICY_GATE_NONBLOCKING_ENABLED: the audit trail of a policy left blank at approval (never set with the flag off). */
    ...(blankPolicy.length > 0 ? { policyBlankAtFinalize: true, blankPolicy } : {}),
  });
  // A revision, finalized, replaces the form it revises — see `reviseInstance`.
  await supersedeRevised(loaded, actor);
  return loaded.instance;
}

export async function markExported(instanceId: string, actor: string): Promise<void> {
  const supabase = getSupabaseAdmin();
  const { error } = await supabase
    .from("form_instances")
    .update({ exported_at: new Date().toISOString() })
    .eq("id", instanceId);
  if (error) throw new Error(`Could not record the export: ${error.message}`);
  await recordEvent(instanceId, "exported", actor);
}

/** The manager's reason and the revision's number, recorded on the revision's `created` event. */
export interface ReviseOptions {
  readonly reason?: string;
  readonly revisionNumber?: number;
}

/**
 * A revision, or the re-evaluation stage of an EPP.
 *
 * The new form copies the old one's values and its follow-up, and points back
 * at it, so the DMIT lifecycle — review, plan, follow-up, re-evaluation —
 * reads as one history instead of unrelated documents that happen to share a
 * name. The original stays exactly as it was finalized.
 *
 * ============================================================================
 * THE ORIGINAL IS REPLACED WHEN THE REVISION IS FINALIZED, NOT BEFORE
 * ============================================================================
 *
 * Opening a revision used to mark the original `revised` on the spot, so a
 * draft opened by mistake — and then deleted — left a finalized record
 * marked as replaced by nothing. Now opening the draft changes nothing about
 * the original; `finalizeInstance` marks it `revised` when the revision is
 * finalized. Deleting the draft is therefore a complete undo.
 *
 * ONE OPEN REVISION AT A TIME. Asking again while a revision is still a draft
 * returns that draft rather than forking a second one.
 *
 * WHY, AND WHICH REVISION (`FORM_REVISIONS_ENABLED`). The caller may pass the
 * manager's reason for the edit and the revision's number in its chain; both
 * go on the revision's `created` event. Neither is passed with the flag off,
 * and the event is then exactly what it always was.
 */
export async function reviseInstance(
  instanceId: string,
  actor: string,
  kind: "revised" | "reevaluated",
  options: ReviseOptions = {},
): Promise<InstanceRow> {
  const supabase = getSupabaseAdmin();
  const loaded = await loadInstance(instanceId);
  if (!loaded) throw new Error("That form no longer exists.");
  if (loaded.instance.status === "revised") {
    throw new Error("That form has already been revised.");
  }
  const open = await findOpenRevision(instanceId);
  if (open) return open;

  const version = await getCurrentVersion(loaded.instance.templateId);
  const { data, error } = await supabase
    .from("form_instances")
    .insert({
      template_id: loaded.instance.templateId,
      // A revision is filled against the CURRENT version, which may be newer
      // than the original's — and the original keeps pointing at its own.
      template_version_id: version?.id ?? loaded.instance.templateVersionId,
      variant_key: loaded.instance.variantKey,
      employee_name: loaded.instance.employeeName,
      employee_role: loaded.instance.employeeRole,
      location_id: loaded.instance.locationId,
      location_name: loaded.instance.locationName,
      created_by: actor,
      created_by_role: loaded.instance.createdByRole,
      source: loaded.instance.source,
      status: "draft",
      revises_instance_id: loaded.instance.id,
      // The form's date, not the day it is reopened (the column defaults to today).
      form_date: loaded.instance.formDate,
      /*
       * THE FOLLOW-UP COMES WITH IT. While this is a draft the original still
       * carries the tracking (see `followUpState`), so nothing is counted
       * twice; once it is finalized, this one does.
       */
      follow_up_date: loaded.instance.followUpDate,
      followed_up_at: loaded.instance.followedUpAt,
      followed_up_by: loaded.instance.followedUpBy,
      // And its owner, only when one was named (the column exists once 20261127003000 is applied).
      ...(loaded.instance.followUpOwner ? { follow_up_owner: loaded.instance.followUpOwner } : {}),
    })
    .select("id")
    .single();
  /*
   * TWO PRESSES AT ONCE. Both can pass the open-revision check above before
   * either inserts. The partial unique index on `revises_instance_id` (open
   * drafts only) refuses the second insert; that press gets the revision the
   * first one opened.
   */
  if (error?.code === UNIQUE_VIOLATION) {
    const raced = await findOpenRevision(instanceId);
    if (raced) return raced;
  }
  if (error || !data) throw new Error(`Could not open the revision: ${error?.message}`);

  const carried = loaded.values.filter((value) => value.filledBy !== "signature");
  const rows = carried.map((value) => ({
    instance_id: data.id,
    field_key: value.fieldKey,
    value: value.value,
    checked: value.checked,
    filled_by: value.filledBy,
    provenance: value.provenance,
  }));

  /*
   * ==========================================================================
   * A REVISION ONTO A NEWER VERSION KEEPS WHAT THE ORIGINAL SAID
   * ==========================================================================
   *
   * The revision is filled against the CURRENT version, so a Corrective
   * Action filed on revision 4 is revised onto revision 5 — where its two
   * previous-action lines are one list, and its Action Plan has a required
   * closing. The original is untouched; on the revision:
   *
   *   the two old lines are carried into the new list as one entry, when the
   *   new version has the list and the original had something on those lines
   *   (the old rows are carried too, as every value always was);
   *   a carried value gets any closing the NEW version requires — replacing,
   *   never doubling, the older wording it supersedes (`required-closing.ts`);
   *   a Corrective Action plan Ask Sunny built is rebuilt by the new
   *   version's rules (`ca-action-plan.ts`).
   */
  if (version) {
    const target = parseFormDocument(version.document);
    const targetKeys = new Set(
      fieldsForVariant(target, loaded.instance.variantKey).map((field) => field.key),
    );
    const byKey = new Map(rows.map((row) => [row.field_key, row]));
    /*
     * A TYPE OF OFFENSE TICK ON A BOX THE NEWER VERSION REPLACED (Corrective
     * Action revision 7; Pau, 4 Nov 2026, option A). Only "Edit as new draft"
     * onto a NEWER version: Tardiness/Leaving Early and Absenteeism become
     * Attendance Policy, Under Performance and Violation of Company Policies
     * the Standards of Conduct, and an old Other write-in ticks Other. The
     * original is not touched. Behind CA_SALES_POLICY_ENABLED; off, the rows
     * are carried exactly as before. See `offense-keys.ts`.
     */
    if (caSalesPolicyEnabled() && version.id !== loaded.instance.templateVersionId) {
      const offered =
        checkboxGroupsForVariant(target, loaded.instance.variantKey)
          .find((group) => group.key === "offense_type")
          ?.options.map((option) => option.key) ?? [];
      const offense = byKey.get("offense_type");
      const other = byKey.get("other_offense");
      const wanted = [
        ...(offense?.checked ?? []),
        ...((other?.value ?? "").trim() !== "" && !targetKeys.has("other_offense") ? ["other"] : []),
      ];
      const mapped = offered.length > 0 ? offeredOffenseKeys(wanted, offered) : wanted;
      if (offense) offense.checked = mapped;
      else if (other && mapped.length > 0) {
        rows.push({
          instance_id: data.id,
          field_key: "offense_type",
          value: null,
          checked: mapped,
          filled_by: other.filled_by,
          provenance: { source: "carried_from_previous_version", fromKeys: ["other_offense"] } as Record<string, unknown>,
        });
      }
    }
    if (targetKeys.has(PRIOR_ACTIONS_KEY) && !(byKey.get(PRIOR_ACTIONS_KEY)?.value ?? "").trim()) {
      const legacyAction = byKey.get(LEGACY_PREVIOUS_ACTION_KEY);
      const legacyDate = byKey.get(LEGACY_PREVIOUS_ACTION_DATE_KEY);
      const combined = legacyPriorActions(legacyAction?.value, legacyDate?.value);
      if (combined) {
        const row = {
          instance_id: data.id,
          field_key: PRIOR_ACTIONS_KEY,
          value: combined,
          checked: [] as string[],
          filled_by: (legacyAction ?? legacyDate)!.filled_by,
          provenance: {
            source: "carried_from_previous_version",
            fromKeys: [LEGACY_PREVIOUS_ACTION_KEY, LEGACY_PREVIOUS_ACTION_DATE_KEY],
          } as Record<string, unknown>,
        };
        const existing = rows.findIndex((entry) => entry.field_key === PRIOR_ACTIONS_KEY);
        if (existing >= 0) rows[existing] = row;
        else rows.push(row);
      }
    }
    const textValues = Object.fromEntries(
      rows.flatMap((row) => (typeof row.value === "string" ? [[row.field_key, row.value]] : [])),
    );
    const closed = applyRequiredClosings(target, loaded.instance.variantKey, textValues, { terminationTicked: terminationTicked(loaded) });
    for (const row of rows) {
      if (typeof row.value === "string" && closed[row.field_key] !== row.value) {
        row.value = closed[row.field_key]!;
      }
    }

    /*
     * THE CORRECTIVE ACTION'S ACTION PLAN, BY ITS OWN RULES (`ca-action-plan.ts`).
     * Carried onto a NEWER version, a plan Ask Sunny built is rebuilt there,
     * from what the carried form says — so a plan built on an older revision
     * of the form reads exactly as the current one builds it (District Manager
     * feedback, 21 Oct 2026). A plan a person wrote, or one drafted before
     * plans were built, is theirs and is carried as it was, its closing
     * brought up to date above. On the SAME version the revision is a copy,
     * plan included, exactly as it was finalized.
     */
    const onNewerVersion = version.id !== loaded.instance.templateVersionId;
    const plan =
      onNewerVersion &&
      refreshedActionPlan({
        templateKey: loaded.instance.templateKey,
        document: target,
        variantKey: loaded.instance.variantKey,
        employeeName: loaded.instance.employeeName,
        values: rows.map((row) => ({
          fieldKey: row.field_key,
          value: row.value,
          checked: row.checked,
          filledBy: row.filled_by,
          provenance: row.provenance,
        })),
      });
    const twoSentencePlan =
      plan && actionPlanSentencesEnabled() ? { ...plan, value: collapseToTwoSentences(plan.value) } : plan;
    const planRow = twoSentencePlan ? rows.find((row) => row.field_key === twoSentencePlan.key) : undefined;
    if (twoSentencePlan && planRow) {
      planRow.value = twoSentencePlan.value;
      planRow.provenance = twoSentencePlan.provenance;
    }
  }

  if (rows.length > 0) {
    const { error: valueError } = await supabase.from("form_instance_values").insert(rows);
    if (valueError) throw new Error(`Could not carry the values over: ${valueError.message}`);
  }

  /*
   * The original is not touched — not its status, and not its history: it is
   * marked `revised`, with that event, when this is finalized. The revision's
   * own `created` event says what it was opened from.
   */
  await recordEvent(String(data.id), "created", actor, {
    revisionOf: instanceId,
    kind,
    ...(options.reason ? { reason: options.reason } : {}),
    ...(options.revisionNumber ? { revisionNumber: options.revisionNumber } : {}),
  });

  const revision = await loadInstance(String(data.id));
  if (!revision) throw new Error("The revision could not be read back.");
  return revision.instance;
}

/** The draft revision of this form still open, if there is one. */
export async function findOpenRevision(instanceId: string): Promise<InstanceRow | null> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("form_instance_overview")
    .select("*")
    .eq("revises_instance_id", instanceId)
    .eq("status", "draft")
    .order("created_at", { ascending: false })
    .limit(1);
  if (error) throw new Error(`Could not read the form's revisions: ${error.message}`);
  const row = (data ?? [])[0] as Record<string, unknown> | undefined;
  return row ? mapInstance(row) : null;
}

/**
 * A revision has just been finalized: the form it revises is now replaced.
 *
 * Only a FINALIZED original is moved, and only to `revised` — a status the
 * finalized-values guard treats exactly as it treats `finalized`, so not one
 * value on it can change. The `revised` event names the revision, which is
 * how a reader of the original finds what replaced it.
 */
async function supersedeRevised(revision: LoadedInstance, actor: string): Promise<void> {
  const originalId = revision.instance.revisesInstanceId;
  if (!originalId) return;
  const created = revision.events.find((event) => event.kind === "created");
  const kind = created?.detail?.kind === "reevaluated" ? "reevaluated" : "revised";

  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("form_instances")
    .update({ status: "revised" })
    .eq("id", originalId)
    .eq("status", "finalized")
    .select("id, follow_up_date, followed_up_at, followed_up_by, follow_up_owner");
  if (error) throw new Error(`Could not mark the original form as revised: ${error.message}`);
  if ((data ?? []).length === 0) return;
  await recordEvent(originalId, kind, actor, { revisionId: revision.instance.id });
  await carryFollowUpToRevision(revision.instance.id, (data ?? [])[0] as Record<string, unknown>);
}

/**
 * THE FOLLOW-UP TRACKED ON THE ORIGINAL GOES WITH IT (audit, 28 Nov 2026).
 *
 * A revision copies the follow-up once, when it is opened. While it is a draft (days, when it waits for HR) the
 * ORIGINAL carries the tracking, and that is where a manager marks the follow-up done or hands it to someone else.
 * Nothing carried that over, so when the revision went live the follow-up came back Overdue and the daily job rang a
 * fresh "Follow-up overdue" bell. Now: done on the original is done on the revision WHEN IT IS THE SAME FOLLOW-UP
 * (the revision kept the original's date; a revision that sets a new date is a new follow-up and stays open), and an
 * owner named on the original is kept when the revision names none. The revision's own choices are never overwritten.
 * Best effort: the revision is already final, so a failed carry is logged (ids only), never a failed finalize.
 */
async function carryFollowUpToRevision(revisionId: string, original: Record<string, unknown> | undefined): Promise<void> {
  if (!original) return;
  const supabase = getSupabaseAdmin();
  const done = typeof original.followed_up_at === "string" ? original.followed_up_at : null;
  const date = typeof original.follow_up_date === "string" ? original.follow_up_date : null;
  const owner = typeof original.follow_up_owner === "string" && original.follow_up_owner ? original.follow_up_owner : null;
  if (done && date) {
    const { error } = await supabase
      .from("form_instances")
      .update({ followed_up_at: done, followed_up_by: original.followed_up_by ?? null })
      .eq("id", revisionId)
      .eq("follow_up_date", date)
      .is("followed_up_at", null);
    if (error) console.warn(`instances: the follow-up done on the original could not be carried to revision ${revisionId}.`);
  }
  if (owner) {
    const { error } = await supabase
      .from("form_instances")
      .update({ follow_up_owner: owner })
      .eq("id", revisionId)
      .is("follow_up_owner", null);
    if (error) console.warn(`instances: the follow-up owner could not be carried to revision ${revisionId}.`);
  }
}

/** Variants a form may be printed as, from its own version. */
export function variantsOf(version: TemplateVersionRow) {
  return parseFormVariants(version.variants);
}

/* ------------------------------------------------------------- removing --- */

/**
 * THE MARKER THAT MAKES A RECORD IDENTIFIABLY SYNTHETIC.
 *
 * `demoActor` in `lib/forms/access.ts` stamps every row created without a
 * verified identity as `demo:<role>:<name>`, so the prefix is PROVENANCE — a
 * fact about how the row was made, written by the server at the time.
 *
 * A name ending "(test)" is NOT provenance. Anybody can be called that, and a
 * real employee whose record happened to match would be destroyed by a sweep
 * keyed on it. So the bulk cleanup keys on this prefix and nothing else.
 */
export const DEMO_ACTOR_PREFIX = "demo:";

/** True when the row carries explicit demo provenance. */
export function isDemoInstance(instance: Pick<InstanceRow, "createdBy">): boolean {
  return instance.createdBy.startsWith(DEMO_ACTOR_PREFIX);
}

export class InstanceProtectedError extends Error {}

/**
 * Deletes a form outright, values and events with it.
 *
 * A DRAFT, for anybody the caller's route has authorized. A FINALIZED form only
 * when the caller passes `allowFinalized`, and only the live finalized form: the
 * route passes it for an administrator (Pau, 24 Nov 2026: "why can't delete? in
 * bubbles" on a finalized Corrective Action; answer: administrators can). Nothing
 * else passes it: not the chat, not the agent loop, not the bulk delete, not the
 * demo sweep, so they still refuse a finalized form.
 *
 * A form that was REPLACED by a newer version (`revised`) is deleted only with
 * `allowFinalized` too (the named account, Pau, 26 Nov 2026): it is the older
 * half of a chain, and the newer version's link back to it is set to null. Deleting the newer version is allowed, and puts the
 * older one back to `finalized` (`restorePredecessor`) so the chain is not left
 * pointing at nothing.
 *
 * A deleted finalized form is not silent: the BEFORE DELETE trigger writes the
 * deletion record (who, role, how, when, and a snapshot of the form and its
 * values) into `form_instance_deletions`, which nobody can change. The values go
 * by CASCADE; the guard that freezes a finalized form's values does not stop it,
 * because the form is already gone when the cascade runs (checked on Postgres 16).
 * A revision pointing at this row has its `revises_instance_id` set to null.
 */
export async function deleteInstance(
  id: string,
  by?: DeletionActor,
  options: { allowFinalized?: boolean } = {},
): Promise<InstanceRow> {
  const supabase = getSupabaseAdmin();

  const { data: row, error: readError } = await supabase
    .from("form_instance_overview")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (readError) throw new Error(`Could not read that form: ${readError.message}`);
  if (!row) throw new Error("That form no longer exists.");

  const instance = mapInstance(row);
  /*
   * The named account (FINALIZED_FORM_DELETE_EMAILS → `allowFinalized`) may delete an older version too (Pau, 26 Nov
   * 2026, with a screenshot of rows marked "revised" that had no "…": "i cant still dlete some of it"). The newer
   * version stays; its `revises_instance_id` is set to null by the foreign key, and the deletion is recorded as for any
   * other form. Everybody else is still refused.
   */
  if (instance.status === "revised" && !options.allowFinalized) {
    throw new InstanceProtectedError(
      "This form was replaced by a newer version, so it cannot be deleted. Finalized forms are kept on file. Delete the newer version instead, if that is what you mean.",
    );
  }
  if (instance.status !== "draft" && !options.allowFinalized) {
    throw new InstanceProtectedError(
      `This form is ${instance.status}, so it cannot be deleted. Finalized forms are kept on file; only an administrator can delete one.`,
    );
  }

  await stampDeletion([id], by);
  const { error } = await supabase.from("form_instances").delete().eq("id", id);
  if (error) throw new Error(`Could not delete that form: ${error.message}`);
  if (instance.status === "finalized") await restorePredecessor(instance);
  return instance;
}

/**
 * A finalized revision was deleted: the form it replaced is the live one again.
 *
 * Only an original that is `revised` AND whose latest `revised` / `reevaluated`
 * event names the deleted revision is moved back, and only to `finalized` (the
 * values were never writable in between). A failure here is logged, not thrown:
 * the delete the administrator confirmed has happened, and the older form is
 * still on file, still readable and still frozen.
 */
async function restorePredecessor(deleted: InstanceRow): Promise<void> {
  const originalId = deleted.revisesInstanceId;
  if (!originalId) return;
  try {
    const original = await loadInstance(originalId);
    if (!original || original.instance.status !== "revised") return;
    const replacedBy = [...original.events]
      .reverse()
      .find((event) => event.kind === "revised" || event.kind === "reevaluated")?.detail?.revisionId;
    if (replacedBy !== deleted.id) return;
    const { error } = await getSupabaseAdmin()
      .from("form_instances")
      .update({ status: "finalized" })
      .eq("id", originalId)
      .eq("status", "revised");
    if (error) throw new Error(error.message);
  } catch (error) {
    console.error("forms: the earlier version could not be put back to finalized after its revision was deleted", {
      originalId,
      reason: error instanceof Error ? error.message : "unknown",
    });
  }
}

/**
 * WHO DELETED A FORM, AND HOW (board f066, Pau approved 20 Nov 2026).
 *
 * Every delete of a `form_instances` row is recorded by a BEFORE DELETE trigger in `form_instance_deletions`, an
 * append-only table (`20261120001000_form_instance_deletions.sql`), whatever path made it. The app's own deletes
 * say who and how by stamping the row just before (`deletion_requested_*`): Postgres is reached one HTTP request at a
 * time, so the stamp is how the acting user reaches the trigger. A delete without a stamp is still recorded, as
 * `other`.
 */
export interface DeletionActor {
  /** The app user (`FormsActor.id`, or the loop's `actor.subject`). */
  id: string;
  role: string | null;
  via: "route" | "chat" | "agent_loop" | "demo_sweep";
}

/**
 * Stamps the rows about to be deleted. Best-effort and said: a failed stamp (the migration not yet applied, a
 * network fault) never stops a delete the manager asked for. The trigger then records it without the user, and
 * the log says why.
 */
async function stampDeletion(ids: readonly string[], by: DeletionActor | undefined): Promise<void> {
  if (!by || ids.length === 0) return;
  const { error } = await getSupabaseAdmin()
    .from("form_instances")
    .update({
      deletion_requested_by: by.id,
      deletion_requested_role: by.role,
      deletion_requested_via: by.via,
      deletion_requested_at: new Date().toISOString(),
    })
    .in("id", [...ids]);
  if (error) console.error("forms: the deletion stamp was not written; the delete is recorded without its user", { reason: error.message, via: by.via });
}

export interface DemoSweep {
  /** Demo drafts, which a sweep may delete. */
  deletable: InstanceRow[];
  /**
   * Demo forms that were finalized. Counted and reported, never deleted — the
   * rule about signed documents does not bend because the document is
   * synthetic.
   */
  protected: InstanceRow[];
}

/** What a demo sweep would do, without doing any of it. */
export async function findDemoInstances(): Promise<DemoSweep> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("form_instance_overview")
    .select("*")
    .like("created_by", `${DEMO_ACTOR_PREFIX}%`)
    .order("created_at", { ascending: false });
  if (error) throw new Error(`Could not look for demo forms: ${error.message}`);

  const rows = (data ?? []).map(mapInstance);
  return {
    deletable: rows.filter((row) => row.status === "draft"),
    protected: rows.filter((row) => row.status !== "draft"),
  };
}

/**
 * Deletes every demo DRAFT.
 *
 * Two guards, because this is the one destructive action that runs without
 * somebody naming the row:
 *
 *   the query filters on the `demo:` provenance prefix AND on draft status, so
 *   a real record cannot be selected even by mistake;
 *
 *   the caller passes the count it showed the person, and a mismatch aborts.
 *   If a form was finalized between the confirmation dialog and the click, the
 *   sweep refuses rather than deleting a different set than was agreed to.
 */
export async function deleteDemoInstances(expected: number, by?: DeletionActor): Promise<{ deleted: number }> {
  const sweep = await findDemoInstances();
  if (sweep.deletable.length !== expected) {
    throw new InstanceProtectedError(
      `The list changed: ${sweep.deletable.length} demo draft${sweep.deletable.length === 1 ? "" : "s"} to remove, not ${expected}. Nothing was deleted — reload and try again.`,
    );
  }
  if (sweep.deletable.length === 0) return { deleted: 0 };

  await stampDeletion(sweep.deletable.map((row) => row.id), by);
  const supabase = getSupabaseAdmin();
  const { error } = await supabase
    .from("form_instances")
    .delete()
    .in("id", sweep.deletable.map((row) => row.id))
    .like("created_by", `${DEMO_ACTOR_PREFIX}%`)
    .eq("status", "draft");
  if (error) throw new Error(`Could not delete the demo forms: ${error.message}`);
  return { deleted: sweep.deletable.length };
}

/* ---------------------------------------------------- follow-up tracking --- */

/**
 * FOLLOW-UP WRITES DO NOT TOUCH THE DOCUMENT.
 *
 * Everything below updates `form_instances` only, and only its follow-up
 * columns. It never writes `form_instance_values`, so
 * `forms_guard_finalized_values()` is not involved and a finalized form stays
 * finalized and immutable while its follow-up is scheduled, moved and
 * completed. That separation is the entire point of tracking follow-ups as
 * metadata rather than as fields on the form.
 */

/**
 * ISO `yyyy-mm-dd`, and a real day in a real month.
 *
 * The shape alone is not enough, and `Date.parse` is not enough either:
 * `Date.parse("2026-02-30T00:00:00Z")` SUCCEEDS and silently rolls forward to
 * 2 March. A form would then be scheduled for a date nobody chose — or, since
 * Postgres refuses `2026-02-30` outright, fail with a database error instead of
 * a sentence. So the parts are reassembled and required to round-trip, which is
 * the same rule the reporting parser applies to a period marker.
 */
function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const built = new Date(Date.UTC(year, month - 1, day));
  return built.toISOString().slice(0, 10) === value;
}

export class FollowUpError extends Error {}

/**
 * Sets or moves the follow-up date.
 *
 * The event kind distinguishes the two, because they are different facts about
 * how a form was managed: `follow_up_started` says somebody decided to track
 * it, `follow_up_date_changed` says somebody moved a commitment. The detail
 * carries both dates so the history answers "what was it before".
 */
export async function setFollowUpDate(
  id: string,
  date: string,
  actor: string,
): Promise<InstanceRow> {
  if (!isCalendarDate(date)) {
    throw new FollowUpError("A follow-up date must be a real calendar date.");
  }

  const before = await readInstance(id);
  if (before.followedUpAt) {
    throw new FollowUpError(
      "This follow-up is already marked complete. Reopen it before changing the date.",
    );
  }
  if (before.followUpDate === date) return before;

  const supabase = getSupabaseAdmin();
  const { error } = await supabase
    .from("form_instances")
    .update({ follow_up_date: date })
    .eq("id", id);
  if (error) throw new Error(`Could not set the follow-up date: ${error.message}`);

  await recordEvent(
    id,
    before.followUpDate ? "follow_up_date_changed" : "follow_up_started",
    actor,
    { from: before.followUpDate, to: date },
  );
  return readInstance(id);
}

/**
 * Hands the follow-up to someone else, or back to the creator (`ownerId` null). Who may own it is decided by the
 * caller (`assignFollowUpOwner` in `follow-up-owner.ts`, the one path the route and the AI take); this only writes it
 * and records `follow_up_owner_changed` with the accounts before and after. Naming the creator stores null: the
 * creator is the owner when nobody else is.
 */
export async function setFollowUpOwner(id: string, ownerId: string | null, actor: string): Promise<InstanceRow> {
  const before = await readInstance(id);
  const next = ownerId && ownerId !== before.createdBy ? ownerId : null;
  if (before.followUpOwner === next) return before;

  const supabase = getSupabaseAdmin();
  const { error } = await supabase.from("form_instances").update({ follow_up_owner: next }).eq("id", id);
  if (error) throw new Error(`Could not set who owns the follow-up: ${error.message}`);

  await recordEvent(id, "follow_up_owner_changed", actor, { from: before.followUpOwner, to: next });
  return readInstance(id);
}

/**
 * Records that the conversation happened.
 *
 * THE SCHEDULED DATE IS KEPT. Clearing it would destroy the only evidence of
 * how late the follow-up was, which is the question somebody reviewing a
 * pattern of coaching actually asks. So this writes when and who, and leaves
 * `follow_up_date` exactly as it stood.
 */
export async function markFollowedUp(id: string, actor: string): Promise<InstanceRow> {
  const before = await readInstance(id);
  if (!before.followUpDate) {
    throw new FollowUpError(
      "This form has no follow-up date yet. Start tracking it, then mark it followed up.",
    );
  }
  if (before.followedUpAt) return before;

  const at = new Date().toISOString();
  const supabase = getSupabaseAdmin();
  const { error } = await supabase
    .from("form_instances")
    .update({ followed_up_at: at, followed_up_by: actor })
    .eq("id", id);
  if (error) throw new Error(`Could not mark the follow-up complete: ${error.message}`);

  await recordEvent(id, "followed_up", actor, {
    scheduledFor: before.followUpDate,
    completedAt: at,
  });
  return readInstance(id);
}

/**
 * Undoes a completion — explicitly, and on the record.
 *
 * A misclick should be correctable, so this exists; but it clears the
 * completion rather than pretending it never happened, and the
 * `follow_up_reopened` event keeps the original completion in the form's
 * history where an audit can see both.
 */
export async function reopenFollowUp(id: string, actor: string): Promise<InstanceRow> {
  const before = await readInstance(id);
  if (!before.followedUpAt) return before;

  const supabase = getSupabaseAdmin();
  const { error } = await supabase
    .from("form_instances")
    .update({ followed_up_at: null, followed_up_by: null })
    .eq("id", id);
  if (error) throw new Error(`Could not reopen the follow-up: ${error.message}`);

  await recordEvent(id, "follow_up_reopened", actor, {
    wasCompletedAt: before.followedUpAt,
    wasCompletedBy: before.followedUpBy,
  });
  return readInstance(id);
}

/** One row from the overview, or a refusal. Shared by the three writes above. */
async function readInstance(id: string): Promise<InstanceRow> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("form_instance_overview")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`Could not read that form: ${error.message}`);
  if (!data) throw new FollowUpError("That form no longer exists.");
  return mapInstance(data);
}

/**
 * THE OVERVIEW'S READ — outstanding follow-ups, soonest first.
 *
 * Narrow on purpose. The Overview shows a handful of rows and two counts, and
 * it is the app's home page: it must not pull two hundred forms to count four.
 * The filters mirror `followUpState`'s "outstanding" branch exactly, and the
 * partial index in the migration covers this predicate.
 *
 * Both screens read the SAME database through this module. That is what stops
 * the Overview and Form Monitoring disagreeing, which is the fault this
 * checkpoint exists to fix — the Overview used to derive follow-ups from a
 * client-side demo store, so the two were never reading the same thing.
 */
export async function listOutstandingFollowUps(
  limit = 50,
  /**
   * The caller's authorized salons as LOCATION IDS, or null for unrestricted.
   *
   * The 14 September review found a restricted account shown "the same 11
   * overdue records labelled 'Across every salon you cover'" — the whole
   * estate's queue under a heading claiming it was theirs. Narrowed in the
   * query so the refused rows are never read.
   *
   * A FORM WITH NO SALON IS STILL SHOWN to a restricted reader only when they
   * created it. An administrator's forms legitimately carry no salon (see
   * `proposeLocation`), and a manager scoped to one salon has no claim on
   * somebody else's unattributed record.
   */
  locationIds: readonly string[] | null = null,
  /**
   * A restricted reader's own forms at OTHER salons are read too, in a second
   * bounded query; the caller keeps only those `actorMaySeeInstance` allows.
   */
  ownCreatedBy: string | null = null,
): Promise<InstanceRow[]> {
  const supabase = getSupabaseAdmin();
  const outstanding = () =>
    supabase
      .from("form_instance_overview")
      .select("*")
      .not("follow_up_date", "is", null)
      .is("followed_up_at", null)
      .order("follow_up_date", { ascending: true })
      .limit(limit);

  const scoped = locationIds === null ? outstanding() : outstanding().in("location_id", locationIds);
  const own =
    locationIds !== null && ownCreatedBy
      ? outstanding().not("location_id", "is", null).eq("created_by", ownCreatedBy)
      : null;
  type Read = { data: unknown[] | null; error: { message: string } | null };
  const reads: PromiseLike<Read>[] = [scoped as PromiseLike<Read>];
  if (own) reads.push(own as PromiseLike<Read>);
  const results = await Promise.all(reads);

  const byId = new Map<string, InstanceRow>();
  for (const { data, error } of results) {
    if (error) throw new Error(`Could not read outstanding follow-ups: ${error.message}`);
    for (const row of data ?? []) {
      const mapped = mapInstance(row as Record<string, unknown>);
      byId.set(mapped.id, mapped);
    }
  }
  /*
   * A revised form, and a revision still in draft, are not outstanding: the
   * follow-up is tracked on exactly one version of a form. See `followUpState`.
   */
  return [...byId.values()]
    .filter((row) => needsFollowUp(row))
    .sort((a, b) => (a.followUpDate ?? "").localeCompare(b.followUpDate ?? ""))
    .slice(0, limit);
}

/** One page of the uncapped read: PostgREST's own maximum page. */
const OUTSTANDING_PAGE = 1000;

/**
 * EVERY OUTSTANDING FOLLOW-UP, NO CAP (QA, 24 Nov 2026: the Overview, the rail and the banner said 19 overdue while
 * Form Monitoring's Overdue pill said 8, and the counts were taken from reads capped at 50 and 200). Read page by page
 * until a page comes back short, with the same scope and the same predicate as `listOutstandingFollowUps`, so the one
 * count every screen shows (`readFollowUpQueue`) is of every such form, never of the first page of them.
 */
export async function listAllOutstandingFollowUps(
  locationIds: readonly string[] | null = null,
  ownCreatedBy: string | null = null,
): Promise<InstanceRow[]> {
  const supabase = getSupabaseAdmin();
  const outstanding = () =>
    supabase
      .from("form_instance_overview")
      .select("*")
      .not("follow_up_date", "is", null)
      .is("followed_up_at", null)
      .order("follow_up_date", { ascending: true })
      .order("id", { ascending: true });
  type Read = { data: unknown[] | null; error: { message: string } | null };
  /** `narrow` adds the scope to a fresh query; every page is read through it. */
  const readAll = async (narrow: (query: ReturnType<typeof outstanding>) => unknown): Promise<unknown[]> => {
    const rows: unknown[] = [];
    for (let from = 0; ; from += OUTSTANDING_PAGE) {
      const query = narrow(outstanding()) as { range: (from: number, to: number) => PromiseLike<Read> };
      const { data, error } = await query.range(from, from + OUTSTANDING_PAGE - 1);
      if (error) throw new Error(`Could not read outstanding follow-ups: ${error.message}`);
      rows.push(...(data ?? []));
      if ((data ?? []).length < OUTSTANDING_PAGE) return rows;
    }
  };
  const reads = [readAll((query) => (locationIds === null ? query : query.in("location_id", [...locationIds])))];
  if (locationIds !== null && ownCreatedBy) {
    reads.push(readAll((query) => query.not("location_id", "is", null).eq("created_by", ownCreatedBy)));
  }
  const byId = new Map<string, InstanceRow>();
  for (const rows of await Promise.all(reads)) {
    for (const row of rows) {
      const mapped = mapInstance(row as Record<string, unknown>);
      byId.set(mapped.id, mapped);
    }
  }
  // One version of a form carries its follow-up (`followUpState`), as in `listOutstandingFollowUps`.
  return [...byId.values()]
    .filter((row) => needsFollowUp(row))
    .sort((a, b) => (a.followUpDate ?? "").localeCompare(b.followUpDate ?? ""));
}

/** What somebody other than its creator changed on a Corrective Action before HR approved it (`ca-draft-review.ts`). */
export async function recordFormEdits(
  instanceId: string,
  actor: string,
  changes: readonly { field: string; label: string; from: string; to: string }[],
): Promise<void> {
  if (changes.length === 0) return;
  await recordEvent(instanceId, "edited", actor, { via: "review_edit", changes });
}

/**
 * A CHANGE MADE FROM THE CHAT, ON THE RECORD: each field, what it said, what
 * it says now, who asked and (the event's own timestamp) when. The save itself
 * records only that the manager edited the form; this records what changed.
 */
export async function recordChatCorrection(
  instanceId: string,
  actor: string,
  changes: readonly { field: string; from: string | null; to: string }[],
): Promise<void> {
  if (changes.length === 0) return;
  // An "edited" event — the kinds are a database enum — carrying the changes themselves.
  await recordEvent(instanceId, "edited", actor, { via: "chat_correction", changes });
}
