import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fakeSupabase, modelExactIlike, type FakeStore } from "@/test/fake-supabase";

import { CLASS_INBOX_SECRET_HEADER, CLASS_INBOX_WEBHOOK_SECRET_ENV, CLASS_INBOX_WEBHOOKS_ENABLED_ENV, CLASS_INBOX_WEBHOOKS_ENV } from "./class-inbox";

/**
 * A saved bell is POSTed only to that recipient's own class webhook, and only
 * the four fields the handout names. A failed post never fails the save.
 * Invented addresses and URLs only.
 */

const store = {
  app_notifications: [] as Record<string, unknown>[],
  app_users: [] as Record<string, unknown>[],
} as unknown as FakeStore & Record<string, Record<string, unknown>[]>;

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseAdmin: () => fakeSupabase(store) }));

const { createNotifications } = await import("./repository");
const { flushClassInboxDeliveries, postClassInbox } = await import("./class-inbox.server");

const ROWAN = "rowan.hale@example.test";
const SAGE = "sage.brook@example.test";
const OUTSIDER = "quinn.meadow@example.test";
const ROWAN_URL = "https://hooks.example.test/class/rowan-path";
const SAGE_URL = "https://hooks.example.test/class/sage-path";
const SECRET = "test-class-secret";
const BODY_NOTE = "Quinn Meadow left the till short on Tuesday.";

const calls: { url: string; init: RequestInit }[] = [];
let fetchImpl: (url: string, init: RequestInit) => Promise<Response> = async (url, init) => {
  calls.push({ url, init });
  return new Response(null, { status: 200 });
};

function user(email: string, status: string) {
  store.app_users.push({ id: `user-${store.app_users.length + 1}`, email, status });
}

function bell(email: string, href: string | null = "/notifications") {
  return {
    recipientEmail: email,
    kind: "form_hr_approval_request",
    title: "Approval needed",
    body: BODY_NOTE,
    href,
  };
}

function posted() {
  return calls.map((call) => ({
    url: call.url,
    headers: call.init.headers as Record<string, string>,
    body: JSON.parse(String(call.init.body)) as Record<string, unknown>,
    raw: String(call.init.body),
  }));
}

async function ring(rows: ReturnType<typeof bell>[]) {
  await modelExactIlike(async () => {
    await createNotifications(rows);
    await flushClassInboxDeliveries();
  });
}

let errors: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  store.app_notifications.splice(0, store.app_notifications.length);
  store.app_users.splice(0, store.app_users.length);
  calls.splice(0, calls.length);
  fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return new Response(null, { status: 200 });
  };
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => fetchImpl(url, init));
  errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
  process.env[CLASS_INBOX_WEBHOOKS_ENABLED_ENV] = "on";
  process.env[CLASS_INBOX_WEBHOOK_SECRET_ENV] = SECRET;
  process.env[CLASS_INBOX_WEBHOOKS_ENV] = `${ROWAN.toUpperCase()}=${ROWAN_URL}, ${SAGE}=${SAGE_URL}`;
  user("Rowan.Hale@example.test", "active");
  user(SAGE, "active");
});

afterEach(() => {
  errors.mockRestore();
  vi.unstubAllGlobals();
  delete process.env[CLASS_INBOX_WEBHOOKS_ENABLED_ENV];
  delete process.env[CLASS_INBOX_WEBHOOK_SECRET_ENV];
  delete process.env[CLASS_INBOX_WEBHOOKS_ENV];
});

function logText(): string {
  return errors.mock.calls.map((args: unknown[]) => args.map(String).join(" ")).join("\n");
}

