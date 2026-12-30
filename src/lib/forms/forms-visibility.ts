import "server-only";

import { businessToday } from "@/lib/business-date";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { canAccessAdminConsole } from "@/lib/permissions";
import { authorizedSalonIds } from "./location-scope";
import { formerManagers } from "@/lib/districts/roster";
import { ensureDistrictsLoaded } from "@/lib/districts/store";
import { rosterScopeForManager, salonsHandedOver } from "./roster-manager";
import type { AccessScope, Role } from "@/types";

/**
 * ============================================================================
 * WHICH SALONS' FORMS A PERSON MAY READ — DECIDED HERE, ONCE
 * ============================================================================
 *
 * THE DEFECT. Form Monitoring, the Overview queue and the rail's badge read
 * `form_instance_overview` with no salon filter, so every manager saw every
 * salon's HR forms. `GET /api/forms/instances` was narrowed; the pages reading
 * the same table directly were not. And the stored `scope_level = 'global'` sits
 * on ordinary district and regional manager accounts, not only administrators,
 * so it cannot mean "may read every salon's disciplinary records".
 *
 * THE RULE — a stored `global` scope is not consulted:
 *
 *   all salons   an administrator role, or an account with an unrevoked row in
 *                `forms_all_store_access` (admin-managed, keyed to the account
 *                id; Delphine and DJ). Independent of Woven verification.
 *   their salons everyone else, whatever their role: the salons on a `salon`
 *                scope; the roster's salons of a `district` or `region` scope
 *                (`PRODUCTION_SALONS`, as Reporting reads it — Pau, 25 Nov
 *                2026: "are Dms able to see the forms that their managers are
 *                submitting?"), set per account in User Management; PLUS
 *                every location Woven assigns them — the primary
 *                and each active additional or unexpired temporary location
 *                that maps to a salon. A manager covering several locations
 *                reads all of them (20 Oct 2026); one covering one reads one.
 *   nothing      no resolvable salon. Fails closed, never to "all".
 *
 * Every lookup failure resolves to LESS access. This is the VISIBILITY scope
 * only: creating a form is still authorized against the stored scope.
 */

const ALL_SALONS: AccessScope = { level: "global", primaryAreaId: null, alsoCoversAreaIds: [] };
const NO_SALON: AccessScope = { level: "salon", primaryAreaId: null, alsoCoversAreaIds: [] };

export interface VisibilityIdentity {
  subject: string;
  role: Role;
  scope: AccessScope;
}

/**
 * THE READS THAT FAILED (audit, 28 Nov 2026, finding 3): each lookup below still fails closed, to fewer salons, but now
 * says so: the step is logged (`forms_visibility.read_failed`) and recorded here, so the page and the AI can say "couldn't
 * load all forms just now" instead of showing fewer forms as if they were all.
 */
type Failures = string[];

function failed(failures: Failures, step: string, error: unknown): void {
  failures.push(step);
  console.warn(
    JSON.stringify({
      event: "forms_visibility.read_failed",
      step,
      error: error instanceof Error ? error.message : typeof error === "string" ? error : String((error as { message?: unknown } | null)?.message ?? error),
    }),
  );
}

/** Whether an admin-managed designation grants this account all salons. Fails closed. */
async function isDesignatedAllSalons(subject: string, failures: Failures): Promise<boolean> {
  try {
    const { data, error } = await getSupabaseAdmin()
      .from("forms_all_store_access")
      .select("app_user_id")
      .eq("app_user_id", subject)
      .is("revoked_at", null)
      .maybeSingle();
    if (error) failed(failures, "forms_all_store_access", error);
    return !error && data !== null;
  } catch (error) {
    failed(failures, "forms_all_store_access", error);
    return false;
  }
}

interface WovenEmployee {
  employeeId: string | null;
  primarySalon: string | null;
}

/** The Woven employee behind this account, and the primary salon it maps to. */
async function wovenEmployee(subject: string, failures: Failures): Promise<WovenEmployee | null> {
  try {
    const { data, error } = await getSupabaseAdmin()
      .from("employee_access_preview")
      .select("employee_id, mapped_primary_salon_number")
      .eq("app_user_id", subject)
      .limit(2);
    if (error) failed(failures, "employee_access_preview", error);
    if (error || !data || data.length !== 1) return null;
    const row = data[0] as { employee_id?: unknown; mapped_primary_salon_number: unknown };
    const number = row.mapped_primary_salon_number;
    return {
      employeeId: typeof row.employee_id === "string" && row.employee_id.length > 0 ? row.employee_id : null,
      primarySalon: typeof number === "string" && number.length > 0 ? `loc-${number}` : null,
    };
  } catch (error) {
    failed(failures, "employee_access_preview", error);
    return null;
  }
}

/**
 * Every OTHER location Woven assigns this employee, as location ids: active
 * affiliations, not past their ExpiresOn, whose Woven location is mapped to a
 * salon. An unmapped location names no salon and is skipped; any lookup
 * failure returns nothing, so the reader falls back to their primary salon.
 */
