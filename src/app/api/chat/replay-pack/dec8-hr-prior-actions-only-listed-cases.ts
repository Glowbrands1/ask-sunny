import { expect, vi } from "vitest";

import { KEARNEY, STAFF, type ReplayCase, type ReplayContext } from "./cases";
import { evidenceFrom, lastResult, loopStandIn, type LoopDecision, type LoopView } from "./loop-stand-in";

/**
 * ============================================================================
 * "REMOVE ALL AND ONLY LIST <STEP>": PRIOR ACTIONS ARE WHAT THE MANAGER LISTS (port of Ask Bubbles d1840b1)
 * ============================================================================
 *
 * Found in HR's own Ask Bubbles chats (audited 8 Dec 2026); the same code here. Her turns word for word (the person
 * invented, Remy Calder): T1 "create CA, verbal, for <P>", T2 "under prior coaching remove all and only list JBA Policy
 * Manual 9-1-25". PRIOR_ON_FILE_ON_CARD adds this person's forms on file to Prior actions on its own, so her "remove all"
 * could not take them off. PRIOR_ACTIONS_ONLY_STATED_ENABLED: with her words quoted (prior_actions_only_evidence, this
 * message), Prior actions are exactly the steps given.
 */

const REPORT = "Port of Ask Bubbles d1840b1 (HR's own chat there, 20 Nov 2026, audited 8 Dec 2026): \"under prior coaching remove all and only list JBA Policy Manual 9-1-25\" — the forms on file stayed in Prior actions";
const offline = process.env.AGENT_LOOP_LIVE !== "1";
const T = ["create CA, verbal, for Remy Calder", "under prior coaching remove all and only list JBA Policy Manual 9-1-25"];
const ONLY = "JBA Policy Manual — 09/01/2025";

const turnOf = (view: LoopView) => {
  const said = view.turns.filter((turn) => turn.role === "user" && (turn.messageIds?.length ?? 0) > 0).at(-1)?.text ?? "";
  const index = T.indexOf(said);
  return index >= 0 ? index + 1 : T.length + 1;
};

/** A finalized Verbal CA on file for Remy Calder, dated 10/20/2026. */
async function caOnFile(t: ReplayContext): Promise<void> {
  vi.setSystemTime(new Date("2026-10-20T15:00:00Z"));
  t.loopModel!(loopStandIn((view): LoopDecision => (lastResult(view, "propose_form")
    ? { text: "Here's the card." }
    : { tool: "propose_form", input: { template_key: "dpoa", employee_id: "e-2", what_happened: "Remy Calder was late to open the salon.", incident_date: "2026-10-20", warning_level: "verbal", level_evidence: evidenceFrom(view, "verbal warning") } })));
  const setup = t.thread();
  await setup.say("ca for remy calder, she was late to open on 10/20, verbal warning");
  const id = await setup.create();
  Object.assign(t.forms().find((row) => row.id === id)!, { status: "finalized", form_date: "2026-10-20" });
}

type Proposed = { card?: { prior_actions?: string | null } } | null;
const priorOf = (stand: { views: LoopView[] }) => (stand.views.flatMap((view) => view.results.filter((result) => result.tool === "propose_form")).at(-1)?.output as Proposed | undefined)?.card?.prior_actions ?? "";

/** T1: her CA card (the app adds the CA on file). T2: the model lists only the manual, with her words (`quote`, or none). */
const model = (quote: string | null) => loopStandIn((view): LoopDecision => {
  const turn = turnOf(view);
  const proposed = lastResult(view, "propose_form") as Proposed;
  if (proposed) return { text: `Here's the Corrective Action Form for **Remy**.\n\n**Prior actions:** ${proposed.card?.prior_actions ?? ""}` };
  const card = { template_key: "dpoa", employee_id: "e-2", warning_level: "verbal", level_evidence: evidenceFrom(view, "verbal", turn - 1) };
  if (turn === 1) return { tool: "propose_form", input: card };
  return { tool: "propose_form", input: { ...card, prior_actions: ONLY, ...(quote ? { prior_actions_only_evidence: evidenceFrom(view, quote, 0) } : {}) } };
});

async function start(t: ReplayContext): Promise<boolean> {
  if (!t.loopOn?.() || !offline) return false;
  t.directory([...STAFF]);
  t.as("salon_director", KEARNEY);
  await caOnFile(t);
  vi.setSystemTime(new Date("2026-11-20T16:36:00Z"));
  return true;
}

export const DEC8_HR_PRIOR_ACTIONS_ONLY_LISTED_CASES: ReplayCase[] = [
  {
    id: "dec8-hr-prior-actions-remove-all-only-list",
    title: "\"under prior coaching remove all and only list JBA Policy Manual 9-1-25\": Prior actions hold the manual only, the CA on file (10/20/2026) is taken off, and Create saves it so",
    report: REPORT,
    status: { open: "PRIOR_ACTIONS_ONLY_STATED_ENABLED is off in production: the forms on file are added back beside the manual" },
    fixFlags: ["PRIOR_ACTIONS_ONLY_STATED_ENABLED"],
    async run(t) {
      if (!(await start(t))) return;
      const loop = model("remove all and only list");
      t.loopModel!(loop);
      const thread = t.thread();
      await thread.say(T[0]!);
      expect(priorOf(loop), "T1's card does not hold the CA on file (the case proves nothing)").toMatch(/10\/20\/2026/);
      const reply = await thread.say(T[1]!);
      expect(priorOf(loop), `the manual is not on the card:\n${reply.content}`).toMatch(/09\/01\/2025/);
      expect(priorOf(loop), `"remove all" left the CA on file on the card:\n${reply.content}`).not.toMatch(/10\/20\/2026/);
      const id = await thread.create();
      expect(JSON.stringify(t.values(id)), "the saved form kept the CA on file").not.toMatch(/10\/20\/2026/);
    },
  },
  {
    id: "dec8-hr-prior-actions-control-no-quote-keeps-on-file",
    title: "Control: a prior step given without the manager's words saying the list is replaced (no prior_actions_only_evidence) keeps the CA on file beside it",
    report: REPORT,
    status: "fixed",
    fixFlags: ["PRIOR_ACTIONS_ONLY_STATED_ENABLED"],
    async run(t) {
      if (!(await start(t))) return;
      const loop = model(null);
      t.loopModel!(loop);
      const thread = t.thread();
      await thread.say(T[0]!);
      await thread.say(T[1]!);
      expect(priorOf(loop)).toMatch(/09\/01\/2025/);
      expect(priorOf(loop)).toMatch(/10\/20\/2026/);
    },
  },
];
