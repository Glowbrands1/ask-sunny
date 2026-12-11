import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { HUB_BELL_HEADERS, HUB_BELL_SHARED_VECTOR, signHubBellRequest } from "@/lib/partner/hub-bell-signature";

/**
 * Pau, 11 Dec 2026: "check if sunny and bubble notif go to leadership hub as well especially for madeline especially AI
 * training approval etc and if someone submitted their work ai training", then "i just need it to sync to leadership
 * hub, the notification in sunny bubble and leadership hub so maddie dont have to keep switching apps", "just like how
 * its set up for coleen in approving forms", "she gets notified in 1 app and syncs".
 *
 * The Hub's server reads the signed-in person's bell here and marks items read here, through a signed route. The names
 * below are invented.
 */
const REVIEWER = "wren.halloway@example.com";
const db = vi.hoisted(() => ({
  active: new Set<string>(),
  read: [] as { email: string; ids: string[] | null }[],
  items: [] as { id: string; kind: string; title: string; body: string; href: string | null; createdAt: string; readAt: string | null; pinned?: boolean }[],
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseAdmin: () => ({}) }));
vi.mock("@/lib/notifications/repository", () => ({
  listNotifications: async (email: string) => ({
    items: db.items.filter(() => db.active.has(email)),
    unread: db.items.filter((n) => !n.readAt || n.pinned).length,
  }),
  markNotificationsRead: async (email: string, ids: string[] | null) => {
    db.read.push({ email, ids });
    const now = "2026-12-11T15:00:00.000Z";
    for (const n of db.items) if (!n.pinned && (ids === null || ids.includes(n.id))) n.readAt ??= now;
  },
}));

// The real answering code, with only the account lookup replaced (it reads the database).
vi.mock("@/lib/partner/hub-bell", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/partner/hub-bell")>();
  const repo = await import("@/lib/notifications/repository");
  return {
    ...real,
    hubBellForPartner: (request: Parameters<typeof real.hubBellForPartner>[0]) =>
      real.hubBellForPartner(request, { isActive: async (email) => db.active.has(email), list: repo.listNotifications, markRead: repo.markNotificationsRead }),
  };
});

import { POST } from "./route";

const SECRET = "hub-bell-secret-0123456789abcdef0123456789";
const SUBMITTED = "11111111-1111-4111-8111-111111111111";
const HR_WAITING = "22222222-2222-4222-8222-222222222222";

function request(payload: unknown, headers: Partial<Record<keyof typeof HUB_BELL_HEADERS, string>> = {}, at = Date.now()): Request {
  const body = typeof payload === "string" ? payload : JSON.stringify(payload);
  const timestamp = headers.timestamp ?? String(at);
  const caller = headers.caller ?? "leadership-hub";
  return new Request("https://ask-sunny.test/api/partner/hub-bell", {
    method: "POST",
    body,
    headers: {
      [HUB_BELL_HEADERS.caller]: caller,
      [HUB_BELL_HEADERS.timestamp]: timestamp,
      [HUB_BELL_HEADERS.signature]: headers.signature ?? signHubBellRequest(SECRET, caller, timestamp, body),
    },
  });
}

beforeEach(() => {
  process.env.HUB_BELL_SECRET = SECRET;
  db.active = new Set([REVIEWER]);
  db.read = [];
  db.items = [
    { id: SUBMITTED, kind: "ai_training_submission", title: "Rowan Fielding submitted their work", body: "Lesson 3: Prompting", href: "/ai-training/manage?tab=submissions", createdAt: "2026-12-11T14:00:00.000Z", readAt: null },
    { id: HR_WAITING, kind: "form_hr_request", title: "A form is waiting for your approval", body: "Corrective Action", href: "/forms/hr-approval/x", createdAt: "2026-12-11T13:00:00.000Z", readAt: null, pinned: true },
  ];
});
afterEach(() => {
  delete process.env.HUB_BELL_SECRET;
});

