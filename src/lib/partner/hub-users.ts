import "server-only";

import {
  DirectoryError,
  inviteUser,
  listUsers,
  patchUser,
  type DirectoryActor,
  type DirectoryUser,
} from "@/lib/admin/user-directory";
import { PRODUCTION_DISTRICTS, PRODUCTION_REGIONS, PRODUCTION_SALONS } from "@/data/salons";
import { ACTIVE_BRAND } from "@/lib/brand";
import { ROLES, ROLE_LABEL, activePermissionMatrix, hasPermission } from "@/lib/permissions";
import { changeDistricts, districtBoard, type DistrictRequest } from "@/lib/districts/hub.server";
import { ensureDistrictsLoaded, readPositionHolds, setPositionHold } from "@/lib/districts/store";
import { ensurePermissionsLoaded } from "@/lib/permissions/store";
import type { ScopeLevel } from "@/types";

/**
 * This app's accounts, as the Leadership Hub's People page lists and changes them (Madeline, 28 Dec 2026).
 *
 * WHO MAY. The Hub sends its signed-in admin's email addresses. One of them must be an ACTIVE account here whose role
 * holds `manage_users`: being an admin in the Hub gives nothing here. Every change then goes through the same functions
 * as this app's own Users screen, as that person, so the same refusals apply (own role, last administrator, reach) and
 * this app's audit log names them.
 *
 * WHAT IS SENT. What the Users screen shows, plus this app's own role names and areas, so the Hub keeps no copy of them.
 */
export type HubUsersRequest = { actor: string[] } & (
  | { action: "list" }
  | { action: "invite"; user: { email: unknown; displayName: unknown; role: unknown; scope: unknown } }
  | { action: "update"; id: string; changes: { displayName?: unknown; role?: unknown; status?: unknown; scope?: unknown }; followWoven?: boolean }
  | DistrictRequest
);

const EMAIL = /^[^\s@]{1,100}@[^\s@]{1,150}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_ACTOR_EMAILS = 10;

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

/** The request body, read field by field; null when anything is off. */
export function parseHubUsersRequest(raw: unknown): HubUsersRequest | null {
  const o = record(raw);
  if (!o || !Array.isArray(o.actor) || o.actor.length === 0 || o.actor.length > MAX_ACTOR_EMAILS) return null;
  if (!o.actor.every((e): e is string => typeof e === "string" && EMAIL.test(e.trim()))) return null;
  const actor = o.actor.map((e) => e.trim().toLowerCase());
  if (o.action === "list") return { actor, action: "list" };
  if (o.action === "invite") {
    const u = record(o.user);
    return u ? { actor, action: "invite", user: { email: u.email, displayName: u.displayName, role: u.role, scope: u.scope } } : null;
  }
  if (o.action === "update") {
    const c = record(o.changes);
    if (!c || typeof o.id !== "string" || !UUID.test(o.id)) return null;
    return {
      actor,
      action: "update",
      id: o.id,
      changes: {
        ...(c.displayName !== undefined ? { displayName: c.displayName } : {}),
        ...(c.role !== undefined ? { role: c.role } : {}),
        ...(c.status !== undefined ? { status: c.status } : {}),
        ...(c.scope !== undefined ? { scope: c.scope } : {}),
      },
      ...(typeof o.followWoven === "boolean" ? { followWoven: o.followWoven } : {}),
    };
  }
  const short = (value: unknown): value is string => typeof value === "string" && value.length <= 80;
  const person = o.managerId === null || (typeof o.managerId === "string" && UUID.test(o.managerId));
  if (o.action === "district_move") {
    if (!Array.isArray(o.locationIds) || o.locationIds.length > 60 || !o.locationIds.every(short) || !short(o.district) || !short(o.effective) || !person) return null;
    return { actor, action: "district_move", locationIds: o.locationIds, district: o.district, effective: o.effective, managerId: o.managerId as string | null };
  }
  if (o.action === "district_manager") {
    return short(o.district) && short(o.effective) && person ? { actor, action: "district_manager", district: o.district, effective: o.effective, managerId: o.managerId as string | null } : null;
  }
  if (o.action === "district_cancel") return typeof o.id === "string" && UUID.test(o.id) ? { actor, action: "district_cancel", id: o.id } : null;
  return null;
}

