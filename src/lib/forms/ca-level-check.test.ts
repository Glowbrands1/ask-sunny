import { afterEach, describe, expect, it, vi } from "vitest";

import type { FormsActor } from "./access";
import { caLevelCheckFor, type CaLevelCheckDeps } from "./ca-level-check";
import { HR_TRACKING_SHEET_EMAILS } from "./hr-tracking-viewers";

/*
 * Pau, 11 Dec 2026: the CA check "should always reference to the Sheet". Who gets it, and from which sources. Every
 * person and email is invented.
 */
const HR: FormsActor = { id: "hr-1", role: "district_manager", verified: true, scope: null, visibility: null, hrApprover: true, email: "hr.person@example.test" };
const CA = { id: "f-1", templateKey: "dpoa", employeeName: "Corvina Ashgrove", formDate: "2026-12-09", locationId: "loc-1" };

const deps: CaLevelCheckDeps = {
  formLevel: async () => "verbal",
  sheet: async () => ({
    kind: "read",
    more: false,
    uploadedOn: "12/10/2026",
    entries: [{ kind: "corrective_action", employee: "Corvina Ashgrove", date: "10/06/2026", decided: null, level: "verbal", what: "verbal - late", location: "kearney", notes: null, tracked: null }],
  }),
  onFile: async () => ({ attach: [], possible: [], identity: "verified" as never }),
};

afterEach(() => vi.unstubAllEnvs());

describe("who gets the Corrective Action level check", () => {
  it("someone who may see HR's sheet gets the sheet's earlier Verbal, flagged", async () => {
    vi.stubEnv("CA_LEVEL_CHECK_ENABLED", "true");
    const check = await caLevelCheckFor(HR, CA, deps);
    expect(check?.flag).toContain("had a Verbal Warning on 10/06/2026 (HR's tracking sheet)");
  });

  it("nobody, with the flag off", async () => {
    vi.stubEnv("CA_LEVEL_CHECK_ENABLED", "");
    expect(await caLevelCheckFor(HR, CA, deps)).toBeNull();
  });

  it("not someone off HR_TRACKING_SHEET_EMAILS, and not on another form", async () => {
    vi.stubEnv("CA_LEVEL_CHECK_ENABLED", "true");
    vi.stubEnv(HR_TRACKING_SHEET_EMAILS, "someone.else@example.test");
    expect(await caLevelCheckFor(HR, CA, deps)).toBeNull();
    vi.stubEnv(HR_TRACKING_SHEET_EMAILS, "");
    expect(await caLevelCheckFor(HR, { ...CA, templateKey: "stc-exit" }, deps)).toBeNull();
  });

  it("a forms-on-file read that failed is said, never read as no history", async () => {
    vi.stubEnv("CA_LEVEL_CHECK_ENABLED", "true");
    const check = await caLevelCheckFor(HR, CA, { ...deps, onFile: async () => ({ attach: [], possible: [], identity: "verified" as never, unavailable: true }) });
    expect(check?.onFile).toBe("unavailable");
    expect(check?.flag).toContain("(HR's tracking sheet)");
  });
});
