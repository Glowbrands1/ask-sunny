import "server-only";

import { AuthError } from "@/lib/auth/types";
import { activePermissionMatrix, asdNoFormMonitoringEnabled, canAccessAdminConsole, hasPermission } from "@/lib/permissions";

import { authorizeForms, type FormsActor } from "./access";
import {
  InstanceProtectedError,
  loadInstance,
  type InstanceListFilter,
  type InstanceRow,
  type LoadedInstance,
} from "./instances";
import { authorizeLocation, authorizedSalonIds } from "./location-scope";
import { hiddenUnsubmittedOfferLetter } from "./offer-letter-library";
import { hiddenAsPrivate } from "./private-creators";
import { awaitingHr, CORRECTIVE_ACTION_KEY, deleteHeldForDistrictManager, hiddenWhileAwaitingHr, hrApprovalEnabled, isUnsentCorrectiveAction } from "./hr-approval-rules";
import { coachingListFilterFor } from "./hr-coaching-hidden";
import { getTemplateByKey } from "./repository";
import type { Permission } from "@/types";

/**
 * ============================================================================
 * AN HR RECORD THAT ALREADY EXISTS IS NOT PUBLIC TO EVERY MANAGER
 * ============================================================================
 *
 * THE GAP. Phase 2 authorized the salon a form is CREATED against. Nothing
 * authorized the salon of a form being READ, EDITED, DRAFTED, FINALIZED,
 * ARCHIVED, DELETED or EXPORTED. Every one of those routes took an id from the
 * URL and served the row, so a Salon Director at salon A who knew a UUID could
 * open — and edit, and finalize, and delete — a disciplinary record belonging to
 * salon B. Form Monitoring listed every form in the company to anybody holding
 * `view_form_monitoring`, which is every manager role.
 *
 * Creation being locked while everything after it was open is the worst shape
 * this could have taken: it reads like the boundary exists.
 *
 * ============================================================================
 * A REFUSAL IS A 404, NOT A 403 — AND THAT IS THE OPPOSITE OF CREATION
 * ============================================================================
 *
 * Creating names a salon the CALLER CHOSE, so a refusal there is a 403 that
 * says which salon and why: they need to know.
 *
 * Reading names a UUID and nothing else. A 403 would confirm that the UUID
 * names a real form at a salon they do not cover — an existence oracle over
 * other people's HR records, one guess at a time. So an unauthorized instance
 * answers exactly as a missing one does: same status, same wording. The caller
 * cannot tell the difference, which is the point.
 *
 * ============================================================================
 * WHO MAY TOUCH WHICH FORM
 * ============================================================================
 *
 *   salon actor      the form's salon must be one they are assigned to
 *   global actor     everything — that is what global means
 *   district/region  the roster's salons of that district or region, read as
 *                    salons by `forms-visibility.ts` (25 Nov 2026); an area the
 *                    roster does not know names none and fails closed
 *   demo (no scope)  not enforced — a scope the browser asserted about itself
 *                    is not a security control, and preview QA needs the data
 *
 * THE NULL-LOCATION RULE. A form can legitimately carry no salon: Phase 2 lets
 * a manager create one without naming a location, and older rows predate the
 * column being used. Refusing everybody would strand real work, and allowing
 * everybody would make `locationId: null` a way to opt out of the boundary.
 * So a form with no salon belongs to WHOEVER CREATED IT, and to global actors.
 * That keeps every manager's own work reachable without opening anybody else's.
 */

/** What the caller is trying to do, which decides how hard the permission is. */
export type InstanceAction =
  /** Read it: Form Monitoring, the inline editor's fetch, the PDF. */
  | "view"
  /** Change its content: save, assistant draft, finalize, revise, follow-up. */
  | "edit"
  /** Manage the record itself: delete. */
  | "manage";

/**
 * May this actor touch this form at all?
 *
 * Exported separately from the guard so the LIST path can apply the identical
 * rule to many rows without a request per row — and so the two can never
 * disagree, which is what a hand-written `where` clause beside a guard always
 * eventually does.
 */
/** An administrator (`canAccessAdminConsole`) on a verified account. */
export function opensAsAdmin(actor: Pick<FormsActor, "role" | "verified">): boolean {
  return actor.verified === true && actor.role !== null && canAccessAdminConsole(actor.role);
}