const LEVELS: { value: ScopeLevel; label: string }[] = [
  { value: "global", label: "All salons" },
  { value: "region", label: "Region" },
  { value: "district", label: "District" },
  { value: "salon", label: "Salon" },
];

const areas = () => [
  ...PRODUCTION_REGIONS.map((a) => ({ id: a.id, name: a.name, level: "region" as ScopeLevel })),
  ...PRODUCTION_DISTRICTS.map((a) => ({ id: a.id, name: a.name, level: "district" as ScopeLevel })),
  ...PRODUCTION_SALONS.map((a) => ({ id: a.id, name: a.name, level: "salon" as ScopeLevel })),
];

export interface HubUser {
  id: string;
  email: string;
  displayName: string;
  role: string;
  status: DirectoryUser["status"];
  scope: DirectoryUser["scope"];
  /** Role and area were set by hand, so Woven's nightly sync leaves them alone. */
  held?: boolean;
}
const forHub = (u: DirectoryUser): HubUser => ({ id: u.id, email: u.email, displayName: u.displayName, role: u.role, status: u.status, scope: u.scope });

/** The acting admin's own account here. Throws when they have none that may manage users. */
async function actorFrom(emails: readonly string[], users: readonly DirectoryUser[]): Promise<DirectoryActor> {
  await Promise.all([ensurePermissionsLoaded(), ensureDistrictsLoaded()]);
  const mine = users.find(
    (u) => u.status === "active" && emails.includes(u.email.trim().toLowerCase()) && hasPermission(activePermissionMatrix(), u.role, "manage_users"),
  );
  if (!mine) throw new DirectoryError("forbidden_grant", `You are not an administrator in ${ACTIVE_BRAND.productName}, so its users cannot be changed from the Hub.`, 403);
  return { id: mine.id, email: mine.email, role: mine.role, scope: mine.scope };
}

export async function hubUsersForPartner(request: HubUsersRequest, redirectTo: string) {
  const users = await listUsers();
  const actor = await actorFrom(request.actor, users);
  if (request.action === "list") {
    const [held, districts] = await Promise.all([readPositionHolds().catch(() => new Set<string>()), districtBoard().catch(() => null)]);
    return {
      app: ACTIVE_BRAND.productName,
      actorId: actor.id,
      roles: ROLES.map((value) => ({ value: value as string, label: ROLE_LABEL[value] })),
      levels: LEVELS,
      areas: areas(),
      districts,
      users: users.map((u) => ({ ...forHub(u), held: held.has(u.id) })),
    };
  }
  if (request.action === "invite") return { user: forHub(await inviteUser({ ...request.user, redirectTo }, actor)) };
  if (request.action !== "update") return { notes: await changeDistricts(request, actor, users) };
  const before = users.find((u) => u.id === request.id);
  const hold = await holdFromWoven(request, before, actor);
  try {
    return { user: forHub(await patchUser(request.id, request.changes, actor)) };
  } catch (error) {
    // Refused, so the account is kept from Woven, or not, exactly as before.
    if (hold) await setPositionHold(request.id, hold === "removed", actor.email).catch(() => undefined);
    throw error;
  }
}

/**
 * A role or area changed here is set by hand: the nightly Woven position sync then leaves both alone, until the admin
 * lets Woven update them again. A termination in Woven still turns the account off.
 */
async function holdFromWoven(request: Extract<HubUsersRequest, { action: "update" }>, before: DirectoryUser | undefined, actor: DirectoryActor): Promise<"added" | "removed" | null> {
  const { role, scope } = request.changes;
  if (!before || (role === undefined && scope === undefined && request.followWoven === undefined)) return null;
  const held = (await readPositionHolds()).has(before.id);
  const area = (value: unknown) => {
    const s = record(value);
    return JSON.stringify([s?.level, s?.primaryAreaId ?? null, Array.isArray(s?.alsoCoversAreaIds) ? [...s.alsoCoversAreaIds].map(String).sort() : []]);
  };
  const changed = (role !== undefined && role !== before.role) || (scope !== undefined && area(scope) !== area(before.scope));
  const want = request.followWoven === undefined ? held || changed : !request.followWoven;
  if (want === held) return null;
  await setPositionHold(before.id, want, actor.email);
  return want ? "added" : "removed";
}
