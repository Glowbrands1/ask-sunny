import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * THE 15 DEC 2026 SILENT-FAILURE FIXES (agent loop). Each read failure is injected; each fix has a control proving a read
 * that succeeds decides exactly as before. People are invented.
 *
 *   1. edit_form on a form waiting for HR: the re-read after the edit failed, and HR was never told (`hr-edit-record.ts`).
 *   2. readLoopRecords: a failed chat_traces read answered "no cards, no questions", unlogged (`card-record.ts`).
 *   3. The forms on file read for a card's duplicate checks (this manager's forms with HR, the exit forms on file): a
 *      failed read answered "none on file", unlogged (`tools.ts`, `formsOnFileRows`).
 */
const state = vi.hoisted(() => ({
  // `failOnce`: how many of the next reads fail, as a passing blip would (Pau, 16 Dec 2026).
  traces: { error: null as null | { message: string }, throws: false, rows: [] as unknown[], failOnce: 0 },
  list: { throws: false, rows: [] as unknown[], failOnce: 0 },
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({
  getSupabaseAdmin: () => {
    if (state.traces.throws) throw new Error("connect ECONNREFUSED");
    const query = {
      select: () => query,
      eq: () => query,
      in: () => query,
      order: async () => {
        if (state.traces.failOnce > 0) {
          state.traces.failOnce -= 1;
          return { data: null, error: { message: "connection reset" } };
        }
        return { data: state.traces.error ? null : state.traces.rows, error: state.traces.error };
      },
    };
    return { from: () => query };
  },
}));
vi.mock("@/lib/forms/instances", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/forms/instances")>()),
  listInstances: async () => {
    if (state.list.throws) throw new Error("statement timeout");
    if (state.list.failOnce > 0) {
      state.list.failOnce -= 1;
      throw new Error("connection reset");
    }
    return state.list.rows;
  },
}));
vi.mock("@/lib/forms/chat-form-records", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/forms/chat-form-records")>()),
  chatFormsActor: async () => ({ id: "mgr-dec15", role: "salon_director", verified: true, scope: null, visibility: null, hrApprover: false }),
}));
vi.mock("@/lib/forms/instance-scope", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/forms/instance-scope")>()),
  instanceListFilterFor: () => undefined,
  visibleInstances: <T,>(_actor: unknown, rows: T[]) => rows,
  authorizeInstance: async () => ({ loaded: { values: [] } }),
}));

const { heldValuesKey, recordHrEditAfterChatEdit } = await import("./hr-edit-record");
const { readLoopRecords, withRecordsUnread, RECORDS_UNREAD_LINE } = await import("./card-record");
const { ownFormsWithHr, exitFormsOnFile, exitOnFileMark, formsUncheckedLine } = await import("./tools");
type ToolContext = import("./tools").ToolContext;

let errors: string[] = [];
beforeEach(() => {
  errors = [];
  vi.spyOn(console, "error").mockImplementation((line: unknown) => {
    errors.push(String(line));
  });
  state.traces = { error: null, throws: false, rows: [], failOnce: 0 };
  state.list = { throws: false, rows: [], failOnce: 0 };
});
afterEach(() => vi.restoreAllMocks());

const events = (event: string) => errors.filter((line) => line.includes(`"event":"${event}"`)).map((line) => JSON.parse(line) as Record<string, unknown>);

