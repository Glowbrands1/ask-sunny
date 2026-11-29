import { expect, vi } from "vitest";

import { KEARNEY, STAFF, type DirectoryRow, type ReplayCase, type ReplayContext } from "./cases";
import { evidenceFrom, lastResult, loopStandIn, type LoopDecision } from "./loop-stand-in";

/**
 * ============================================================================
 * A FAILED READ OF THE FORMS ON FILE IS NEVER "NO PRIOR FORMS" (audit, 28 Nov 2026, finding 2)
 * ============================================================================
 *
 * The audit: a failed read of the employee's history answered "none on file", so during a database blip a Corrective
 * Action was drafted as the first, its Prior actions "N/A", and HR read a record saying there was no history. The agent
 * loop's propose_form was handed no forms on file, with nothing saying it could not check.
 *
 * Now propose_form says plainly that the forms on file could not be read (`forms_on_file_unavailable`, with the reply's
 * line), the card is marked so Create never writes "N/A" into Prior actions, and the saved form's box is left for the
 * manager. With the read working, nothing changes: the forms on file go on the card and the saved form, and a person
 * with none gets "N/A" (ALL_FIELDS_REQUIRED_ENABLED is on in production). Production's flags; the manager's words and the
 * person are invented (Thora Quillfeather, who has a Verbal Warning on file from 10/02).
 */

const FLAG = "AGENT_LOOP_ENABLED";
const REPORT = "Audit of silent failures (28 Nov 2026, finding 2): a failed read of the employee's history looks like \"no prior forms\"; the CA gets \"N/A\" and possibly the wrong level";
const THORA: DirectoryRow = { id: "e-thora-quillfeather", firstName: "Thora", lastName: "Quillfeather", preferredFirstName: null, employmentStatus: "active", salonIds: ["loc-0309"], positionName: "Tanning Consultant" };
const ASK = "I need a written CA for Thora Quillfeather, she was 30 minutes late again on 11/20";
const ACCOUNT = "On 11/20 Thora was 30 minutes late for her shift.";
const offline = process.env.AGENT_LOOP_LIVE !== "1";

/** Thora's finalized Verbal Warning of 10/02, filed by another manager at this salon. */
function verbalOnFile(t: ReplayContext): void {
  (t.forms() as Record<string, unknown>[]).push({
    id: "ca-thora-1002", ...t.templateIds!("dpoa"), variant_key: null, employee_role: null, location_id: KEARNEY.primaryAreaId, location_name: "NE Kearney",
    created_by: "another-manager", created_by_role: "salon_director", source: "ask_sunny", status: "finalized", follow_up_date: null, archived_at: null,
    revises_instance_id: null, template_key: "dpoa", template_name: "Corrective Action Form", employee_name: "Thora Quillfeather", form_date: "2026-10-02",
    created_at: "2026-10-02T15:00:00Z", updated_at: "2026-10-02T15:00:00Z",
  });
  t.checkOnForm!("ca-thora-1002", { warning_type: ["verbal"] });
}

/** The loop's stand-in: one CA card for Thora, then a reply that says what the result asks it to say. */
function standIn(t: ReplayContext, seen: Record<string, unknown>[]): void {
  t.loopModel!(loopStandIn((view): LoopDecision => {
    const result = lastResult(view, "propose_form");
    if (result) {
      seen.push(result);
      const unavailable = factsOf(result).forms_on_file_unavailable as { say_exactly?: string } | undefined;
      return { text: ["Here's the Corrective Action Form for **Thora Quillfeather**.", unavailable?.say_exactly].filter(Boolean).join("\n\n") };
    }
    return {
      tool: "propose_form",
      input: {
        template_key: "dpoa", employee_id: THORA.id, person_evidence: evidenceFrom(view, "Thora Quillfeather"), what_happened: ACCOUNT,
        policy: "Attendance Policy", incident_date: "2026-11-20", warning_level: "written", level_evidence: evidenceFrom(view, "written"),
      },
    };
  }));
  t.draftWrites({ observation: `Observed:\n${ACCOUNT}\n\nExpectation:\nThora is expected to arrive on time for every shift.` });
}

function start(t: ReplayContext): Record<string, unknown>[] {
  vi.setSystemTime(new Date("2026-11-22T18:00:00Z"));
  t.directory([...STAFF, THORA]);
  t.as("salon_director", KEARNEY);
  const seen: Record<string, unknown>[] = [];
  standIn(t, seen);
  return seen;
}

