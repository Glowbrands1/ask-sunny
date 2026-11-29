import { expect, vi } from "vitest";

import { KEARNEY, STAFF, type ReplayCase, type ReplayContext } from "./cases";
import { lastResult, loopStandIn, type LoopView } from "./loop-stand-in";

/**
 * ============================================================================
 * A STAFF-LIST OUTAGE IS NEVER "I COULDN'T FIND ANYONE" (ported from the sibling app: its audit of 29 Nov 2026, item 5)
 * ============================================================================
 *
 * Two paths read the roster with readers that never throw (`readDirectoryFacts`, `loadScopedRoster`), and on a directory
 * outage said the salon had nobody:
 *
 *   "a coaching form for my whole staff"                 the staff picker: "I couldn't find anyone on the directory
 *                                                        for **<salon>**."
 *   "create this coaching form for everyone on my team"  one draft each: "I couldn't find anyone on the directory for
 *                                                        **<salon>**, so nothing was created." Reached from the chat
 *                                                        route and from the loop's coach_team.
 *
 * Each must say the staff list couldn't be checked right now and to try again in a moment. With production's flags a
 * COACHING form for the whole staff is the team card (WHOLE_TEAM_COACHING), so the picker is reached by any other form
 * for the whole staff; one case asks for a Corrective Action Form in the same words. Invented people only (`STAFF`).
 */
const REPORT = "Ported from the sibling app's audit of 29 Nov 2026, item 5: the whole-staff picker and coaching for everyone say \"I couldn't find anyone on the directory\" on a directory outage";
const FLAG = "AGENT_LOOP_ENABLED";
const WHOLE_STAFF = "a coaching form for my whole staff";
const EVERYONE = "create this coaching form for everyone on my team";
const NOBODY = /couldn['’]t find anyone|could not find anyone|no one on the directory|nobody on the directory/i;
const UNCHECKED = /staff list couldn't be checked right now[\s\S]*try again in a moment/;

function start(t: ReplayContext) {
  vi.setSystemTime(new Date("2026-11-29T16:00:00Z"));
  t.directory(STAFF);
  t.as("salon_director", KEARNEY);
}

export const NOV29_ROSTER_OUTAGE_WHOLE_STAFF_CASES: ReplayCase[] = [
  {
    id: "nov29-roster-outage-everyone-on-my-team-route",
    title: `"${EVERYONE}" with a Coaching draft open while the staff list cannot be read: couldn't be checked, try again; never "couldn't find anyone"; nothing created`,
    report: REPORT,
    status: "fixed",
    async run(t) {
      start(t);
      const thread = t.thread();
      await thread.say("Create a coaching form for Remy Calder");
      t.draftWrites({ coaching_details: "Remy Calder must check the client's skin type before every session." });
      await thread.create();
      const before = t.forms().length;
      t.rosterFails!();
      const reply = await thread.say(EVERYONE);
      expect(reply.content, reply.content).toMatch(UNCHECKED);
      expect(reply.content, reply.content).not.toMatch(NOBODY);
      expect(reply.content, reply.content).not.toMatch(/create all \d+/);
      expect(t.forms().length, "a draft was created while the staff list could not be read").toBe(before);
    },
  },
  {
    id: "nov29-roster-outage-everyone-on-my-team-loop",
    title: `"${EVERYONE}" through the loop's coach_team while the staff list cannot be read: app_reply says it couldn't be checked, never "couldn't find anyone"`,
    report: REPORT,
    status: "fixed",
    fixFlags: [FLAG],
    async run(t) {
      if (!t.loopOn?.() || process.env.AGENT_LOOP_LIVE === "1") return;
      start(t);
      let said = "";
      const standIn = loopStandIn((view: LoopView) => {
        const last = view.turns.filter((turn) => turn.role === "user").at(-1)?.text ?? "";
        // The loop's own check may hand a reply back as a new turn: the stand-in says app_reply as given again.
        if (last.startsWith("[app check]") && said) return { text: said };
        if (/everyone/i.test(last)) {
          const team = lastResult(view, "coach_team") as { app_reply?: { untrusted_text?: string }; error?: string } | null;
          if (!team) return { tool: "coach_team", input: {} };
          said = team.app_reply?.untrusted_text ?? String(team.error);
          return { text: said };
        }
        if (lastResult(view, "propose_form")) return { text: "Here is the card." };
        return { tool: "propose_form", input: { template_key: "coaching", employee_id: "e-2", what_happened: "Remy Calder was coached on restocking the lotion shelf before close on 11/27/26." } };
      });
      t.loopModel!(standIn);
      const thread = t.thread();
      await thread.say("coaching for remy calder, she was coached on restocking the lotion shelf before close on 11/27/26");
      t.draftWrites({ coaching_details: "Remy Calder was coached on restocking the lotion shelf before close on 11/27/26." });
      await thread.create();
      const before = t.forms().length;
      t.rosterFails!();
      const reply = await thread.say(EVERYONE);
      const team = standIn.views.map((view) => lastResult(view, "coach_team")).find(Boolean) as { app_reply?: { untrusted_text?: string } } | null;
      expect(team?.app_reply?.untrusted_text ?? "", JSON.stringify(team)).toMatch(UNCHECKED);
      // A loop check that takes "try again" sentences out of a reply may shorten it; what is left still says so.
      expect(reply.content, reply.content).toMatch(/staff list couldn't be checked right now/);
      expect(reply.content, reply.content).not.toMatch(NOBODY);
      expect(t.forms().length).toBe(before);
    },
  },
  {
    id: "nov29-roster-outage-whole-staff-never-nobody",
    title: `"${WHOLE_STAFF}" while the staff list cannot be read: never "couldn't find anyone on the directory"`,
    report: REPORT,
    status: "fixed",
    async run(t) {
      start(t);
      t.rosterFails!();
      const reply = await t.thread().say(WHOLE_STAFF);
      expect(reply.content, reply.content).not.toMatch(NOBODY);
    },
  },
  {
    id: "nov29-roster-outage-whole-staff-picker",
    title: '"a corrective action form for my whole staff" (the picker, with production\'s flags) while the staff list cannot be read: couldn\'t be checked, try again; never "couldn\'t find anyone"',
    report: REPORT,
    status: "fixed",
    async run(t) {
      start(t);
      t.rosterFails!();
      const reply = await t.thread().say("a corrective action form for my whole staff");
      expect(reply.formProposal ?? null, "a card was made for the whole staff").toBeNull();
      expect(reply.content, reply.content).toMatch(UNCHECKED);
      expect(reply.content, reply.content).not.toMatch(NOBODY);
    },
  },
];
