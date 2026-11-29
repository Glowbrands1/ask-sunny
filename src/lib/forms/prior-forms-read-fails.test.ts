import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fakeSupabase, type FakeStore } from "@/test/fake-supabase";

/**
 * ============================================================================
 * A FAILED READ OF THE EMPLOYEE'S HISTORY IS NEVER "NO PRIOR FORMS" (audit, 28 Nov 2026, finding 2)
 * ============================================================================
 *
 * The audit: `readOnFile` (and the chat's `priorFormsReadingForChat`) had `catch { return null; }`, so a database blip
 * read as "nothing on file". The draft then wrote "N/A" into Prior actions (ALL_FIELDS_REQUIRED_ENABLED), Finalize
 * wrote it into a blank box, and the chat said nothing. Now the reading says `unavailable`, Prior actions is never
 * written "N/A" for it (at the draft or at Finalize), and the chat says it couldn't check. A read that succeeds and finds
 * nothing behaves exactly as before. Invented accounts and employees. (The agent loop's half is the replay case
 * `nov28-forms-on-file-read-fails-cases.ts`.)
 */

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
const fault = vi.hoisted(() => ({ formsOnFileDown: false }));

vi.mock("@/lib/supabase/server", () => ({ getSupabaseAdmin: () => fakeSupabase(store) }));
/** The forms-on-file read (a list read by the person's name) throws while `fault.formsOnFileDown`, as an outage would. */
vi.mock("./instances", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./instances")>();
  return {
    ...actual,
    listInstances: ((...args: Parameters<typeof actual.listInstances>) => {
      const filter = args[1] as { employeeNameWords?: readonly string[] } | undefined;
      if (fault.formsOnFileDown && filter?.employeeNameWords?.length) return Promise.reject(new Error("test fault: forms on file unreachable"));
      return actual.listInstances(...args);
    }) as typeof actual.listInstances,
  };
});

const { ensureTemplateLibrary } = await import("./repository");
const instances = await import("./instances");
const { createInstance, loadInstance, saveInstanceValues, finalizeInstance, RequiredFieldsBlankError } = instances;
const { readPriorFormsOnFile } = await import("./prior-forms");
const priorActions = await import("./prior-actions");

const CREATOR = "sd-perpetua-hawley";
const actor = { id: CREATOR, role: "salon_director", verified: true, scope: null, visibility: { level: "global" }, hrApprover: false } as never;
const ACK = { acknowledgeUnverifiedPolicy: true };

/** A Corrective Action filled in everywhere but its history box. */
const filledButHistory = {
  values: {
    policy_manual_signed: "01/05/2026",
    observation: "Observed: arrived 40 minutes late.\nExpectation: arrive on time.\nGoing Forward: arrive on time.",
    policy_violated: "Attendance Policy",
    policy_language: "Employees are expected to arrive on time for every scheduled shift.",
    action_plan: "Management will review the attendance policy with Tamsin.",
  },
  checked: { warning_type: ["written"], offense_type: ["attendance_policy"], payroll_deduct: ["no"] },
};

async function correctiveAction() {
  return createInstance({
    templateKey: "dpoa",
    variantKey: null,
    employeeName: "Tamsin Okonkwo-Reyes",
    employeeRole: "Tanning Consultant",
    locationId: "loc-test",
    locationName: "Test Salon",
    createdBy: CREATOR,
    source: "manual",
    formDate: "2026-11-20",
  });
}

beforeEach(async () => {
  fault.formsOnFileDown = false;
  for (const key of Object.keys(store)) (store as unknown as Record<string, unknown[]>)[key] = [];
  extra.form_hr_approvers = [];
  extra.form_hr_approval_events = [];
  extra.app_notifications = [];
  extra.app_users = [{ id: CREATOR, email: "perpetua@example.com", display_name: "Perpetua", status: "active" }];
  await ensureTemplateLibrary("system");
});
afterEach(() => {
  process.env = { ...ORIGINAL };
});

