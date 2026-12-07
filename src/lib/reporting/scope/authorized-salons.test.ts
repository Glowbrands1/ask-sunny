import { describe, expect, it } from "vitest";

import {
  admitsSalonNumber,
  authorizedLocationIds,
  authorizedSalonNumbers,
  narrowSalonSelection,
  reportingScopeOf,
  rosterSalonNumbers,
  salonNumberOf,
  scopeAreaLabel,
  scopeNoticeSentence,
} from "./authorized-salons";
import { PRODUCTION_SALONS } from "@/data/salons";
import type { AccessScope } from "@/types";

/**
 * ============================================================================
 * THE ACCOUNT THE 14 SEPTEMBER REVIEW TESTED
 * ============================================================================
 *
 * "The second employee view account is labeled Regional Manager but is scoped
 *  to MO Kansas City Wornall."
 *
 * Wornall is `loc-0306`, salon number `0306`, in the Patterson district. Every
 * assertion below is written against that account, because it is the one the
 * reviewer had in front of them.
 */
const WORNALL: AccessScope = {
  level: "salon",
  primaryAreaId: "loc-0306",
  alsoCoversAreaIds: [],
};

const ADMIN: AccessScope = {
  level: "global",
  primaryAreaId: null,
  alsoCoversAreaIds: [],
};

const DISTRICT_3: AccessScope = {
  level: "district",
  // Shelley Harrison's district since 18 Nov 2026 (Lawrence, Overland Park, Shawnee); Patterson's before.
  primaryAreaId: "dist-harrison-shelley",
  alsoCoversAreaIds: [],
};

const REGION_A: AccessScope = {
  level: "region",
  primaryAreaId: "reg-patterson-madeline",
  alsoCoversAreaIds: [],
};

describe("a salon-scoped account reaches exactly its own salon", () => {
  it("resolves MO Kansas City Wornall to one salon number", () => {
    expect(authorizedSalonNumbers(WORNALL)).toEqual(["0306"]);
  });

  it("is not unrestricted", () => {
    const scope = reportingScopeOf(WORNALL);
    expect(scope.unrestricted).toBe(false);
    expect(scope.salonNumbers).toEqual(["0306"]);
    expect(scope.areaLabel).toBe("MO Kansas City Wornall");
  });

  it("admits its own salon and refuses every other one on the roster", () => {
    const scope = reportingScopeOf(WORNALL);
    expect(admitsSalonNumber(scope, "0306")).toBe(true);
    for (const number of rosterSalonNumbers().filter((entry) => entry !== "0306")) {
      expect(admitsSalonNumber(scope, number)).toBe(false);
    }
  });

  it("refuses a row that carries no salon number at all", () => {
    // Unprovable is not permitted. An unrestricted reader still sees it.
    expect(admitsSalonNumber(reportingScopeOf(WORNALL), null)).toBe(false);
    expect(admitsSalonNumber(reportingScopeOf(ADMIN), null)).toBe(true);
  });
});

describe("an unrestricted account is not narrowed", () => {
  it("returns null for a global scope, which is not the same as an empty list", () => {
    expect(authorizedSalonNumbers(ADMIN)).toBeNull();
    expect(reportingScopeOf(ADMIN).unrestricted).toBe(true);
  });

  it("treats an absent scope as unenforced, matching the Forms posture", () => {
    // A demo actor has no verified identity, so there is no assignment to
    // enforce; live mode refuses an unauthenticated caller before this point.
    expect(authorizedSalonNumbers(null)).toBeNull();
    expect(reportingScopeOf(undefined).unrestricted).toBe(true);
  });
});

describe("district and region scopes resolve through the roster", () => {
  it("gives the Harrison district exactly the salons the roster puts in it", () => {
    const expected = PRODUCTION_SALONS.filter((entry) => entry.districtId === "dist-harrison-shelley")
      .map((entry) => salonNumberOf(entry.id))
      .sort();
    expect(authorizedSalonNumbers(DISTRICT_3)).toEqual(expected);
    expect(authorizedSalonNumbers(DISTRICT_3)).toContain("0468");
  });

  it("gives the region every salon, because production has exactly one", () => {
    /*
     * Reporting reports a single `region_label` across all fifteen rows, so a
     * region scope and the whole roster are the same set today. Asserted as
     * equality rather than as "more than nothing", so a second region arriving
     * in the data fails here instead of silently widening somebody's access.
     */
    const numbers = authorizedSalonNumbers(REGION_A)!;

    expect(numbers.sort()).toEqual(rosterSalonNumbers().sort());
    expect(PRODUCTION_SALONS.every((entry) => entry.regionId === "reg-patterson-madeline")).toBe(
      true,
    );
  });

  it("adds 'also covers' areas to the primary one", () => {
    const both = authorizedSalonNumbers({
      level: "region",
      primaryAreaId: "reg-patterson-madeline",
      alsoCoversAreaIds: ["dist-cotton-sarah"],
    })!;
    expect(both.sort()).toEqual(rosterSalonNumbers().sort());
  });
});

