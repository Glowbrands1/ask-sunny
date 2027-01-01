import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { FormsActor } from "@/lib/forms/access";
import { PRODUCTION_SALONS } from "@/data/salons";
import { fakeSupabase, type FakeStore } from "@/test/fake-supabase";
import type { AccessScope } from "@/types";

/**
 * ============================================================================
 * A DISTRICT MANAGER SEES THE CORRECTIVE ACTIONS HR HAS (1 Jan 2027)
 * ============================================================================
 *
 * A District Manager's report: "I noticed I am unable to view CA's unless they have already been finalized. This prevents
 * me from viewing them prior to HR if any edits need done. Are you able to update this?" Pau: "ALL district manager should
 * see". Through the real routes, `instances.ts` and `hr-approval.ts`: every District Manager of the form's salon lists,
 * opens, downloads and edits it while it is waiting, sent back or rejected; HR's notes, deleting it, other forms, other
 * salons and every other role stay as they were. Invented accounts and an invented employee.
 */

const ORIGINAL = { ...process.env };
const at = (...ids: string[]): AccessScope => ({ level: "salon", primaryAreaId: ids[0]!, alsoCoversAreaIds: ids.slice(1) });
const [LOC_A, LOC_B, LOC_C] = PRODUCTION_SALONS.map((location) => location.id) as [string, string, string];
const GLOBAL: AccessScope = { level: "global", primaryAreaId: null, alsoCoversAreaIds: [] };

const CREATOR = "sd-bellweather";
const HR = "hr-osgood-farrow";
const NOTE = "Please add the time she clocked in, Osgood note one.";

/** Who is signed in: the stored scope, and the salons their forms are read under (`forms-visibility.ts`). */
const PEOPLE = {
  creator: { subject: CREATOR, role: "salon_director", scope: at(LOC_A), visibility: at(LOC_A) },
  hr: { subject: HR, role: "district_manager", scope: GLOBAL, visibility: GLOBAL },
  // The reporter's own set-up: a stored scope of "global", read under the salons assigned to them.
  dm: { subject: "dm-bramble", role: "district_manager", scope: GLOBAL, visibility: at(LOC_B, LOC_A) },
  secondDm: { subject: "dm-sorrel", role: "district_manager", scope: at(LOC_A), visibility: at(LOC_A) },
  otherDm: { subject: "dm-tansy", role: "district_manager", scope: GLOBAL, visibility: at(LOC_C) },
  rm: { subject: "rm-yarrow", role: "regional_manager", scope: GLOBAL, visibility: GLOBAL },
  colleague: { subject: "sd-clover", role: "salon_director", scope: at(LOC_A), visibility: at(LOC_A) },
} as const;
type Who = keyof typeof PEOPLE;
let who: Who = "creator";

const store = {} as FakeStore;
const extra = store as unknown as Record<string, Record<string, unknown>[]>;

vi.mock("@/lib/supabase/server", () => ({ getSupabaseAdmin: () => fakeSupabase(store) }));
vi.mock("@/lib/auth/server", async () => {
  const { AuthError } = await import("@/lib/auth/types");
  const { DEFAULT_PERMISSION_MATRIX, hasPermission } = await import("@/lib/permissions");
  return {
    authorizeRequest: async (_request: Request, permission: string) => {
      const { subject, role, scope } = PEOPLE[who];
      if (!hasPermission(DEFAULT_PERMISSION_MATRIX, role as never, permission as never)) throw new AuthError("forbidden", "Your role does not have permission to do that.");
      return { identity: { subject, email: `${subject}@example.com`, displayName: subject, role, scope, verified: true }, permission, provider: "supabase" };
    },
  };
});
vi.mock("@/lib/forms/forms-visibility", () => ({
  resolveFormsVisibility: async () => PEOPLE[who].visibility,
  resolveFormsVisibilityChecked: async () => ({ scope: PEOPLE[who].visibility, incomplete: false }),
}));

const { ensureTemplateLibrary } = await import("@/lib/forms/repository");
const { createInstance, loadInstance } = await import("@/lib/forms/instances");
const { decideHrApproval, listDistrictFormsWithHr, mayEditWhileWithHr, readHrApprovalsFor } = await import("@/lib/forms/hr-approval");
const { deleteHeldForDistrictManager } = await import("@/lib/forms/hr-approval-rules");
const { chatFormsActor } = await import("@/lib/forms/chat-form-records");
const detail = await import("./instances/[id]/route");
const list = await import("./instances/route");
const pdf = await import("./instances/[id]/pdf/route");

