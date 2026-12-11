import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AuthenticatedIdentity } from "@/lib/auth/types";

/*
 * "SEND TO MEETING" ON IDS, FROM THIS APP (the owner, 10 Dec 2026: "if I had something on like the DM L10, I could send
 * it to another meeting"). The Hub does the send (partner op "send-issue") for the verified person and decides which
 * meetings they may send between; this app checks the shape first and passes the Hub's answer on. Invented people.
 */
const page = vi.hoisted(() => ({ identity: null as Partial<AuthenticatedIdentity> | null }));
vi.mock("@/lib/auth/page", () => ({
  pageAuthorizationEnforced: () => true,
  pageIdentity: async () => page.identity,
  requireAuthenticatedPage: async () => page.identity,
}));

const hub = vi.hoisted(() => ({
  calls: [] as { op: string; email: string; args: Record<string, unknown> }[],
  answer: (() => ({ status: 404, body: { error: "not_found" } })) as (op: string, args: Record<string, unknown>) => { status: number; body: Record<string, unknown> },
}));
vi.mock("./partner/client.server", async (orig) => {
  const real = await orig<typeof import("./partner/client.server")>();
  return {
    ...real,
    callHub: async (op: string, email: string, args: Record<string, unknown> = {}) => {
      hub.calls.push({ op, email, args });
      return hub.answer(op, args);
    },
  };
});

beforeEach(() => {
  vi.stubEnv("HUB_PARTNER_SECRET", "s".repeat(40));
  page.identity = { subject: "u-1", email: "avery.quill@example.test", displayName: "Avery Quill", role: "district_manager", verified: true };
  hub.calls = [];
  hub.answer = () => ({ status: 404, body: { error: "not_found" } });
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("Send to meeting", () => {
  it("asks the Hub for the verified person and passes its answer on", async () => {
    const sentTo = { meetingKey: "stc-sd-one", meetingName: "STC SD L10", by: "Avery", at: "2026-12-11T15:00:00.000Z" };
    hub.answer = () => ({ status: 200, body: { ok: true, already: false, sentTo } });
    const { sendIssueAction } = await import("./actions");
    expect(await sendIssueAction("stc-dm", "i1", "stc-sd-one")).toEqual({ ok: true, already: false, sentTo });
    expect(hub.calls).toEqual([{ op: "send-issue", email: "avery.quill@example.test", args: { key: "stc-dm", issueId: "i1", to: "stc-sd-one" } }]);
  });

  it("the Hub's refusal and reasons come back in words; a bad meeting or issue never reaches the Hub", async () => {
    const { sendIssueAction } = await import("./actions");
    expect(await sendIssueAction("stc-dm", "i1", "leadership")).toEqual({ ok: false, message: "You do not have access to that meeting." });
    hub.answer = () => ({ status: 200, body: { ok: false, message: "This issue is not saved yet." } });
    expect(await sendIssueAction("stc-dm", "i1", "stc-sd-one")).toEqual({ ok: false, message: "This issue is not saved yet." });
    hub.calls = [];
    expect((await sendIssueAction("nope", "i1", "stc-sd-one")).ok).toBe(false);
    expect((await sendIssueAction("stc-dm", "", "stc-sd-one")).ok).toBe(false);
    expect(hub.calls).toEqual([]);
  });

  it("the meeting page gets the Hub's other meetings as targets (never this one or an unknown key)", async () => {
    hub.answer = (op) =>
      op === "meeting"
        ? { status: 200, body: { info: { key: "stc-dm", name: "STC DM L10" }, viewer: { id: "h1", name: "Avery Quill" }, loaded: { version: 1, updatedAt: null, doc: {} }, people: [], roster: { members: [], leader: null }, sendTargets: [{ key: "stc-sd-one", name: "STC SD L10" }, { key: "stc-dm", name: "STC DM L10" }, { key: "nope", name: "X" }] } }
        : { status: 404, body: {} };
    const { openMeeting } = await import("./data.server");
    const opened = await openMeeting("stc-dm");
    expect(opened.ok && opened.meeting.sendTargets).toEqual([{ key: "stc-sd-one", name: "STC SD L10" }]);
  });
});
