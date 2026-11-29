import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { FakeOpsState } from "@/lib/ops/test-support";

/**
 * THE 6 AM HR REMINDER NEVER FAILS SILENTLY (owner, 29 Nov 2026; audit of 28 Nov, "HR's 6 AM reminder can be skipped
 * while the cron reports success"). Before: the send was recorded first and the bell's insert error swallowed, so a
 * re-run saw "already sent" and HR got nothing; a failed queue read counted as "nothing pending"; the run said "sent".
 * Now: the bell first (its error checked), then the record; a failed read is a failure; the run says `failed` and the
 * owner is told (a log line, and OPS_ALERT_EMAILS' bell only). Invented accounts only.
 */
const state = vi.hoisted(() => ({
  approvers: [] as { id: string; email: string }[] | Error,
  queues: {} as Record<string, { pending: number; overdue: number } | Error>,
  sends: [] as { approver_id: string; local_date: string }[],
  hrBells: [] as Record<string, unknown>[],
  failBell: false,
  failRecord: false,
}));
const ops = vi.hoisted(() => ({ accounts: [], bells: [], clock: null, failInsert: false }) as FakeOpsState);

vi.mock("./hr-approval-rules", async (original) => ({
  ...(await original<typeof import("./hr-approval-rules")>()),
  hrApprovalEnabled: () => true,
}));
vi.mock("./hr-approval-approvers", () => ({
  listHrApprovers: async () => {
    if (state.approvers instanceof Error) throw state.approvers;
    return state.approvers;
  },
}));
vi.mock("./hr-approval", () => ({
  readHrQueueSummary: async (actor: { id: string }) => {
    const queue = state.queues[actor.id];
    if (queue instanceof Error) throw queue;
    return queue ?? { pending: 0, overdue: 0 };
  },
}));
vi.mock("@/lib/notifications/repository", () => ({
  createNotifications: async (rows: Record<string, unknown>[]) => {
    if (state.failBell) throw new Error("Could not save the notification: timeout");
    state.hrBells.push(...rows);
  },
}));
vi.mock("@/lib/supabase/server", () => ({
  getSupabaseAdmin: () => ({
    from: () => {
      const where: Record<string, string> = {};
      const chain = {
        select: () => chain,
        eq: (column: string, value: string) => {
          where[column] = value;
          return chain;
        },
        limit: async () => ({
          data: state.sends.filter((row) => row.approver_id === where.approver_id && row.local_date === where.local_date),
          error: null,
        }),
        upsert: async (row: { approver_id: string; local_date: string }) => {
          if (state.failRecord) return { data: null, error: { message: "timeout" } };
          if (!state.sends.some((s) => s.approver_id === row.approver_id && s.local_date === row.local_date)) state.sends.push(row);
          return { data: null, error: null };
        },
      };
      return chain;
    },
  }),
}));
vi.mock("@/lib/ops/alerts-store", async (original) => ({
  ...(await original<typeof import("@/lib/ops/alerts-store")>()),
  opsAlertStore: (await import("@/lib/ops/test-support")).fakeOpsStore(ops),
}));

const { runHrReminders } = await import("./hr-approval-reminders");
const { freshOpsState, opsAlertLines } = await import("@/lib/ops/test-support");
const { OPS_ALERT_EMAILS_ENV } = await import("@/lib/ops/alerts");

/** Monday 30 Nov 2026, 12:05 UTC: 6:05 AM Central, when the weekday reminder goes out. */
const SIX_AM = new Date(Date.UTC(2026, 10, 30, 12, 5));
const HR = { id: "hr-1", email: "hr.approver@example.test" };
let errors: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  state.approvers = [HR];
  state.queues = { [HR.id]: { pending: 2, overdue: 1 } };
  state.sends = [];
  state.hrBells = [];
  state.failBell = false;
  state.failRecord = false;
  Object.assign(ops, freshOpsState());
  process.env[OPS_ALERT_EMAILS_ENV] = "ops.owner@example.test";
  errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  errors.mockRestore();
  delete process.env[OPS_ALERT_EMAILS_ENV];
});

describe("the HR approval reminder reports its failures", () => {
  it("success is unchanged: one bell for HR, the send recorded, status sent, no ops alert", async () => {
    expect(await runHrReminders(SIX_AM)).toEqual({ status: "sent", localDate: "2026-11-30", reminded: 1, alreadySent: 0, nothingPending: 0, failed: 0 });
    expect(state.hrBells).toHaveLength(1);
    expect(state.sends).toHaveLength(1);
    // A second run the same morning sends nothing more.
    expect(await runHrReminders(SIX_AM)).toMatchObject({ status: "sent", reminded: 0, alreadySent: 1 });
    expect(state.hrBells).toHaveLength(1);
    expect(opsAlertLines(errors.mock.calls)).toEqual([]);
    expect(ops.bells).toEqual([]);
  });

  it("a bell that could not be saved is NOT recorded as sent, so the next run that morning sends it", async () => {
    state.failBell = true;
    const outcome = await runHrReminders(SIX_AM);
    expect(outcome).toMatchObject({ status: "failed", reminded: 0, failed: 1, failures: { bell_not_saved: 1 } });
    expect(state.sends).toEqual([]);

    state.failBell = false;
    expect(await runHrReminders(SIX_AM)).toMatchObject({ status: "sent", reminded: 1 });
    expect(state.hrBells).toHaveLength(1);
  });

  it("a queue that could not be read is a failure, not 'nothing pending'", async () => {
    state.queues = { [HR.id]: new Error("Could not read the forms waiting for approval: timeout") };
    expect(await runHrReminders(SIX_AM)).toMatchObject({ status: "failed", nothingPending: 0, failures: { queue_unreadable: 1 } });
  });

  it("an approver list that could not be read is a failure, not 'no approvers'", async () => {
    state.approvers = new Error("Could not read the HR approvers");
    expect(await runHrReminders(SIX_AM)).toMatchObject({ status: "failed", failures: { approvers_unreadable: 1 } });
  });

  it("a send that could not be recorded after the bell went out is reported", async () => {
    state.failRecord = true;
    expect(await runHrReminders(SIX_AM)).toMatchObject({ status: "failed", reminded: 1, failures: { send_not_recorded: 1 } });
    expect(state.hrBells).toHaveLength(1);
  });

  it("a failure logs one ops.alert line and rings ONLY the OPS_ALERT_EMAILS account, once a day", async () => {
    state.failBell = true;
    ops.clock = SIX_AM.toISOString();
    await runHrReminders(SIX_AM);
    expect(opsAlertLines(errors.mock.calls)).toEqual([
      { event: "ops.alert", kind: "hr_approval_reminder_failed", detail: "The 6 AM HR approval reminder of 2026-11-30 had failures: bell_not_saved x1." },
    ]);
    expect(ops.bells.map((b) => b.recipientEmail)).toEqual(["ops.owner@example.test"]);

    // The same failure again that morning: logged again, but no second bell.
    await runHrReminders(new Date(SIX_AM.getTime() + 20 * 60_000));
    expect(opsAlertLines(errors.mock.calls)).toHaveLength(2);
    expect(ops.bells).toHaveLength(1);
    expect(ops.bells.map((b) => b.recipientEmail)).not.toContain("admin.one@example.test");
  });

  it("with OPS_ALERT_EMAILS unset, a failure is logged and rings no bell at all", async () => {
    delete process.env[OPS_ALERT_EMAILS_ENV];
    state.failBell = true;
    await runHrReminders(SIX_AM);
    expect(opsAlertLines(errors.mock.calls)).toHaveLength(1);
    expect(ops.bells).toEqual([]);
  });
});