describe("1. a chat edit of a form waiting for HR is recorded when the re-read fails", () => {
  const before = [{ fieldKey: "observation", value: "Late on 12/12.", checked: null }];
  const changed = [{ fieldKey: "observation", value: "Late on 12/12 and 12/13.", checked: null }];
  const run = async (options: { reread: () => Promise<{ values: typeof before } | null>; formUpdate?: { instanceId: string; updated: string[] } | null; formUpdateBefore?: string; result?: unknown }) => {
    const record = vi.fn(async () => {});
    await recordHrEditAfterChatEdit({
      instanceId: "inst-held",
      valuesBefore: heldValuesKey(before),
      formUpdateBefore: options.formUpdateBefore ?? "null",
      formUpdate: options.formUpdate ?? null,
      result: options.result ?? {},
      reread: options.reread,
      record,
    });
    return record;
  };

  it("the re-read throws after edit_form reported a write: HR is told (recordHrEdit), and the failure is logged", async () => {
    const record = await run({ reread: async () => Promise.reject(new Error("db down")), formUpdate: { instanceId: "inst-held", updated: ["observation"] }, result: { updated: ["observation"] } });
    expect(record).toHaveBeenCalledTimes(1);
    expect(events("agent_loop.hr_edit_reread_failed")).toEqual([{ event: "agent_loop.hr_edit_reread_failed", level: "error", reason: "db down", recorded_from_report: true }]);
  });

  it("the re-read throws and the result alone says what it updated: HR is told", async () => {
    const record = await run({ reread: async () => Promise.reject(new Error("db down")), result: { updated: ["observation"] } });
    expect(record).toHaveBeenCalledTimes(1);
  });

  it("the re-read throws and edit_form reported no write (nor only an earlier edit this turn): nothing is recorded, still logged", async () => {
    const earlier = { instanceId: "inst-held", updated: ["observation"] };
    const record = await run({ reread: async () => Promise.reject(new Error("db down")), formUpdate: earlier, formUpdateBefore: JSON.stringify(earlier), result: { reason_code: "write_failed", error: "x" } });
    expect(record).not.toHaveBeenCalled();
    expect(events("agent_loop.hr_edit_reread_failed")).toHaveLength(1);
  });

  it("control: a re-read that succeeds decides as before (changed: recorded; unchanged or no form: not), nothing logged", async () => {
    expect(await run({ reread: async () => ({ values: changed }) })).toHaveBeenCalledTimes(1);
    expect(await run({ reread: async () => ({ values: before }), formUpdate: { instanceId: "inst-held", updated: ["observation"] } })).not.toHaveBeenCalled();
    expect(await run({ reread: async () => null, result: { updated: ["observation"] } })).not.toHaveBeenCalled();
    expect(errors).toEqual([]);
  });
});

describe("2. the chat's own cards and questions, when chat_traces cannot be read", () => {
  it("a read error is logged (no message content) and the records are marked unread", async () => {
    state.traces.error = { message: "canceling statement due to statement timeout" };
    const records = await readLoopRecords("conv-dec15", "user-dec15", ["m-1"]);
    expect(records.unread).toBe(true);
    expect(records.cards).toEqual([]);
    expect(events("agent_loop.records_read_failed")).toEqual([{ event: "agent_loop.records_read_failed", level: "error", reason: "canceling statement due to statement timeout" }]);
  });

  it("a thrown read is logged and marked unread too", async () => {
    state.traces.throws = true;
    const records = await readLoopRecords("conv-dec15", "user-dec15");
    expect(records.unread).toBe(true);
    expect(events("agent_loop.records_read_failed")).toHaveLength(1);
  });

  it("an unread turn tells the model to confirm instead of assuming", () => {
    const system = withRecordsUnread("SYSTEM", true);
    expect(system).toBe(`SYSTEM\n\n${RECORDS_UNREAD_LINE}`);
    expect(RECORDS_UNREAD_LINE).toMatch(/could not be read/i);
    expect(RECORDS_UNREAD_LINE).toMatch(/"yes"/);
    expect(RECORDS_UNREAD_LINE).toMatch(/confirming with the manager the person and the form/);
  });

  it("control: a read that succeeds has no unread mark, logs nothing, and the system text is exactly as given", async () => {
    const records = await readLoopRecords("conv-dec15", "user-dec15");
    expect("unread" in records).toBe(false);
    expect(errors).toEqual([]);
    expect(withRecordsUnread("SYSTEM", records.unread)).toBe("SYSTEM");
    expect(withRecordsUnread("SYSTEM", false)).toBe("SYSTEM");
  });
});

