import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import PRODUCTION_FLAGS from "@/config/production-flags.json";
import { fakeSupabase, type FakeStore } from "@/test/fake-supabase";
import type { AccessScope } from "@/types";

/**
 * ============================================================================
 * HR'S FINALIZE IS HR'S APPROVE; HR'S OWN FORMS WAIT FOR APPROVAL TOO (port from Ask Bubbles; HR, 11 Dec 2026)
 * ============================================================================
 *
 * HR wrote to the owner, 11 Dec 2026 (names swapped for invented ones):
 *
 *   "I finalized a CA for Linnea Holcroft and it will not let me approve. Please let me know when I can approve this."
 *
 * What production's history showed: a salon director sent the Corrective Action to HR; HR sent it back ("upload signed
 * coaching in Woven and include the date she failed to open the drawer"); HR made the changes on the form herself and
 * pressed FINALIZE, not Approve. HR's own Finalize skipped HR approval, so the form was finalized with its approval
 * state cleared: no Approve button any more, nothing recorded as approved, and the manager never told.
 *
 * The owner (Pau, 11 Dec 2026, for both apps): "Fix the code: when HR presses Finalize on someone else's form that is waiting or sent
 * back, the app would treat it as HR's Approve (recorded as approved, manager notified)" and "have [HR] be able to
 * approve this now pls, let remove skipping her approval when she creates it".
 *
 *   HR, someone else's form sent back     Finalize = Approve: finalized, approved by HR, the manager's bell rings
 *   HR, someone else's form waiting       the same
 *   HR, their own form                    Finalize sends it for approval (no skip); HR approves it themselves
 *   HR, their own Coaching Form           finalizes as before (coaching never goes to HR)
 *
 * Production's flags, the real routes (POST /api/forms/instances, GET/PATCH/POST /api/forms/instances/[id]) and the
 * in-memory Supabase fake. Invented people, salon and employee only.
 */

const store: FakeStore = {
  form_instances: [],
  form_instance_values: [],
  form_instance_events: [],
  form_template_versions: [],
  form_templates: [],
  form_template_current: [],
  form_template_assets: [],
};
const extra = store as unknown as Record<string, Record<string, unknown>[]>;

const SALON: AccessScope = { level: "salon", primaryAreaId: "loc-0417", alsoCoversAreaIds: [] };
const GLOBAL: AccessScope = { level: "global", primaryAreaId: null, alsoCoversAreaIds: [] };

/** Invented accounts. HR is a District Manager on the approver list, as in production. */
const PEOPLE = {
  manager: { subject: "sd-odessa-varnum", email: "odessa.varnum@example.test", displayName: "Odessa Varnum", role: "salon_director", scope: SALON },
  hr: { subject: "hr-marisela-quint", email: "marisela.quint@example.test", displayName: "Marisela Quint", role: "district_manager", scope: GLOBAL },
} as const;
type Who = keyof typeof PEOPLE;

const REPORT = "I finalized a CA for Linnea Holcroft and it will not let me approve. Please let me know when I can approve this.";
const HR_SEND_BACK_NOTE = "upload signed coaching in Woven and include the date she failed to open the drawer";

const state = vi.hoisted(() => ({ who: "manager" as string, opsAlerts: [] as unknown[] }));

vi.mock("@/lib/supabase/server", () => ({ getSupabaseAdmin: () => fakeSupabase(store) }));
vi.mock("@/lib/ops/alerts", () => ({
  notifyOps: async (event: unknown) => {
    state.opsAlerts.push(event);
    return { logged: true, rang: 0 };
  },
}));
vi.mock("@/lib/api/respond", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api/respond")>();
  return { ...actual, assertLiveMode: () => {}, assertNoConfigurationProblems: () => {}, assertWithinRateLimit: () => {} };
});

function identityOf(who: string) {
  const person = PEOPLE[who as Who];
  return { subject: person.subject, email: person.email, displayName: person.displayName, role: person.role, scope: person.scope, verified: true };
}

vi.mock("@/lib/auth/server", async () => {
  const { AuthError } = await import("@/lib/auth/types");
  const { DEFAULT_PERMISSION_MATRIX, hasPermission } = await import("@/lib/permissions");
  return {
    authorizeRequest: async (_request: Request, permission: string) => {
      const identity = identityOf(state.who);
      if (!hasPermission(DEFAULT_PERMISSION_MATRIX, identity.role as never, permission as never)) {
        throw new AuthError("forbidden", "Your role does not have permission to do that.");
      }
      return { identity, permission, provider: "supabase" };
    },
  };
});

