import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { FakeOpsState } from "./test-support";

/**
 * Owner, 29 Nov 2026: background jobs that fail must stop failing silently, and "failure notices go ONLY to the owner,
 * never to everyone's bell". Invented addresses only (example.test).
 */
const ops = vi.hoisted(() => ({ accounts: [], bells: [], clock: null, failInsert: false }) as FakeOpsState);
vi.mock("./alerts-store", async (original) => ({
  ...(await original<typeof import("./alerts-store")>()),
  opsAlertStore: (await import("./test-support")).fakeOpsStore(ops),
}));

const { notifyOps, opsAlertEmails, opsAlertBody, OPS_ALERT_KIND, OPS_ALERT_EMAILS_ENV } = await import("./alerts");
const { OPS_ALERT_DISCORD_ENV, discordWebhookUrl } = await import("./discord");
const { freshOpsState, opsAlertLines } = await import("./test-support");

const EVENT = { kind: "woven_access_apply_aborted", title: "Woven access: the apply run was stopped", detail: "Guard terminations_exceed_threshold.", href: "/admin/employees/woven" };
const T0 = new Date("2026-11-29T11:17:00Z");
let errors: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  Object.assign(ops, freshOpsState());
  errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
  delete process.env[OPS_ALERT_EMAILS_ENV];
  delete process.env[OPS_ALERT_DISCORD_ENV];
});
afterEach(() => {
  errors.mockRestore();
  delete process.env[OPS_ALERT_EMAILS_ENV];
  delete process.env[OPS_ALERT_DISCORD_ENV];
});

describe("notifyOps", () => {
  it("always writes one structured log line", async () => {
    await notifyOps(EVENT, T0);
    expect(opsAlertLines(errors.mock.calls)).toEqual([{ event: "ops.alert", kind: EVENT.kind, detail: EVENT.detail }]);
  });

  it("with OPS_ALERT_EMAILS unset there is no bell, and it never falls back to the administrators", async () => {
    expect(await notifyOps(EVENT, T0)).toEqual({ bells: 0, skipped: "not_configured" });
    process.env[OPS_ALERT_EMAILS_ENV] = "  ,  ";
    expect(await notifyOps(EVENT, T0)).toEqual({ bells: 0, skipped: "not_configured" });
    expect(ops.bells).toEqual([]);
  });

  it("with OPS_ALERT_EMAILS set, exactly one bell goes to that account (matched ignoring case), none to other admins", async () => {
    process.env[OPS_ALERT_EMAILS_ENV] = "OPS.owner@example.TEST";
    expect(await notifyOps(EVENT, T0)).toEqual({ bells: 1 });
    expect(ops.bells).toHaveLength(1);
    expect(ops.bells[0]).toMatchObject({
      recipientEmail: "ops.owner@example.test",
      kind: OPS_ALERT_KIND,
      title: EVENT.title,
      body: `${EVENT.detail} (${EVENT.kind})`,
      href: EVENT.href,
    });
    expect(ops.bells.map((b) => b.recipientEmail)).not.toContain("admin.one@example.test");
  });

  it("an address that matches no account, or only a disabled one, rings nobody", async () => {
    process.env[OPS_ALERT_EMAILS_ENV] = "nobody@example.test, gone@example.test";
    expect(await notifyOps(EVENT, T0)).toEqual({ bells: 0, skipped: "no_account" });
    expect(ops.bells).toEqual([]);
  });

  it("the same kind and detail ring an account at most once in 24 hours; a different detail rings again", async () => {
    process.env[OPS_ALERT_EMAILS_ENV] = "ops.owner@example.test";
    ops.clock = T0.toISOString();
    await notifyOps(EVENT, T0);
    const twelveHoursLater = new Date(T0.getTime() + 12 * 3600_000);
    expect(await notifyOps(EVENT, twelveHoursLater)).toEqual({ bells: 0, skipped: "already_sent" });
    expect(ops.bells).toHaveLength(1);

    expect(await notifyOps({ ...EVENT, detail: "Guard disables_exceed_threshold." }, twelveHoursLater)).toEqual({ bells: 1 });
    expect(ops.bells).toHaveLength(2);

    ops.clock = new Date(T0.getTime() + 25 * 3600_000).toISOString();
    expect(await notifyOps(EVENT, new Date(T0.getTime() + 25 * 3600_000))).toEqual({ bells: 1 });
    expect(ops.bells).toHaveLength(3);
    // Every call was still logged, the de-duplicated one too.
    expect(opsAlertLines(errors.mock.calls)).toHaveLength(4);
  });

  it("a bell that cannot be saved is logged and never thrown", async () => {
    process.env[OPS_ALERT_EMAILS_ENV] = "ops.owner@example.test";
    ops.failInsert = true;
    await expect(notifyOps(EVENT, T0)).resolves.toEqual({ bells: 0, skipped: "store_failed" });
    expect(errors.mock.calls.some(([line]: unknown[]) => typeof line === "string" && line.includes('"event":"ops.alert_not_saved"'))).toBe(true);
  });

  it("reads the env var as comma-separated addresses, lower-cased, and ignores anything that is not an address", () => {
    expect(opsAlertEmails({ [OPS_ALERT_EMAILS_ENV]: " A@Example.test ,b@example.test,,not-an-email, a@example.test" })).toEqual([
      "a@example.test",
      "b@example.test",
    ]);
    expect(opsAlertBody({ kind: "k", detail: " x " })).toBe("x (k)");
  });
});

