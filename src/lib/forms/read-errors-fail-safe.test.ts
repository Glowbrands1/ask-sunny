import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fakeSupabase, type FakeStore } from "@/test/fake-supabase";

import type { InstanceRow } from "./instances";

/**
 * ============================================================================
 * A FAILED READ NEVER LOOKS LIKE "NOTHING" (audit of silent failures, 28 Nov 2026, findings 3, 5 and 6)
 * ============================================================================
 *
 *  3. Whose forms a person reads: every lookup failed closed to fewer salons with nothing logged, so an HR person or a
 *     District Manager saw fewer forms, or none, and could not tell. The lookups still fail closed, but the failure is
 *     logged and reported (`onIncomplete`), and the page, the list API and the AI say "couldn't load all forms".
 *  5. The same incident already on file: a failed read answered "none on file", so a second Corrective Action for one
 *     incident was made with no question. It now throws `SameIncidentUncheckedError`, and Create refuses (503).
 *  6. A follow-up notice's recipient: a failed read of the account's email counted as "no recipient". It is now
 *     `readFailed`, nothing is claimed, and the next run tries again.
 *
 * Every success path is unchanged; each has a control below. Invented accounts and employees only.
 */

const store = { app_users: [], forms_all_store_access: [], employee_access_preview: [] } as unknown as FakeStore & Record<string, Record<string, unknown>[]>;
const fault = vi.hoisted(() => ({ table: null as string | null, list: false }));

/** Every read of `fault.table` answers an error, as a database blip would. */
function withFault<T extends { from: (table: string) => unknown }>(client: T): T {
  const failed = { data: null, error: { message: "test fault" }, count: null };
  const chain: Record<string, unknown> = new Proxy({} as Record<string, unknown>, {
    get(_target, key) {
      if (key === "then") return (resolve: (value: typeof failed) => unknown, reject?: (reason: unknown) => unknown) => Promise.resolve(failed).then(resolve, reject);
      return () => chain;
    },
  });
  return { ...client, from: (table: string) => (fault.table === table ? chain : client.from(table)) };
}

vi.mock("@/lib/supabase/server", () => ({ getSupabaseAdmin: () => withFault(fakeSupabase(store)) }));
vi.mock("./instances", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./instances")>();
  return {
    ...actual,
    listInstances: (() =>
      fault.list ? Promise.reject(new Error("test fault: forms on file unreachable")) : Promise.resolve([])) as typeof actual.listInstances,
  };
});

const { resolveFormsVisibility } = await import("./forms-visibility");
const { formsOnFileSameDay, SameIncidentUncheckedError, sameIncidentUncheckedMessage } = await import("./same-incident");
const { accountEmail, accountEmailOrThrow } = await import("./hr-approval-approvers");
const { runFollowUpNotices } = await import("./follow-up-notices");

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  fault.table = null;
  fault.list = false;
  store.app_users = [{ id: "sd-ottoline-crewe", email: "Ottoline.Crewe@example.test" }];
  store.forms_all_store_access = [];
  store.employee_access_preview = [];
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => warn.mockRestore());

const logged = (event: string) => warn.mock.calls.some((call: unknown[]) => String(call[0]).includes(`"event":"${event}"`));

describe("3. whose forms a person reads", () => {
  const hr = { subject: "hr-designated", role: "district_manager" as const, scope: { level: "salon" as const, primaryAreaId: "loc-0309", alsoCoversAreaIds: [] } };

  it("a failed read of the all-salons designation still fails closed, and says so", async () => {
    fault.table = "forms_all_store_access";
    const onIncomplete = vi.fn();
    const scope = await resolveFormsVisibility(hr, { onIncomplete });
    expect(scope).toEqual({ level: "salon", primaryAreaId: "loc-0309", alsoCoversAreaIds: [] });
    expect(onIncomplete).toHaveBeenCalledTimes(1);
    expect(logged("forms_visibility.read_failed")).toBe(true);
  });

  it("a failed read of the Woven assignment says so too", async () => {
    fault.table = "employee_access_preview";
    const onIncomplete = vi.fn();
    await resolveFormsVisibility(hr, { onIncomplete });
    expect(onIncomplete).toHaveBeenCalledTimes(1);
  });

  it("control: every read working reports nothing, and the designation still grants every salon", async () => {
    const onIncomplete = vi.fn();
    expect(await resolveFormsVisibility(hr, { onIncomplete })).toEqual({ level: "salon", primaryAreaId: "loc-0309", alsoCoversAreaIds: [] });
    store.forms_all_store_access = [{ app_user_id: "hr-designated", revoked_at: null }];
    expect(await resolveFormsVisibility(hr, { onIncomplete })).toEqual({ level: "global", primaryAreaId: null, alsoCoversAreaIds: [] });
    expect(onIncomplete).not.toHaveBeenCalled();
    expect(logged("forms_visibility.read_failed")).toBe(false);
  });
});