describe("3. a failed forms-on-file read never reads as none on file for the duplicate checks", () => {
  const context = { actor: { subject: "mgr-dec15", role: "salon_director", verified: true, scope: { level: "salon", locationIds: ["loc-0309"] } }, history: [], question: "" } as unknown as ToolContext;
  const row = (over: Record<string, unknown>) => ({ id: "f-1", templateKey: "exit", templateName: "Exit Form", employeeName: "Wren Halvorsen", status: "finalized", formDate: "2026-12-01", locationName: "Elm Street", createdBy: "mgr-dec15", hrApprovalState: null, ...over });

  it("this manager's forms with HR: null (logged), never an empty list", async () => {
    state.list.throws = true;
    expect(await ownFormsWithHr(context, ["Wren Halvorsen"])).toBeNull();
    expect(events("agent_loop.prior_forms_read_failed").map((line) => line.reader)).toEqual(["forms_with_hr"]);
  });

  it("the exit forms on file: null (logged), never an empty list", async () => {
    state.list.throws = true;
    expect(await exitFormsOnFile(context, "Wren Halvorsen", "exit")).toBeNull();
    expect(events("agent_loop.prior_forms_read_failed").map((line) => line.reader)).toEqual(["exit_forms"]);
  });

  it("the manager's line: says it could not check; the exit one holds the on-file words, so their answer next turn decides", () => {
    const exitLine = formsUncheckedLine("Wren", "Exit Form", false);
    expect(exitLine).toContain(exitOnFileMark("Exit Form"));
    expect(exitLine).toMatch(/^I couldn't check whether Wren already has a Exit Form on file, so I haven't made the card yet\./);
    expect(formsUncheckedLine("Wren", "Corrective Action Form", true)).toMatch(/^I couldn't check whether Wren already has a Corrective Action Form waiting for HR, so I haven't made the card yet\./);
  });

  it("control: reads that succeed return the forms as before (none is an empty list), nothing logged", async () => {
    expect(await exitFormsOnFile(context, "Wren Halvorsen", "exit")).toEqual([]);
    expect(await ownFormsWithHr(context, ["Wren Halvorsen"])).toEqual([]);
    state.list.rows = [row({}), row({ id: "f-2", templateKey: "ca", templateName: "Corrective Action Form", status: "draft", hrApprovalState: "pending", formDate: "2026-12-10" })];
    expect(await exitFormsOnFile(context, "Wren Halvorsen", "exit")).toEqual([{ status: "finalized", date: "12/01/2026", salon: "Elm Street" }]);
    expect((await ownFormsWithHr(context, ["Wren Halvorsen"]))?.map((form) => [form.instanceId, form.state])).toEqual([["f-2", "pending"]]);
    expect(errors).toEqual([]);
  });
});

describe("4. a read that fails once is tried again (Pau, 16 Dec 2026: \"why cant it read?\")", () => {
  const context = { actor: { subject: "mgr-dec15", role: "salon_director", verified: true, scope: { level: "salon", locationIds: ["loc-0309"] } }, history: [], question: "" } as unknown as ToolContext;

  it("the chat's own records: read on the next try, never marked unread, nothing logged", async () => {
    state.traces.failOnce = 1;
    const records = await readLoopRecords("conv-dec15", "user-dec15");
    expect(state.traces.failOnce).toBe(0);
    expect("unread" in records).toBe(false);
    expect(errors).toEqual([]);
  });

  it("the forms on file: read on the next try, so the duplicate check runs and no card is held", async () => {
    state.list.rows = [{ id: "f-1", templateKey: "exit", templateName: "Exit Form", employeeName: "Wren Halvorsen", status: "finalized", formDate: "2026-12-01", locationName: "Elm Street", createdBy: "mgr-dec15", hrApprovalState: null }];
    state.list.failOnce = 1;
    expect(await exitFormsOnFile(context, "Wren Halvorsen", "exit")).toEqual([{ status: "finalized", date: "12/01/2026", salon: "Elm Street" }]);
    state.list.failOnce = 1;
    expect(await ownFormsWithHr(context, ["Wren Halvorsen"])).toEqual([]);
    expect(errors).toEqual([]);
  });
});
