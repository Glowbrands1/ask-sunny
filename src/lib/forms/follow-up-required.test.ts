import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fakeSupabase, type FakeStore } from "@/test/fake-supabase";

import type { FormsActor } from "./access";

/**
 * THE MANAGER PUTS IN THE FOLLOW-UP DATE (HR meeting, 9 Dec 2026; FOLLOW_UP_DATE_REQUIRED_ENABLED), in their words:
 *
 *   HR: "the manager submitting either the corrective action or the exit form they should always be the one to put in
 *   the follow-up date. So it puts it on them to look at the schedule and assume that the follow-up date will be that
 *   employee's next scheduled shift." … "we need a prompt telling the manager that they have to put in the follow-up
 *   date." … "There may be some situations where they want me to approve it that day so they can actually administer
 *   it on that date."
 *   Pau: "So do we agree that we just remove all that and just make it required for the managers to just manually put in
 *   the date?" HR: "Yeah, I think the managers need to look at the schedule, select that employee's next shift, and, and
 *   use that as the follow-up date."
 *   Offer letters: "what will our guidance be to the managers for a follow-up date when it's an offer letter?" — "I would
 *   say 3 days."
 *
 * Invented accounts and employees.
 */
const HR_SAYS = "the manager submitting either the corrective action or the exit form they should always be the one to put in the follow-up date";
const PAU_ASKS = "So do we agree that we just remove all that and just make it required for the managers to just manually put in the date?";
const SAME_DAY = "There may be some situations where they want me to approve it that day so they can actually administer it on that date.";
const OFFER = "what will our guidance be to the managers for a follow-up date when it's an offer letter?";

const ORIGINAL = { ...process.env };

const store: FakeStore = {
  form_instances: [],
  form_instance_values: [],
  form_instance_events: [],
  form_template_versions: [],
  form_templates: [],
  form_template_current: [],
  form_template_assets: [],
} as FakeStore;
const extra = store as unknown as Record<string, Record<string, unknown>[]>;

vi.mock("@/lib/supabase/server", () => ({ getSupabaseAdmin: () => fakeSupabase(store) }));

const { ensureTemplateLibrary } = await import("./repository");
const { createInstance, loadInstance, finalizeInstance, RequiredFieldsBlankError } = await import("./instances");
const { sendForHrApproval } = await import("./hr-approval");
const { followUpForCard, followUpDateForNewForm } = await import("./follow-up-default");
const { followUpAskLine, followUpRequiredHint, followUpRequiredKind, missingFollowUpDate } = await import("./follow-up-required");

const CREATOR = "sd-wrenfield";
const HR = "hr-otterly-bram";
const manager: FormsActor = { id: CREATOR, role: "salon_director", verified: true, scope: null, visibility: null, hrApprover: false };
const ACK = { acknowledgeUnverifiedPolicy: true };
const FLAG = "FOLLOW_UP_DATE_REQUIRED_ENABLED";

afterEach(() => {
  process.env = { ...ORIGINAL };
});