/**
 * ============================================================================
 * WHO READS A CORRECTIVE ACTION DRAFT NOBODY HAS SENT TO HR (1 Jan 2027)
 * ============================================================================
 *
 * Its creator, the District Managers of its salon (to review it before it goes to HR), HR and administrators. Not a
 * Regional Manager and not another manager at the salon, who read it until then. This only takes readers away: the
 * salon rule below still decides which drafts the rest may open. With the HR approval step off there is no "before HR",
 * and a draft reads as it always did.
 */
export function mayNotSeeUnsentCa(actor: FormsActor, instance: InstanceRow): boolean {
  return hrApprovalEnabled() && isUnsentCorrectiveAction(instance) && instance.createdBy !== actor.id && !readsUnsentCas(actor);
}

function readsUnsentCas(actor: FormsActor): boolean {
  return !actor.verified || actor.role === "district_manager" || actor.hrApprover === true || opensAsAdmin(actor);
}

export function actorMaySeeInstance(
  actor: FormsActor,
  instance: InstanceRow,
  /** AM_PRIOR_WARNINGS_ENABLED: see `prior-forms.ts`. Every other caller passes nothing. */
  options: { assistantOwnFormsRule?: boolean } = {},
): boolean {
  // PRIVATE_CREATOR_FORMS: before every other rule, global and preview included. See `private-creators.ts`.
  if (hiddenAsPrivate(actor, instance, options)) return false;
  // An offer letter that has not been sent for approval is private to its creator.
  if (hiddenUnsubmittedOfferLetter(actor, instance)) return false;
  // HR APPROVAL: a form HR has not approved exists only for its creator and HR — administrators and preview included.
  /*
   * HR AND ADMINISTRATORS OPEN EVERY FORM WITH HR, whatever its salon (task H, 27 Nov 2026). The queue, the bell and the
   * calendar list every form waiting for HR with no salon limit (`listHrQueue`), but opening one went through the
   * reader's salon scope: an approver whose account covers no salon, or not that one, got a 404 from the very link the
   * bell and the calendar gave them. The owner, the same day, asked whether admins may open these forms too: "yes
   * admin" (`canAccessAdminConsole`). Opening only: lists still leave them out for admins, and HR's notes and decision
   * stay with the creator, the sender and HR (`mayReadHrDecision`). Only while the form is with HR, only with the flag on.
   */
  if (hrApprovalEnabled() && awaitingHr(instance.hrApprovalState) && (actor.hrApprover === true || opensAsAdmin(actor))) return true;
  if (hiddenWhileAwaitingHr(actor, instance)) return false;
  if (mayNotSeeUnsentCa(actor, instance)) return false;
  // Demo: unverified identity, no scope, no enforcement. See `location-scope`.
  const visibility = actor.visibility;
  if (!visibility) return true;

  if (visibility.level === "global") return true;

  /*
   * ==========================================================================
   * A LOCATION-BEARING RECORD IS DECIDED BY THE CURRENT SCOPE. FULL STOP.
   * ==========================================================================
   *
   * THE ORDER OF THESE TWO BRANCHES IS THE WHOLE FIX. `createdBy === actor.id`
   * used to be tested FIRST, above the location rule, so authorship overrode
   * assignment:
   *
   *   A manager files a coaching record at salon A.
   *   They transfer, and their scope becomes salon B.
   *   Their AccessScope no longer covers salon A at all.
   *   They could still open, edit, finalize and delete that record —
   *   and download its PDF — because they had once created it.
   *
   * Authorization here answers "may this person see this salon's HR records
   * TODAY", and the answer changed when they moved. It also quietly punched
   * through the district/region fail-closed rule for any historical record
   * those actors had created themselves.
   *
   * So a record that names a salon is decided by the salon, and nothing else.
   */
  if (instance.locationId) {
    if (visibility.level === "salon" && authorizedSalonIds(visibility).includes(instance.locationId)) {
      return true;
    }
    // Not one of the reader's salons (a district or region scope arrives here
    // already resolved to its salons) — unless it is the reader's own form at a
    // salon they may still file against.
    return ownFormStillInScope(actor, instance);
  }

  /*
   * ==========================================================================
   * AND THIS IS WHERE THE CREATOR EXCEPTION BELONGS
   * ==========================================================================
   *
   * A record naming NO salon has no scope to be decided by. Phase 2 lets a
   * manager create one without a location, and older rows predate the column
   * being used. Refusing everybody would strand real work; allowing everybody
   * would make `locationId: null` the way to opt out of the boundary.
   *
   * So it belongs to whoever created it — and to nobody else below global.
   * That is a narrow exception about an ABSENT salon, not an override of a
   * present one.
   */
  return instance.createdBy === actor.id;
}

