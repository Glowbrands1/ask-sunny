import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fakeSupabase, type FakeStore } from "@/test/fake-supabase";

/**
 * ============================================================================
 * HR'S PINNED BELLS DO NOT FAIL OPEN (audit of silent failures, 28 Nov 2026, finding 8)
 * ============================================================================
 *
 * HR's "A form is waiting for your approval" stays unread while the form waits (`pinned.ts`). When which forms still
 * wait could not be read (a database blip, or an `.in()` list too long for the API), nothing was pinned, so Mark all as
 * read and Clear all cleared HR's pending requests. Now a failed read changes nothing (Mark all as read and Clear all
 * report the failure; logged), and the forms are read in pages of 100 ids. With the read working, as before. Invented
 * accounts and an invented employee only.
 */

const store = { app_notifications: [] as Record<string, unknown>[], form_instances: [] as Record<string, unknown>[] } as unknown as FakeStore &
  Record<string, Record<string, unknown>[]>;
const fault = vi.hoisted(() => ({ formsDown: false, inCalls: [] as number[] }));

/** `form_instances` unreachable while `fault.formsDown`; every `.in()` list's length recorded. */
function withFault<T extends { from: (table: string) => unknown }>(client: T): T {
  const failed = { data: null, error: { message: "test fault: form_instances could not be read" } };
  const chain: Record<string, unknown> = new Proxy({} as Record<string, unknown>, {
    get(_target, key) {
      if (key === "then") return (resolve: (value: typeof failed) => unknown, reject?: (reason: unknown) => unknown) => Promise.resolve(failed).then(resolve, reject);
      return () => chain;
    },
  });
  return {
    ...client,
    from: (table: string) => {
      if (table !== "form_instances") return client.from(table);
      if (fault.formsDown) return chain;
      const query = client.from(table) as Record<string, (...args: unknown[]) => unknown>;
      const select = query.select!.bind(query);
      query.select = (...args: unknown[]) => {
        const built = select(...args) as Record<string, (...inner: unknown[]) => unknown>;
        const original = built.in!.bind(built);
        built.in = (column: unknown, values: unknown) => (fault.inCalls.push((values as unknown[]).length), original(column, values));
        return built;
      };
      return query;
    },
  };
}

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseAdmin: () => withFault(fakeSupabase(store)) }));
vi.mock("@/lib/auth/page", () => ({ pageIdentity: async () => ({ email: BRIN }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const BRIN = "brin.calloway@example.test";
const { listNotifications, markNotificationsRead, dismissNotifications } = await import("./repository");
const { markNotificationsReadAction, dismissNotificationsAction } = await import("@/features/notifications/actions");
const bells = await import("@/lib/forms/hr-approval-bells");

const FORM = (n: number) => `11111111-2222-4333-8444-${String(n).padStart(12, "0")}`;
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const request = (n: number) => ({
  id: ID(n),
  recipient_email: BRIN,
  kind: bells.HR_REQUEST_KIND,
  title: "A form is waiting for your approval",
  body: "Resignation/Exit Form for Pell Hargrove, sent by Nell.",
  href: bells.formHref(FORM(n)),
  created_at: "2026-11-24T08:00:00Z",
  read_at: null,
});
const other = { ...request(999), id: ID(999), kind: "ai_training_submission", title: "Someone submitted their work", href: null };

let error: ReturnType<typeof vi.spyOn>;
let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  fault.formsDown = false;
  fault.inCalls = [];
  store.app_notifications.splice(0, store.app_notifications.length, request(1), other);
  store.form_instances.splice(0, store.form_instances.length, { id: FORM(1), status: "draft", hr_approval_state: "pending" });
  error = vi.spyOn(console, "error").mockImplementation(() => {});
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  error.mockRestore();
  warn.mockRestore();
});

describe("which forms still wait for HR cannot be read", () => {
  it("Mark all as read changes nothing and says it failed: HR's pending request stays unread", async () => {
    fault.formsDown = true;
    await expect(markNotificationsRead(BRIN, null)).rejects.toThrow(/nothing was changed/);
    expect(await markNotificationsReadAction(null)).toEqual({ ok: false });
    expect(store.app_notifications.every((row) => row.read_at === null)).toBe(true);
    expect(warn.mock.calls.some((call: unknown[]) => String(call[0]).includes('"event":"notifications.pinned_read_failed"'))).toBe(true);
  });

  it("Clear all removes nothing and says it failed", async () => {
    fault.formsDown = true;
    await expect(dismissNotifications(BRIN, null)).rejects.toThrow(/nothing was changed/);
    expect(await dismissNotificationsAction(null)).toEqual({ ok: false });
    expect(store.app_notifications.map((row) => row.id)).toEqual([ID(1), ID(999)]);
  });

  it("control: with the read working, Mark all as read and Clear all leave the waiting request and act on the rest, as before", async () => {
    expect(await markNotificationsReadAction(null)).toEqual({ ok: true });
    expect(store.app_notifications.find((row) => row.id === ID(1))?.read_at).toBeNull();
    expect(store.app_notifications.find((row) => row.id === ID(999))?.read_at).not.toBeNull();
    expect(await dismissNotificationsAction(null)).toEqual({ ok: true });
    expect(store.app_notifications.map((row) => row.id)).toEqual([ID(1)]);
  });
});

describe("many forms waiting for HR", () => {
  it("are read in pages of 100 ids, and every one stays pinned", async () => {
    store.app_notifications.splice(0, store.app_notifications.length, ...Array.from({ length: 150 }, (_, index) => request(index + 1)));
    store.form_instances.splice(0, store.form_instances.length, ...Array.from({ length: 150 }, (_, index) => ({ id: FORM(index + 1), status: "draft", hr_approval_state: "pending" })));
    const bell = await listNotifications(BRIN, 200);
    expect(bell.items.filter((item) => item.pinned)).toHaveLength(150);
    expect(fault.inCalls.length).toBeGreaterThan(1);
    expect(fault.inCalls.every((length) => length <= 100)).toBe(true);
    await markNotificationsRead(BRIN, null);
    expect(store.app_notifications.every((row) => row.read_at === null)).toBe(true);
  });
});