describe(`"${PAU_ASKS}" — the card sets no follow-up date of its own`, () => {
  const words = "write up Test Testy for being late to her shift, $20 payroll deduct";
  const ask = { required: "corrective" as const, employeeName: "Test Testy" };

  it("off: a Corrective Action's card still says the week-out default (as before)", () => {
    expect(followUpForCard({ corrective: true, formDate: "2026-11-20", managerWords: words, today: "2026-11-20" })).toEqual({
      date: "2026-11-27",
      line: "Follow-up: Fri, Nov 27 (a week after the form date; change it on the form)",
    });
  });

  it("on: no date; the card asks for the employee's next scheduled shift", () => {
    expect(followUpForCard({ corrective: true, formDate: "2026-11-20", managerWords: words, today: "2026-11-20", managerSetsDate: ask })).toEqual({
      date: null,
      line: "Follow-up date: not set — enter Test's next scheduled shift.",
    });
  });

  it("on: a date the manager stated still wins", () => {
    expect(
      followUpForCard({ corrective: true, formDate: "2026-11-20", managerWords: `${words}, follow up 12/1`, today: "2026-11-20", managerSetsDate: ask }),
    ).toEqual({ date: "2026-12-01", line: "Follow-up: Tue, Dec 1 (as you said; change it on the form)" });
    expect(
      followUpDateForNewForm({ formDate: "2026-11-20", followUpDate: null, managerWords: `${words}, follow up 12/1`, today: "2026-11-20", managerSetsDate: true }),
    ).toBe("2026-12-01");
  });

  it("on: Create sets no date when none was stated", () => {
    expect(followUpDateForNewForm({ formDate: "2026-11-20", followUpDate: null, managerWords: words, today: "2026-11-20", managerSetsDate: true })).toBeNull();
    // Off, as before: a week after the form date.
    expect(followUpDateForNewForm({ formDate: "2026-11-20", followUpDate: null, managerWords: words, today: "2026-11-20" })).toBe("2026-11-27");
  });

  it("on: a Coaching Form (HR does not track it) gets no date and no question", () => {
    expect(
      followUpForCard({
        corrective: false,
        formDate: "2026-11-20",
        managerWords: "coaching form for Test Testy, she was late to her shift, I'll follow up with her next week",
        today: "2026-11-20",
        managerSetsDate: { required: null, employeeName: "Test Testy" },
      }),
    ).toBeNull();
  });

  it(`"${OFFER}" — "I would say 3 days"`, () => {
    expect(followUpAskLine("offer", "Rowan Pell")).toBe("Follow-up date: not set — enter one, usually within 3 days.");
    expect(followUpRequiredHint("offer", "Rowan Pell")).toBe("Required: enter a follow-up date, usually within 3 days.");
  });

  it("which forms: a Corrective Action, the MSB CA, the exit form and the offer letters; never a coaching form", () => {
    expect(followUpRequiredKind({ templateKey: "dpoa" })).toBe("corrective");
    expect(followUpRequiredKind({ templateKey: "msb-ca" })).toBe("corrective");
    expect(followUpRequiredKind({ templateKey: "stc-exit", layoutFamily: "exit" })).toBe("exit");
    expect(followUpRequiredKind({ templateKey: "asd-offer-letter", layoutFamily: "offer" })).toBe("offer");
    expect(followUpRequiredKind({ templateKey: "coaching", layoutFamily: "coaching" })).toBeNull();
    expect(followUpRequiredKind({ templateKey: "follow-up-coaching", layoutFamily: "coaching" })).toBeNull();
  });

  it(`"${SAME_DAY}" — a same-day date is a date`, () => {
    expect(missingFollowUpDate({ templateKey: "dpoa", employeeName: "Test Testy" }, "2026-11-20")).toBeNull();
    expect(missingFollowUpDate({ templateKey: "dpoa", employeeName: "Test Testy" }, null)?.message).toBe(
      "A follow-up date is required before this form is finalized or sent for approval: check the schedule and enter Test's next scheduled shift (today is fine if it needs approving today).",
    );
  });
});