/**
 * ============================================================================
 * THE SAME RULE, EXPRESSED AS A QUERY INSTEAD OF A PREDICATE
 * ============================================================================
 *
 * `visibleInstances` filters rows that were already fetched. That is the wrong
 * shape for a LIST: the read has to be narrowed before its limit, or an
 * authorized row that is older than 200 foreign ones never enters the page and
 * no filter can bring it back.
 *
 * So this expresses the same policy as a filter the database applies, and
 * `visibleInstances` still runs afterwards. Two mechanisms for one rule is
 * deliberate here: the query decides what is READ, the predicate re-checks what
 * is RETURNED, and if the two ever drift the predicate is the one that fails
 * closed.
 */
export function instanceListFilterFor(actor: FormsActor): InstanceListFilter | undefined {
  /*
   * HR APPROVAL, NARROWED BEFORE THE LIMIT: a form waiting for HR that this actor did not create is not read at all,
   * for every reader but HR — global and preview included. Only while the flag is on, which is also what says the
   * migration that adds the column has been applied; `actorMaySeeInstance` re-checks every row either way.
   */
  const hideAwaitingHr =
    hrApprovalEnabled() && actor.hrApprover !== true
      ? {
          hideAwaitingHrExceptCreatedBy: actor.id,
          // A District Manager reads the Corrective Actions HR has, at their own salons (Pau, 1 Jan 2027).
          ...(actor.verified && actor.role === "district_manager" ? { hideAwaitingHrExceptTemplate: CORRECTIVE_ACTION_KEY } : {}),
          // Other people's unsent Corrective Actions (`mayNotSeeUnsentCa`).
          ...(readsUnsentCas(actor) ? {} : { hideUnsentTemplateExceptOwn: CORRECTIVE_ACTION_KEY }),
        }
      : {};
  // Preview and global: unrestricted, one ordered bounded read.
  const visibility = actor.visibility;
  if (!visibility) return Object.keys(hideAwaitingHr).length > 0 ? hideAwaitingHr : undefined;
  if (visibility.level === "global") return Object.keys(hideAwaitingHr).length > 0 ? hideAwaitingHr : undefined;

  return {
    ...hideAwaitingHr,
    /*
     * EMPTY FOR DISTRICT AND REGION, which is how they fail closed on
     * location-bearing rows: `authorizedSalonIds` returns nothing for any level
     * but `salon`, and an empty list means no salon query is issued at all.
     */
    locationIds: authorizedSalonIds(visibility),
    // The narrow exception for an ABSENT salon, matching `actorMaySeeInstance`.
    ownNullLocationCreatedBy: actor.id,
    // And their own forms at other salons; `visibleInstances` keeps only those
    // their stored scope still covers (`ownFormStillInScope`).
    ...(actor.verified ? { ownCreatedBy: actor.id } : {}),
  };
}

/**
 * FORM MONITORING'S LIST (the page and `GET /api/forms/instances`): `instanceListFilterFor`, and for an HR approver who
 * is not an administrator, other people's coaching forms left out before the limit (HR, 9 Dec 2026:
 * `hr-coaching-hidden.ts`). Only the list: a search by employee and the AI's readers keep `instanceListFilterFor`, so
 * HR still finds a person's coaching history. Each row is re-checked with `coachingOutOfHrView`.
 */
export function monitoringListFilterFor(actor: FormsActor): InstanceListFilter | undefined {
  const base = instanceListFilterFor(actor);
  const coaching = coachingListFilterFor(actor);
  return coaching.hideCoachingExceptFor ? { ...(base ?? {}), ...coaching } : base;
}

