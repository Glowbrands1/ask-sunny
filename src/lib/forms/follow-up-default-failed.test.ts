import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { FakeOpsState } from "@/lib/ops/test-support";

/**
 * Owner, 29 Nov 2026: "make sure we see problem first before manager see it". A Corrective Action the AI creates that
 * should get a follow-up date but whose save failed used to be `.catch(() => null)`: no date, no reminder, nobody told.
 * Now the owner's bell rings (OPS_ALERT_EMAILS only), with the step and the error's class name only. Invented addresses.
 */
const ops = vi.hoisted(() => ({ accounts: [], bells: [], clock: null, failInsert: false }) as FakeOpsState);
vi.mock("@/lib/ops/alerts-store", async (original) => ({
  ...(await original<typeof import("@/lib/ops/alerts-store")>()),
  opsAlertStore: (await import("@/lib/ops/test-support")).fakeOpsStore(ops),
}));

const { freshOpsState } = await import("@/lib/ops/test-support");
const { followUpDefaultFailed } = await import("./follow-up-default-write");
let errors: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  Object.assign(ops, freshOpsState());
  process.env.OPS_ALERT_EMAILS = "ops.owner@example.test";
  errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  errors.mockRestore();
  delete process.env.OPS_ALERT_EMAILS;
});

describe("a follow-up date that could not be saved is told, never swallowed", () => {
  it("the create still answers (null), the owner's bell rings, and only the class name is said", async () => {
    expect(await followUpDefaultFailed("create", new TypeError("row for Rowan Testcase"))).toBeNull();
    expect(ops.bells.map((bell) => bell.recipientEmail)).toEqual(["ops.owner@example.test"]);
    expect(ops.bells[0].body).toContain("(create) should have had a follow-up date, but saving it failed (TypeError)");
    expect(ops.bells[0].body).not.toContain("Rowan");
    const logged = (errors.mock.calls as unknown[][]).map((args) => String(args[0]));
    expect(logged.some((line: string) => line.includes('"event":"forms.follow_up_default_failed"'))).toBe(true);
  });
});
