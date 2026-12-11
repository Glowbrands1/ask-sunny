import { describe, expect, it, vi } from "vitest";

/** The Hub's bell is answered only for an active account with exactly that email (invented addresses). */
const calls = vi.hoisted(() => ({ patterns: [] as string[], rows: [] as { email: string; status: string }[] }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/notifications/repository", () => ({ listNotifications: vi.fn(), markNotificationsRead: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  getSupabaseAdmin: () => ({
    from: () => ({
      select: () => ({
        ilike: (_column: string, pattern: string) => {
          calls.patterns.push(pattern);
          return { limit: async () => ({ data: calls.rows, error: null }) };
        },
      }),
    }),
  }),
}));

import { isActiveAccountEmail, parseHubBellRequest } from "./hub-bell";

describe("who the Hub's bell is answered for", () => {
  it("an active account with that email, whatever its case", async () => {
    calls.rows = [{ email: "Wren.Halloway@Example.com", status: "active" }];
    expect(await isActiveAccountEmail("wren.halloway@example.com")).toBe(true);
  });

  it("not a disabled account", async () => {
    calls.rows = [{ email: "wren.halloway@example.com", status: "disabled" }];
    expect(await isActiveAccountEmail("wren.halloway@example.com")).toBe(false);
  });

  it("never a pattern: `_` and `%` in the address are matched literally", async () => {
    calls.rows = [{ email: "wrenXhalloway@example.com", status: "active" }];
    calls.patterns = [];
    expect(await isActiveAccountEmail("wren_halloway@example.com")).toBe(false);
    expect(calls.patterns).toEqual(["wren\\_halloway@example.com"]);
  });

  it("reads only list, read (notification ids) and read_all", () => {
    expect(parseHubBellRequest({ email: " A@B.co ", action: "list" })).toEqual({ email: "a@b.co", action: "list" });
    expect(parseHubBellRequest({ email: "a@b.co", action: "unread", ids: [] })).toBeNull();
    expect(parseHubBellRequest({ email: "a@b.co", action: "read", ids: [] })).toBeNull();
    expect(parseHubBellRequest({ email: "a@b.co", action: "read", ids: Array(201).fill("11111111-1111-4111-8111-111111111111") })).toBeNull();
  });
});
