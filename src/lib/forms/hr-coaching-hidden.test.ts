import { readFileSync } from "node:fs";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fakeSupabase, type FakeStore } from "@/test/fake-supabase";

import type { AccessScope } from "@/types";

import type { FormsActor } from "./access";
import type { InstanceRow } from "./instances";

/*
 * HR, in the 9 Dec 2026 meeting: "The other thing, coaching forms, when the managers go in and ask Sunny and Bubbles to
 * create a coaching Can those be like removed from my view since I don't have to track them and they don't need my
 * approval?" Pau: "Yes, definitely. … I'll remove any notifications regarding coaching forms."
 *
 * FORMS_HR_COACHING_HIDDEN_ENABLED (default off): for an HR approver who is not an administrator, a coaching form someone
 * else made is out of Form Monitoring's list and every follow-up count and reminder; HR's own coaching, one whose
 * follow-up was handed to HR, the search by employee and the AI's forms lookup keep them. Every person is invented.
 */
const HR_ASKED =
  "Can those be like removed from my view since I don't have to track them and they don't need my approval?";
const FLAG = "FORMS_HR_COACHING_HIDDEN_ENABLED";

const store: FakeStore = { form_instances: [], form_instance_values: [], form_instance_events: [], form_template_versions: [] };
vi.mock("@/lib/supabase/server", () => ({ getSupabaseAdmin: () => fakeSupabase(store) }));

const { coachingOutOfHrView, coachingListFilterFor, COACHING_PERMISSION, COACHING_TEMPLATE_KEYS, isCoachingForm } = await import("./hr-coaching-hidden");
const { HR_EXEMPT_PERMISSIONS } = await import("./hr-approval-rules");
const { followUpQueueOf } = await import("./follow-up-queue");
const { listInstances } = await import("./instances");
const { instanceListFilterFor, monitoringListFilterFor } = await import("./instance-scope");
const { runFollowUpNotices } = await import("./follow-up-notices");
const { TEMPLATE_SEEDS } = await import("./library");

const GLOBAL: AccessScope = { level: "global", primaryAreaId: null, alsoCoversAreaIds: [] };
const HR: FormsActor = { id: "hr-oriel-vantress", role: "district_manager", verified: true, scope: GLOBAL, visibility: GLOBAL, hrApprover: true };
const HR_ADMIN: FormsActor = { ...HR, id: "admin-perrin-lask", role: "admin" };
const MANAGER: FormsActor = { id: "sd-calla-brevik", role: "salon_director", verified: true, scope: GLOBAL, visibility: GLOBAL, hrApprover: false };

const TODAY = "2026-12-09";

function row(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    template_id: "t-coaching",
    template_key: "coaching",
    template_name: "Coaching Form",
    template_short_name: "Coaching",
    layout_family: "coaching",
    required_permission: "create_coaching_form",
    template_version_id: "v1",
    template_version: 1,
    variant_key: null,
    employee_name: `Invented Person ${id}`,
    employee_role: null,
    location_id: "loc-0309",
    location_name: "NE Kearney",
    created_by: MANAGER.id,
    created_by_role: "salon_director",
    source: "ask_sunny",
    status: "finalized",
    form_date: "2026-11-20",
    follow_up_date: "2026-12-01",
    followed_up_at: null,
    followed_up_by: null,
    finalized_at: "2026-11-20T12:00:00Z",
    exported_at: null,
    archived_at: null,
    revises_instance_id: null,
    created_at: "2026-11-20T10:00:00Z",
    updated_at: "2026-11-20T10:00:00Z",
    hr_approval_state: null,
    hr_approval_senders: [],
    follow_up_owner: null,
    ...overrides,
  };
}

