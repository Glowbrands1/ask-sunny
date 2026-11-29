import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * PARALLEL_READS_ENABLED (the owner, 29 Nov 2026; the chat latency report: the card's reads one after another). The
 * forms-on-file reader's caller (`chatFormsActor`) reads two things that need only the caller's id: their forms
 * visibility and whether they approve forms as HR. With the flag on the approver read starts before the visibility read
 * has resolved; the result is the same as with the flag off, and a failed read fails the same way.
 */

const reads = vi.hoisted(() => ({
  events: [] as string[],
  visibility: null as null | { resolve: (value: unknown) => void; reject: (error: unknown) => void },
  approver: null as null | { resolve: (value: boolean) => void; reject: (error: unknown) => void },
}));

vi.mock("server-only", () => ({}));
vi.mock("./forms-visibility", () => ({
  resolveFormsVisibility: () =>
    new Promise((resolve, reject) => {
      reads.events.push("start visibility");
      reads.visibility = { resolve, reject };
    }),
}));
vi.mock("./hr-approval-approvers", () => ({
  resolveHrApprover: () =>
    new Promise<boolean>((resolve, reject) => {
      reads.events.push("start approver");
      reads.approver = { resolve, reject };
    }),
}));

const { chatFormsActor } = await import("./chat-form-records");

const FLAG = "PARALLEL_READS_ENABLED";
const saved = process.env[FLAG];
afterEach(() => {
  if (saved === undefined) delete process.env[FLAG];
  else process.env[FLAG] = saved;
});

const CALLER = { subject: "manager-1", verified: true, role: "salon_director" as const, scope: { level: "salon" as const, primaryAreaId: "loc-0309", alsoCoversAreaIds: [] } };
const VISIBLE = { level: "salon", primaryAreaId: "loc-0309", alsoCoversAreaIds: ["loc-0310"] };
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

/** One chatFormsActor call, its two reads settled by `settle` once both may have started; the events and the outcome. */
async function actorRead(on: boolean, settle: () => void) {
  if (on) process.env[FLAG] = "true";
  else delete process.env[FLAG];
  reads.events = [];
  reads.visibility = null;
  reads.approver = null;
  const call = chatFormsActor(CALLER).then(
    (value) => ({ value }),
    (error: unknown) => ({ error: String(error) }),
  );
  await tick();
  const startedBeforeVisibility = [...reads.events];
  settle();
  // Off, the approver starts only once the visibility has resolved: settle it then too.
  for (let wait = 0; wait < 5 && !reads.approver; wait += 1) await tick();
  return { startedBeforeVisibility, call };
}

describe("PARALLEL_READS: chatFormsActor's two reads", () => {
  it("off: the approver is read after the visibility resolves; on: both start together; the same caller either way", async () => {
    const off = await actorRead(false, () => reads.visibility!.resolve(VISIBLE));
    reads.approver!.resolve(true);
    const offResult = await off.call;
    const on = await actorRead(true, () => reads.visibility!.resolve(VISIBLE));
    reads.approver!.resolve(true);
    const onResult = await on.call;
    expect(off.startedBeforeVisibility).toEqual(["start visibility"]);
    expect(on.startedBeforeVisibility.sort()).toEqual(["start approver", "start visibility"]);
    expect(JSON.stringify(onResult)).toBe(JSON.stringify(offResult));
    expect(onResult).toEqual({ value: { id: "manager-1", role: "salon_director", verified: true, scope: CALLER.scope, visibility: VISIBLE, hrApprover: true } });
  });

  it("a visibility that cannot be resolved fails the read the same way off and on (the approver's answer never hides it)", async () => {
    const off = await actorRead(false, () => reads.visibility!.reject(new Error("visibility unavailable")));
    const offResult = await off.call;
    const on = await actorRead(true, () => reads.visibility!.reject(new Error("visibility unavailable")));
    reads.approver!.resolve(true);
    const onResult = await on.call;
    expect(offResult).toEqual({ error: "Error: visibility unavailable" });
    expect(onResult).toEqual(offResult);
  });

  it("an approver read that fails fails the read the same way off and on, even when it fails first", async () => {
    const off = await actorRead(false, () => reads.visibility!.resolve(VISIBLE));
    reads.approver!.reject(new Error("approvers unavailable"));
    const offResult = await off.call;
    const on = await actorRead(true, () => {
      // On, the approver read fails before the visibility has resolved: held until its own await, never unhandled.
      reads.approver!.reject(new Error("approvers unavailable"));
      reads.visibility!.resolve(VISIBLE);
    });
    const onResult = await on.call;
    expect(offResult).toEqual({ error: "Error: approvers unavailable" });
    expect(onResult).toEqual(offResult);
  });
});
