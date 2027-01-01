import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { FormsActor } from "@/lib/forms/access";
import { PRODUCTION_SALONS } from "@/data/salons";
import { fakeSupabase, type FakeStore } from "@/test/fake-supabase";
import type { AccessScope } from "@/types";
import type { WrittenFields } from "@/lib/forms/recorded-writes";

/**
 * ============================================================================
 * A DISTRICT MANAGER REVIEWS CORRECTIVE ACTION DRAFTS BEFORE THEY GO TO HR (1 Jan 2027)
 * ============================================================================
 *
 * A District Manager's request: "I'm unable to view CAs unless they have already been finalized. This prevents me from
 * viewing them prior to HR if any edits need done." Pau: only Corrective Actions, only drafts at salons the DM covers; DMs
 * not covering it, RMs, ASDs and other managers must not see them; the DM's edits tell HR nothing and the draft stays a
 * draft; the creator and HR can see what the DM changed; DMs can't delete one they didn't create. Through the real
 * routes, with invented accounts and an invented employee.
 */

const ORIGINAL = { ...process.env };
const at = (...ids: string[]): AccessScope => ({ level: "salon", primaryAreaId: ids[0]!, alsoCoversAreaIds: ids.slice(1) });
const [LOC_A, LOC_B, LOC_C] = PRODUCTION_SALONS.map((location) => location.id) as [string, string, string];
const GLOBAL: AccessScope = { level: "global", primaryAreaId: null, alsoCoversAreaIds: [] };

const CREATOR = "sd-bellweather";
const HR = "hr-osgood-farrow";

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
const { createInstance, loadInstance, saveInstanceValues } = await import("@/lib/forms/instances");
const { readHrApprovalsFor } = await import("@/lib/forms/hr-approval");
const { recordingWrites } = await import("@/lib/forms/recorded-writes");
const { listDistrictCaDrafts, recordReviewEdit } = await import("@/lib/forms/ca-draft-review");
const { chatFormsActor } = await import("@/lib/forms/chat-form-records");
const detail = await import("./instances/[id]/route");
const list = await import("./instances/route");
const pdf = await import("./instances/[id]/pdf/route");

const actorOf = (name: Who): FormsActor => ({ id: PEOPLE[name].subject, role: PEOPLE[name].role as never, verified: true, scope: PEOPLE[name].scope, visibility: PEOPLE[name].visibility, hrApprover: name === "hr" });
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const req = (method: string, body?: unknown) =>
  new Request("https://app.test/api/forms/instances/x", { method, ...(body ? { body: JSON.stringify(body), headers: { "content-type": "application/json" } } : {}) });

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

const WORDS = "Juniper was 20 minutes late.";

async function draft(options: { templateKey?: string; createdBy?: string } = {}): Promise<string> {
  const form = await createInstance({
    templateKey: options.templateKey ?? "dpoa", variantKey: null, employeeName: "Juniper Calloway", employeeRole: null,
    locationId: LOC_A, locationName: "Invented Place", createdBy: options.createdBy ?? CREATOR, source: "manual", formDate: "2026-12-30",
  });
  const key = options.templateKey ?? "dpoa";
  const template = extra.form_templates!.find((row) => row.key === key)!;
  Object.assign(extra.form_instances!.find((row) => row.id === form.id)!, {
    template_key: key, template_name: template.name, layout_family: template.layout_family, required_permission: template.required_permission,
  });
  return form.id;
}
async function listed(name: Who): Promise<Record<string, unknown>[]> {
  who = name;
  const response = await list.GET(new Request("https://app.test/api/forms/instances"));
  expect(response.status).toBe(200);
  return ((await response.json()) as { instances: Record<string, unknown>[] }).instances;
}
const opened = async (name: Who, id: string) => {
  who = name;
  const response = await detail.GET(req("GET"), params(id));
  return { status: response.status, body: (await response.json()) as { editHistory?: { by: string; changes: { label: string; from: string; to: string }[] }[]; events?: unknown[]; finalizeToHr?: boolean } };
};

describe('"unable to view CAs ... prior to HR"', () => {
  it.each(["dm", "secondDm", "creator", "hr"] as const)("%s lists, opens and downloads the draft", async (name) => {
    const id = await draft();
    expect((await listed(name)).map((row) => row.id)).toContain(id);
    expect((await opened(name, id)).status).toBe(200);
    expect((await pdf.GET(req("GET"), params(id))).status).toBe(200);
  });

  it.each(["otherDm", "rm", "colleague"] as const)("%s does not: not listed, and the link and PDF answer as if it did not exist", async (name) => {
    const id = await draft();
    expect((await listed(name)).map((row) => row.id)).not.toContain(id);
    expect((await opened(name, id)).status).toBe(404);
    expect((await pdf.GET(req("GET"), params(id))).status).toBe(404);
    expect((await detail.PATCH(req("PATCH", { values: { form_date: "2026-12-31" } }), params(id))).status).toBeGreaterThanOrEqual(403);
    expect(await listDistrictCaDrafts(actorOf(name))).toEqual([]);
  });

  it("other form types stay as they are: a Policy Review draft is still read by the same people", async () => {
    const id = await draft({ templateKey: "policy-review" });
    for (const name of ["dm", "rm", "colleague"] as const) expect((await listed(name)).map((row) => row.id), name).toContain(id);
    expect((await opened("otherDm", id)).status).toBe(404);
    expect(await listDistrictCaDrafts(actorOf("dm"))).toEqual([]);
  });

  it("once it is approved, the other managers of the salon read it again", async () => {
    const id = await draft();
    Object.assign(extra.form_instances!.find((row) => row.id === id)!, { status: "finalized", hr_approval_state: "approved", finalized_at: "2026-12-31T00:00:00Z" });
    for (const name of ["rm", "colleague"] as const) expect((await listed(name)).map((row) => row.id), name).toContain(id);
  });

  it("with the HR approval step off, nothing changes", async () => {
    delete process.env.FORMS_HR_APPROVAL_ENABLED;
    const id = await draft();
    for (const name of ["dm", "rm", "colleague"] as const) expect((await listed(name)).map((row) => row.id), name).toContain(id);
  });

  it("is labelled, with who created it by name and who last edited it", async () => {
    const id = await draft();
    who = "dm";
    await detail.PATCH(req("PATCH", { values: { observation: WORDS } }), params(id));
    expect(await listDistrictCaDrafts(actorOf("dm"))).toMatchObject([
      { id, label: "Draft (not sent to HR)", createdByName: CREATOR, lastEditedByName: "dm-bramble", lastEditedAt: expect.any(String) },
    ]);
    extra.app_users = extra.app_users!.filter((row) => row.id !== CREATOR);
    expect((await listDistrictCaDrafts(actorOf("dm")))[0]!.createdByName, "an account id was shown").toBe("Unknown user");
  });
});

