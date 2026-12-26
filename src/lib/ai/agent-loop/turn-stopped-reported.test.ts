import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Audit, 29 Nov 2026 (owner: "make sure we see problem first before manager see it"): a chat turn that ran out of time
 * was closed in activity_events as `succeeded: true`, so the answer rate read better than it was. The loop now reports
 * how the turn ended (`onStopped`), and the route closes a "timeout" or "error" turn as not succeeded. The real
 * `runAgentTurn`, with stand-ins for its setup reads and the model (`loopStandIn`), as parallel-setup-reads.test.ts.
 * Port from Ask Bubbles.
 */

const reads = vi.hoisted(() => ({
  events: [] as string[],
  calls: [] as string[],
  delayMs: 10,
  attachmentsFail: false,
}));

/** A stand-in read: logs its start and end and resolves after a short delay. */
const tracked = vi.hoisted(() => async <T,>(name: string, args: unknown, value: () => T): Promise<T> => {
  reads.calls.push(`${name} ${JSON.stringify(args)}`);
  reads.events.push(`start ${name}`);
  try {
    await new Promise((resolve) => setTimeout(resolve, reads.delayMs));
    return value();
  } finally {
    reads.events.push(`end ${name}`);
  }
});

vi.mock("server-only", () => ({}));

vi.mock("./card-record", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./card-record")>()),
  readLoopRecords: async (conversationId: string | undefined) =>
    tracked("records", conversationId, () => ({ cards: [], nameQuestions: [], personAsked: [], sameIncidents: [], exitOffers: [], formOffers: [], teamConfirms: [], whichForms: [], turns: [] })),
}));

vi.mock("@/lib/forms/form-noop-reply", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/forms/form-noop-reply")>()),
  formBeforeTurn: async (instanceId: string) => tracked("openForm", instanceId, () => null),
}));

vi.mock("./tools", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./tools")>()),
  templateChoices: async (role: string) => tracked("templates", role, () => [{ key: "dpoa", name: "Corrective Action Form" }]),
  manualFor: async () => null,
  turnManual: async () => null,
}));

vi.mock("@/lib/chat/attachments.server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/chat/attachments.server")>()),
  readAttachments: async (files: readonly { filename: string }[]) =>
    tracked("attachments", files.map((file) => file.filename), () => {
      if (reads.attachmentsFail) throw new Error("the attached file could not be read");
      return [{ kind: "text", filename: "notes.txt", text: "ATTACHED FILE: notes.txt\n\nShe was late on 11/20." }];
    }),
}));

const { loopStandIn } = await import("@/app/api/chat/replay-pack/loop-stand-in");
const { __setAgentLoopModelForTests, runAgentTurn } = await import("./run");

const saved = process.env.AI_MAIN_TIMEOUT_MS;
beforeEach(() => {
  reads.delayMs = 0;
  reads.attachmentsFail = false;
});
afterEach(() => __setAgentLoopModelForTests(null));
afterAll(() => {
  if (saved === undefined) delete process.env.AI_MAIN_TIMEOUT_MS;
  else process.env.AI_MAIN_TIMEOUT_MS = saved;
});

const ACTOR = {
  subject: "manager-1",
  role: "salon_director",
  displayName: "Quill Varden",
  verified: true,
  scope: { level: "salon", primaryAreaId: "loc-0309", alsoCoversAreaIds: [] },
};

async function turn(decide: Parameters<typeof loopStandIn>[0]) {
  const stopped: string[] = [];
  __setAgentLoopModelForTests(loopStandIn(decide).model);
  const outcome = await runAgentTurn({
    request: new Request("https://example.test/api/chat", { method: "POST" }),
    actor: ACTOR as never,
    question: "how do I coach someone who keeps showing up late?",
    questionMessageId: "m-1",
    history: [],
    scopeId: "stc-core",
    today: "2026-11-29",
    conversationId: "conv-stopped",
    openFormId: null,
    onStopped: (how) => stopped.push(how),
  }).then(
    (reply) => ({ reply }),
    (error: unknown) => ({ error: String(error) }),
  );
  return { outcome, stopped };
}

describe("the loop says how a turn ended, so a timed-out turn is never counted a success", () => {
  it("a normal answer reports reply", async () => {
    const { outcome, stopped } = await turn(() => ({ text: "Start with a private conversation about the pattern." }));
    expect("reply" in outcome).toBe(true);
    expect(stopped).toEqual(["reply"]);
  });

  it("a model that never answers in time reports timeout, while the manager still gets the loop's plain reply", async () => {
    process.env.AI_MAIN_TIMEOUT_MS = "5000";
    const { outcome, stopped } = await turn(() => ({ stall: true }));
    expect(stopped).toEqual(["timeout"]);
    expect("reply" in outcome).toBe(true);
  }, 30_000);
});