/** Filters a list to what this actor may see. Same rule, applied in bulk. */
export function visibleInstances<T extends InstanceRow>(
  actor: FormsActor,
  instances: T[],
  options: { assistantOwnFormsRule?: boolean } = {},
): T[] {
  return withoutUnreadable(instances, (permission) => actorHolds(actor, permission)).filter(
    (instance) => actorMaySeeInstance(actor, instance, options),
  );
}

/**
 * ============================================================================
 * FILED FORMS ONLY THE PEOPLE WHO MAY CREATE THEM MAY READ
 * ============================================================================
 *
 * `view_form_monitoring` is the generic "see the forms" permission, and an
 * Assistant Salon Director holds it so they can see outstanding coaching and
 * follow-ups. The Resignation/Exit Form is different in kind: it records
 * payroll deduction, minimum wage, bonus forfeiture and rehire eligibility.
 * So a filed exit form is readable — viewed, downloaded, edited, listed,
 * counted — only by a role that holds its CREATION permission, and the normal
 * salon scoping still applies on top.
 *
 * Keyed on the layout family, which every instance row carries through the
 * `form_instance_overview` view; `create_exit_form` is the permission the
 * `exit` family's only template requires.
 */
const READ_REQUIRES: Readonly<Record<string, Permission>> = {
  exit: "create_exit_form",
};

/** The extra permission reading this filed form needs, or null. */
export function readPermissionFor(instance: Pick<InstanceRow, "layoutFamily">): Permission | null {
  return READ_REQUIRES[instance.layoutFamily] ?? null;
}

/**
 * The rows a reader who holds `holds(permission)` may see. The one filter the
 * API, the Monitoring page, the Overview queue and the rail's badge all apply.
 */
export function withoutUnreadable<T extends Pick<InstanceRow, "layoutFamily">>(
  instances: readonly T[],
  holds: (permission: Permission) => boolean,
): T[] {
  return instances.filter((instance) => {
    const needed = readPermissionFor(instance);
    return needed === null || holds(needed);
  });
}

/**
 * Whether this actor holds a permission, the way `authorizeForms` decides it:
 * against the matrix for a verified identity, and not enforced for a preview
 * actor, whose role the browser asserted about itself. See `access.ts`.
 */
function actorHolds(actor: FormsActor, permission: Permission): boolean {
  if (!actor.verified) return true;
  return actor.role !== null && hasPermission(activePermissionMatrix(), actor.role, permission);
}

/**
 * Thrown where a form exists but this caller may not know that.
 *
 * Carries the wording a MISSING form gets, so a route can answer both cases
 * with one branch and cannot accidentally answer them differently.
 */
export class InstanceNotVisibleError extends Error {
  constructor() {
    super("No such form.");
    this.name = "InstanceNotVisibleError";
  }
}

/**
 * ============================================================================
 * THE GUARD EVERY PER-INSTANCE ROUTE CALLS
 * ============================================================================
 *
 * The order is the design, and the first step looks wrong until you read the
 * second:
 *
 *   1. LOAD THE INSTANCE, before authorizing. It is our own database, read with
 *      our own key, and nothing is returned to the caller from this step. It has
 *      to happen first because step 2 cannot be asked until the TEMPLATE is
 *      known.
 *
 *   2. AUTHORIZE ON THE TEMPLATE'S OWN PERMISSION. Every editing route
 *      hard-coded `create_coaching_form`, so a role that may write a coaching
 *      form could save, draft and finalize a Corrective Action Form or an
 *      EPP — permissions it does not hold. The permission is data on the
 *      template row; it is read from there.
 *
 *   3. CHECK THE SCOPE, and refuse as a 404.
 */
