import { expect, vi } from "vitest";

import { KEARNEY, STAFF, type DirectoryRow, type ReplayCase, type ReplayContext } from "./cases";
import { evidenceFrom, headingWith, lastResult, loopStandIn, type LoopDecision, type LoopView } from "./loop-stand-in";

/**
 * ============================================================================
 * OPEN_FORMS_IN_CHAT — EVERY FORM OPEN IN A CHAT IS ON SCREEN (owner, 29 Nov 2026)
 * ============================================================================
 *
 * The owner: "When i opne a form, and open another one, shnny gets bugged and not respond properly bec it sees the
 * ither form is still open". Each form created in a chat stays on screen as its own editor, but the chat told the loop
 * only of the newest, and edit_form / read_form of an earlier one went through the forms-on-file privacy gates as if the
 * manager had never opened it. Here a Coaching Form for <A> is created, then a Corrective Action for <B> (now the
 * newest), and the manager asks to change <A>'s form. Every person is invented.
 */
const FLAG = "OPEN_FORMS_IN_CHAT_ENABLED";
const REPORT = `Owner, 29 Nov 2026: "When i opne a form, and open another one, shnny gets bugged and not respond properly bec it sees the ither form is still open"; invented people`;
const ODESSA: DirectoryRow = { id: "e-odessa-pellham", firstName: "Odessa", lastName: "Pellham", preferredFirstName: null, employmentStatus: "active", salonIds: ["loc-0309"], positionName: "Tanning Consultant" };
const REMY_ID = "e-2";

const FIRST = "create a coaching form for odessa pellham, she was late on 11/18";
const SECOND = "now a CA for remy calder, she was a no call no show on 11/19. no payroll deduct";
const CHANGE = "change odessa's coaching form date to 11/20";
const READ = "what does odessa's coaching form say?";

type Result = { reason_code?: string; error?: string; card?: unknown; saved?: unknown } | null;

/** Odessa's Coaching Form, then Remy's Corrective Action, both created: Remy's is the newest form on screen. */
async function twoFormsOpen(t: ReplayContext, onChange: (view: LoopView, odessaForm: string) => LoopDecision) {
  vi.setSystemTime(new Date("2026-11-29T16:00:00Z"));
  t.directory([...STAFF, ODESSA]);
  t.as("salon_director", KEARNEY);
  let odessaForm = "";
  const said = (view: LoopView) => view.turns.filter((turn) => turn.role === "user" && !turn.text.includes("[app check]")).at(-1)?.text ?? "";
  const model = loopStandIn((view): LoopDecision => {
    const turn = said(view);
    if (turn === FIRST) {
      if (lastResult(view, "propose_form")) return { text: "Here's the Coaching Form for **Odessa Pellham**." };
      return { tool: "propose_form", input: { template_key: "coaching", employee_id: ODESSA.id, person_evidence: evidenceFrom(view, "odessa pellham"), topic: "lateness", what_happened: "Odessa was late on 11/18.", policy: headingWith(view, /attendance/i), incident_date: "2026-11-18" } };
    }
    if (turn === SECOND) {
      if (lastResult(view, "propose_form")) return { text: "Here's the Corrective Action Form for **Remy Calder**." };
      return { tool: "propose_form", input: { template_key: "dpoa", employee_id: REMY_ID, person_evidence: evidenceFrom(view, "remy calder"), what_happened: "Remy was a no call no show on 11/19.", policy: headingWith(view, /attendance/i), incident_date: "2026-11-19", payroll_deduct: "no", payroll_evidence: evidenceFrom(view, "no payroll deduct") } };
    }
    return onChange(view, odessaForm);
  });
  t.loopModel!(model);
  const thread = t.thread();
  await thread.say(FIRST);
  t.draftWrites({});
  odessaForm = await thread.create();
  await thread.say(SECOND);
  t.draftWrites({});
  const remyForm = await thread.create();
  expect(remyForm, "the second form is not a form of its own").not.toBe(odessaForm);
  return { thread, model, odessaForm, remyForm };
}

const results = (views: readonly LoopView[], tool: string) => views.flatMap((view) => view.results.filter((result) => result.tool === tool)).map((result) => result.output as Result);

