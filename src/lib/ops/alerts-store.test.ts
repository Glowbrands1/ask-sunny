import { beforeEach, describe, expect, it, vi } from "vitest";

/** The real store's queries, against a recording fake of Supabase. Invented addresses only. */
const state = vi.hoisted(() => ({
  users: [] as { email: string; status: string }[],
  calls: [] as string[],
  inserted: [] as Record<string, unknown>[],
}));

vi.mock("@/lib/supabase/server", () => ({
  getSupabaseAdmin: () => ({
    from: (table: string) => {
      const filters: string[] = [];
      const chain = {
        select: () => chain,
        ilike: (column: string, pattern: string) => {
          filters.push(`ilike:${column}:${pattern}`);
          state.calls.push(`${table}:ilike:${column}:${pattern}`);
          return chain;
        },
        eq: (column: string, value: string) => {
          state.calls.push(`${table}:eq:${column}:${value}`);
          return chain;
        },
        gte: (column: string, value: string) => {
          state.calls.push(`${table}:gte:${column}:${value}`);
          return chain;
        },
        in: async (column: string, values: string[]) => {
          state.calls.push(`${table}:in:${column}:${values.join(",")}`);
          return { data: [{ recipient_email: values[0] }], error: null };
        },
        limit: async () => {
          const pattern = filters[0]?.split(":").slice(2).join(":") ?? "";
          // ILIKE with "\" as the escape: a literal match ignoring case, as Postgres reads it.
          const literal = pattern.replace(/\\(.)/g, "$1").toLowerCase();
          return { data: state.users.filter((u) => u.email.toLowerCase() === literal), error: null };
        },
      };
      return chain;
    },
  }),
}));
vi.mock("@/lib/notifications/repository", () => ({
  createNotifications: async (rows: Record<string, unknown>[]) => {
    state.inserted.push(...rows);
  },
}));

const { opsAlertStore } = await import("./alerts-store");

beforeEach(() => {
  state.users = [];
  state.calls = [];
  state.inserted = [];
});

describe("the ops alert store", () => {
  it("matches each named address to an account ignoring case, and leaves out a disabled account", async () => {
    state.users = [
      { email: "Ops_Owner@Example.test", status: "active" },
      { email: "former@example.test", status: "disabled" },
    ];
    expect(await opsAlertStore.accountEmails(["ops_owner@example.test", "former@example.test"])).toEqual(["ops_owner@example.test"]);
    // "_" and "%" are LIKE wildcards: escaped, so "ops_owner" can never match "opsXowner".
    expect(state.calls).toContain("app_users:ilike:email:ops\\_owner@example.test");
  });

  it("reads earlier alerts by kind, body, recipient and the 24-hour window", async () => {
    const sent = await opsAlertStore.alreadySent(["ops@example.test"], "body (k)", "2026-11-28T11:17:00.000Z");
    expect([...sent]).toEqual(["ops@example.test"]);
    expect(state.calls).toEqual([
      "app_notifications:eq:kind:ops_alert",
      "app_notifications:eq:body:body (k)",
      "app_notifications:gte:created_at:2026-11-28T11:17:00.000Z",
      "app_notifications:in:recipient_email:ops@example.test",
    ]);
  });
});