describe(`"${HR_SAYS}" — Finalize and send for approval refuse a form with no follow-up date`, () => {
  beforeEach(async () => {
    for (const key of Object.keys(store)) (store as unknown as Record<string, unknown[]>)[key] = [];
    extra.form_hr_approvers = [{ app_user_id: HR, revoked_at: null }];
    extra.form_hr_approval_events = [];
    extra.app_notifications = [];
    extra.app_users = [
      { id: HR, email: "hr.otterly@example.com", display_name: "Otterly", status: "active" },
      { id: CREATOR, email: "wrenfield@example.com", display_name: "Wrenfield", status: "active" },
    ];
    await ensureTemplateLibrary("system");
  });

  /** The overview view's template columns, which the fake's view (the bare table) does not join. */
  async function form(templateKey: string, employeeName = "Juniper Ashcombe") {
    const created = await createInstance({
      templateKey,
      variantKey: null,
      employeeName,
      employeeRole: "Tanning Consultant",
      locationId: "loc-test",
      locationName: "Test Salon",
      createdBy: CREATOR,
      source: "manual",
      formDate: "2026-12-09",
    });
    const template = extra.form_templates!.find((row) => row.key === templateKey)!;
    Object.assign(extra.form_instances!.find((row) => row.id === created.id)!, { template_key: template.key, layout_family: template.layout_family });
    return created;
  }

  it("on: a Corrective Action with no follow-up date is refused at Finalize, naming the date and the next scheduled shift", async () => {
    process.env[FLAG] = "1";
    const instance = await form("dpoa");
    const refused = await finalizeInstance(instance.id, CREATOR, null, ACK).catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(RequiredFieldsBlankError);
    expect((refused as InstanceType<typeof RequiredFieldsBlankError>).fields).toContainEqual({ key: "follow_up_date", label: "Follow-up date" });
    expect((refused as Error).message).toContain("Juniper's next scheduled shift");
    expect((await loadInstance(instance.id))!.instance.status).toBe("draft");
  });

  it("on: a same-day follow-up date is accepted", async () => {
    process.env[FLAG] = "1";
    const instance = await form("dpoa");
    const filed = await finalizeInstance(instance.id, CREATOR, "2026-12-09", ACK);
    expect(filed.status).toBe("finalized");
    expect(filed.followUpDate).toBe("2026-12-09");
  });

  it("on: \"Finalize and send for approval\" refuses an exit form with no follow-up date", async () => {
    process.env[FLAG] = "1";
    process.env.FORMS_HR_APPROVAL_ENABLED = "true";
    const instance = await form("stc-exit");
    const refused = await sendForHrApproval(instance.id, manager, null, ACK).catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(RequiredFieldsBlankError);
    expect((refused as Error).message).toContain("next scheduled shift");
    expect((await loadInstance(instance.id))!.instance.hrApprovalState ?? null).toBeNull();
  });

  it("on: an offer letter is refused with the 3-day guidance", async () => {
    process.env[FLAG] = "1";
    const instance = await form("asd-offer-letter", "Rowan Pell");
    const refused = await finalizeInstance(instance.id, CREATOR, null, ACK).catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(RequiredFieldsBlankError);
    expect((refused as Error).message).toContain("usually within 3 days");
  });

  it("on: blank fields and the follow-up date are one refusal", async () => {
    process.env[FLAG] = "1";
    process.env.ALL_FIELDS_REQUIRED_ENABLED = "1";
    const instance = await form("dpoa");
    const refused = await finalizeInstance(instance.id, CREATOR, null, ACK).catch((error: unknown) => error);
    const keys = (refused as InstanceType<typeof RequiredFieldsBlankError>).fields.map((field) => field.key);
    expect(keys).toEqual(expect.arrayContaining(["observation", "follow_up_date"]));
    expect((refused as Error).message).toMatch(/^Fill in every field[\s\S]*next scheduled shift/);
  });

  it("on: a coaching form is not affected (HR does not track it)", async () => {
    process.env[FLAG] = "1";
    const instance = await form("coaching");
    const filed = await finalizeInstance(instance.id, CREATOR, null, ACK);
    expect(filed.status).toBe("finalized");
  });

  it("on: HR approving a form keeps the date it was sent with, and is not refused", async () => {
    process.env.FORMS_HR_APPROVAL_ENABLED = "true";
    const instance = await form("dpoa");
    // Sent before the flag was on, with no date.
    await sendForHrApproval(instance.id, manager, null, ACK);
    process.env[FLAG] = "1";
    const filed = await finalizeInstance(instance.id, CREATOR, null, { ...ACK, fromHrApproval: true, hrDecidedBy: HR });
    expect(filed.status).toBe("finalized");
  });

  it("off: a Corrective Action with no follow-up date is finalized as before", async () => {
    const instance = await form("dpoa");
    const filed = await finalizeInstance(instance.id, CREATOR, null, ACK);
    expect(filed.status).toBe("finalized");
  });
});
