import "server-only";

import { DirectoryError, type DirectoryActor, type DirectoryUser } from "@/lib/admin/user-directory";
import { businessToday } from "@/lib/business-date";
import { ROLES, ROLE_LABEL } from "@/lib/permissions";

import { districtKey, isManager, managerNameOf, replayDistricts, spokenName, type DistrictChange } from "./changes";
import { BASE_STATE, DISTRICT_ROSTER } from "./roster";
import { cancelDistrictChange, insertDistrictChanges, reloadDistricts } from "./store";

/** The Leadership Hub's People page: the districts here, what is scheduled, and changing them. Called by `partner/hub-users.ts` once the acting admin is known. */
export type DistrictRequest =
  | { action: "district_move"; locationIds: string[]; district: string; effective: string; managerId: string | null }
  | { action: "district_manager"; district: string; managerId: string | null; effective: string }
  | { action: "district_cancel"; id: string };

export interface DistrictBoard {
  today: string;
  /** The earliest first day a change may have. */
  earliest: string;
  districts: { name: string; manager: string | null; locationIds: string[] }[];
  /** Locations in no district here. */
  unassigned: string[];
  /** Saved changes, newest first day first. `started`: in force, so it can no longer be cancelled. */
  changes: { id: string; kind: "move" | "manager"; locationId: string | null; from: string | null; to: string; manager: string | null; effective: string; by: string; started: boolean }[];
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const DISTRICT_NAME = /^[\p{L}\p{N}][\p{L}\p{N} .,'&/-]{1,59}$/u;
const MAX_SHOWN = 60;
const refuse = (message: string, status = 400) => new DirectoryError("invalid_input", message, status);
const firstOfMonth = (day: string) => `${day.slice(0, 7)}-01`;
const isDay = (value: string) => ISO.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().startsWith(value);

/** Null when the database update has not been run. Throws when the changes cannot be read. */
export async function districtBoard(): Promise<DistrictBoard | null> {
  const changes = await reloadDistricts();
  if (!changes) return null;
  const today = businessToday();
  const { state } = replayDistricts(BASE_STATE, changes, today);
  const inDistrict = (name: string | null) => Object.keys(state.locations).filter((id) => (name === null ? state.locations[id] === null : state.locations[id] !== null && districtKey(state.locations[id]!) === districtKey(name)));
  return {
    today,
    earliest: firstOfMonth(today),
    districts: state.districts.map((d) => ({ name: d.name, manager: d.manager ? spokenName(d.manager) : null, locationIds: inDistrict(d.name) })).sort((a, b) => a.name.localeCompare(b.name)),
    unassigned: inDistrict(null),
    changes: [...changes]
      .sort((a, b) => b.effective.localeCompare(a.effective) || b.createdAt.localeCompare(a.createdAt))
      .slice(0, MAX_SHOWN)
      .map((c) => ({ id: c.id, kind: c.kind, locationId: c.locationId, from: c.fromDistrict, to: c.district, manager: c.manager ? spokenName(c.manager) : null, effective: c.effective, by: c.createdBy, started: c.effective <= today })),
  };
}

/** Saves one change. Returns what the admin should still look at, as whole sentences. */
export async function changeDistricts(request: DistrictRequest, actor: DirectoryActor, users: readonly DirectoryUser[]): Promise<string[]> {
  if (actor.scope && actor.scope.level !== "global") throw new DirectoryError("forbidden_grant", "Your own account covers only some areas here, so you cannot change districts.", 403);
  const changes = await reloadDistricts();
  if (!changes) throw refuse("Districts are not set up here yet: the database update has not been run.", 409);
  if (request.action === "district_cancel") {
    if (!(await cancelDistrictChange(request.id, actor.email))) throw refuse("That change has already started or was cancelled. Make a new change instead.", 409);
    await reloadDistricts();
    return [];
  }

  const today = businessToday();
  const { effective } = request;
  const latest = `${Number(today.slice(0, 4)) + 1}${today.slice(4)}`;
  if (!isDay(effective) || effective < firstOfMonth(today) || effective > latest) throw refuse("Choose a first day from the start of this month up to a year from now.");
  const { state } = replayDistricts(BASE_STATE, changes, effective);
  const existing = state.districts.find((d) => districtKey(d.name) === districtKey(request.district));
  const typed = request.district.trim().replace(/\s+/g, " ");
  const manager = managerFor(request.managerId, users);

  const next: Omit<DistrictChange, "id" | "createdAt" | "createdBy">[] = [];
  if (request.action === "district_move") {
    if (!existing && (!DISTRICT_NAME.test(typed) || !districtKey(typed))) throw refuse("Give the new district a name: letters, numbers and spaces, up to 60.");
    const district = existing?.name ?? typed;
    const ids = [...new Set(request.locationIds)];
    if (ids.length === 0 || ids.some((id) => !(id in state.locations))) throw refuse(`Choose at least one ${DISTRICT_ROSTER.unit}.`);
    const moving = ids.filter((id) => state.locations[id] === null || districtKey(state.locations[id]!) !== districtKey(district));
    if (moving.length === 0) throw refuse(`${ids.length === 1 ? "It is" : "They are"} already in ${district} on that day.`);
    for (const locationId of moving) next.push({ kind: "move", locationId, district, fromDistrict: state.locations[locationId]!, manager: null, effective });
    if (!existing && manager) next.push({ kind: "manager", locationId: null, district, fromDistrict: null, manager: manager.name, effective });
  } else {
    if (!existing) throw refuse("There is no district with that name on that day.");
    if ((existing.manager ?? null) === (manager?.name ?? null)) throw refuse(manager ? `${spokenName(manager.name)} already runs ${existing.name} on that day.` : `Nobody runs ${existing.name} on that day.`);
    next.push({ kind: "manager", locationId: null, district: existing.name, fromDistrict: null, manager: manager?.name ?? null, effective });
  }
  await insertDistrictChanges(next, actor.email);
  await reloadDistricts();

  const notes: string[] = [];
  if (manager) {
    const { user } = manager;
    if (ROLES.indexOf(user.role) < ROLES.indexOf("district_manager")) {
      notes.push(`${user.displayName} is ${ROLE_LABEL[user.role]} here. Change their role to ${ROLE_LABEL.district_manager} so they see the district's forms.`);
    } else if (user.scope.level !== "global" && user.role === "district_manager") {
      notes.push(`${user.displayName}'s own account is set to certain areas. Check what they cover in the People list.`);
    }
  }
  // Someone who stops running a place keeps what an administrator gave them by hand, so say so.
  const { former } = replayDistricts(BASE_STATE, [...changes, ...next.map((c, i) => ({ ...c, id: `new-${i}`, createdAt: "9", createdBy: "" }))], effective);
  const touched = new Set(next.flatMap((c) => (c.locationId ? [c.locationId] : Object.keys(state.locations).filter((id) => state.locations[id] !== null && districtKey(state.locations[id]!) === districtKey(c.district)))));
  const names = new Set(former.filter((f) => touched.has(f.locationId)).map((f) => f.manager));
  for (const user of users) {
    if (user.status === "disabled" || user.role !== "district_manager" || user.scope.level === "global") continue;
    if ([...names].some((name) => isManager(name, user.email, user.displayName))) notes.push(`${user.displayName}'s own account may still cover what they no longer run. Check it in the People list.`);
  }
  return notes;
}

function managerFor(id: string | null, users: readonly DirectoryUser[]): { name: string; user: DirectoryUser } | null {
  if (id === null) return null;
  const user = users.find((u) => u.id === id && u.status !== "disabled");
  if (!user) throw refuse("That person has no working account here.");
  const name = managerNameOf(user.displayName);
  if (!name) throw refuse(`${user.displayName} needs a first and last name on their account before they can run a district.`);
  // A district is run by a name, so a second account with it would see the district's forms too.
  if (users.some((u) => u.id !== id && u.status !== "disabled" && isManager(name, u.email, u.displayName))) throw refuse(`Another account here is also named ${spokenName(name)}. Change one of the names first.`);
  return { name, user };
}