const fixed = (id: string, title: string, run: (t: ReplayContext) => Promise<void>): ReplayCase => ({
  id,
  title,
  report: REPORT,
  status: "fixed",
  fixFlags: [FLAG],
  async run(t) {
    if (!t.loopOn?.() || !offline) return;
    await run(t);
  },
});

/** propose_form's facts (its result keeps them under `facts`). */
const factsOf = (result: Record<string, unknown> | undefined): Record<string, unknown> => (result?.facts ?? {}) as Record<string, unknown>;

const NO_HISTORY = /^\s*(?:n\s*\/?\s*a\.?|none\b.*|no prior actions found)\s*$/i;

export const NOV28_FORMS_ON_FILE_READ_FAILS_CASES: ReplayCase[] = [
  fixed(
    "nov28-forms-on-file-read-fails-says-it-could-not-check",
    `"${ASK}" while the forms-on-file read is down: propose_form says the forms on file could not be read (never none on file), the reply says it couldn't check and asks the manager to check Prior actions, and Create saves no "N/A" or "None" in Prior actions`,
    async (t) => {
      const seen = start(t);
      verbalOnFile(t);
      /*
       * Changed on purpose (audit finding 5, the same-incident check now fails closed too): only the history read is
       * down here, so the card is made and this case checks what it says about the history. The whole read down is
       * `nov28-same-incident-read-fails-cases.ts`: no card at all.
       */
      t.formsOnFileFail!("history");
      const thread = t.thread();
      const reply = await thread.say(ASK);
      const result = seen[0] ?? {};
      expect(result.reason_code, JSON.stringify(result)).toBeUndefined();
      const unavailable = factsOf(result).forms_on_file_unavailable as { note?: string; say_exactly?: string } | undefined;
      expect(unavailable?.note, "the model was never told the forms on file could not be read").toMatch(/could not be read just now/);
      expect(unavailable?.note).toMatch(/Never say there are none on file/);
      expect(factsOf(result).prior_on_file, "an empty history was handed to the model as forms on file").toBeUndefined();
      expect((result.card as { prior_actions?: string | null } | undefined)?.prior_actions ?? "", "the card's Prior actions say there is no history").not.toMatch(NO_HISTORY);
      expect((thread.proposal as { priorFormsUnread?: boolean } | null)?.priorFormsUnread, "the card does not say its history is unread").toBe(true);
      // The reply calls her by her reply name (`replyNameFor`), as every loop reply does.
      expect(reply.content, reply.content).toContain("I couldn't check Thora's forms on file just now");
      expect(reply.content).toContain("Please check Prior actions before you finalize.");
      expect(reply.content, "the reply claims there is no history").not.toMatch(/no prior|none on file|first (?:warning|offense|occurrence)/i);
      const id = await thread.create();
      const prior = t.values(id).prior_actions ?? "";
      expect(prior, `Prior actions was written as if there were no history: "${prior}"`).not.toMatch(NO_HISTORY);
      expect(prior.trim(), "Prior actions holds something nobody stated").toBe("");
    },
  ),
  fixed(
    "nov28-forms-on-file-read-works-control-on-file",
    `Control: "${ASK}" with the read working: the Verbal Warning of 10/02 on file goes on the card and the saved form, and nothing says the forms could not be read`,
    async (t) => {
      const seen = start(t);
      verbalOnFile(t);
      const thread = t.thread();
      const reply = await thread.say(ASK);
      const result = seen[0] ?? {};
      expect(factsOf(result).forms_on_file_unavailable).toBeUndefined();
      expect(JSON.stringify(factsOf(result).prior_on_file ?? null), JSON.stringify(result)).toContain("2026-10-02");
      expect((thread.proposal as { priorFormsUnread?: boolean } | null)?.priorFormsUnread).toBeUndefined();
      expect(reply.content).not.toContain("couldn't check");
      const id = await thread.create();
      expect(t.values(id).prior_actions ?? "").toMatch(/10\/02\/2026/);
    },
  ),
  fixed(
    "nov28-forms-on-file-read-works-control-none",
    `Control: "${ASK}" with the read working and nothing on file: Prior actions reads "N/A" as before, and nothing says the forms could not be read`,
    async (t) => {
      const seen = start(t);
      const thread = t.thread();
      await thread.say(ASK);
      expect(factsOf(seen[0]).forms_on_file_unavailable).toBeUndefined();
      const id = await thread.create();
      expect(t.values(id).prior_actions ?? "").toBe("N/A");
    },
  ),
];