export async function authorizeInstance(
  request: Request,
  instanceId: string,
  action: InstanceAction,
): Promise<{ actor: FormsActor; loaded: LoadedInstance }> {
  const loaded = await loadInstance(instanceId);
  if (!loaded) throw new InstanceNotVisibleError();

  const permission = await permissionFor(loaded.instance, action);
  const actor = await authorizeViewer(request, permission, action, loaded.instance);

  /*
   * A RESTRICTED FORM IS NOT THERE FOR SOMEBODY WHO MAY NOT CREATE IT — for
   * every action, reading included. The answer is the same 404 a missing or
   * out-of-scope form gets, so an Assistant Salon Director trying exit-form ids
   * learns nothing about which exist.
   */
  const restricted = readPermissionFor(loaded.instance);
  if (restricted) {
    try {
      await authorizeForms(request, restricted);
    } catch (error) {
      if (error instanceof AuthError && error.code === "forbidden") throw new InstanceNotVisibleError();
      throw error;
    }
  }

  if (!actorMaySeeInstance(actor, loaded.instance)) throw new InstanceNotVisibleError();

  // Seeing and editing another manager's Corrective Action before HR approves it (1 Jan 2027) is not deleting it.
  if (action === "manage" && deleteHeldForDistrictManager(actor, loaded.instance)) {
    throw new InstanceProtectedError(
      awaitingHr(loaded.instance.hrApprovalState)
        ? "This Corrective Action is with HR, so it can't be deleted here. You can open it and edit it."
        : "Another manager created this Corrective Action, so you can't delete it. You can open it and edit it.",
    );
  }

  return { actor, loaded };
}

/*
 * ASD_NO_FORM_MONITORING (see `asdNoFormMonitoringEnabled`): a role without
 * Form Monitoring may still VIEW a form it created — the coaching form an
 * Assistant Salon Director just made in chat, its history and its PDF — and
 * nothing else. Off, viewing needs `view_form_monitoring` as before.
 */
async function authorizeViewer(
  request: Request,
  permission: Permission,
  action: InstanceAction,
  instance: InstanceRow,
): Promise<FormsActor> {
  if (action !== "view" || !asdNoFormMonitoringEnabled()) return authorizeForms(request, permission);
  try {
    return await authorizeForms(request, permission);
  } catch (error) {
    if (!(error instanceof AuthError) || error.code !== "forbidden") throw error;
    const actor = await authorizeForms(request, "ask_questions");
    if (instance.createdBy !== actor.id) throw new InstanceNotVisibleError();
    return actor;
  }
}

/**
 * ============================================================================
 * THE FORM YOU JUST CREATED IS ONE YOU CAN OPEN
 * ============================================================================
 *
 * READING is decided by the VISIBILITY scope (`forms-visibility.ts`: the home
 * salon, unless an administrator or designated account), but CREATING is still
 * authorized against the STORED scope — which, for a district or regional
 * manager, is `global`. So a manager covering several salons could create an
 * exit form for one that is not their home salon, and the inline editor's very
 * next fetch answered "No such form": a draft created and then stranded.
 *
 * So the CREATOR may also see it — in the guard and in every list, which
 * share `actorMaySeeInstance` — but only while their stored scope would still
 * let them file against that salon today. That keeps the transfer rule above
 * intact — a manager whose assignment no longer covers the salon loses the
 * record — while a form somebody may create is never one they cannot then
 * open, or find again in Form Monitoring.
 */
function ownFormStillInScope(actor: FormsActor, instance: InstanceRow): boolean {
  if (!actor.verified || !actor.scope || !instance.locationId) return false;
  if (instance.createdBy !== actor.id) return false;
  return authorizeLocation(actor.scope, instance.locationId).kind === "authorized";
}

/**
 * The permission an action on THIS form needs.
 *
 * `view` and `manage` are template-agnostic by design: reading the history and
 * managing the record are jobs about forms in general, not about a particular
 * document. `edit` is not — writing into a Corrective Action Form is a
 * different authority from writing into a coaching form, and the template row
 * says so.
 */
async function permissionFor(
  instance: InstanceRow,
  action: InstanceAction,
): Promise<Permission> {
  if (action === "view") return "view_form_monitoring";
  if (action === "manage") return "manage_form_records";

  const template = await getTemplateByKey(instance.templateKey);
  /*
   * A form whose template has since been removed is not editable by falling
   * back to the easiest permission. `manage_form_templates` is deliberately
   * stricter than any create permission: if the library no longer describes
   * this document, only somebody who administers the library should be
   * writing into it.
   */
  return (template?.requiredPermission as Permission | undefined) ?? "manage_form_templates";
}
