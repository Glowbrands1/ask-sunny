import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * PARALLEL_READS_ENABLED (the owner, 29 Nov 2026; the chat latency report: propose_form's reads one after another). A
 * card reads the forms on file up to three times (its prior actions, its forms with HR, its same-day forms), and each
 * read first read the caller as Form Monitoring reads under them (`chatFormsActor`: their visibility and HR-approver
 * status, three database round trips). With the flag on that caller is read once for the turn and shared; a failed read
 * is never kept, so the next reader reads again, as it would have. Off, each reader reads it itself.
 */

const reads = vi.hoisted(() => ({ count: 0, fail: false, incomplete: false }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/forms/chat-form-records", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/forms/chat-form-records")>()),
  chatFormsActor: async (actor: { subject: string }) => {
    reads.count += 1;
    await new Promise((resolve) => setTimeout(resolve, 5));
    if (reads.fail) throw new Error("visibility unavailable");
    return { id: actor.subject, role: "salon_director", verified: true, scope: null, visibility: { level: "salon", primaryAreaId: "loc-0309", alsoCoversAreaIds: [] }, ...(reads.incomplete ? { visibilityIncomplete: true } : {}), hrApprover: false };
  },
}));

const { turnFormsActor } = await import("./tools");

const FLAG = "PARALLEL_READS_ENABLED";
const saved = process.env[FLAG];
afterEach(() => {
  reads.count = 0;
  reads.fail = false;
  reads.incomplete = false;
  if (saved === undefined) delete process.env[FLAG];
  else process.env[FLAG] = saved;
});

const actor = { subject: "manager-1", role: "salon_director", verified: true, scope: { level: "salon", primaryAreaId: "loc-0309", alsoCoversAreaIds: [] } } as never;
const settle = (promise: Promise<unknown>) => promise.then((value) => ({ value }), (error: unknown) => ({ error: String(error) }));

describe("PARALLEL_READS: the forms-on-file caller, once per turn", () => {
  it("off: each reader reads the caller itself (three reads for three readers)", async () => {
    delete process.env[FLAG];
    const context = { actor, turn: {} };
    const results = await Promise.all([turnFormsActor(context), turnFormsActor(context), turnFormsActor(context)]);
    expect(reads.count).toBe(3);
    expect(new Set(results.map((result) => JSON.stringify(result))).size).toBe(1);
  });

  it("on: one read for the turn, the same caller for every reader, whether they ask together or one after another", async () => {
    const off = await turnFormsActor({ actor, turn: {} });
    reads.count = 0;
    process.env[FLAG] = "true";
    const context = { actor, turn: {} };
    const together = await Promise.all([turnFormsActor(context), turnFormsActor(context)]);
    const later = await turnFormsActor(context);
    expect(reads.count).toBe(1);
    for (const result of [...together, later]) expect(JSON.stringify(result)).toBe(JSON.stringify(off));
  });

  it("on: another turn reads again (never kept past the turn); outside a turn it reads each time, as before", async () => {
    process.env[FLAG] = "true";
    await turnFormsActor({ actor, turn: {} });
    await turnFormsActor({ actor, turn: {} });
    await turnFormsActor({ actor });
    await turnFormsActor({ actor });
    expect(reads.count).toBe(4);
  });

  it("on: a failed read fails each reader waiting on it the same way as off, and is not kept: the next reader reads again", async () => {
    reads.fail = true;
    const offFailure = await settle(turnFormsActor({ actor, turn: {} }));
    process.env[FLAG] = "true";
    const context = { actor, turn: {} };
    const failed = await settle(turnFormsActor(context));
    expect(failed).toEqual(offFailure);
    expect(failed).toEqual({ error: "Error: visibility unavailable" });
    reads.fail = false;
    reads.count = 0;
    const next = await settle(turnFormsActor(context));
    expect(reads.count).toBe(1);
    expect(next).toHaveProperty("value.id", "manager-1");
  });

  it("on: a read whose visibility came back incomplete (a lookup behind it failed) is not kept either: the next reader reads again", async () => {
    process.env[FLAG] = "true";
    reads.incomplete = true;
    const context = { actor, turn: {} };
    const first = await turnFormsActor(context);
    expect(first).toHaveProperty("visibilityIncomplete", true);
    reads.incomplete = false;
    reads.count = 0;
    const next = await turnFormsActor(context);
    expect(reads.count).toBe(1);
    expect(next).not.toHaveProperty("visibilityIncomplete");
  });
});
