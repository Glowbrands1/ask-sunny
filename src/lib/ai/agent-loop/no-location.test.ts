import { describe, expect, it } from "vitest";

import { namesNonSalonLocation, scopeRoster } from "@/lib/forms/employee-roster";

import { saysNoLocation } from "./no-location";

/**
 * NON_SALON_EMPLOYEE_NO_LOCATION_ENABLED (Pau, 7 Dec 2026): "A policy review for a non-store employee (corporate office)
 * must not ask for a store." The manager's statement and the staff list's marker; the card itself is held by the replay
 * case `dec7-agent-loop-non-salon-policy-review-cases.ts`. Every person is invented.
 */
describe("the manager says the person works at no salon", () => {
  it.each([
    "policy review for Morgan Vale, she works at the corporate office",
    "policy review for Morgan Vale, he's based at the home office",
    "Morgan Vale is a corporate employee, policy review please",
    "she doesn't work at a salon",
    "policy review for Morgan Vale, not at a salon",
  ])("%s", (words) => {
    expect(saysNoLocation(words, "salon")).toBe(true);
  });

  it.each([
    "policy review for Morgan Vale, corporate called me about her",
    "coaching form for Morgan Vale on the corporate dress code",
    "policy review for Morgan Vale at Kearney",
  ])("not a statement about where they work: %s", (words) => {
    expect(saysNoLocation(words, "salon")).toBe(false);
  });
});

describe("the staff list carries Woven's non-salon marker", () => {
  it("a global login's roster keeps a person with no salon and the marker", () => {
    const roster = scopeRoster(
      [{ id: "e-morgan-vale", firstName: "Morgan", lastName: "Vale", preferredFirstName: null, employmentStatus: "active", salonIds: [], nonLocation: true }],
      { level: "global", primaryAreaId: null, alsoCoversAreaIds: [] } as never,
    );
    expect(roster).toEqual([{ id: "e-morgan-vale", firstName: "Morgan", lastName: "Vale", preferredFirstName: null, salonIds: [], nonLocation: true }]);
  });

  it("a primary location named like a non-salon one", () => {
    expect(namesNonSalonLocation("Corporate")).toBe(true);
    expect(namesNonSalonLocation("Home Office")).toBe(true);
    expect(namesNonSalonLocation("KS Lawrence")).toBe(false);
    expect(namesNonSalonLocation(null)).toBe(false);
  });
});
