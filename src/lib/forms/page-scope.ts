import "server-only";

import type { AuthenticatedIdentity } from "@/lib/auth/types";

import type { FormsActor } from "./access";
import { resolveFormsVisibility } from "./forms-visibility";
import { resolveHrApprover } from "./hr-approval-approvers";
import { authorizedSalonIds } from "./location-scope";

/**
 * What a SERVER-RENDERED page may read from the forms record: the same
 * visibility the API routes apply through `authorizeForms`, resolved from the
 * VERIFIED identity, so a page and its API cannot disagree.
 *
 *   locationIds   salon ids the read must be narrowed to; null = unrestricted
 *                 (administrators, designated accounts, and unverified preview,
 *                 whose scope the browser asserted about itself)
 *   noSalon       a verified reader with no resolvable home salon: nothing is
 *                 read at all and the page says why
 *   ownCreatedBy  a restricted reader's account id, so their own forms at
 *                 other salons are read too (then re-checked per row)
 */
/** What a forms list says when a lookup behind whose forms this person reads failed (audit, 28 Nov 2026, finding 3). */
export const FORMS_VISIBILITY_INCOMPLETE_NOTICE =
  "Some of the salons you can see could not be checked just now, so this list may be missing forms. Reload the page in a moment to see them all.";

export interface PageFormsAccess {
  actor: FormsActor;
  locationIds: string[] | null;
  noSalon: boolean;
  ownCreatedBy: string | null;
}

export async function pageFormsAccess(
  identity: AuthenticatedIdentity | null,
): Promise<PageFormsAccess> {
  let incomplete = false;
  const visibility =
    identity?.verified === true ? await resolveFormsVisibility(identity, { onIncomplete: () => (incomplete = true) }) : null;
  const actor: FormsActor = {
    id: identity?.subject ?? "preview",
    ...(identity?.email ? { email: identity.email } : {}),
    role: identity?.role ?? null,
    verified: identity?.verified === true,
    scope: identity?.scope ?? null,
    visibility,
    // A lookup behind the visibility failed: the page says it could not load all forms (audit, 28 Nov 2026, finding 3).
    ...(incomplete ? { visibilityIncomplete: true as const } : {}),
    hrApprover: identity?.verified === true ? await resolveHrApprover(identity.subject) : false,
  };
  if (!visibility || visibility.level === "global") {
    return { actor, locationIds: null, noSalon: false, ownCreatedBy: null };
  }
  const locationIds = authorizedSalonIds(visibility);
  return { actor, locationIds, noSalon: locationIds.length === 0, ownCreatedBy: actor.id };
}