const CA = { template_id: "t-ca", template_key: "corrective-action", template_name: "Corrective Action Form", template_short_name: "Corrective Action", layout_family: "corrective_action", required_permission: "create_corrective_action" };
const FOLLOW_UP_COACHING = { template_id: "t-fuc", template_key: "follow-up-coaching", template_name: "Follow-Up Coaching Form", template_short_name: "Follow-Up Coaching", required_permission: "create_coaching_form" };
/** Shares the coaching layout and is NOT a coaching form: decided by permission, never layout. */
const DEMOTION = { template_id: "t-dem", template_key: "demotion", template_name: "Demotion Form", template_short_name: "Demotion", layout_family: "coaching", required_permission: "create_epp" };

function seed() {
  store.form_instances = [
    row("mgr-coaching"),
    row("mgr-follow-up-coaching", FOLLOW_UP_COACHING),
    row("mgr-ca", CA),
    row("mgr-demotion", DEMOTION),
    row("hr-own-coaching", { created_by: HR.id }),
    row("handed-to-hr", { follow_up_owner: HR.id }),
  ];
}

async function listed(filter: ReturnType<typeof monitoringListFilterFor>): Promise<string[]> {
  return (await listInstances(200, filter)).map((instance) => instance.id).sort();
}

function queueIds(actor: FormsActor) {
  return followUpQueueOf(
    (store.form_instances as Record<string, unknown>[]).map((entry) => ({
      id: entry.id,
      templateKey: entry.template_key,
      requiredPermission: entry.required_permission,
      layoutFamily: entry.layout_family,
      employeeName: entry.employee_name,
      locationName: entry.location_name,
      locationId: entry.location_id,
      status: "finalized",
      followUpDate: entry.follow_up_date,
      followedUpAt: null,
      revisesInstanceId: null,
      createdBy: entry.created_by,
      followUpOwner: entry.follow_up_owner,
    })) as unknown as InstanceRow[],
    { actor, readsExit: true, today: TODAY, excludedNames: new Set() },
  );
}