const actorOf = (name: Who): FormsActor => ({ id: PEOPLE[name].subject, role: PEOPLE[name].role as never, verified: true, scope: PEOPLE[name].scope, visibility: PEOPLE[name].visibility, hrApprover: name === "hr" });
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const req = (method: string, body?: unknown) =>
  new Request("https://app.test/api/forms/instances/x", { method, ...(body ? { body: JSON.stringify(body), headers: { "content-type": "application/json" } } : {}) });
const bells = (to: string) => extra.app_notifications!.filter((row) => row.recipient_email === to).map((row) => row.title);

beforeEach(async () => {
  process.env.FORMS_HR_APPROVAL_ENABLED = "true";
  process.env.NEXT_PUBLIC_DEMO_MODE = "false";
  process.env.FORM_REVISIONS_ENABLED = "true";
  who = "creator";
  for (const table of ["form_instances", "form_instance_values", "form_instance_events", "form_template_versions", "form_templates", "form_template_current", "form_template_assets", "form_hr_approval_events", "app_notifications", "form_instance_deletions"]) extra[table] = [];
  extra.form_hr_approvers = [{ app_user_id: HR, revoked_at: null }];
  extra.app_users = Object.values(PEOPLE).map(({ subject, role }) => ({ id: subject, email: `${subject}@example.com`, display_name: subject, role, status: "active" }));
  await ensureTemplateLibrary("system");
});
afterEach(() => {
  process.env = { ...ORIGINAL };
});

type State = "pending" | "changes_requested" | "rejected";
async function withHr(state: State, options: { templateKey?: string; createdBy?: string } = {}): Promise<string> {
  const form = await createInstance({
    templateKey: options.templateKey ?? "dpoa", variantKey: null, employeeName: "Juniper Calloway", employeeRole: null,
    locationId: LOC_A, locationName: "Invented Place", createdBy: options.createdBy ?? CREATOR, source: "manual", formDate: "2026-12-30",
  });
  const key = options.templateKey ?? "dpoa";
  const template = extra.form_templates!.find((row) => row.key === key)!;
  // As `sendForHrApproval` leaves it, whatever that form's own required fields are; with the overview's template columns.
  Object.assign(extra.form_instances!.find((row) => row.id === form.id)!, {
    template_key: key, template_name: template.name, layout_family: template.layout_family, required_permission: template.required_permission,
    hr_approval_state: "pending", hr_approval_requested_at: "2026-12-30T16:00:00Z", hr_approval_requested_by: CREATOR, hr_approval_senders: [CREATOR],
  });
  if (state !== "pending") await decideHrApproval(form.id, actorOf("hr"), state === "rejected" ? "reject" : "send_back", NOTE);
  return form.id;
}
async function listed(name: Who): Promise<Record<string, unknown>[]> {
  who = name;
  const response = await list.GET(new Request("https://app.test/api/forms/instances"));
  expect(response.status).toBe(200);
  return ((await response.json()) as { instances: Record<string, unknown>[] }).instances;
}

describe('"unable to view CA\'s unless they have already been finalized"', () => {
  it.each(["pending", "changes_requested", "rejected"] as const)("every District Manager of the salon lists, opens and downloads a CA that is %s", async (state) => {
    const id = await withHr(state);
    for (const name of ["dm", "secondDm"] as const) {
      const row = (await listed(name)).find((entry) => entry.id === id);
      expect(row, `${name}: not listed`).toBeDefined();
      expect(row).toMatchObject({ hrApprovalState: state, hrApprovalRequestedBy: null, hrApprovalSenders: [] });
      const opened = await detail.GET(req("GET"), params(id));
      expect(opened.status, name).toBe(200);
      const text = await opened.text();
      expect(JSON.parse(text).hrApproval).toMatchObject({ state, notesPrivate: true, canDecide: false, history: [] });
      expect(text, "HR's note reached a District Manager").not.toContain(NOTE);
      expect((await pdf.GET(req("GET"), params(id))).status).toBe(200);
      expect((await listDistrictFormsWithHr(actorOf(name))).map((entry) => entry.id)).toEqual([id]);
    }
  });

  it.each(["otherDm", "rm", "colleague"] as const)("%s still does not learn it exists", async (name) => {
    const id = await withHr("pending");
    expect((await listed(name)).map((entry) => entry.id)).not.toContain(id);
    expect((await detail.GET(req("GET"), params(id))).status).toBe(404);
    expect((await pdf.GET(req("GET"), params(id))).status).toBe(404);
    expect(await listDistrictFormsWithHr(actorOf(name))).toEqual([]);
    expect(mayEditWhileWithHr(actorOf(name), (await loadInstance(id))!.instance)).toBe(false);
  });

  it("only Corrective Actions: another form waiting for HR stays hidden from the District Manager", async () => {
    const id = await withHr("pending", { templateKey: "policy-review" });
    expect((await listed("dm")).map((entry) => entry.id)).not.toContain(id);
    expect((await detail.GET(req("GET"), params(id))).status).toBe(404);
  });

  it("a private creator's Corrective Action stays private", async () => {
    process.env.PRIVATE_CREATOR_FORMS_ENABLED = "true";
    process.env.PRIVATE_FORM_CREATOR_IDS = CREATOR;
    const id = await withHr("pending");
    expect((await listed("dm")).map((entry) => entry.id)).not.toContain(id);
    expect((await detail.GET(req("GET"), params(id))).status).toBe(404);
    expect(await listDistrictFormsWithHr(actorOf("dm"))).toEqual([]);
  });
});