async function wovenAffiliatedSalons(employeeId: string, failures: Failures): Promise<string[]> {
  try {
    const supabase = getSupabaseAdmin();
    const today = businessToday();
    const affiliations = await supabase
      .from("employee_location_affiliations")
      .select("woven_location_id, expires_on")
      .eq("employee_id", employeeId)
      .eq("active", true)
      .limit(200);
    if (affiliations.error) failed(failures, "employee_location_affiliations", affiliations.error);
    if (affiliations.error || !affiliations.data) return [];
    const wovenIds = (affiliations.data as { woven_location_id: unknown; expires_on: unknown }[])
      .filter((row) => typeof row.expires_on !== "string" || row.expires_on >= today)
      .map((row) => row.woven_location_id)
      .filter((id): id is string => typeof id === "string" && id.length > 0);
    if (wovenIds.length === 0) return [];

    const mapped = await supabase
      .from("woven_location_map")
      .select("salon_id")
      .in("woven_location_id", wovenIds)
      .eq("status", "mapped")
      .limit(200);
    if (mapped.error) failed(failures, "woven_location_map", mapped.error);
    if (mapped.error || !mapped.data) return [];
    const salonIds = (mapped.data as { salon_id: unknown }[])
      .map((row) => row.salon_id)
      .filter((id): id is string => typeof id === "string" && id.length > 0);
    if (salonIds.length === 0) return [];

    const salons = await supabase.from("salons").select("salon_number").in("id", salonIds).limit(200);
    if (salons.error) failed(failures, "salons", salons.error);
    if (salons.error || !salons.data) return [];
    return (salons.data as { salon_number: unknown }[])
      .map((row) => row.salon_number)
      .filter((number): number is string => typeof number === "string" && number.length > 0)
      .map((number) => `loc-${number}`);
  } catch (error) {
    failed(failures, "woven_affiliations", error);
    return [];
  }
}

/**
 * A District or Regional Manager left on a `global` scope: the district or
 * region the roster names them on (`roster-manager.ts`; Pau, 26 Nov 2026 —
 * "she should though"). Reads the account's own email and name. Fails closed.
 */
function rosterAreaSalons(identity: VisibilityIdentity, account: ManagerAccount | null): string[] {
  if (!account) return [];
  const scope = rosterScopeForManager(identity.role, account.email, account.displayName);
  return scope ? authorizedSalonIds(scope) : [];
}

interface ManagerAccount {
  email: string | null;
  displayName: string | null;
}

/** The name and email a district or regional manager is matched to the roster by. Null for any other role, or on failure. */
async function managerAccount(identity: VisibilityIdentity, failures: Failures): Promise<ManagerAccount | null> {
  if (identity.role !== "district_manager" && identity.role !== "regional_manager") return null;
  try {
    const { data, error } = await getSupabaseAdmin()
      .from("app_users")
      .select("email, display_name")
      .eq("id", identity.subject)
      .maybeSingle();
    if (error) failed(failures, "app_users", error);
    if (error || !data) return null;
    const row = data as { email?: unknown; display_name?: unknown };
    return {
      email: typeof row.email === "string" ? row.email : null,
      displayName: typeof row.display_name === "string" ? row.display_name : null,
    };
  } catch (error) {
    failed(failures, "app_users", error);
    return null;
  }
}

/** The scope this verified identity may READ forms under. */
/**
 * `onIncomplete` is called when a lookup behind the scope failed: the scope may then be narrower than this person's real
 * access, and whoever shows the forms says it could not load all of them. Never called when every read worked.
 */
export async function resolveFormsVisibility(identity: VisibilityIdentity, options: { onIncomplete?: () => void } = {}): Promise<AccessScope> {
  const failures: Failures = [];
  const scope = await visibilityWith(identity, failures);
  if (failures.length > 0) options.onIncomplete?.();
  return scope;
}

async function visibilityWith(identity: VisibilityIdentity, failures: Failures): Promise<AccessScope> {
  if (canAccessAdminConsole(identity.role)) return ALL_SALONS;
  if (await isDesignatedAllSalons(identity.subject, failures)) return ALL_SALONS;

  /*
   * A `salon` scope IS a store assignment, so its salons are honoured as
   * assigned. A `district` or `region` scope is one too, through the roster:
   * the salons of that district or region (an area the roster does not know
   * names none). `global` names no salon — every account carries it — except
   * for a District or Regional Manager the roster names on a district or
   * region, who reads that area's salons. In every
   * case Woven's locations for the account are added: the primary, and each
   * further location they are assigned to.
   */
  const { scope } = identity;
  await ensureDistrictsLoaded();
  const account = await managerAccount(identity, failures);
  const assigned =
    scope && scope.level !== "global" ? authorizedSalonIds(scope) : rosterAreaSalons(identity, account);
  const woven = await wovenEmployee(identity.subject, failures);
  const affiliated = woven?.employeeId ? await wovenAffiliatedSalons(woven.employeeId, failures) : [];
  /*
   * A salon this DM no longer runs is not theirs because Woven still lists it (28 Dec 2026: the district set in the app
   * decides who oversees a salon; Woven's setup is not changed). Only Woven's listing is dropped: a salon an
   * administrator assigned in User Management stays. With no account to match, every handed-over salon is dropped.
   */
  const handedOver = new Set(
    identity.role !== "district_manager"
      ? []
      : account
        ? salonsHandedOver(identity.role, account.email, account.displayName, businessToday())
        : formerManagers(businessToday()).map((entry) => entry.locationId),
  );
  const fromWoven = [...(woven?.primarySalon ? [woven.primarySalon] : []), ...affiliated].filter((id) => !handedOver.has(id));
  const salons = [...new Set([...assigned, ...fromWoven])];
  if (salons.length === 0) return NO_SALON;
  const [primary, ...rest] = salons;
  return { level: "salon", primaryAreaId: primary!, alsoCoversAreaIds: rest };
}
