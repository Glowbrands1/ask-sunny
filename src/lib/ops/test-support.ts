import type { NewNotification } from "@/lib/notifications/types";

import type { OpsAlertStore } from "./alerts-store";

/**
 * TEST SUPPORT ONLY: an in-memory `OpsAlertStore`, so a job's own test can check the owner's bell end to end through the
 * real `notifyOps` (the env var, the account match, the 24-hour de-duplication). Invented addresses only.
 *
 *   const ops = vi.hoisted(() => ({ accounts: [], bells: [], clock: null, failInsert: false }) as FakeOpsState);
 *   vi.mock("@/lib/ops/alerts-store", async (original) => ({
 *     ...(await original<typeof import("@/lib/ops/alerts-store")>()),
 *     opsAlertStore: (await import("@/lib/ops/test-support")).fakeOpsStore(ops),
 *   }));
 */
export interface FakeOpsState {
  accounts: { email: string; status: string }[];
  bells: (NewNotification & { createdAt: string })[];
  /** When set, the time stamped on a new bell; otherwise now. */
  clock: string | null;
  failInsert: boolean;
}

export function fakeOpsStore(state: FakeOpsState): OpsAlertStore {
  return {
    async accountEmails(named) {
      return state.accounts
        .filter((account) => account.status !== "disabled" && named.includes(account.email.trim().toLowerCase()))
        .map((account) => account.email.trim().toLowerCase());
    },
    async alreadySent(recipients, body, sinceIso) {
      return new Set(
        state.bells
          .filter((bell) => recipients.includes(bell.recipientEmail) && bell.body === body && bell.createdAt >= sinceIso)
          .map((bell) => bell.recipientEmail),
      );
    },
    async insert(rows) {
      if (state.failInsert) throw new Error("insert failed");
      const createdAt = state.clock ?? new Date().toISOString();
      state.bells.push(...rows.map((row) => ({ ...row, createdAt })));
    },
  };
}

/** A fresh state: the owner's account, two administrators who must never get an ops alert, and a disabled account. */
export function freshOpsState(): FakeOpsState {
  return {
    accounts: [
      { email: "Ops.Owner@Example.test", status: "active" },
      { email: "admin.one@example.test", status: "active" },
      { email: "admin.two@example.test", status: "active" },
      { email: "gone@example.test", status: "disabled" },
    ],
    bells: [],
    clock: null,
    failInsert: false,
  };
}

/** The structured `ops.alert` lines a `console.error` spy saw. */
export function opsAlertLines(calls: readonly unknown[][]): { event: string; kind: string; detail: string }[] {
  return calls
    .map((args) => (typeof args[0] === "string" ? args[0] : ""))
    .filter((line) => line.startsWith("{"))
    .map((line) => {
      try {
        return JSON.parse(line) as { event: string; kind: string; detail: string };
      } catch {
        return null;
      }
    })
    .filter((line): line is { event: string; kind: string; detail: string } => line !== null && line.event === "ops.alert");
}