describe('"if any edits need done"', () => {
  it.each(["pending", "changes_requested"] as const)("the District Manager edits a CA that is %s, and HR is told", async (state) => {
    const id = await withHr(state);
    who = "dm";
    expect(JSON.parse(await (await detail.GET(req("GET"), params(id))).text()).hrApproval.canEdit).toBe(state === "pending");
    const saved = await detail.PATCH(req("PATCH", { values: { employee_name: "Juniper Calloway", form_date: "2026-12-31" } }), params(id));
    expect(saved.status).toBe(200);
    expect(extra.form_instance_values!.find((row) => row.instance_id === id && row.field_key === "form_date")?.value).toBe("2026-12-31");
    expect(extra.form_hr_approval_events!.filter((row) => row.instance_id === id && row.action === "edited").map((row) => row.actor)).toEqual(["dm-bramble"]);
    expect(bells(`${HR}@example.com`)).toContain(state === "pending" ? "A form waiting for your approval was updated" : "A form you sent back was updated");
    // Still where it was with HR.
    expect((await loadInstance(id))!.instance.hrApprovalState).toBe(state);
  });

  it("cannot decide for HR, add a note, or delete it; the creator's own rights are unchanged", async () => {
    const id = await withHr("pending");
    who = "dm";
    for (const action of ["hr_approve", "hr_reject", "hr_send_back", "hr_comment"]) {
      expect((await detail.POST(req("POST", { action, note: "x" }), params(id))).status, action).toBeGreaterThanOrEqual(400);
    }
    const refused = await detail.DELETE(req("DELETE"), params(id));
    expect(refused.status).toBe(409);
    expect(((await refused.json()) as { error: string }).error).toMatch(/with HR, so it can't be deleted/);
    expect(await loadInstance(id)).not.toBeNull();
    expect((await loadInstance(id))!.instance.hrApprovalState).toBe("pending");
  });

  it("the screens offer Delete exactly where the server allows it (QA, 1 Jan 2027)", async () => {
    const id = await withHr("pending");
    const row = (await loadInstance(id))!.instance;
    expect(deleteHeldForDistrictManager(actorOf("dm"), row)).toBe(true);
    for (const name of ["creator", "hr"] as const) expect(deleteHeldForDistrictManager(actorOf(name), row), name).toBe(false);
    // Nor once they have resent it: they did not create it (Pau, 1 Jan 2027: "DMs can't delete a CA they didn't create").
    expect(deleteHeldForDistrictManager(actorOf("dm"), Object.assign({}, row, { hrApprovalSenders: ["dm-bramble"] }))).toBe(true);
  });

  it("a District Manager's own Corrective Action is under their own forms, with HR's note, not in the list twice", async () => {
    const id = await withHr("changes_requested", { createdBy: "dm-bramble" });
    who = "dm";
    expect(await listDistrictFormsWithHr(actorOf("dm"))).toEqual([]);
    expect(await (await detail.GET(req("GET"), params(id))).text()).toContain(NOTE);
  });
});

describe("the AI reads it under the same rule", () => {
  it("read_hr_approvals: the salons' Corrective Actions, without HR's note; nothing for another District Manager", async () => {
    await withHr("changes_requested");
    const readAs = async (name: Who) => {
      who = name;
      const { subject, role, scope } = PEOPLE[name];
      const read = await readHrApprovalsFor(subject, true, new Date(), undefined, await chatFormsActor({ subject, role: role as never, scope, verified: true }));
      return read.kind === "manager" ? read : null;
    };
    const mine = await readAs("dm");
    expect(mine?.district?.forms).toMatchObject([{ label: "Sent back by HR for changes" }]);
    expect(JSON.stringify(mine)).not.toContain(NOTE);
    expect((await readAs("otherDm"))?.district?.forms).toEqual([]);
    expect((await readAs("rm"))?.district).toBeUndefined();
  });
});