describe('"if any edits need done"', () => {
  it("the District Manager's edit saves, tells HR nothing, and leaves it an unsent draft", async () => {
    const id = await draft();
    who = "dm";
    expect((await detail.PATCH(req("PATCH", { values: { form_date: "2026-12-31" } }), params(id))).status).toBe(200);
    const row = (await loadInstance(id))!.instance;
    expect(row).toMatchObject({ status: "draft", hrApprovalState: null, formDate: "2026-12-31" });
    expect(extra.app_notifications).toEqual([]);
    expect(extra.form_hr_approval_events).toEqual([]);
  });

  it("the creator and HR see what the District Manager changed; the creator's own edits are not listed", async () => {
    const id = await draft();
    who = "creator";
    await detail.PATCH(req("PATCH", { values: { observation: WORDS } }), params(id));
    who = "dm";
    await detail.PATCH(req("PATCH", { values: { observation: "Juniper was 25 minutes late." } }), params(id));
    for (const name of ["creator", "hr", "dm"] as const) {
      const history = (await opened(name, id)).body.editHistory;
      expect(history, name).toHaveLength(1);
      expect(history![0]).toMatchObject({ by: "dm-bramble", changes: [{ from: WORDS, to: "Juniper was 25 minutes late." }] });
      expect(history![0]!.changes[0]!.label).not.toBe("observation");
    }
    // Once approved, other managers read the form, not what it used to say.
    Object.assign(extra.form_instances!.find((row) => row.id === id)!, { status: "finalized", hr_approval_state: "approved" });
    const later = await opened("colleague", id);
    expect(later.status).toBe(200);
    expect(JSON.stringify(later.body)).not.toContain("20 minutes late");
  });

  it("the save's own answer carries the history, so it stays on screen", async () => {
    const id = await draft();
    who = "dm";
    const saved = (await (await detail.PATCH(req("PATCH", { values: { observation: WORDS } }), params(id))).json()) as { editHistory?: unknown[] };
    expect(saved.editHistory).toHaveLength(1);
  });

  it("what the creator saves at the same moment is never recorded under the District Manager", async () => {
    const id = await draft();
    const before = (await loadInstance(id))!;
    const written: WrittenFields = new Map();
    await saveInstanceValues(id, { values: { observation: WORDS }, checked: {} }, CREATOR);
    await recordingWrites(id, written, () => saveInstanceValues(id, { values: { form_date: "2026-12-31" }, checked: {} }, "dm-bramble"));
    await recordReviewEdit(before, { id: "dm-bramble" }, written);
    const history = JSON.stringify((await opened("creator", id)).body.editHistory);
    expect(history).toContain("dm-bramble");
    expect(history).not.toContain(WORDS);
  });

  it("a save that changes nothing adds nothing to the history", async () => {
    const id = await draft();
    who = "dm";
    await detail.PATCH(req("PATCH", { values: { form_date: "2026-12-30" } }), params(id));
    expect((await opened("creator", id)).body.editHistory).toBeUndefined();
  });

  it("the District Manager can't delete it; HR still can, and a District Manager can delete their own", async () => {
    const id = await draft();
    who = "dm";
    const refused = await detail.DELETE(req("DELETE"), params(id));
    expect(refused.status).toBe(409);
    expect(((await refused.json()) as { error: string }).error).toMatch(/Another manager created this/);
    who = "hr";
    expect((await detail.DELETE(req("DELETE"), params(id))).status).toBe(200);
    const own = await draft({ createdBy: "dm-bramble" });
    who = "dm";
    expect((await detail.DELETE(req("DELETE"), params(own))).status).toBe(200);
  });

  it("who can press \"Finalize and send for approval\" is unchanged: the District Manager still may", async () => {
    const id = await draft();
    expect((await opened("dm", id)).body.finalizeToHr).toBe(true);
  });
});

describe("the AI reads the drafts under the same rule", () => {
  it("read_hr_approvals: only for the District Managers of the salon", async () => {
    await draft();
    const readAs = async (name: Who) => {
      who = name;
      const { subject, role, scope } = PEOPLE[name];
      const read = await readHrApprovalsFor(subject, true, new Date(), undefined, await chatFormsActor({ subject, role: role as never, scope, verified: true }));
      return read.kind === "manager" ? read.district?.drafts : undefined;
    };
    expect(await readAs("dm")).toMatchObject([{ label: "Draft (not sent to HR)", createdByName: CREATOR }]);
    expect(await readAs("otherDm")).toEqual([]);
    expect(await readAs("rm")).toBeUndefined();
    expect(await readAs("colleague")).toBeUndefined();
  });
});
