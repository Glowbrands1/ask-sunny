import { describe, expect, it } from "vitest";

import {
  apifyCompletionAlert,
  apifyStaleRunsAlert,
  apifyStartAlert,
  cronThrewAlert,
  followUpNoticesAlert,
  gbpSyncAlert,
  newHireInvitesAlert,
  wovenEmployeeRunAlerts,
} from "./cron-alerts";

/**
 * Owner, 29 Nov 2026: "make sure we see problem first before manager see it". Each scheduled job's failure or
 * half-failure is an ops alert (codes and counts only); a healthy run, or a job switched off on purpose, is none.
 */
describe("Google reviews alerts", () => {
  it("a day's Apify run that could not start tells the owner; already running or switched off is quiet", () => {
    expect(apifyStartAlert({ status: "over_budget" })?.kind).toBe("google_reviews_apify_not_started");
    expect(apifyStartAlert({ status: "not_configured" })?.detail).toContain("(not_configured)");
    for (const status of ["started", "already_running", "disabled"]) expect(apifyStartAlert({ status })).toBeNull();
  });

  it("an Apify run that never reported back tells the owner", () => {
    expect(apifyStaleRunsAlert({ settled: 0 })).toBeNull();
    expect(apifyStaleRunsAlert({ settled: 1 })?.kind).toBe("google_reviews_apify_callback_missed");
  });

  it("a finished Apify run that failed or left salons out tells the owner, codes sorted", () => {
    expect(apifyCompletionAlert({ status: "succeeded", missingStoreCodes: [] })).toBeNull();
    expect(apifyCompletionAlert({ status: "failed", missingStoreCodes: [] })?.kind).toBe("google_reviews_apify_failed");
    const partial = apifyCompletionAlert({ status: "partial", missingStoreCodes: ["S-2", "S-1"] });
    expect(partial?.kind).toBe("google_reviews_apify_partial");
    expect(partial?.detail).toContain("2 salon(s): S-1, S-2");
  });

  it("a Business Profile sync that failed or lost salons tells the owner; a good, off or busy one is quiet", () => {
    const ok = { storeCode: "S-1", status: "ok" };
    expect(gbpSyncAlert({ status: "succeeded", locations: [ok] })).toBeNull();
    expect(gbpSyncAlert({ status: "disabled", locations: [] })).toBeNull();
    expect(gbpSyncAlert({ status: "busy", locations: [] })).toBeNull();
    const alert = gbpSyncAlert({ status: "partial", locations: [ok, { storeCode: "S-2", status: "failed", errorCode: "quota_exceeded" }] });
    expect(alert?.kind).toBe("google_reviews_gbp_sync_failed");
    expect(alert?.detail).toBe("The scheduled Business Profile review sync ended partial, with 1 salon(s) failed (quota_exceeded).");
  });
});

describe("wovenEmployeeRunAlerts", () => {
  const off = { status: "off" } as const;

  it("is quiet when the sync and every step went through, or the sync is off or busy", () => {
    expect(wovenEmployeeRunAlerts({ sync: { status: "succeeded" }, positionSync: { status: "completed", failed: 0 }, newHireNotices: { status: "completed", failed: 0, webhookFailed: 0 } })).toEqual([]);
    expect(wovenEmployeeRunAlerts({ sync: { status: "disabled" }, positionSync: off, newHireNotices: off })).toEqual([]);
    expect(wovenEmployeeRunAlerts({ sync: { status: "busy" }, positionSync: off, newHireNotices: off })).toEqual([]);
  });

  it("tells the owner when the directory sync fails, since nothing after it ran", () => {
    const [alert] = wovenEmployeeRunAlerts({ sync: { status: "failed", code: "woven_unreachable" }, positionSync: off, newHireNotices: off });
    expect(alert.kind).toBe("woven_directory_sync_failed");
    expect(alert.detail).toContain("failed (woven_unreachable)");
    expect(alert.detail).toContain("terminated sign-ins");
  });

  it("tells the owner of a rejected sync", () => {
    expect(wovenEmployeeRunAlerts({ sync: { status: "rejected", code: "too_many_removed" }, positionSync: off, newHireNotices: off })[0].kind).toBe("woven_directory_sync_failed");
  });

  it("lists every step after a good sync that failed, was blocked or lost rows", () => {
    const [alert] = wovenEmployeeRunAlerts({
      sync: { status: "succeeded" },
      positionSync: { status: "blocked", code: "too_many_changes" },
      newHireNotices: { status: "completed", failed: 0, webhookFailed: 2 },
    });
    expect(alert.kind).toBe("woven_employee_steps_failed");
    expect(alert.detail).toBe("The directory sync succeeded, but: position_sync too_many_changes; new_hire_notices 2_failed.");
  });
});

describe("newHireInvitesAlert", () => {
  it("is quiet when invitations are switched off on purpose or all went out", () => {
    expect(newHireInvitesAlert({ status: "off", code: "new_hire_invites_off" })).toBeNull();
    expect(newHireInvitesAlert({ status: "completed", failed: 0 })).toBeNull();
  });

  it("tells the owner of failed sends, a blocked run or a broken setup", () => {
    expect(newHireInvitesAlert({ status: "completed", failed: 3 })?.detail).toContain("(3_failed)");
    expect(newHireInvitesAlert({ status: "blocked", code: "guards" })?.kind).toBe("new_hire_invites_stalled");
    expect(newHireInvitesAlert({ status: "off", code: "misconfigured" })?.detail).toContain("(misconfigured)");
  });
});

describe("followUpNoticesAlert", () => {
  it("is quiet when every manager due a reminder was rung", () => {
    expect(followUpNoticesAlert({ due: 4, overdue: 1, noRecipient: 0 })).toBeNull();
  });

  it("counts the forms whose manager could not be read or who has no one to tell", () => {
    const alert = followUpNoticesAlert({ due: 4, overdue: 1, noRecipient: 1, readFailed: 2 });
    expect(alert?.kind).toBe("form_follow_up_notices_missed");
    expect(alert?.detail).toContain("2 whose manager could not be read, 1 with no one to tell");
  });
});

describe("cronThrewAlert", () => {
  it("names the job and the error's class only, never its message", () => {
    const alert = cronThrewAlert("google_reviews_gbp", new TypeError("row for someone@example.test"));
    expect(alert.detail).toContain("google_reviews_gbp");
    expect(alert.detail).toContain("TypeError");
    expect(alert.detail).not.toContain("example.test");
  });
});