describe("posting a new bell to the student's own webhook", () => {
  it("sends the handout's four fields to that student only, with the class secret, and keeps the note off the wire", async () => {
    await ring([bell(`  ${ROWAN.toUpperCase()}  `), bell(OUTSIDER, "/forms/monitoring?view=hr")]);

    expect(posted()).toHaveLength(1);
    const post = posted()[0]!;
    expect(post.url).toBe(ROWAN_URL);
    expect(post.headers).toEqual({ "content-type": "application/json", [CLASS_INBOX_SECRET_HEADER]: SECRET });
    expect(Object.keys(post.body)).toEqual(["title", "link", "kind", "created_at"]);
    const saved = store.app_notifications.find((row) => row.recipient_email === ROWAN);
    expect(post.body).toEqual({
      title: "Approval needed",
      link: "https://ask-sunny.vercel.app/notifications",
      kind: "form_hr_approval_request",
      created_at: saved?.created_at,
    });
    expect(post.raw).not.toContain(BODY_NOTE);
    expect(post.raw).not.toContain("Quinn Meadow");
    expect(post.raw).not.toContain(ROWAN);
    expect(post.raw).not.toContain(SECRET);
    expect(logText()).toBe("");
    expect(store.app_notifications).toHaveLength(2);
  });

  it("uses the bell's path, and an outside link becomes /notifications on this app", async () => {
    await ring([bell(ROWAN, "/forms/monitoring?view=hr"), bell(SAGE, "https://evil.example/steal")]);
    const links = new Map(posted().map((post) => [post.url, post.body.link]));
    expect(links.get(ROWAN_URL)).toBe("https://ask-sunny.vercel.app/forms/monitoring?view=hr");
    expect(links.get(SAGE_URL)).toBe("https://ask-sunny.vercel.app/notifications");
    expect(posted().every((post) => !post.raw.includes("evil.example"))).toBe(true);
  });

  it("skips a disabled account and an address with no account, and still saves their bells", async () => {
    store.app_users.splice(0, store.app_users.length, { id: "user-1", email: "Rowan.Hale@example.test", status: "disabled" });
    await ring([bell(ROWAN), bell(OUTSIDER)]);
    expect(calls).toEqual([]);
    expect(store.app_notifications.map((row) => row.recipient_email).sort()).toEqual([OUTSIDER, ROWAN].sort());
    expect(logText()).toBe("");
  });

  it("an invited account still receives the post", async () => {
    store.app_users.splice(0, store.app_users.length, { id: "user-1", email: ROWAN, status: "invited" });
    await ring([bell(ROWAN)]);
    expect(posted().map((post) => post.url)).toEqual([ROWAN_URL]);
  });

  it("is off unless the switch is on, even when the secret and the map are set", async () => {
    delete process.env[CLASS_INBOX_WEBHOOKS_ENABLED_ENV];
    await ring([bell(ROWAN)]);
    process.env[CLASS_INBOX_WEBHOOKS_ENABLED_ENV] = "false";
    await ring([bell(SAGE)]);
    expect(calls).toEqual([]);
    expect(store.app_notifications).toHaveLength(2);
  });

  it("a dead webhook is logged without the secret, the url, or the email, and the bell stays saved", async () => {
    fetchImpl = async () => {
      throw new Error(`connect failed ${ROWAN_URL} secret ${SECRET}`);
    };
    await expect(ring([bell(ROWAN)])).resolves.toBeUndefined();
    expect(store.app_notifications).toHaveLength(1);
    expect(store.app_notifications[0]?.body).toBe(BODY_NOTE);
    const line = logText();
    expect(line).toContain('"event":"class_inbox.delivery_failed"');
    expect(line).toContain('"reason":"request_failed"');
    expect(line).toContain('"kind":"form_hr_approval_request"');
    expect(line).not.toContain(SECRET);
    expect(line).not.toContain(ROWAN_URL);
    expect(line).not.toContain("hooks.example.test");
    expect(line).not.toContain(ROWAN);
    expect(line).not.toContain("Approval needed");
    expect(line).not.toContain("Quinn");
  });

  it("a non-2xx answer, including a redirect, is a failure and is not followed", async () => {
    fetchImpl = async (url, init) => {
      calls.push({ url, init });
      return new Response("no", { status: 302, headers: { location: "https://elsewhere.example/collect" } });
    };
    await ring([bell(ROWAN)]);
    expect(calls).toHaveLength(1);
    expect(logText()).toContain('"reason":"http"');
    expect(logText()).toContain('"status":302');
    expect(logText()).not.toContain("elsewhere.example");
    expect(logText()).not.toContain(SECRET);
  });

  it("missing secret or an unreadable map posts nothing and does not fail the save", async () => {
    delete process.env[CLASS_INBOX_WEBHOOK_SECRET_ENV];
    await ring([bell(ROWAN)]);
    expect(calls).toEqual([]);
    expect(logText()).toContain('"reason":"missing_secret"');
    expect(logText()).not.toContain(ROWAN);

    errors.mockClear();
    process.env[CLASS_INBOX_WEBHOOK_SECRET_ENV] = SECRET;
    process.env[CLASS_INBOX_WEBHOOKS_ENV] = "{not json";
    await ring([bell(SAGE)]);
    expect(calls).toEqual([]);
    expect(logText()).toContain('"reason":"bad_mapping"');
    expect(logText()).not.toContain("not json");
    expect(store.app_notifications).toHaveLength(2);
  });

  it("a failed account read posts nothing, logs no address, and still saves the bell", async () => {
    delete (store as { app_users?: unknown }).app_users;
    await ring([bell(ROWAN)]);
    expect(calls).toEqual([]);
    expect(logText()).toBe('{"event":"class_inbox.delivery_failed","reason":"lookup_failed","count":1}');
    expect(store.app_notifications).toHaveLength(1);
    store.app_users = [];
  });

  it("a bell that cannot be saved is not posted", async () => {
    delete (store as { app_notifications?: unknown }).app_notifications;
    await expect(ring([bell(ROWAN)])).rejects.toThrow(/app_notifications/);
    expect(calls).toEqual([]);
    store.app_notifications = [];
  });
});

describe("the post gives up quickly", () => {
  it("a webhook that never answers is a timeout, and the error text is not logged from here", async () => {
    vi.stubGlobal("fetch", (_url: string, init: RequestInit) => {
      return new Promise((_resolve, reject) => {
        const abort = () => reject(Object.assign(new Error("The user aborted a request."), { name: "AbortError" }));
        if (init.signal?.aborted) abort();
        init.signal?.addEventListener("abort", abort);
      });
    });
    const result = await postClassInbox(ROWAN_URL, SECRET, {
      title: "Approval needed",
      link: "https://ask-sunny.vercel.app/notifications",
      kind: "form_hr_approval_request",
      created_at: "2026-11-28T04:10:00.000Z",
    }, 20);
    expect(result).toEqual({ ok: false, reason: "timeout" });
  });
});
