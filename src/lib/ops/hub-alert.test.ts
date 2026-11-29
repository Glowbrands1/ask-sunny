import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PARTNER_HEADERS, signPartnerRequest } from "@/features/l10/partner/signature";

import type { FakeOpsState } from "./test-support";

/**
 * Owner, 29 Nov 2026: Hub alerts "will only alert developer … send to sunny alerts". A signed Hub alert rings the
 * OPS_ALERT_EMAILS bell through the real notifyOps, and nobody else's; anything unsigned, replayed or not a hub_ kind
 * rings nothing. Invented addresses only.
 */
const ops = vi.hoisted(() => ({ accounts: [], bells: [], clock: null, failInsert: false }) as FakeOpsState);
vi.mock("./alerts-store", async (original) => ({
  ...(await original<typeof import("./alerts-store")>()),
  opsAlertStore: (await import("./test-support")).fakeOpsStore(ops),
}));

const { notifyOps, OPS_ALERT_EMAILS_ENV } = await import("./alerts");
const { freshOpsState } = await import("./test-support");
const { handleHubOpsAlert } = await import("./hub-alert");

const SECRET = "hub-partner-secret-for-tests-0123456789";
const NOW = Date.parse("2026-11-29T20:00:00Z");
const ALERT = { nonce: "nonce-0123456789abcdef", kind: "hub_reporting_file_refused", title: "a report email was refused", detail: "A sales_totals report email was refused at parse (template_drift)." };

function signed(body: object, opts: { secret?: string; partner?: string; at?: number } = {}) {
  const text = JSON.stringify(body);
  const timestamp = String(opts.at ?? NOW);
  const partner = opts.partner ?? "leadership-hub";
  const headers = new Headers({
    [PARTNER_HEADERS.partner]: partner,
    [PARTNER_HEADERS.timestamp]: timestamp,
    [PARTNER_HEADERS.signature]: signPartnerRequest(opts.secret ?? SECRET, partner, timestamp, text),
  });
  return { headers, text };
}

const seen = new Set<string>();
const deps = () => ({
  secret: SECRET,
  now: NOW,
  claimNonce: async (nonce: string) => (seen.has(nonce) ? false : (seen.add(nonce), true)),
  notify: (event: Parameters<typeof notifyOps>[0]) => notifyOps(event),
});

beforeEach(() => {
  Object.assign(ops, freshOpsState());
  seen.clear();
  process.env[OPS_ALERT_EMAILS_ENV] = "ops.owner@example.test";
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  delete process.env[OPS_ALERT_EMAILS_ENV];
});

describe("a Leadership Hub alert rings only the developer's bell", () => {
  it("a signed hub_ alert rings OPS_ALERT_EMAILS, titled as the Hub's, and no administrator", async () => {
    const { headers, text } = signed(ALERT);
    const answer = await handleHubOpsAlert(headers, text, deps());
    expect(answer).toEqual({ status: 200, body: { ok: true, bells: 1 } });
    expect(ops.bells.map((bell) => bell.recipientEmail)).toEqual(["ops.owner@example.test"]);
    expect(ops.bells[0].title).toBe("Leadership Hub: a report email was refused");
    expect(ops.bells[0].body).toContain("(hub_reporting_file_refused)");
  });

  it("the same alert again the same day rings once", async () => {
    await handleHubOpsAlert(signed(ALERT).headers, signed(ALERT).text, deps());
    const again = { ...ALERT, nonce: "nonce-fedcba9876543210" };
    const answer = await handleHubOpsAlert(signed(again).headers, signed(again).text, deps());
    expect(answer.body).toMatchObject({ bells: 0, skipped: "already_sent" });
    expect(ops.bells).toHaveLength(1);
  });

  it("a wrong secret, another partner id, a stale clock or a replay rings nothing", async () => {
    for (const request of [signed(ALERT, { secret: "another-secret-entirely-0123456789abcd" }), signed(ALERT, { partner: "ask-bubbles" }), signed(ALERT, { at: NOW - 60 * 60_000 })]) {
      expect((await handleHubOpsAlert(request.headers, request.text, deps())).status).toBe(404);
    }
    const first = signed(ALERT);
    await handleHubOpsAlert(first.headers, first.text, deps());
    expect((await handleHubOpsAlert(first.headers, first.text, deps())).status).toBe(404);
    expect(ops.bells).toHaveLength(1);
  });

  it("without HUB_PARTNER_SECRET it is closed", async () => {
    const { headers, text } = signed(ALERT);
    expect((await handleHubOpsAlert(headers, text, { ...deps(), secret: undefined })).status).toBe(404);
    expect(ops.bells).toEqual([]);
  });

  it("a kind that is not hub_ can never pass as one of this app's own alerts", async () => {
    const { headers, text } = signed({ ...ALERT, kind: "woven_directory_sync_failed" });
    expect((await handleHubOpsAlert(headers, text, deps())).status).toBe(400);
    expect(ops.bells).toEqual([]);
  });
});
