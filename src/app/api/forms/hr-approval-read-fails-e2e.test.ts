import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import PRODUCTION_FLAGS from "@/config/production-flags.json";
import { fakeSupabase, type FakeStore } from "@/test/fake-supabase";
import type { AccessScope } from "@/types";

/**
 * ============================================================================
 * A FAILED READ OF THE HR APPROVER LIST NEVER LIFTS HR APPROVAL (audit, 28 Nov 2026, finding 1)
 * ============================================================================
 *
 * The audit: `listHrApprovers` turned any read error into "no approvers", logging nothing, and every caller read that as
 * "no hold". So during a database blip a Corrective Action finalized without HR (`finalizeGoesToHr`), and a form already
 * waiting for HR went back to an editable draft (`hrHoldLive` false → `releaseStaleHold`), HR losing Approve.
 *
 * Now a failed read is its own answer: Finalize is refused with "I couldn't check HR approval just now, so the form
 * wasn't finalized. Please try again in a moment." (503) and the form stays a draft; a form waiting for HR stays held.
 * A read that succeeds and finds nobody behaves exactly as before: no approver, no hold. Production's flags
 * (FORMS_HR_APPROVAL_ENABLED is on), the real routes and `instances.ts`; the database is the in-memory fake, with the
 * approver table made unreachable on purpose. Invented people, salon and employees only.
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

const SALON: AccessScope = { level: "salon", primaryAreaId: "loc-0310", alsoCoversAreaIds: [] };
const GLOBAL: AccessScope = { level: "global", primaryAreaId: null, alsoCoversAreaIds: [] };

/** Every account in this test, invented. HR is a District Manager on the approver list. */
const PEOPLE = {
  manager: { subject: "sd-odile-brackenridge", email: "odile.brackenridge@example.test", displayName: "Odile Brackenridge", role: "salon_director", scope: SALON },
  hr: { subject: "hr-wystan-pellow", email: "wystan.pellow@example.test", displayName: "Wystan Pellow", role: "district_manager", scope: GLOBAL },
} as const;
type Who = keyof typeof PEOPLE;

const state = vi.hoisted(() => ({ who: "manager" as string, approversDown: false }));

/** The approver table unreachable (`state.approversDown`): every read of it answers an error, as a database blip would. */
function withApproversDown<T extends { from: (table: string) => unknown }>(client: T): T {
  const failed = { data: null, error: { message: "test fault: form_hr_approvers could not be read" } };
  const chain: Record<string, unknown> = new Proxy({} as Record<string, unknown>, {
    get(_target, key) {
      if (key === "then") return (resolve: (value: typeof failed) => unknown, reject?: (reason: unknown) => unknown) => Promise.resolve(failed).then(resolve, reject);
      return () => chain;
    },
  });
  return { ...client, from: (table: string) => (state.approversDown && table === "form_hr_approvers" ? chain : client.from(table)) };
}

vi.mock("@/lib/supabase/server", () => ({ getSupabaseAdmin: () => withApproversDown(fakeSupabase(store)) }));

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
const { loadInstance, saveInstanceValues, finalizeInstance, HeldForHrError } = await import("@/lib/forms/instances");
const { blocksForVariant, parseFormDocument } = await import("@/lib/forms/document");
const { hrApprovalViewFor } = await import("@/lib/forms/hr-approval");
const { hrHoldLive } = await import("@/lib/forms/hr-approval-approvers");
const instancesRoute = await import("./instances/route");
const instanceRoute = await import("./instances/[id]/route");

/** The view's join the fake does not model (as in hr-approval-calendar-e2e.test.ts). */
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
    return { status: response.status, body: (await response.json()) as Record<string, unknown> & { error?: string; code?: string } };
  });
}

