import { beforeEach, describe, expect, it, vi } from "vitest";

import type { InstanceRow } from "./instances";

/**
 * ============================================================================
 * "COULDN'T LOAD ALL FORMS", NOT FEWER FORMS (audit of silent failures, 28 Nov 2026, finding 3)
 * ============================================================================
 *
 * When a lookup behind whose forms a person reads fails, the scope still fails closed (fewer salons), and now everyone
 * who shows those forms says the list may be missing some: the AI's forms-on-file block here (Form Monitoring's notice
 * and the list API use the same flag, `FormsActor.visibilityIncomplete`). A read that works adds nothing. Invented
 * people only.
 */

const state = vi.hoisted(() => ({ incomplete: false }));

vi.mock("./forms-visibility", () => ({
  resolveFormsVisibility: async (_identity: unknown, options: { onIncomplete?: () => void } = {}) => {
    if (state.incomplete) options.onIncomplete?.();
    return { level: "salon", primaryAreaId: "loc-101", alsoCoversAreaIds: [] };
  },
}));
vi.mock("./hr-approval-approvers", () => ({ resolveHrApprover: async () => false }));
vi.mock("./instances", () => ({
  listInstances: async () => [
    {
      id: "f-1", templateId: "t", templateKey: "coaching", templateName: "Coaching Form", templateShortName: "Coaching", layoutFamily: "coaching",
      templateVersionId: "v", templateVersion: 1, variantKey: null, employeeName: "Wren Halvorsen", employeeRole: null, locationId: "loc-101",
      locationName: "Salon 101", createdBy: "someone", createdByRole: "salon_director", source: "ask_sunny", status: "finalized", formDate: "2026-09-12",
      followUpDate: null, followedUpAt: null, followedUpBy: null, finalizedAt: null, exportedAt: null, revisesInstanceId: null,
      createdAt: "2026-09-12T15:00:00Z", updatedAt: "2026-09-12T15:00:00Z",
    } as unknown as InstanceRow,
  ],
  loadInstance: async () => null,
}));
vi.mock("./repository", () => ({ getTemplateByKey: async () => null }));

const { chatFormsActor, loadFormRecords, FORM_RECORDS_VISIBILITY_INCOMPLETE } = await import("./chat-form-records");

const DIRECTOR = { subject: "user-1", role: "salon_director", verified: true, scope: { level: "salon", primaryAreaId: "loc-101", alsoCoversAreaIds: [] } } as never;

beforeEach(() => {
  state.incomplete = false;
});

describe("a lookup behind whose forms failed", () => {
  it("the AI's forms on file say the list may be missing forms, never that one does not exist", async () => {
    state.incomplete = true;
    expect((await chatFormsActor(DIRECTOR))?.visibilityIncomplete).toBe(true);
    const read = await loadFormRecords({ actor: DIRECTOR, question: "does wren halvorsen have any coaching forms?", today: "2026-10-20" });
    expect(read?.block).toContain("Wren Halvorsen");
    expect(read?.block).toContain(FORM_RECORDS_VISIBILITY_INCOMPLETE);
  });

  it("control: every read working adds nothing", async () => {
    expect(await chatFormsActor(DIRECTOR)).not.toHaveProperty("visibilityIncomplete");
    const read = await loadFormRecords({ actor: DIRECTOR, question: "does wren halvorsen have any coaching forms?", today: "2026-10-20" });
    expect(read?.block).not.toContain(FORM_RECORDS_VISIBILITY_INCOMPLETE);
  });
});
