/**
 * District changes an administrator saves on the Leadership Hub's People page (Madeline, 25 Dec 2026: "Assign and change
 * their district, stores and teams" without asking for a code change each time).
 *
 * Each saved change has a first day. It applies from that day on and never to anything earlier (the 28 Dec 2026 meeting:
 * "only data moving forward"). The checked-in roster is the starting point; the changes are replayed on it in date order.
 * Woven is never written to. Pure, and the same file in both sibling apps.
 */
export interface DistrictChange {
  readonly id: string;
  /** `move`: one salon or store goes to `district`. `manager`: `district` is run by `manager` (null: nobody). */
  readonly kind: "move" | "manager";
  readonly locationId: string | null;
  readonly district: string;
  /** For a move: the district it was in the day before. */
  readonly fromDistrict: string | null;
  /** `"Last, First"`, as the roster names the person who runs a district. */
  readonly manager: string | null;
  /** First day it applies, `YYYY-MM-DD`. */
  readonly effective: string;
  readonly createdAt: string;
  readonly createdBy: string;
}

export interface DistrictState {
  /** Location id → district name; null when it is in none. */
  readonly locations: Readonly<Record<string, string | null>>;
  /** Every district that has a location. */
  readonly districts: readonly { readonly name: string; readonly manager: string | null }[];
}

/** A location and someone who used to run its district and no longer does. */
export interface FormerManager {
  readonly locationId: string;
  readonly manager: string;
}

/** Two spellings of one district name: case, spacing and punctuation do not make a second district. */
export const districtKey = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
const sameDistrict = (a: string | null, b: string | null) => a !== null && b !== null && districtKey(a) === districtKey(b);
const letters = (value: string | null | undefined): string => (value ?? "").toLowerCase().replace(/[^a-z]/g, "");
const sameManager = (a: string | null, b: string | null) => letters(a) === letters(b);

/** Date order; on one day, the order they were saved in, with moves before who runs what. */
export function inOrder(changes: readonly DistrictChange[]): DistrictChange[] {
  return [...changes].sort(
    (a, b) => a.effective.localeCompare(b.effective) || a.createdAt.localeCompare(b.createdAt) || b.kind.localeCompare(a.kind) || a.id.localeCompare(b.id),
  );
}

/** The districts on `day`, and who used to run each location's district and no longer does. */
export function replayDistricts(base: DistrictState, changes: readonly DistrictChange[], day: string): { state: DistrictState; former: FormerManager[] } {
  const locations: Record<string, string | null> = { ...base.locations };
  const districts = base.districts.map((d) => ({ ...d }));
  const find = (name: string | null) => districts.find((d) => sameDistrict(d.name, name));
  const former: FormerManager[] = [];
  for (const change of inOrder(changes)) {
    if (change.effective > day) break;
    let district = find(change.district);
    if (change.kind === "move") {
      if (!change.locationId || !(change.locationId in locations)) continue;
      if (!district) districts.push((district = { name: change.district, manager: null }));
      const before = find(locations[change.locationId]!)?.manager;
      if (before) former.push({ locationId: change.locationId, manager: before });
      locations[change.locationId] = district.name;
    } else if (district) {
      const before = district.manager;
      if (before) for (const [locationId, name] of Object.entries(locations)) if (sameDistrict(name, district.name)) former.push({ locationId, manager: before });
      district.manager = change.manager;
    }
  }
  return {
    state: { locations, districts: districts.filter((d) => Object.values(locations).some((name) => sameDistrict(name, d.name))) },
    former: former.filter((f) => !sameManager(find(locations[f.locationId]!)?.manager ?? null, f.manager)),
  };
}

/** The saved district of a location on `day`, or null when no saved move has started by then. */
export function savedDistrictOn(changes: readonly DistrictChange[], locationId: string, day: string): string | null {
  return inOrder(changes).filter((c) => c.kind === "move" && c.locationId === locationId && c.effective <= day).at(-1)?.district ?? null;
}

const wordsOf = (value: string | null | undefined): string[] => (value ?? "").toLowerCase().replace(/['’]/g, "").split(/[^a-z]+/).filter(Boolean);

/**
 * Whether this account is the person named `"Last, First"`: its email name or display name has both names as whole words,
 * so "Ann Smith" is not "Joann Smithson". An email with no separator counts when it is exactly the two names.
 */
export function isManager(manager: string | null | undefined, email: string | null, displayName: string | null): boolean {
  const [last, first] = (manager ?? "").split(",").map(wordsOf);
  if (!first?.length || !last?.length) return false;
  const mailbox = email?.split("@")[0];
  if ([[...first, ...last], [...last, ...first]].some((name) => name.join("") === letters(mailbox))) return true;
  return [wordsOf(mailbox), wordsOf(displayName)].some((words) => [...first, ...last].every((word) => words.includes(word)));
}

/** `"Quill Marlowe"` → `"Marlowe, Quill"`. Null when there is no first and last name. */
export function managerNameOf(displayName: string): string | null {
  const parts = displayName.trim().replace(/,/g, " ").split(/\s+/).filter((part) => letters(part));
  return parts.length < 2 ? null : `${parts.at(-1)}, ${parts[0]}`;
}
/** `"Marlowe, Quill"` → `"Quill Marlowe"`. */
export const spokenName = (manager: string): string => manager.split(",").map((part) => part.trim()).reverse().join(" ");