/** The manager files a form through the routes, the way the forms page does. */
async function file(templateKey: "dpoa" | "stc-exit", employeeName: string): Promise<string> {
  const created = await as("manager", async () => {
    const response = await instancesRoute.POST(
      new Request("https://app.test/api/forms/instances", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ templateKey, employeeName, employeeRole: "Tanning Consultant", locationId: "loc-0310", locationName: "Example Salon North", source: "manual", formDate: "2026-11-25" }),
      }),
    );
    joinOverview();
    return { status: response.status, body: (await response.json()) as { instance?: { id: string }; error?: string } };
  });
  expect(created.status, created.body.error).toBeLessThan(300);
  return created.body.instance!.id;
}

/** Every line of the exit form a manager fills before Finalize (production requires every field). */
const EXIT_VALUES: Record<string, string> = {
  last_day_worked: "2026-11-20",
  notice_given_date: "2026-11-06",
  notice_fulfilled_date: "2026-11-20",
  permanent_address: "12 Invented Lane, Lincoln, NE 68508",
  details: "Leocadia Furlong gave two weeks notice on 11/6 and worked out the notice.",
};

async function fillEveryRequiredLine(id: string) {
  const loaded = await loadInstance(id);
  const values: Record<string, string> = {};
  const checked: Record<string, string[]> = {};
  const fill = (field: { key: string; input: string; responsibility: string }) => {
    if (["manual", "employee", "signature"].includes(field.responsibility)) return;
    values[field.key] = EXIT_VALUES[field.key] ?? (field.input === "date" ? "2026-11-20" : "Not applicable");
  };
  for (const block of blocksForVariant(parseFormDocument(loaded!.version.document), loaded!.instance.variantKey)) {
    if (block.kind === "field") fill(block.field);
    else if (block.kind === "field_row") block.fields.forEach(fill);
    else if (block.kind === "checkbox_group" && !["manual", "employee", "signature"].includes(block.responsibility)) checked[block.key] = [block.options[0]!.key];
  }
  const saved = await send("manager", id, "PATCH", { values, checked });
  expect(saved.status, saved.body.error).toBe(200);
}

const COULD_NOT_CHECK = "I couldn't check HR approval just now, so the form wasn't finalized. Please try again in a moment.";
const hrActor = { id: PEOPLE.hr.subject, role: PEOPLE.hr.role, verified: true, scope: null, visibility: null, hrApprover: true } as never;

beforeEach(async () => {
  for (const key of Object.keys(store) as (keyof FakeStore)[]) store[key] = [];
  extra.form_hr_approvers = [{ app_user_id: PEOPLE.hr.subject, revoked_at: null }];
  extra.form_hr_approval_events = [];
  extra.app_notifications = [];
  extra.app_users = Object.values(PEOPLE).map((p) => ({ id: p.subject, email: p.email, display_name: p.displayName, status: "active" }));
  state.approversDown = false;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-25T15:00:00Z"));
  await ensureTemplateLibrary("system");
});

// Changed on purpose (10 Dec 2026): FOLLOW_UP_DATE_REQUIRED_ENABLED is on in production-flags.json, so the manager
// enters a follow-up date before Finalize, as HR asked (9 Dec 2026); the date is the form's own day, which HR allows.
const FINALIZE = { action: "finalize", followUpDate: "2026-11-25", acknowledgeUnverifiedPolicy: true };