describe("5. the same incident already on file", () => {
  const actor = { id: "sd-ottoline-crewe", role: "salon_director", verified: true, scope: null, visibility: { level: "global" }, hrApprover: false } as never;
  const input = { nameWords: ["wren", "ashdown"], isPerson: () => true, templateKey: "dpoa", formDate: "2026-11-20" };

  it("a failed read is SameIncidentUncheckedError, never \"none on file\"", async () => {
    fault.list = true;
    await expect(formsOnFileSameDay(actor, input)).rejects.toBeInstanceOf(SameIncidentUncheckedError);
    expect(logged("same_incident.read_failed")).toBe(true);
  });

  it("Create's refusal says it could not check and created nothing", () => {
    expect(sameIncidentUncheckedMessage("Wren", "Corrective Action Form", "2026-11-20")).toBe(
      "I couldn't check whether Wren already has a Corrective Action for 11/20, so nothing was created. Please try again in a moment.",
    );
  });

  it("control: a read that works and finds nothing is none on file, as before", async () => {
    expect(await formsOnFileSameDay(actor, input)).toEqual([]);
  });
});

describe("6. a follow-up notice's recipient", () => {
  const NOW = new Date("2026-11-26T18:00:00Z");
  const form = { id: "f-1", employeeName: "Marlo Quint", templateShortName: "Corrective Action", locationName: null, locationId: null, createdBy: "sd-ottoline-crewe", status: "finalized", followUpDate: "2026-11-26", followedUpAt: null } as unknown as InstanceRow;

  it("an account that could not be read throws for the notices (logged), and reads as no email elsewhere", async () => {
    fault.table = "app_users";
    await expect(accountEmailOrThrow("sd-ottoline-crewe")).rejects.toThrow(/Could not read the account's email/);
    expect(await accountEmail("sd-ottoline-crewe")).toBeNull();
    expect(logged("account_email.read_failed")).toBe(true);
  });

  it("the run counts it as readFailed, claims nothing and rings nobody, so the next run tries again", async () => {
    fault.table = "app_users";
    const claim = vi.fn(async () => true);
    const ring = vi.fn(async () => {});
    const outcome = await runFollowUpNotices(NOW, { list: async () => [form], claim, emailOf: accountEmailOrThrow, ring, excludedNames: new Set() });
    expect(outcome).toMatchObject({ due: 0, noRecipient: 0, readFailed: 1 });
    expect(claim).not.toHaveBeenCalled();
    expect(ring).not.toHaveBeenCalled();
    expect(logged("follow_up_notices.recipient_read_failed")).toBe(true);
  });

  it("control: an account with no email is still \"no recipient\", and one with an email gets the notice, as before", async () => {
    expect(await accountEmailOrThrow("sd-ottoline-crewe")).toBe("ottoline.crewe@example.test");
    store.app_users = [{ id: "sd-ottoline-crewe" }];
    const none = await runFollowUpNotices(NOW, { list: async () => [form], claim: async () => true, emailOf: accountEmailOrThrow, ring: async () => {}, excludedNames: new Set() });
    expect(none).toEqual({ today: "2026-11-26", due: 0, overdue: 0, alreadySent: 0, noRecipient: 1 });
    store.app_users = [{ id: "sd-ottoline-crewe", email: "ottoline.crewe@example.test" }];
    const sent = await runFollowUpNotices(NOW, { list: async () => [form], claim: async () => true, emailOf: accountEmailOrThrow, ring: async () => {}, excludedNames: new Set() });
    expect(sent).toEqual({ today: "2026-11-26", due: 1, overdue: 0, alreadySent: 0, noRecipient: 0 });
  });
});
