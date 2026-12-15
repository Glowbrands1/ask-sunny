import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fakeSupabase, type FakeStore } from "@/test/fake-supabase";

/**
 * ============================================================================
 * A CREATE THAT FAILS AFTER THE FORM EXISTS IS NEVER SILENT (silent-failure check, 15 Dec 2026)
 * ============================================================================
 *
 * Pau: "can u check if there are no siletn failures both bubble and sunny when creating forms".
 *
 * Found: Create inserts the form's row, then fills its record lines (Employee Name, Date, Salon), records its history
 * entry, and writes the card's answers (payroll, warning level). A failure in any of those after the row existed was a
 * 500: the card said "Something went wrong", the manager pressed Create again, and the card's id handed back the
 * half-made row as "your earlier draft" — opened as it was, never drafted, the card's answers not on it, and nothing
 * said. Now the first press returns the draft, says to check it (`createdFactsNotAdded`), and logs the failure.
 *
 * Also ported here from Ask Bubbles' silent-failure audit (29 Nov 2026): a reused draft that could not take what was said
 * since says so (`reusedFactsNotAdded`). Invented names only.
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

const faults = vi.hoisted(() => ({ valuesUpsert: false, statedFacts: false }));

/** `form_instance_values` writes fail while `faults.valuesUpsert`, as an outage would; reads are untouched. */
vi.mock("@/lib/supabase/server", () => ({
  getSupabaseAdmin: () => {
    const real = fakeSupabase(store);
    return {
      ...real,
      from: (table: string) => {
        const query = real.from(table);
        if (table !== "form_instance_values") return query;
        return new Proxy(query, {
          get(target, prop, receiver) {
            if (prop === "upsert" && faults.valuesUpsert) return async () => ({ data: null, error: { message: "test fault: values unreachable" } });
            const value = Reflect.get(target, prop, receiver);
            return typeof value === "function" ? value.bind(target) : value;
          },
        });
      },
    };
  },
}));

/** The card's answers fail to save while `faults.statedFacts`. */
vi.mock("@/lib/forms/instances", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/forms/instances")>();
  return {
    ...actual,
    applyStatedFacts: ((...args: Parameters<typeof actual.applyStatedFacts>) =>
      faults.statedFacts ? Promise.reject(new Error("test fault: stated facts unreachable")) : actual.applyStatedFacts(...args)) as typeof actual.applyStatedFacts,
  };
});

vi.mock("@/lib/api/respond", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api/respond")>();
  return { ...actual, assertLiveMode: () => {}, assertNoConfigurationProblems: () => {}, assertWithinRateLimit: () => {} };
});

vi.mock("@/lib/auth/server", () => ({
  authorizeRequest: async (_request: Request, permission: string) => ({
    identity: {
      subject: "manager-1",
      email: "m@example.com",
      displayName: "Manager",
      role: "salon_director",
      scope: { level: "salon", primaryAreaId: "loc-0310", alsoCoversAreaIds: [] },
      verified: true,
    },
    permission,
    provider: "supabase",
  }),
}));

process.env.NEXT_PUBLIC_DEMO_MODE = "false";

const { ensureTemplateLibrary } = await import("@/lib/forms/repository");
const { loadInstance } = await import("@/lib/forms/instances");
const instancesRoute = await import("./instances/route");

async function create(proposalId: string, extra: Record<string, unknown> = {}) {
  const response = await instancesRoute.POST(
    new Request("https://app.test/api/forms/instances", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        templateKey: "dpoa",
        employeeName: "Wren Ashdown",
        locationId: "loc-0310",
        source: "ask_sunny",
        proposalId,
        payrollDeduct: "yes",
        ...extra,
      }),
    }),
  );
  return { status: response.status, body: (await response.json()) as Record<string, unknown> & { instance?: { id: string } } };
}

let errors: { mock: { calls: unknown[][] }; mockRestore: () => void };
beforeEach(async () => {
  for (const key of Object.keys(store) as (keyof FakeStore)[]) store[key] = [];
  faults.valuesUpsert = false;
  faults.statedFacts = false;
  await ensureTemplateLibrary("system");
  errors = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  errors.mockRestore();
});

const logged = (step: string) =>
  errors.mock.calls.some(([line]: unknown[]) => typeof line === "string" && line.includes('"event":"forms.create.incomplete"') && line.includes(`"step":"${step}"`));

describe("Create fails after the form exists", () => {
  it("the record lines did not save: the first press returns the draft and says to check it, never a 500 and a blank reuse", async () => {
    faults.valuesUpsert = true;
    const first = await create("card-seed-1");
    faults.valuesUpsert = false;
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    expect(first.body.createdFactsNotAdded).toBe(true);
    expect(first.body.instance).not.toHaveProperty("incomplete");
    expect(logged("seeded_fields")).toBe(true);
    expect(store.form_instances).toHaveLength(1);
  });

  it("the card's answers did not save: the first press returns the draft and says to check it", async () => {
    faults.statedFacts = true;
    const first = await create("card-facts-1");
    faults.statedFacts = false;
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    expect(first.body.createdFactsNotAdded).toBe(true);
    expect(logged("card_facts")).toBe(true);
  });

  it("control: nothing fails — no warning, the payroll answer is on the form, and a second press reuses it", async () => {
    const first = await create("card-ok-1");
    expect(first.status).toBe(200);
    expect(first.body).not.toHaveProperty("createdFactsNotAdded");
    const loaded = (await loadInstance(first.body.instance!.id))!;
    expect(loaded.values.find((row) => row.fieldKey === "employee_name")?.value).toBe("Wren Ashdown");
    const second = await create("card-ok-1");
    expect(second.body.reused).toBe(true);
    expect(second.body.instance!.id).toBe(first.body.instance!.id);
    expect(store.form_instances).toHaveLength(1);
  });
});

describe("the same card pressed again after the first press's answer was lost", () => {
  it("a draft never filled comes back marked neverDrafted, so the card drafts it", async () => {
    const first = await create("card-lost-1");
    expect(first.status).toBe(200);
    // The browser gave up before this answer arrived: the draft was never drafted. The manager presses Create again.
    const second = await create("card-lost-1");
    expect(second.body.reused).toBe(true);
    expect(second.body.neverDrafted).toBe(true);
    expect(store.form_instances).toHaveLength(1);
  });

  it("control: a draft that was drafted is opened as it is, never drafted again", async () => {
    const first = await create("card-drafted-1");
    store.form_instance_events.push({ id: "ev-drafted", instance_id: first.body.instance!.id, kind: "drafted", actor: "manager-1", detail: { fields: ["observation"] }, created_at: new Date().toISOString() });
    const second = await create("card-drafted-1");
    expect(second.body.reused).toBe(true);
    expect(second.body).not.toHaveProperty("neverDrafted");
  });

  it("control: a draft the manager edited is opened as it is", async () => {
    const first = await create("card-edited-1");
    store.form_instance_events.push({ id: "ev-edited", instance_id: first.body.instance!.id, kind: "edited", actor: "manager-1", detail: {}, created_at: new Date().toISOString() });
    const second = await create("card-edited-1");
    expect(second.body).not.toHaveProperty("neverDrafted");
  });
});
