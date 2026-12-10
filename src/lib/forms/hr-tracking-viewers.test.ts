import { afterEach, describe, expect, it, vi } from "vitest";

import { HR_TRACKING_SHEET_EMAILS, mayUseHrTrackingSheet } from "./hr-tracking-viewers";

/**
 * Pau, 10 Dec 2026, on the "HR tracking spreadsheet" panel: "make sure its only visible to those people in both apps".
 * The list lives in Vercel (HR_TRACKING_SHEET_EMAILS); every address here is invented.
 */
const HR = { hrApprover: true, role: "district_manager" as const, verified: true };
const ADMIN = { hrApprover: false, role: "admin" as const, verified: true };
const MANAGER = { hrApprover: false, role: "salon_director" as const, verified: true };

afterEach(() => vi.unstubAllEnvs());

describe("who sees HR's tracking spreadsheet", () => {
  it("with the list set, only a verified sign-in on it, whatever the letter case: other HR approvers and administrators see nothing", () => {
    vi.stubEnv(HR_TRACKING_SHEET_EMAILS, " Wren.Ashby@example.test ,  tamsin.vale@example.test ");
    expect(mayUseHrTrackingSheet({ ...HR, email: "wren.ashby@example.test" })).toBe(true);
    expect(mayUseHrTrackingSheet({ ...MANAGER, email: "TAMSIN.VALE@example.test" })).toBe(true);
    expect(mayUseHrTrackingSheet({ ...HR, email: "other.hr@example.test" })).toBe(false);
    expect(mayUseHrTrackingSheet({ ...ADMIN, email: "owner@example.test" })).toBe(false);
    expect(mayUseHrTrackingSheet({ ...HR })).toBe(false);
    expect(mayUseHrTrackingSheet({ ...HR, email: "wren.ashby@example.test", verified: false })).toBe(false);
  });

  it("with no list, the earlier rule: HR approvers and administrators, never a manager or an unverified sign-in", () => {
    vi.stubEnv(HR_TRACKING_SHEET_EMAILS, " , ");
    expect(mayUseHrTrackingSheet(HR)).toBe(true);
    expect(mayUseHrTrackingSheet(ADMIN)).toBe(true);
    expect(mayUseHrTrackingSheet(MANAGER)).toBe(false);
    expect(mayUseHrTrackingSheet({ ...HR, verified: false })).toBe(false);
  });
});
