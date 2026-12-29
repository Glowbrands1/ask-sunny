import { DISTRICT_MOVES } from "@/data/district-moves";
import { PRODUCTION_DISTRICTS, PRODUCTION_REGIONS, PRODUCTION_SALONS, type ProductionDistrict, type ProductionSalon } from "@/data/salons";
import { districtIdOf } from "@/lib/reporting/scope/area-ids";

import { replayDistricts, type DistrictChange, type DistrictState, type FormerManager } from "./changes";

/**
 * The saved district changes, applied to this app's roster. `PRODUCTION_SALONS` and `PRODUCTION_DISTRICTS` are updated in
 * place, so access, forms, reports, search and the admin screens, which all read them, follow with no other change. With
 * nothing saved the roster is exactly the checked-in one. The server loads the changes (`store.ts`); the browser is given
 * the resulting state with the page (`DistrictsProvider`).
 */
type Mutable<T> = { -readonly [K in keyof T]: T[K] };

const BASE_SALONS = PRODUCTION_SALONS.map((salon) => ({ ...salon }));
const BASE_DISTRICTS = PRODUCTION_DISTRICTS.map((district) => ({ ...district }));

export const BASE_STATE: DistrictState = {
  locations: Object.fromEntries(BASE_SALONS.map((salon) => [salon.id, salon.districtName])),
  districts: BASE_DISTRICTS.map((district) => ({ name: district.name, manager: district.manager ?? null })),
};

/** This app's word for a location. */
export const DISTRICT_ROSTER = { unit: "salon" } as const;

let changes: readonly DistrictChange[] = [];
let former: readonly FormerManager[] = [];
let state: DistrictState | null = null;

/** Every saved change that is not cancelled, started or not. */
export const activeDistrictChanges = (): readonly DistrictChange[] => changes;
/** What the browser needs; null when nothing saved has started. */
export const activeDistrictState = (): DistrictState | null => state;

export function setDistrictState(next: DistrictState | null): void {
  if (!next && !state) return;
  state = next;
  const now = next ?? BASE_STATE;
  const districts: ProductionDistrict[] = now.districts.map(({ name, manager }) => {
    const base = BASE_DISTRICTS.find((district) => district.id === districtIdOf(name));
    return { id: districtIdOf(name), name, ...(manager ? { manager } : {}), regionId: base?.regionId ?? PRODUCTION_REGIONS[0]!.id };
  });
  (PRODUCTION_DISTRICTS as ProductionDistrict[]).splice(0, PRODUCTION_DISTRICTS.length, ...districts);
  for (const salon of PRODUCTION_SALONS as Mutable<ProductionSalon>[]) {
    const name = now.locations[salon.id] ?? BASE_STATE.locations[salon.id]!;
    const district = districts.find((entry) => entry.id === districtIdOf(name));
    salon.districtId = districtIdOf(name);
    salon.districtName = district?.name ?? name;
    salon.regionId = district?.regionId ?? salon.regionId;
  }
}

/** Whether an administrator has moved this salon out of the district it has in the checked-in roster. */
export const districtWasChanged = (locationId: string): boolean => !!state && state.locations[locationId] !== BASE_STATE.locations[locationId];

/** Puts the saved changes in force as of `today` (`YYYY-MM-DD`). */
export function setDistrictChanges(next: readonly DistrictChange[], today: string): void {
  changes = next;
  const replayed = replayDistricts(BASE_STATE, next, today);
  former = replayed.former;
  setDistrictState(next.some((change) => change.effective <= today) ? replayed.state : null);
}

/**
 * Who used to run each salon's district and does not now: the checked-in moves (`district-moves.ts`) and the saved
 * changes. Woven may still list those salons for them.
 */
export function formerManagers(today: string): FormerManager[] {
  const fromFile = DISTRICT_MOVES.filter((move) => move.formerManager && today >= move.effective).map((move) => ({ locationId: `loc-${move.salonNumber}`, manager: move.formerManager! }));
  const runs = (locationId: string) => {
    const districtId = PRODUCTION_SALONS.find((salon) => salon.id === locationId)?.districtId;
    return PRODUCTION_DISTRICTS.find((district) => district.id === districtId)?.manager;
  };
  return [...fromFile.filter((entry) => runs(entry.locationId) !== entry.manager), ...former];
}