describe("the Leadership Hub's bell shows this app's notifications and syncs reading them", () => {
  it("signs the vector all three repositories check", () => {
    expect(signHubBellRequest(HUB_BELL_SHARED_VECTOR.secret, HUB_BELL_SHARED_VECTOR.caller, HUB_BELL_SHARED_VECTOR.timestamp, HUB_BELL_SHARED_VECTOR.body)).toBe(
      "b6304b7862fa4845e71bca4f847406754099d806a5d55b3335a63b66f5e3010f",
    );
  });

  it("lists the person's own notifications here: an AI Training submission reaches the Hub's bell", async () => {
    const res = await POST(request({ email: "Wren.Halloway@Example.com", action: "list", nonce: "a" }));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toMatchObject({ app: "Ask Sunny", account: true, unread: 2 });
    expect(json.items[0]).toEqual({
      id: SUBMITTED,
      kind: "ai_training_submission",
      title: "Rowan Fielding submitted their work",
      body: "Lesson 3: Prompting",
      path: "/ai-training/manage?tab=submissions",
      createdAt: "2026-12-11T14:00:00.000Z",
      readAt: null,
      pinned: false,
    });
  });

  it("opening it in the Hub marks it read here, and answers the bell as it now stands", async () => {
    const res = await POST(request({ email: REVIEWER, action: "read", ids: [SUBMITTED], nonce: "b" }));
    const json = await res.json();
    expect(db.read).toEqual([{ email: REVIEWER, ids: [SUBMITTED] }]);
    expect(json.items.find((n: { id: string }) => n.id === SUBMITTED).readAt).not.toBeNull();
    expect(json.unread).toBe(1);
  });

  it("Mark all read in the Hub marks all read here, but HR's pinned request stays until it is settled here", async () => {
    const json = await (await POST(request({ email: REVIEWER, action: "read_all", nonce: "c" }))).json();
    expect(db.read).toEqual([{ email: REVIEWER, ids: null }]);
    expect(json.items.find((n: { id: string }) => n.id === HR_WAITING)).toMatchObject({ readAt: null, pinned: true });
    expect(json.unread).toBe(1);
  });

  it("answers nothing for an email that is not an active account here, and changes nothing", async () => {
    const json = await (await POST(request({ email: "someone.else@example.com", action: "read_all", nonce: "d" }))).json();
    expect(json).toEqual({ app: "Ask Sunny", account: false, items: [], unread: 0 });
    expect(db.read).toEqual([]);
  });

  it("refuses a request that is unsigned, signed with another secret, from another caller, or stale", async () => {
    const payload = { email: REVIEWER, action: "list", nonce: "e" };
    expect((await POST(request(payload, { signature: "0".repeat(64) }))).status).toBe(401);
    const body = JSON.stringify(payload);
    const at = String(Date.now());
    expect((await POST(request(body, { timestamp: at, signature: signHubBellRequest("another-secret-0123456789abcdef0123456789", "leadership-hub", at, body) }))).status).toBe(401);
    expect((await POST(request(payload, { caller: "ask-bubbles" }))).status).toBe(401);
    expect((await POST(request(payload, {}, Date.now() - 10 * 60_000))).status).toBe(401);
    expect(db.read).toEqual([]);
  });

  it("does not exist without HUB_BELL_SECRET", async () => {
    delete process.env.HUB_BELL_SECRET;
    expect((await POST(request({ email: REVIEWER, action: "list", nonce: "f" }))).status).toBe(404);
  });

  it("refuses a body it cannot read: a bad action, or ids that are not notification ids", async () => {
    expect((await POST(request({ email: REVIEWER, action: "delete", nonce: "g" }))).status).toBe(400);
    expect((await POST(request({ email: REVIEWER, action: "read", ids: ["not-an-id"], nonce: "h" }))).status).toBe(400);
    expect((await POST(request({ email: "nobody", action: "list", nonce: "i" }))).status).toBe(400);
    expect((await POST(request("not json"))).status).toBe(400);
    expect(db.read).toEqual([]);
  });
});
