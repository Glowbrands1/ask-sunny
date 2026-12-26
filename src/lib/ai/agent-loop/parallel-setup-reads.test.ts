import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * PARALLEL_READS_ENABLED (the owner, 29 Nov 2026; the chat latency report: about 1.5 s p50 before the loop's first model
 * call, its setup reads one after another). The real `runAgentTurn`, with stand-ins only for the setup reads (each a
 * deferred promise that logs its start and end) and the model (`loopStandIn`, as the replay pack uses).
 *
 * 1. Off, each setup read starts after the one before it has ended; on, the open form, the form library and the
 *    attached files start before the chat's loop records have resolved.
 * 2. The flag changes timing only: what the model is given (each step's prompt, byte for byte) and the reply are the
 *    same off and on, and each read is made once, with the same inputs.
 * 3. A failing read fails the turn the same way off and on.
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

const FLAGS = ["PARALLEL_READS_ENABLED", "CHAT_TRACE_ENABLED"] as const;
const saved = Object.fromEntries(FLAGS.map((name) => [name, process.env[name]]));

beforeEach(() => {
  for (const name of FLAGS) delete process.env[name];
  reads.delayMs = 10;
  reads.attachmentsFail = false;
});
afterEach(() => __setAgentLoopModelForTests(null));
afterAll(() => {
  for (const name of FLAGS) {
    if (saved[name] === undefined) delete process.env[name];
    else process.env[name] = saved[name];
  }
});

const ACTOR = {
  subject: "manager-1",
  role: "salon_director",
  displayName: "Quill Varden",
  verified: true,
  scope: { level: "salon", primaryAreaId: "loc-0309", alsoCoversAreaIds: [] },
};

async function turn(parallel: boolean) {
  if (parallel) process.env.PARALLEL_READS_ENABLED = "true";
  else delete process.env.PARALLEL_READS_ENABLED;
  reads.events = [];
  reads.calls = [];
  const standIn = loopStandIn(() => ({ text: "The draft is open; tell me what to change." }));
  __setAgentLoopModelForTests(standIn.model);
  const outcome = await runAgentTurn({
    request: new Request("https://example.test/api/chat", { method: "POST" }),
    actor: ACTOR as never,
    question: "what does the attached note say about her lateness?",
    questionMessageId: "m-2",
    history: [{ id: "m-1", role: "user", content: "open her draft" } as never, { id: "a-1", role: "assistant", content: "Here's the draft." } as never],
    scopeId: "stc-core",
    today: "2026-11-29",
    conversationId: "conv-parallel",
    openFormId: "inst-draft-1",
    attachments: [{ filename: "notes.txt", mediaType: "text/plain", data: Buffer.from("She was late on 11/20.").toString("base64") } as never],
  }).then(
    (reply) => ({ reply }),
    (error: unknown) => ({ error: String(error) }),
  );
  return { outcome, events: [...reads.events], calls: [...reads.calls], prompts: JSON.stringify(standIn.prompts) };
}

describe("PARALLEL_READS: the loop's setup reads", () => {
  it("off: one read at a time, each starting after the one before it ended", async () => {
    const off = await turn(false);
    expect(off.events).toEqual(["start records", "end records", "start openForm", "end openForm", "start templates", "end templates", "start attachments", "end attachments"]);
  });

  it("on: the open form, the form library and the attached files start before the loop records have resolved", async () => {
    const on = await turn(true);
    const recordsEnd = on.events.indexOf("end records");
    expect(on.events.slice(0, recordsEnd).filter((event) => event.startsWith("start ")).sort()).toEqual(["start attachments", "start openForm", "start records", "start templates"]);
    // Off, none of them had started by then.
    const off = await turn(false);
    expect(off.events.slice(0, off.events.indexOf("end records"))).toEqual(["start records"]);
  });

  it("the flag changes timing only: the same prompts, the same reply, the same reads with the same inputs", async () => {
    const off = await turn(false);
    const on = await turn(true);
    expect("reply" in off.outcome, JSON.stringify(off.outcome).slice(0, 300)).toBe(true);
    expect(on.prompts).toBe(off.prompts);
    expect(JSON.stringify(on.outcome)).toBe(JSON.stringify(off.outcome));
    expect([...on.calls].sort()).toEqual([...off.calls].sort());
    expect(on.calls).toHaveLength(4);
  });

  it("a failing read fails the turn the same way off and on, even when it fails before the reads ahead of it", async () => {
    reads.attachmentsFail = true;
    const off = await turn(false);
    const on = await turn(true);
    expect(off.outcome).toEqual({ error: "Error: the attached file could not be read" });
    expect(on.outcome).toEqual(off.outcome);
  });
});