describe("Finalize while the HR approver list cannot be read", () => {
  it("production has the HR approval step on", () => {
    expect(PRODUCTION).toContain("FORMS_HR_APPROVAL_ENABLED");
  });

  it("a Corrective Action is not finalized and not released from HR: 503 with the card's message, and the form stays a draft", async () => {
    const id = await file("dpoa", "Leocadia Furlong");
    state.approversDown = true;
    const finalized = await send("manager", id, "POST", FINALIZE);
    expect(finalized.status).toBe(503);
    expect(finalized.body.error).toBe(COULD_NOT_CHECK);
    expect(finalized.body.code).toBe("hr_approval_unchecked");
    const after = (await loadInstance(id))!;
    expect(after.instance.status).toBe("draft");
    expect(after.instance.finalizedAt ?? null).toBeNull();
    expect(after.events.some((event) => event.kind === "finalized")).toBe(false);
  });

  it("the same form, once the list reads again, goes to HR as before", async () => {
    const id = await file("stc-exit", "Leocadia Furlong");
    await fillEveryRequiredLine(id);
    state.approversDown = true;
    expect((await send("manager", id, "POST", FINALIZE)).status).toBe(503);
    state.approversDown = false;
    const sent = await send("manager", id, "POST", FINALIZE);
    expect(sent.status, sent.body.error).toBe(200);
    expect(sent.body.sentToHr).toBe(true);
    expect(sent.body.instance).toMatchObject({ status: "draft", hrApprovalState: "pending" });
  });

  it("control: a list that reads and has nobody on it finalizes as before (no approver, no hold)", async () => {
    extra.form_hr_approvers = [];
    const id = await file("stc-exit", "Leocadia Furlong");
    await fillEveryRequiredLine(id);
    const finalized = await send("manager", id, "POST", FINALIZE);
    expect(finalized.status, finalized.body.error).toBe(200);
    expect(finalized.body.sentToHr).toBeUndefined();
    expect(finalized.body.instance).toMatchObject({ status: "finalized" });
  });
});

describe("a form waiting for HR while the approver list cannot be read", () => {
  async function waitingForHr(): Promise<string> {
    const id = await file("stc-exit", "Leocadia Furlong");
    await fillEveryRequiredLine(id);
    const sent = await send("manager", id, "POST", FINALIZE);
    expect(sent.body.sentToHr, sent.body.error).toBe(true);
    return id;
  }

  it("stays held: a save from outside the hold is refused and never releases it, the creator's Finalize is refused, and HR keeps Approve", async () => {
    const id = await waitingForHr();
    state.approversDown = true;
    expect(await hrHoldLive()).toBe(true);
    // A writer outside the hold (not HR, not the card's checked edit): refused, and the form is not put back to a draft.
    await expect(saveInstanceValues(id, { values: { details: "Changed while HR could not be checked." }, checked: {} }, PEOPLE.manager.subject)).rejects.toBeInstanceOf(HeldForHrError);
    expect((await loadInstance(id))!.instance.hrApprovalState).toBe("pending");
    // The creator's Finalize of a held form is HR's to approve.
    await expect(finalizeInstance(id, PEOPLE.manager.subject, null, { acknowledgeUnverifiedPolicy: true })).rejects.toBeInstanceOf(HeldForHrError);
    expect((await loadInstance(id))!.instance).toMatchObject({ status: "draft", hrApprovalState: "pending" });
    // The route's Finalize is refused too, with the same message.
    const finalized = await send("manager", id, "POST", FINALIZE);
    expect(finalized.status).toBe(503);
    expect(finalized.body.error).toBe(COULD_NOT_CHECK);
    // HR's panel: still waiting for them, never "released".
    const view = await hrApprovalViewFor(hrActor, (await loadInstance(id))!.instance);
    expect(view).toMatchObject({ released: false, state: "pending", canDecide: true, canEdit: true });
    // HR is still named "HR" in the history, never by their own name.
    expect(view!.history.every((entry) => entry.by === "You" || entry.by === "HR" || entry.by === PEOPLE.manager.displayName)).toBe(true);
  });

  it("control: once nobody is left on the list (a read that succeeds), the hold is released exactly as before", async () => {
    const id = await waitingForHr();
    extra.form_hr_approvers = [];
    expect(await hrHoldLive()).toBe(false);
    const view = await hrApprovalViewFor(hrActor, (await loadInstance(id))!.instance);
    expect(view).toMatchObject({ released: true, canDecide: false });
    await saveInstanceValues(id, { values: { details: "Edited after the last approver left." }, checked: {} }, PEOPLE.manager.subject);
    expect((await loadInstance(id))!.instance.hrApprovalState ?? null).toBeNull();
  });
});