export const NOV29_OPEN_FORMS_IN_CHAT_CASES: ReplayCase[] = [
  {
    id: "nov29-open-forms-edit-the-earlier-form",
    title: `two forms created in one chat (<A>'s Coaching, then <B>'s CA); "${CHANGE}" changes <A>'s form, which is still on screen`,
    report: REPORT,
    // On in production since 30 Nov 2026 (owner: "Yes both"); it was open: edit_form of the earlier form is refused as a form on file (privacy), so the change never lands.
    status: "fixed",
    fixFlags: [FLAG],
    async run(t) {
      if (!t.loopOn?.() || process.env.AGENT_LOOP_LIVE === "1") return;
      const { thread, model, odessaForm } = await twoFormsOpen(t, (view, id) =>
        lastResult(view, "edit_form") ? { text: "I changed the date on Odessa's Coaching Form to 11/20/2026." } : { tool: "edit_form", input: { instance_id: id, values: { form_date: "2026-11-20" } } },
      );
      await thread.say(CHANGE);
      const edits = results(model.views, "edit_form");
      expect(edits.length, "edit_form never ran").toBeGreaterThan(0);
      expect(edits.at(-1)?.reason_code ?? null, `edit_form of Odessa's form, still on screen, was refused: ${JSON.stringify(edits.at(-1))}`).toBeNull();
      expect((t.forms() as { id: string; form_date?: string | null }[]).find((form) => form.id === odessaForm)?.form_date, "Odessa's form date did not change").toBe("2026-11-20");
      expect(model.views.at(-1)?.system ?? "", "the loop is not told Odessa's form is still on screen").toMatch(new RegExp(`Also open on the manager's screen[^\\n]*${odessaForm}[^\\n]*Odessa Pellham`));
    },
  },
  {
    id: "nov29-open-forms-read-the-earlier-form",
    title: `two forms created in one chat; "${READ}" reads <A>'s form without a forms-on-file question`,
    report: REPORT,
    // On in production since 30 Nov 2026 (owner: "Yes both"); it was open: read_form of the earlier form is refused as a form on file (privacy).
    status: "fixed",
    fixFlags: [FLAG],
    async run(t) {
      if (!t.loopOn?.() || process.env.AGENT_LOOP_LIVE === "1") return;
      const { thread, model } = await twoFormsOpen(t, (view, id) =>
        lastResult(view, "read_form") ? { text: "Odessa's Coaching Form says she was late on 11/18." } : { tool: "read_form", input: { instance_id: id } },
      );
      await thread.say(READ);
      const reads = results(model.views, "read_form");
      expect(reads.length, "read_form never ran").toBeGreaterThan(0);
      expect(reads.at(-1)?.reason_code ?? null, `read_form of Odessa's form, still on screen, was refused: ${JSON.stringify(reads.at(-1))}`).toBeNull();
    },
  },
  {
    id: "nov29-open-forms-control-not-in-chat",
    title: "control: a form of the same person that was never opened in this chat still needs the forms-on-file question",
    report: REPORT,
    status: "fixed",
    fixFlags: [FLAG],
    async run(t) {
      if (!t.loopOn?.() || process.env.AGENT_LOOP_LIVE === "1") return;
      (t.forms() as Record<string, unknown>[]).push({
        id: "co-odessa-on-file", ...t.templateIds!("coaching"), variant_key: null, employee_role: null, location_id: KEARNEY.primaryAreaId, location_name: "NE Kearney",
        created_by: "another-manager", created_by_role: "salon_director", source: "ask_sunny", status: "finalized", follow_up_date: null, archived_at: null,
        revises_instance_id: null, template_key: "coaching", template_name: "Coaching Form", employee_name: "Odessa Pellham", form_date: "2026-10-02",
        created_at: "2026-10-02T15:00:00Z", updated_at: "2026-10-02T15:00:00Z", finalized_at: "2026-10-02T15:00:00Z",
      });
      const { thread, model } = await twoFormsOpen(t, (view) =>
        lastResult(view, "read_form") ? { text: "done" } : { tool: "read_form", input: { instance_id: "co-odessa-on-file" } },
      );
      // Live check (29 Nov 2026): a real model read "her" as the last person named (Remy); her name keeps the case about Odessa.
      await thread.say("what does odessa's october coaching say?");
      const reads = results(model.views, "read_form");
      expect(reads.at(-1)?.reason_code ?? "", "a form never opened in this chat was read with no forms-on-file question").not.toBe("");
    },
  },
];
