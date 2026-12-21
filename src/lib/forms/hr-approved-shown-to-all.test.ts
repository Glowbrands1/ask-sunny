import { afterEach, describe, expect, it, vi } from "vitest";

import { mayReadHrApproved, mayReadHrDecision, redactHrApproval } from "./hr-approval-rules";

/*
 * HR meeting, Dec 2026: "Make approved CAs clearly labeled 'Approved' for everyone, not just the creator" — a colleague
 * could not see that a CA had been approved. FORMS_HR_APPROVED_SHOWN_TO_ALL_ENABLED. Invented ids only.
 */
const FLAG = "FORMS_HR_APPROVED_SHOWN_TO_ALL_ENABLED";
const CREATOR = "sd-ilsabet-varro";
const COLLEAGUE = { id: "sd-teodric-amsel" };
const approved = {
  createdBy: CREATOR,
  hrApprovalState: "approved" as const,
  hrApprovalRequestedAt: "2026-12-08T15:00:00Z",
  hrApprovalRequestedBy: CREATOR,
  hrApprovalSenders: [CREATOR],
};

afterEach(() => vi.unstubAllEnvs());

describe("\"Approved\" for everyone, not just the creator", () => {
  it("flag off (before the fix): a colleague is not told the CA was approved", () => {
    expect(mayReadHrApproved(COLLEAGUE, approved)).toBe(false);
    expect(redactHrApproval(COLLEAGUE, approved).hrApprovalState).toBeNull();
  });

  it("flag on: a colleague is told it was approved, but not who sent it or when", () => {
    vi.stubEnv(FLAG, "true");
    expect(mayReadHrApproved(COLLEAGUE, approved)).toBe(true);
    expect(mayReadHrDecision(COLLEAGUE, approved)).toBe(false);
    expect(redactHrApproval(COLLEAGUE, approved)).toMatchObject({
      hrApprovalState: "approved",
      hrApprovalRequestedAt: null,
      hrApprovalRequestedBy: null,
      hrApprovalSenders: [],
    });
  });

  it("flag on: waiting, sent back and rejected stay private", () => {
    vi.stubEnv(FLAG, "true");
    for (const state of ["pending", "changes_requested", "rejected"] as const) {
      const row = { ...approved, hrApprovalState: state };
      expect(mayReadHrApproved(COLLEAGUE, row)).toBe(false);
      expect(redactHrApproval(COLLEAGUE, row).hrApprovalState).toBeNull();
    }
  });

  it("the creator and HR see everything, flag on or off", () => {
    expect(redactHrApproval({ id: CREATOR }, approved)).toBe(approved);
    expect(mayReadHrApproved({ id: "hr-someone", hrApprover: true }, approved)).toBe(true);
    vi.stubEnv(FLAG, "true");
    expect(redactHrApproval({ id: CREATOR }, approved)).toBe(approved);
  });
});