describe("an area the roster cannot resolve fails CLOSED", () => {
  it("yields no salons rather than all of them", () => {
    const unknown = authorizedSalonNumbers({
      level: "district",
      primaryAreaId: "dist-does-not-exist",
      alsoCoversAreaIds: [],
    });
    // EMPTY, not null. Null would mean "unrestricted" and is the failure this
    // whole module exists to prevent.
    expect(unknown).toEqual([]);
    expect(reportingScopeOf({
      level: "district",
      primaryAreaId: "dist-does-not-exist",
      alsoCoversAreaIds: [],
    }).unrestricted).toBe(false);
  });

  it("yields no salons for a salon-level scope with no assignment", () => {
    expect(
      authorizedSalonNumbers({ level: "salon", primaryAreaId: null, alsoCoversAreaIds: [] }),
    ).toEqual([]);
  });

  it("says so in a sentence a reader can act on", () => {
    const scope = reportingScopeOf({
      level: "salon",
      primaryAreaId: null,
      alsoCoversAreaIds: [],
    });
    expect(scopeNoticeSentence(scope)).toMatch(/no salon assigned/i);
    expect(scopeNoticeSentence(scope)).toMatch(/User Management/);
  });
});

describe("a selection can never widen past the boundary", () => {
  const scope = reportingScopeOf(WORNALL);

  it("narrows an empty request to the allowlist rather than to everything", () => {
    expect(narrowSalonSelection(scope, [])).toEqual(["0306"]);
  });

  it("drops a salon the account may not see", () => {
    // The exact prompt-manipulation shape: ask for someone else's salon.
    expect(narrowSalonSelection(scope, ["0313", "0468"])).toEqual([]);
  });

  it("keeps only the intersection when a request mixes both", () => {
    expect(narrowSalonSelection(scope, ["0313", "0306", "0468"])).toEqual(["0306"]);
  });

  it("asking for an unauthorized salon yields NOTHING, never everything", () => {
    // A filter that falls through to "all" on an empty match is how a boundary
    // gets crossed by asking for something outside it.
    const result = narrowSalonSelection(scope, ["0999"]);
    expect(result).toEqual([]);
    expect(result).not.toEqual(scope.salonNumbers);
  });

  it("leaves an unrestricted request untouched", () => {
    const admin = reportingScopeOf(ADMIN);
    expect(narrowSalonSelection(admin, ["0313", "0306"])).toEqual(["0313", "0306"]);
    expect(narrowSalonSelection(admin, [])).toEqual([]);
  });
});

describe("the location-id spelling of the same entitlement", () => {
  it("maps salon numbers back to the form layer's location ids", () => {
    expect(authorizedLocationIds(WORNALL)).toEqual(["loc-0306"]);
  });

  it("is null for an unrestricted account", () => {
    expect(authorizedLocationIds(ADMIN)).toBeNull();
  });

  it("covers a district's salons", () => {
    expect(authorizedLocationIds(DISTRICT_3)).toContain("loc-0468");
    expect(authorizedLocationIds(DISTRICT_3)!.length).toBeGreaterThan(1);
  });
});

describe("salon ids keep their leading zeros", () => {
  it("strips the prefix as text and never parses the number", () => {
    expect(salonNumberOf("loc-0306")).toBe("0306");
    // `Number("0306")` is 306, which is a different salon's history.
    expect(salonNumberOf("loc-0306")).not.toBe("306");
  });

  it("returns null for an id that does not name a salon", () => {
    expect(salonNumberOf("dist-patterson-madeline")).toBeNull();
    expect(salonNumberOf("reg-patterson-madeline")).toBeNull();
    expect(salonNumberOf("loc-")).toBeNull();
  });
});