/** Pau, 22 Dec 2026: "why isnt this in discord alert", "can we add a discord alert to that". */
describe("notifyOps in Discord", () => {
  const HOOK = "https://discord.com/api/webhooks/123/not-a-real-token";
  const post = vi.fn<(url: string, init: { body: string }) => Promise<Response>>(async () => new Response(null, { status: 204 }));
  beforeEach(() => {
    post.mockClear();
    vi.stubGlobal("fetch", post);
    process.env[OPS_ALERT_DISCORD_ENV] = HOOK;
  });
  afterEach(() => vi.unstubAllGlobals());

  it("posts the alert even when no account is named for the bell, and pings nobody", async () => {
    expect(await notifyOps(EVENT, T0)).toEqual({ bells: 0, skipped: "not_configured", discord: "sent" });
    expect(post.mock.calls[0]![0]).toBe(HOOK);
    const sent = JSON.parse(post.mock.calls[0]![1].body);
    expect(sent.embeds[0]).toMatchObject({ title: expect.stringContaining(EVENT.title), description: EVENT.detail });
    expect(sent.allowed_mentions).toEqual({ parse: [] });
  });

  it("the same failure posts once in 24 hours", async () => {
    ops.clock = T0.toISOString();
    await notifyOps(EVENT, T0);
    expect((await notifyOps(EVENT, new Date(T0.getTime() + 3600_000))).discord).toBe("already_sent");
    expect((await notifyOps(EVENT, new Date(T0.getTime() + 25 * 3600_000))).discord).toBe("sent");
    expect(post).toHaveBeenCalledTimes(2);
  });

  it("still posts when the database cannot be written, and still rings the bell when Discord is down", async () => {
    ops.failInsert = true;
    expect((await notifyOps(EVENT, T0)).discord).toBe("sent");
    ops.failInsert = false;
    process.env[OPS_ALERT_EMAILS_ENV] = "ops.owner@example.test";
    post.mockRejectedValueOnce(new Error(`could not reach ${HOOK}`));
    expect(await notifyOps(EVENT, T0)).toEqual({ bells: 1, discord: "failed" });
    // The address is a secret: it is never logged.
    expect(JSON.stringify(errors.mock.calls)).not.toContain("not-a-real-token");
  });

  it("posts only to a Discord webhook address", async () => {
    for (const value of ["", "https://example.test/api/webhooks/1/x", "http://discord.com/api/webhooks/1/x", "https://discord.com.example.test/api/webhooks/1/x", "nonsense"]) {
      expect(discordWebhookUrl({ [OPS_ALERT_DISCORD_ENV]: value }), value).toBeNull();
    }
    process.env[OPS_ALERT_DISCORD_ENV] = "https://example.test/hook";
    expect(await notifyOps(EVENT, T0)).toEqual({ bells: 0, skipped: "not_configured" });
    expect(post).not.toHaveBeenCalled();
  });
});
