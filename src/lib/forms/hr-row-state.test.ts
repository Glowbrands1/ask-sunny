import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { HR_APPROVAL_FLAG, hrRowStateFor } from "./hr-approval-rules";

/** HR, 22 Dec 2026: exits waiting for HR read "draft" on HR's list, so HR thought they could not be approved. */
describe("what HR's row says about a form HR has not approved", () => {
  const HR = { id: "hr", hrApprover: true };
  beforeEach(() => vi.stubEnv(HR_APPROVAL_FLAG, "true"));
  afterEach(() => vi.unstubAllEnvs());

  it("waiting and sent back can be approved; rejected cannot", () => {
    expect(hrRowStateFor(HR, { status: "draft", hrApprovalState: "pending" })).toEqual({ label: "Waiting for HR approval", badge: "Waiting for HR", reviewable: true });
    expect(hrRowStateFor(HR, { status: "draft", hrApprovalState: "changes_requested" })?.reviewable).toBe(true);
    expect(hrRowStateFor(HR, { status: "draft", hrApprovalState: "rejected" })?.reviewable).toBe(false);
  });

  it("says nothing on a plain draft, an approved form, to anybody but HR, or with HR approval off", () => {
    expect(hrRowStateFor(HR, { status: "draft", hrApprovalState: null })).toBeNull();
    expect(hrRowStateFor(HR, { status: "finalized", hrApprovalState: "approved" })).toBeNull();
    expect(hrRowStateFor({ id: "manager" }, { status: "draft", hrApprovalState: "pending" })).toBeNull();
    vi.stubEnv(HR_APPROVAL_FLAG, "false");
    expect(hrRowStateFor(HR, { status: "draft", hrApprovalState: "pending" })).toBeNull();
  });
});