/* Production's flags. */
const PRODUCTION = [...PRODUCTION_FLAGS.on, ...PRODUCTION_FLAGS.assumedOn];
const SAVED = new Map(PRODUCTION.map((name) => [name, process.env[name]] as const));
for (const name of PRODUCTION) process.env[name] = "true";
for (const name of PRODUCTION_FLAGS.off) delete process.env[name];
process.env.NEXT_PUBLIC_DEMO_MODE = "false";
afterAll(() => {
  for (const [name, value] of SAVED) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

const { ensureTemplateLibrary } = await import("@/lib/forms/repository");
const { loadInstance } = await import("@/lib/forms/instances");
const { blocksForVariant, parseFormDocument } = await import("@/lib/forms/document");
const instancesRoute = await import("./instances/route");
const instanceRoute = await import("./instances/[id]/route");
const { HR_DECISION_KIND } = await import("@/lib/forms/hr-approval-bells");

/** The view's join the fake does not model (as in exit-form-e2e.test.ts). */
function joinOverview() {
  for (const row of store.form_instances ?? []) {
    const template = store.form_templates!.find((entry) => entry.id === row.template_id);
    const version = store.form_template_versions.find((entry) => entry.id === row.template_version_id);
    Object.assign(row, { template_key: template?.key, template_name: template?.name, layout_family: template?.layout_family, template_version: version?.version });
  }
}

async function as<T>(who: Who, run: () => Promise<T>): Promise<T> {
  const before = state.who;
  state.who = who;
  try {
    return await run();
  } finally {
    state.who = before;
  }
}

async function send(who: Who, id: string, method: "POST" | "PATCH" | "GET", body?: unknown) {
  return as(who, async () => {
    const request = new Request(`https://app.test/api/forms/instances/${id}`, {
      method,
      ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
    });
    const handler = method === "POST" ? instanceRoute.POST : method === "PATCH" ? instanceRoute.PATCH : instanceRoute.GET;
    const response = await handler(request, { params: Promise.resolve({ id }) });
    joinOverview();
    return { status: response.status, body: (await response.json()) as Record<string, unknown> & { error?: string } };
  });
}

/** A form created through the route, the way the forms page does, by `who`. */
async function file(who: Who, templateKey: string): Promise<string> {
  const created = await as(who, async () => {
    const response = await instancesRoute.POST(
      new Request("https://app.test/api/forms/instances", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          templateKey,
          employeeName: "Linnea Holcroft",
          employeeRole: "Team Member",
          locationId: "loc-0417",
          locationName: "Example Salon West",
          source: "manual",
          formDate: "2026-12-11",
        }),
      }),
    );
    joinOverview();
    return { status: response.status, body: (await response.json()) as { instance?: { id: string }; error?: string } };
  });
  expect(created.status, created.body.error).toBeLessThan(300);
  return created.body.instance!.id;
}

/** Every line a salon director fills before Finalize (production requires every field). */
async function fillEveryRequiredLine(who: Who, id: string) {
  const loaded = await loadInstance(id);
  const values: Record<string, string> = {};
  const checked: Record<string, string[]> = {};
  const fill = (field: { key: string; input: string; responsibility: string }) => {
    if (["manual", "employee", "signature"].includes(field.responsibility)) return;
    values[field.key] = field.input === "date" ? "2026-12-10" : "Linnea Holcroft did not open the drawer at the start of her shift.";
  };
  for (const block of blocksForVariant(parseFormDocument(loaded!.version.document), loaded!.instance.variantKey)) {
    if (block.kind === "field") fill(block.field);
    else if (block.kind === "field_row") block.fields.forEach(fill);
    else if (block.kind === "checkbox_group" && !["manual", "employee", "signature"].includes(block.responsibility)) checked[block.key] = [block.options[0]!.key];
  }
  const saved = await send(who, id, "PATCH", { values, checked });
  expect(saved.status, saved.body.error).toBe(200);
}

const FINALIZE = { action: "finalize", followUpDate: "2026-12-14", acknowledgeUnverifiedPolicy: true };

const row = (id: string) => store.form_instances!.find((entry) => entry.id === id)!;
const approvalHistory = (id: string) =>
  extra.form_hr_approval_events!.filter((event) => event.instance_id === id).map((event) => [event.action, event.actor]);
const bells = (email: string) => extra.app_notifications!.filter((bell) => bell.recipient_email === email);

/** The salon director's Corrective Action, sent to HR, then sent back by HR with HR's note. */
async function sentBackByHr(): Promise<string> {
  const id = await file("manager", "dpoa");
  await fillEveryRequiredLine("manager", id);
  const sent = await send("manager", id, "POST", FINALIZE);
  expect(sent.status, sent.body.error).toBe(200);
  expect(sent.body.sentToHr).toBe(true);
  const back = await send("hr", id, "POST", { action: "hr_send_back", note: HR_SEND_BACK_NOTE });
  expect(back.status, back.body.error).toBe(200);
  expect(row(id).hr_approval_state).toBe("changes_requested");
  return id;
}

beforeEach(async () => {
  for (const key of Object.keys(store) as (keyof FakeStore)[]) store[key] = [];
  extra.form_hr_approvers = [{ app_user_id: PEOPLE.hr.subject, revoked_at: null }];
  extra.form_hr_approval_events = [];
  extra.app_notifications = [];
  extra.app_users = Object.values(PEOPLE).map((p) => ({ id: p.subject, email: p.email, display_name: p.displayName, status: "active" }));
  state.opsAlerts = [];
  await ensureTemplateLibrary("system");
});

