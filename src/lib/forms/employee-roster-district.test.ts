import { describe, expect, it } from "vitest";

import { PRODUCTION_DISTRICTS, PRODUCTION_SALONS } from "@/data/salons";
import type { AccessScope } from "@/types";

import { scopeRoster, type DirectoryRosterRow } from "./employee-roster";

/*
 * E2 (owner's review, 28 Nov 2026): "For a district or regional manager (multi-salon scope), the name lookup/validation
 * against the roster is skipped, so names aren't checked." A district scope read nobody. It reads the salons the
 * district contains (the salons a DM files forms at, #1333); an area that names no salon still reads nobody. Invented
 * people; the salons and district come from the roster.
 */
const DISTRICT = PRODUCTION_DISTRICTS[0]!;
const INSIDE = PRODUCTION_SALONS.find((salon) => salon.districtId === DISTRICT.id)!;
const OUTSIDE = PRODUCTION_SALONS.find((salon) => salon.districtId !== DISTRICT.id)!;
const row = (id: string, firstName: string, lastName: string, salonIds: string[], employmentStatus = "active"): DirectoryRosterRow =>
  ({ id, firstName, lastName, preferredFirstName: null, employmentStatus, salonIds, positionName: null }) as unknown as DirectoryRosterRow;
const ROWS = [row("a", "Corvina", "Ashgrove", [INSIDE.id]), row("b", "Liesel", "Marrowby", [OUTSIDE.id]), row("c", "Tobiah", "Wrenfield", [INSIDE.id], "terminated")];

describe("a district or region reads the roster of the salons it covers (E2)", () => {
  it("a district manager's roster is the district's active people, never another district's", () => {
    const scope: AccessScope = { level: "district", primaryAreaId: DISTRICT.id, alsoCoversAreaIds: [] };
    expect(scopeRoster(ROWS, scope).map((person) => person.id)).toEqual(["a"]);
  });

  it("an area that names no salon still reads nobody (the typed name is used as typed)", () => {
    const scope: AccessScope = { level: "district", primaryAreaId: "dist-nowhere", alsoCoversAreaIds: [] };
    expect(scopeRoster(ROWS, scope)).toEqual([]);
  });
});