beforeEach(() => {
  seed();
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe(`HR, 9 Dec 2026: "${HR_ASKED}"`, () => {
  it("off (the default): HR's list and follow-up counts are as before, coaching forms included", async () => {
    expect(await listed(monitoringListFilterFor(HR))).toHaveLength(6);
    expect(queueIds(HR).attention.overdue).toBe(6);
    expect(coachingListFilterFor(HR)).toEqual({});
  });

  it("on: Form Monitoring's list leaves out the coaching forms managers made, and keeps HR's own and the one handed to HR", async () => {
    vi.stubEnv(FLAG, "true");
    expect(await listed(monitoringListFilterFor(HR))).toEqual(["handed-to-hr", "hr-own-coaching", "mgr-ca", "mgr-demotion"]);
  });

  it("on: the banner, the pills, the Overview, the rail badge and read_follow_ups (one queue) count no manager's coaching for HR", () => {
    vi.stubEnv(FLAG, "true");
    const queue = queueIds(HR);
    expect(queue.forms.map((form) => form.id).sort()).toEqual(["handed-to-hr", "hr-own-coaching", "mgr-ca", "mgr-demotion"]);
    expect(queue.attention.overdue).toBe(4);
    // Not counted as test records either: they are simply not HR's.
    expect(queue.excluded).toBe(0);
  });

  it("on: an administrator who is also an HR approver, and every manager, still see every coaching form", async () => {
    vi.stubEnv(FLAG, "true");
    expect(await listed(monitoringListFilterFor(HR_ADMIN))).toHaveLength(6);
    expect(queueIds(HR_ADMIN).attention.overdue).toBe(6);
    expect(await listed(monitoringListFilterFor(MANAGER))).toHaveLength(6);
    expect(queueIds(MANAGER).attention.overdue).toBe(6);
  });

  it("on: HR's search by employee and the AI's forms lookup (instanceListFilterFor) still find a person's coaching history", async () => {
    vi.stubEnv(FLAG, "true");
    expect(instanceListFilterFor(HR)).toBeUndefined();
    expect(await listed(instanceListFilterFor(HR))).toHaveLength(6);
    expect(await listed({ ...instanceListFilterFor(HR), employeeNameWords: ["coaching"] })).toEqual(["hr-own-coaching", "mgr-coaching", "mgr-follow-up-coaching"]);
  });

  it("the per-row rule: coaching by permission (never layout), the creator and the follow-up owner keep it", () => {
    vi.stubEnv(FLAG, "true");
    const coaching = { templateKey: "coaching", requiredPermission: "create_coaching_form", createdBy: MANAGER.id };
    expect(coachingOutOfHrView(HR, coaching)).toBe(true);
    expect(coachingOutOfHrView(HR, { ...coaching, createdBy: HR.id })).toBe(false);
    expect(coachingOutOfHrView(HR, { ...coaching, followUpOwner: HR.id })).toBe(false);
    expect(coachingOutOfHrView(HR, { templateKey: "demotion", requiredPermission: "create_epp", createdBy: MANAGER.id })).toBe(false);
    expect(coachingOutOfHrView(HR_ADMIN, coaching)).toBe(false);
    expect(coachingOutOfHrView(MANAGER, coaching)).toBe(false);
    // A row read without its template's permission is known by its key.
    expect(isCoachingForm({ templateKey: "follow-up-coaching" })).toBe(true);
    vi.stubEnv(FLAG, "false");
    expect(coachingOutOfHrView(HR, coaching)).toBe(false);
  });

  it("the coaching forms are exactly the templates HR approval exempts: the Coaching Form and the Follow-Up Coaching Form", () => {
    expect([...HR_EXEMPT_PERMISSIONS]).toEqual([COACHING_PERMISSION]);
    const coachingTemplates = TEMPLATE_SEEDS.filter((seed) => seed.requiredPermission === COACHING_PERMISSION).map((seed) => seed.key).sort();
    expect(coachingTemplates).toEqual([...COACHING_TEMPLATE_KEYS].sort());
  });

  it("Pau: \"I'll remove any notifications regarding coaching forms\" — a manager's coaching follow-up rings its manager, never HR", async () => {
    vi.stubEnv(FLAG, "true");
    const emails: Record<string, string> = { [MANAGER.id]: "manager@example.test", [HR.id]: "hr@example.test" };
    const rung: string[] = [];
    const forms = queueIds(MANAGER).forms;
    await runFollowUpNotices(new Date("2026-12-09T18:00:00Z"), {
      list: async () => forms as InstanceRow[],
      claim: async () => true,
      emailOf: async (id) => emails[id] ?? null,
      ring: async (rows) => {
        rung.push(...rows.map((entry) => `${entry.recipientEmail} ${(forms as InstanceRow[]).find((form) => entry.href?.endsWith(form.id))?.id}`));
      },
      excludedNames: new Set(),
    });
    expect(rung.filter((entry) => entry.startsWith("hr@")).sort()).toEqual(["hr@example.test handed-to-hr", "hr@example.test hr-own-coaching"]);
    expect(rung).toContain("manager@example.test mgr-coaching");
  });

  it("only Form Monitoring's list (the page and its API) reads the narrowed filter; the search by employee keeps the full one", () => {
    const page = readFileSync("src/app/(app)/forms/monitoring/page.tsx", "utf8");
    expect(page).toMatch(/listInstances\(requested, monitoringListFilterFor\(access\.actor\)\)/);
    expect(page).toMatch(/!coachingOutOfHrView\(access\.actor, instance\)/);
    expect(page).toMatch(/searchFormsByEmployee\(access\.actor, employeeQuery, \{\s*filter: instanceListFilterFor\(access\.actor\)/);
    const api = readFileSync("src/app/api/forms/instances/route.ts", "utf8");
    expect(api).toMatch(/monitoringListFilterFor\(actor\)/);
    expect(api).toMatch(/!coachingOutOfHrView\(actor, instance\)/);
  });
});