describe(`HR, 11 Dec 2026: "${REPORT}"`, () => {
  it("production has the HR approval step on", () => {
    expect(PRODUCTION).toContain("FORMS_HR_APPROVAL_ENABLED");
  });

  it("HR sent the manager's CA back, changed it on the form herself and pressed Finalize: it is APPROVED by HR, and the manager is told", async () => {
    const id = await sentBackByHr();

    // HR makes the changes she asked for, on the form, as she did in production.
    const edited = await send("hr", id, "PATCH", { values: { observation: "Linnea Holcroft did not open the drawer on 12/10." }, checked: {} });
    expect(edited.status, edited.body.error).toBe(200);

    // The card tells HR's Finalize button that it approves.
    const card = await send("hr", id, "GET");
    expect(card.body.finalizeApproves, "HR's card does not say Finalize approves").toBe(true);
    expect(card.body.finalizeToHr, "HR's Finalize would send a manager's form to HR again").toBeUndefined();

    const finalized = await send("hr", id, "POST", FINALIZE);
    expect(finalized.status, finalized.body.error).toBe(200);
    expect(row(id), "HR's Finalize did not record HR's approval").toMatchObject({
      status: "finalized",
      hr_approval_state: "approved",
      hr_approval_decided_by: PEOPLE.hr.subject,
    });
    expect(approvalHistory(id).at(-1)).toEqual(["approved", PEOPLE.hr.subject]);
    expect(bells(PEOPLE.manager.email).find((bell) => bell.kind === HR_DECISION_KIND && bell.title === "HR approved your form"), "the manager was not told").toBeDefined();
    // The form's general history names the manager as finalizing it, as an Approve always has.
    const finalizedEvents = store.form_instance_events.filter((event) => event.instance_id === id && event.kind === "finalized");
    expect(finalizedEvents.map((event) => event.actor)).toEqual([PEOPLE.manager.subject]);
  });

  it("HR presses Finalize on a manager's form still waiting for HR: approved, the same as Approve", async () => {
    const id = await file("manager", "dpoa");
    await fillEveryRequiredLine("manager", id);
    expect((await send("manager", id, "POST", FINALIZE)).body.sentToHr).toBe(true);

    const finalized = await send("hr", id, "POST", FINALIZE);
    expect(finalized.status, finalized.body.error).toBe(200);
    expect(row(id)).toMatchObject({ status: "finalized", hr_approval_state: "approved", hr_approval_decided_by: PEOPLE.hr.subject });
  });

  it("HR's own Corrective Action is no longer finalized past approval: Finalize sends it, and HR approves it", async () => {
    const id = await file("hr", "dpoa");
    await fillEveryRequiredLine("hr", id);

    const card = await send("hr", id, "GET");
    expect(card.body.finalizeToHr, "HR's own form still skips approval").toBe(true);

    const sent = await send("hr", id, "POST", FINALIZE);
    expect(sent.status, sent.body.error).toBe(200);
    expect(sent.body.sentToHr).toBe(true);
    expect(row(id)).toMatchObject({ status: "draft", hr_approval_state: "pending" });
    // HR is an approver: somebody can approve it, so the owner is not alerted that nobody was told.
    expect(state.opsAlerts, "an ops alert said nobody can approve HR's own form").toEqual([]);

    // HR's card now offers Approve for it.
    const waiting = await send("hr", id, "GET");
    expect((waiting.body.hrApproval as { canDecide?: boolean } | undefined)?.canDecide, "HR cannot approve her own form").toBe(true);

    const approved = await send("hr", id, "POST", { action: "hr_approve" });
    expect(approved.status, approved.body.error).toBe(200);
    expect(row(id)).toMatchObject({ status: "finalized", hr_approval_state: "approved", hr_approval_decided_by: PEOPLE.hr.subject });
    // Nobody's bell rings to tell HR what HR just did.
    expect(bells(PEOPLE.hr.email).filter((bell) => bell.kind === HR_DECISION_KIND)).toEqual([]);
  });

  it("control: HR's own Coaching Form still finalizes at once (coaching never goes to HR)", async () => {
    const id = await file("hr", "coaching");
    await fillEveryRequiredLine("hr", id);
    const finalized = await send("hr", id, "POST", FINALIZE);
    expect(finalized.status, finalized.body.error).toBe(200);
    expect(finalized.body.sentToHr).toBeUndefined();
    expect(row(id).status).toBe("finalized");
    expect(row(id).hr_approval_state ?? null).toBeNull();
  });

  it("control: the salon director's own Finalize on a form HR sent back sends it to HR again, never approves it", async () => {
    const id = await sentBackByHr();
    const resent = await send("manager", id, "POST", FINALIZE);
    expect(resent.status, resent.body.error).toBe(200);
    expect(resent.body.sentToHr).toBe(true);
    expect(row(id)).toMatchObject({ status: "draft", hr_approval_state: "pending" });
  });
});
