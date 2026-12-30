import { PRODUCTION_DISTRICTS, PRODUCTION_REGIONS, type ProductionArea } from "@/data/salons";
import { isManager } from "@/lib/districts/changes";
import { formerManagers } from "@/lib/districts/roster";
import type { AccessScope, Role } from "@/types";

/**
 * ============================================================================
 * THE DISTRICT (OR REGION) THE ROSTER SAYS THIS MANAGER RUNS
 * ============================================================================
 *
 * Pau, 26 Nov 2026, on District Managers whose account is left on "whole
 * company": "she should though" (see her salons' forms) — "rachel and sarah all
 * district her salon and other salon and her managers forms".
 *
 * The roster records the person who runs every district and region
 * (`"Last, First"`, `src/data/salons.ts`: a district's `manager`, since districts
 * are named by area from 7 Dec 2026; a region's own name). So a District Manager whose stored
 * scope is `global` — which grants no salon for Forms, because every account
 * carries it — is matched to the district the roster names them on, and a
 * Regional Manager to their region. No one has to set anything in User
 * Management, and Reporting (which reads the stored scope) is untouched.
 *
 * The match is strict: the account's email name or display name must contain
 * BOTH the first and the last name, and only one person's areas may match. Anything
 * else names no area: fails closed, never to all salons.
 */

const names = (area: ProductionArea, email: string | null, displayName: string | null): boolean => isManager(area.manager ?? area.name, email, displayName);

/**
 * The salons (`loc-0495`) this DM ran until a change took them away, as of `today` (`YYYY-MM-DD`). Woven may still list
 * them; forms visibility leaves them out.
 */
export function salonsHandedOver(role: Role, email: string | null, displayName: string | null, today: string): string[] {
  if (role !== "district_manager") return [];
  return [...new Set(formerManagers(today).filter((entry) => isManager(entry.manager, email, displayName)).map((entry) => entry.locationId))];
}

/** The district or region scope the roster gives this manager, or null. */
export function rosterScopeForManager(
  role: Role,
  email: string | null,
  displayName: string | null,
): AccessScope | null {
  const [level, areas] =
    role === "district_manager"
      ? (["district", PRODUCTION_DISTRICTS] as const)
      : role === "regional_manager"
        ? (["region", PRODUCTION_REGIONS] as const)
        : [null, [] as readonly ProductionArea[]];
  if (!level) return null;
  const matches = areas.filter((area) => names(area, email, displayName));
  // Several districts are one manager's own when the roster names the same person on each (set on the Hub's People page).
  if (matches.length === 0 || new Set(matches.map((area) => area.manager ?? area.name)).size > 1) return null;
  return { level, primaryAreaId: matches[0]!.id, alsoCoversAreaIds: matches.slice(1).map((area) => area.id) };
}
