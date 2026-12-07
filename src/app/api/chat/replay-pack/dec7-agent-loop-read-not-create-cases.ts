import { expect, vi } from "vitest";

import { KEARNEY, STAFF, type DirectoryRow, type ReplayCase, type ReplayContext } from "./cases";
import { evidenceFrom, loopStandIn, type LoopDecision, type LoopView } from "./loop-stand-in";

/**
 * ============================================================================
 * LOOKING FOR A FORM ON FILE NEVER MAKES A NEW ONE (READ_VERB_NOT_CREATE_ENABLED; Pau, 7 Dec 2026, a district manager)
 * ============================================================================
 *
 * A district manager's "look for the exit form for <P>" and "recall <P>'s forms" must list the forms on file, never
 * start a new card: the rules book named only open / edit / put up / pull up / show me as words that bring a form on
 * file to the screen, so the model took "look for" and "recall" as asks to make one. The stand-in model does what the
 * live one did (propose_form); with the flag on propose_form refuses it (read_requested), the model calls
 * find_past_forms, and the forms on file reach it. No form is created. Default off: open on production's flags.
 * The person is invented (Dana Pruitt), on the replay staff list only.
 */

const FIX = ["AGENT_LOOP_ENABLED", "READ_VERB_NOT_CREATE_ENABLED"];
const STATUS = { open: "READ_VERB_NOT_CREATE_ENABLED is off in production" } as const;
const REPORT = "Pau (7 Dec 2026), a district manager: \"look for the exit form for <P>\" and \"recall <P>'s forms\" must search the forms on file and list them, never create a new draft";
const offline = process.env.AGENT_LOOP_LIVE !== "1";

const DANA: DirectoryRow = { id: "e-dana-pruitt", firstName: "Dana", lastName: "Pruitt", preferredFirstName: null, employmentStatus: "active", salonIds: ["loc-0309"], positionName: "Tanning Consultant" };

type Row = Record<string, unknown>;
type FindOut = { forms?: { instance_id?: string; form?: string; status?: string }[]; reason_code?: string };
type ProposeOut = { reason_code?: string; ask_exactly?: string };

/** Dana's forms on file: a finalized exit form of 11/30 and a finalized Corrective Action of 11/10. */
function onFile(t: ReplayContext): void {
  const row = (key: string, name: string, id: string, formDate: string): Row => ({
    id, ...t.templateIds!(key), variant_key: null, employee_role: null, location_id: KEARNEY.primaryAreaId, location_name: "NE Kearney",
    created_by: "dm-invented", created_by_role: "district_manager", source: "ask_sunny", status: "finalized", follow_up_date: null, archived_at: null,
    revises_instance_id: null, template_key: key, template_name: name, employee_name: "Dana Pruitt", form_date: formDate,
    created_at: `${formDate}T15:00:00Z`, updated_at: `${formDate}T15:00:00Z`,
  });
  (t.forms() as Row[]).push(
    row("stc-exit", "Resignation/Exit Form", "exit-dana-1130", "2026-11-30"),
    row("dpoa", "Corrective Action Form", "ca-dana-1110", "2026-11-10"),
  );
}

const said = (view: LoopView) => view.turns.filter((turn) => turn.role === "user").at(-1)?.text ?? "";

/**
 * The live model: propose_form first (the card the manager never asked for); on read_requested, find_past_forms; then a
 * reply listing what it saw. `card` is the propose_form input it tried.
 */
function model(card: (view: LoopView) => Record<string, unknown>, find: Record<string, unknown>, proposed: ProposeOut[], found: FindOut[]) {
  return loopStandIn((view): LoopDecision => {
    const proposals = view.results.filter((result) => result.tool === "propose_form").map((result) => result.output as ProposeOut);
    const finds = view.results.filter((result) => result.tool === "find_past_forms").map((result) => result.output as FindOut);
    if (finds.length > 0) {
      found.push(...finds);
      return { text: `On file for Dana: ${(finds.at(-1)?.forms ?? []).map((form) => `${form.form} (${form.status})`).join("; ") || "nothing"}.` };
    }
    if (proposals.length === 0) return { tool: "propose_form", input: card(view) };
    proposed.push(...proposals);
    if (proposals.at(-1)?.reason_code === "read_requested") return { tool: "find_past_forms", input: { ...find, forms_on_file_evidence: evidenceFrom(view, said(view)) } };
    return { text: proposals.at(-1)?.ask_exactly ?? "Here's the card." };
  });
}

const readCase = (id: string, title: string, run: (t: ReplayContext) => Promise<void>): ReplayCase => ({
  id,
  title,
  report: REPORT,
  status: STATUS,
  fixFlags: FIX,
  async run(t) {
    if (!t.loopOn?.() || !offline) return;
    vi.setSystemTime(new Date("2026-12-07T16:00:00Z"));
    t.directory([...STAFF, DANA]);
    t.as("salon_director", KEARNEY);
    onFile(t);
    await run(t);
  },
});

export const DEC7_AGENT_LOOP_READ_NOT_CREATE_CASES: ReplayCase[] = [
  readCase("dec7-agent-loop-read-look-for-exit-form", "\"look for the exit form for <P>\": propose_form refuses (read_requested), find_past_forms lists the exit form on file to the model, and no card or draft is made", async (t) => {
    const T = "look for the exit form for Dana Pruitt";
    const proposed: ProposeOut[] = [];
    const found: FindOut[] = [];
    t.loopModel!(model(
      (view) => ({ template_key: "stc-exit", employee_name: "Dana Pruitt", person_evidence: evidenceFrom(view, "Dana Pruitt"), exit_evidence: { ...evidenceFrom(view, "exit form for Dana Pruitt"), kind: "asks_for_exit_form" } }),
      { employee_name: "Dana Pruitt", form: "stc-exit" },
      proposed,
      found,
    ));
    const before = t.forms().length;
    const thread = t.thread();
    const reply = await thread.say(T);
    expect(proposed[0]?.reason_code, JSON.stringify(proposed[0])).toBe("read_requested");
    const ids = found.at(-1)?.forms?.map((form) => form.instance_id) ?? [];
    expect(ids, `the exit form on file did not reach the model:\n${JSON.stringify(found)}`).toContain("exit-dana-1130");
    expect(thread.proposal, "a card was made for a request to look for a form on file").toBeFalsy();
    expect(t.forms().length, "a new form was created").toBe(before);
    expect(reply.content).toMatch(/Resignation\/Exit Form \(finalized\)/);
  }),
  readCase("dec7-agent-loop-read-recall-forms", "\"recall <P>'s forms\": no Corrective Action card; every form on file for <P> (the exit form and the CA) reaches the model", async (t) => {
    const T = "recall Dana Pruitt's forms";
    const proposed: ProposeOut[] = [];
    const found: FindOut[] = [];
    t.loopModel!(model(
      (view) => ({ template_key: "dpoa", employee_name: "Dana Pruitt", person_evidence: evidenceFrom(view, "Dana Pruitt") }),
      { employee_name: "Dana Pruitt" },
      proposed,
      found,
    ));
    const before = t.forms().length;
    const thread = t.thread();
    await thread.say(T);
    expect(proposed[0]?.reason_code, JSON.stringify(proposed[0])).toBe("read_requested");
    const ids = found.at(-1)?.forms?.map((form) => form.instance_id) ?? [];
    expect(ids, JSON.stringify(found)).toEqual(expect.arrayContaining(["exit-dana-1130", "ca-dana-1110"]));
    expect(thread.proposal, "a card was made for a request to recall forms on file").toBeFalsy();
    expect(t.forms().length, "a new form was created").toBe(before);
  }),
];