describe("the notice names the assignment", () => {
  it("labels a salon, a district and a region", () => {
    expect(scopeAreaLabel(WORNALL)).toBe("MO Kansas City Wornall");
    expect(scopeAreaLabel(DISTRICT_3)).toContain("Harrison");
    expect(scopeAreaLabel(REGION_A)).toContain("Patterson");
  });

  it("says nothing for an unrestricted account, which has no assignment", () => {
    expect(scopeAreaLabel(ADMIN)).toBeNull();
    expect(scopeNoticeSentence(reportingScopeOf(ADMIN))).toBeNull();
  });

  it("does not show an internal id to a reader", () => {
    expect(
      scopeAreaLabel({ level: "salon", primaryAreaId: "loc-9999", alsoCoversAreaIds: [] }),
    ).toBeNull();
  });
});

/**
 * ============================================================================
 * ADDITIONAL LOCATIONS: WHAT THEY GRANT, AND WHAT THEY MUST NOT
 * ============================================================================
 */
describe("additional locations (explicit salons)", () => {
  it("one location: only the primary", () => {
    expect(authorizedSalonNumbers(WORNALL)).toEqual(["0306"]);
  });

  it("primary + one additional: exactly those two, and nothing else", () => {
    expect(
      authorizedSalonNumbers({ level: "salon", primaryAreaId: "loc-0306", alsoCoversAreaIds: ["loc-0394"] }),
    ).toEqual(["0306", "0394"]);
  });

  it("primary + several additional: exactly the named salons", () => {
    expect(
      authorizedSalonNumbers({
        level: "salon",
        primaryAreaId: "loc-0306",
        alsoCoversAreaIds: ["loc-0394", "loc-0468", "loc-0476"],
      }),
    ).toEqual(["0306", "0394", "0468", "0476"]);
  });

  it("never reaches an unassigned salon", () => {
    const numbers = authorizedSalonNumbers({
      level: "salon",
      primaryAreaId: "loc-0306",
      alsoCoversAreaIds: ["loc-0394"],
    })!;
    for (const salon of PRODUCTION_SALONS) {
      expect(numbers.includes(salon.salonNumber), salon.salonNumber).toBe(
        ["0306", "0394"].includes(salon.salonNumber),
      );
    }
  });

  it("a duplicate, or the primary listed again, changes nothing", () => {
    expect(
      authorizedSalonNumbers({
        level: "salon",
        primaryAreaId: "loc-0306",
        alsoCoversAreaIds: ["loc-0306", "loc-0394", "loc-0394"],
      }),
    ).toEqual(["0306", "0394"]);
  });

  it("a district manager given one extra salon gets that salon in addition to the district", () => {
    /*
     * THE GAP THIS CLOSES. `loc-0462` is in the NE Central district, so use a salon
     * OUTSIDE Cotton's: Cotton + Lawrence (Liberty, the salon used here before 18 Nov 2026, is Cotton's now). Before, the salon id was read as a
     * district id, matched nothing, and the assignment looked saved but did
     * nothing.
     */
    const numbers = authorizedSalonNumbers({
      level: "district",
      primaryAreaId: "dist-cotton-sarah",
      alsoCoversAreaIds: ["loc-0468"],
    })!;
    const cotton = PRODUCTION_SALONS.filter((s) => s.districtId === "dist-cotton-sarah").map((s) => s.salonNumber);
    expect(numbers.sort()).toEqual([...cotton, "0468"].sort());
  });

  it("an explicit salon on a district scope adds ONE salon, never its district", () => {
    const numbers = authorizedSalonNumbers({
      level: "district",
      primaryAreaId: "dist-cotton-sarah",
      alsoCoversAreaIds: ["loc-0468"],
    })!;
    // Lawrence is Harrison's; Harrison's other salons must not come with it (Liberty / Patterson before 18 Nov 2026).
    expect(numbers).not.toContain("0476");
    expect(numbers).not.toContain("0463");
  });

  it("a district id on a salon scope still grants nothing (no widening)", () => {
    expect(
      authorizedSalonNumbers({
        level: "salon",
        primaryAreaId: "loc-0306",
        alsoCoversAreaIds: ["dist-cotton-sarah"],
      }),
    ).toEqual(["0306"]);
  });

  it("an unknown salon id is carried as a number but is never invented into a location id", () => {
    // Roster membership is validated when the assignment is saved; here an id
    // that is not on the roster maps to no location id.
    const scope: AccessScope = { level: "salon", primaryAreaId: "loc-0306", alsoCoversAreaIds: ["loc-9999"] };
    expect(authorizedLocationIds(scope)).toEqual(["loc-0306"]);
  });

  it("global stays unrestricted and ignores any list", () => {
    expect(
      authorizedSalonNumbers({ level: "global", primaryAreaId: null, alsoCoversAreaIds: ["loc-0394"] }),
    ).toBeNull();
  });
});
