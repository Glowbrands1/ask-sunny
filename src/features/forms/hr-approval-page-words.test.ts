import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * QA, 1 Jan 2027: a District Manager's form page said "HR approval: review, edit, approve, send back or reject this form"
 * though they have no HR buttons. The line says what THIS reader can do. Invented accounts.
 */
const ID = "0b6f1c1e-2a8d-4c55-9a10-5f3b6c7d8e9f";
const state = { actor: {} as Record<string, unknown>, hrState: "pending" };
vi.mock("@/lib/auth/page", () => ({ requirePagePermission: async () => ({}) }));
vi.mock("@/lib/forms/page-scope", () => ({ pageFormsAccess: async () => ({ actor: state.actor }) }));
vi.mock("@/lib/forms/instance-scope", () => ({ actorMaySeeInstance: () => true, opensAsAdmin: () => false }));
vi.mock("@/lib/forms/instances", () => ({
  loadInstance: async () => ({ instance: { id: ID, templateKey: "dpoa", templateName: "Corrective Action Form", createdBy: "maker", hrApprovalState: state.hrState, hrApprovalSenders: ["maker"] } }),
}));
vi.mock("./hr-approval-screen", () => ({ HrApprovalScreen: () => null }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("404"); } }));

const page = await import("@/app/(app)/forms/hr-approval/[id]/page");
const words = async () => ((await page.default({ params: Promise.resolve({ id: ID }) })) as { props: { description: string } }).props.description;

beforeEach(() => {
  process.env.FORMS_HR_APPROVAL_ENABLED = "true";
  state.hrState = "pending";
});

describe("the HR approval page's line", () => {
  it("HR is told they can approve, send back or reject", async () => {
    state.actor = { id: "hr", role: "district_manager", verified: true, hrApprover: true };
    expect(await words()).toBe("HR approval: review, edit, approve, send back or reject this form.");
  });
  it.each([["a District Manager", "dm", "district_manager"], ["its creator", "maker", "salon_director"]])("%s is not", async (_who, id, role) => {
    state.actor = { id, role, verified: true, hrApprover: false };
    expect(await words()).toBe("HR approval: see where this form stands. HR makes the decision.");
    expect(await words()).not.toMatch(/approve, send back|reject/);
  });
  it("its creator, once HR approved it", async () => {
    state.hrState = "approved";
    state.actor = { id: "maker", role: "salon_director", verified: true, hrApprover: false };
    expect(await words()).toBe("HR approval: see what HR decided on this form.");
  });
});