describe("the reading of the forms on file", () => {
  it("a failed read is `unavailable`, never an empty history", async () => {
    fault.formsOnFileDown = true;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const reading = await readPriorFormsOnFile({ actor, employeeName: "Tamsin Okonkwo-Reyes", locationId: "loc-test" });
    expect(reading).toEqual({ attach: [], possible: [], identity: "none", unavailable: true });
    // Logged, as the app logs its events.
    expect(warn.mock.calls.map((call) => String(call[0])).some((line) => line.includes('"event":"prior_forms.read_failed"'))).toBe(true);
    warn.mockRestore();
  });

  it("control: a read that succeeds and finds nothing is the empty history it always was", async () => {
    const reading = await readPriorFormsOnFile({ actor, employeeName: "Tamsin Okonkwo-Reyes", locationId: "loc-test" });
    expect(reading).toEqual({ attach: [], possible: [], identity: "none" });
  });

  it("the history's no-history lines are dropped when it could not be checked, and the manager's steps kept", () => {
    const { withoutNoHistoryLines } = priorActions;
    expect(withoutNoHistoryLines("None — first occurrence")).toBe("");
    expect(withoutNoHistoryLines("N/A")).toBe("");
    expect(withoutNoHistoryLines("Verbal warning — 10/02/2026\nNone — first occurrence")).toBe("Verbal warning — 10/02/2026");
  });
});

describe("Finalize after a draft that could not read the forms on file (ALL_FIELDS_REQUIRED_ENABLED, on in production)", () => {
  it('never writes "N/A" into the blank Prior actions box: Finalize names the box for the manager to check, and the form stays a draft', async () => {
    process.env.ALL_FIELDS_REQUIRED_ENABLED = "1";
    const instance = await correctiveAction();
    await saveInstanceValues(instance.id, filledButHistory, CREATOR);
    // What the draft route records when its read of the forms on file failed.
    await (await import("./prior-forms-unavailable")).recordPriorFormsUnavailable(instance.id, CREATOR);
    const refused = await finalizeInstance(instance.id, CREATOR, null, ACK).catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(RequiredFieldsBlankError);
    expect((refused as InstanceType<typeof RequiredFieldsBlankError>).fields.map((field) => field.key)).toEqual(["prior_actions"]);
    const after = (await loadInstance(instance.id))!;
    const history = after.values.find((row) => row.fieldKey === "prior_actions")?.value ?? "";
    expect(history, `Prior actions was written "${history}" though the forms on file could not be read`).toBe("");
    expect(after.events.some((event) => Array.isArray(event.detail?.noPriorActionsFound))).toBe(false);
    expect(after.instance.status).toBe("draft");
    // Once the manager has checked and filled it in, it finalizes with their words.
    await saveInstanceValues(instance.id, { values: { prior_actions: "Verbal warning — 10/02/2026" }, checked: {} }, CREATOR);
    await finalizeInstance(instance.id, CREATOR, null, ACK);
    const finalized = (await loadInstance(instance.id))!;
    expect(finalized.instance.status).toBe("finalized");
    expect(finalized.values.find((row) => row.fieldKey === "prior_actions")?.value).toBe("Verbal warning — 10/02/2026");
  });

  it('control: after a draft whose read worked, an empty box still reads "N/A" as before', async () => {
    process.env.ALL_FIELDS_REQUIRED_ENABLED = "1";
    const instance = await correctiveAction();
    await saveInstanceValues(instance.id, filledButHistory, CREATOR);
    await finalizeInstance(instance.id, CREATOR, null, ACK);
    const history = (await loadInstance(instance.id))!.values.find((row) => row.fieldKey === "prior_actions");
    expect(history?.value).toBe("N/A");
    expect(history?.provenance).toMatchObject({ source: "no_prior_actions_found" });
  });
});

describe("the chat's reply (the older path) when the forms on file could not be read", () => {
  it("says it couldn't check and asks the manager to check Prior actions, never that there are none", async () => {
    vi.doMock("@/lib/forms/chat-form-records", async (importOriginal) => ({
      ...(await importOriginal<typeof import("@/lib/forms/chat-form-records")>()),
      chatFormsActor: async () => actor,
    }));
    vi.resetModules();
    fault.formsOnFileDown = true;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { priorFormsReadingForChat } = await import("./prior-forms");
    const reading = await priorFormsReadingForChat({ subject: CREATOR } as never, "Tamsin Okonkwo-Reyes", "loc-test");
    expect(reading.unavailable).toBe(true);
    expect(reading.attach).toEqual([]);
    warn.mockRestore();
    vi.doUnmock("@/lib/forms/chat-form-records");
  });
});
