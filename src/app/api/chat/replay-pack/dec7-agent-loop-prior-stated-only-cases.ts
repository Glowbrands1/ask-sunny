import { expect, vi } from "vitest";

import { KEARNEY, STAFF, type ReplayCase, type ReplayContext } from "./cases";
import { evidenceFrom, lastResult, loopStandIn, type LoopDecision, type LoopView } from "./loop-stand-in";

/**
 * ============================================================================
 * PRIOR ACTIONS ARE WHAT THE MANAGER TYPED; THE FORMS ON FILE ARE A QUESTION (Pau, 7 Dec 2026)
 * ============================================================================
 *
 * The district manager who approves forms was still hand-fixing drafts. Pau's decision, word for word: "when a manager
 * types prior actions ("previous coaching: ..."), ONLY those go on the card. Never add forms-on-file on top of them.
 * Instead, ask one short question like 'There's also a written CA from Oct 12 on file — add it?' This overrides my Nov 26
 * rule to auto-add on-file forms." And: "'Remove everything listed as on file' must clear on-file items, and the reply
 * must say what is now on the card." Live, PRIOR_ON_FILE_ON_CARD_ENABLED put every form on file back on each new card.
 *
 * PRIOR_STATED_ONLY_ENABLED and ON_FILE_REMOVE_CLEARS_ENABLED (default off) fix them. The person is invented (Remy
 * Calder, the pack's roster); her Written CA on file is dated 10/12/2026.
 */

const REPORT = "Pau, 7 Dec 2026 (district manager hand-fixing drafts): \"when a manager types prior actions (\"previous coaching: ...\"), ONLY those go on the card. Never add forms-on-file on top of them\" and \"Remove everything listed as on file must clear on-file items, and the reply must say what is now on the card\"";
const offline = process.env.AGENT_LOOP_LIVE !== "1";
const ACCOUNT = "Remy Calder was late to open the salon on 11/20.";

/** A finalized Written CA on file for Remy Calder, dated 10/12/2026. */
async function writtenCaOnFile(t: ReplayContext): Promise<void> {
  vi.setSystemTime(new Date("2026-10-12T15:00:00Z"));
  t.loopModel!(loopStandIn((view): LoopDecision => (lastResult(view, "propose_form")
    ? { text: "Here's the card." }
    : { tool: "propose_form", input: { template_key: "dpoa", employee_id: "e-2", what_happened: "Remy Calder was late to open the salon.", incident_date: "2026-10-12", warning_level: "written", level_evidence: evidenceFrom(view, "written warning") } })));
  const setup = t.thread();
  await setup.say("ca for remy calder, she was late to open on 10/12, written warning");
  const id = await setup.create();
  Object.assign(t.forms().find((row) => row.id === id)!, { status: "finalized", form_date: "2026-10-12" });
}

type Proposed = { card?: { prior_actions?: string | null }; facts?: { prior_on_file?: { ask_exactly?: string }; on_file_removed?: { say_exactly?: string } } } | null;

/** The latest propose_form result of the run (the card the manager sees). */
const lastProposed = (stand: { views: LoopView[] }) => (stand.views.flatMap((view) => view.results.filter((result) => result.tool === "propose_form")).at(-1)?.output ?? null) as Proposed;
const priorOf = (stand: { views: LoopView[] }) => lastProposed(stand)?.card?.prior_actions ?? "";

/** The stand-in model: proposes the card with `priorFor(said)` as prior_actions, then replies with the tool's exact lines. */
const model = (priorFor: (said: string) => string | null) => loopStandIn((view): LoopDecision => {
  const said = view.turns.filter((turn) => turn.role === "user" && (turn.messageIds?.length ?? 0) > 0).at(-1)?.text ?? "";
  const proposed = lastResult(view, "propose_form") as Proposed;
  if (proposed) {
    const lines = [proposed.facts?.on_file_removed?.say_exactly, `**Prior actions:** ${proposed.card?.prior_actions ?? ""}`, proposed.facts?.prior_on_file?.ask_exactly].filter(Boolean);
    return { text: `Here's the Corrective Action Form for **Remy**.\n\n${lines.join("\n\n")}` };
  }
  const prior = priorFor(said);
  return { tool: "propose_form", input: { template_key: "dpoa", employee_id: "e-2", what_happened: ACCOUNT, incident_date: "2026-11-20", ...(prior ? { prior_actions: prior } : {}) } };
});

const loopCase = (id: string, title: string, flag: string, run: (t: ReplayContext) => Promise<void>): ReplayCase => ({
  id,
  title,
  report: REPORT,
  // Changed on purpose: PRIOR_STATED_ONLY_ENABLED is on in production since 11 Dec 2026 (owner: "go do it", after the HR chat audit); ON_FILE_REMOVE_CLEARS_ENABLED is still off there.
  status: flag === "PRIOR_STATED_ONLY_ENABLED" ? "fixed" : { open: `${flag} is off in production` },
  fixFlags: ["AGENT_LOOP_ENABLED", flag],
  async run(t) {
    if (!t.loopOn?.() || !offline) return;
    t.directory([...STAFF]);
    t.as("salon_director", KEARNEY);
    await writtenCaOnFile(t);
    vi.setSystemTime(new Date("2026-11-21T18:00:00Z"));
    await run(t);
  },
});

const STATED = "ca for remy calder, she was late to open on 11/20. previous coaching: verbal CA 11/01/26";

export const DEC7_AGENT_LOOP_PRIOR_STATED_ONLY_CASES: ReplayCase[] = [
  loopCase("dec7-prior-stated-only-no-on-file-on-top", "\"previous coaching: verbal CA 11/01/26\": Prior actions hold that step only, and the reply asks once about the Written CA on file (10/12/2026)", "PRIOR_STATED_ONLY_ENABLED", async (t) => {
    const stand = model((said) => (said === STATED ? "Verbal CA — 11/01/2026" : null));
    t.loopModel!(stand);
    const thread = t.thread();
    const reply = await thread.say(STATED);
    expect(priorOf(stand), `the stated step is not on the card:\n${reply.content}`).toMatch(/11\/01\/2026/);
    expect(priorOf(stand), `the CA on file was added on top of the manager's own steps:\n${reply.content}`).not.toMatch(/10\/12\/2026/);
    expect(lastProposed(stand)?.facts?.prior_on_file?.ask_exactly, "the forms on file are not asked about").toBe("There's also a Written CA from 10/12/2026 on file — add it?");
    expect(reply.content).toContain("There's also a Written CA from 10/12/2026 on file — add it?");
    const id = await thread.create();
    const saved = JSON.stringify(t.values(id));
    expect(saved, saved).toMatch(/11\/01\/2026/);
    expect(saved, `the saved form holds the CA on file nobody accepted:\n${saved}`).not.toMatch(/10\/12\/2026/);
  }),
  loopCase("dec7-on-file-remove-clears-and-says-what-is-left", "\"Remove everything listed as on file\": the CA on file leaves Prior actions, stays off on the next card, and the reply says Prior actions is now blank", "ON_FILE_REMOVE_CLEARS_ENABLED", async (t) => {
    const stand = model(() => null);
    t.loopModel!(stand);
    const thread = t.thread();
    await thread.say("ca for remy calder, she was late to open on 11/20");
    // Today's 26 Nov rule (PRIOR_ON_FILE_ON_CARD_ENABLED, on): the form on file is on the first card.
    expect(priorOf(stand), "the first card does not hold the CA on file (PRIOR_ON_FILE_ON_CARD_ENABLED)").toMatch(/10\/12\/2026/);
    const reply = await thread.say("Remove everything listed as on file");
    expect(priorOf(stand), `"Remove everything listed as on file" left the CA on file on the card:\n${reply.content}`).not.toMatch(/10\/12\/2026/);
    expect(reply.content, "the reply does not say what is on the card now").toContain("Prior actions is now blank.");
    await thread.say("she clocked in at 9:20");
    expect(priorOf(stand), "the next card put the removed CA on file back").not.toMatch(/10\/12\/2026/);
    const id = await thread.create();
    const saved = JSON.stringify(t.values(id));
    expect(saved, `the saved form holds the removed CA on file:\n${saved}`).not.toMatch(/10\/12\/2026/);
  }),
  loopCase("dec7-on-file-remove-keeps-the-managers-steps", "\"take the on file ones off\" with a step the manager typed: that step stays, and the reply names it", "ON_FILE_REMOVE_CLEARS_ENABLED", async (t) => {
    const stand = model((said) => (/verbal CA 11\/01/i.test(said) ? "Verbal CA — 11/01/2026" : /on file/i.test(said) ? "Verbal CA — 11/01/2026" : null));
    t.loopModel!(stand);
    const thread = t.thread();
    await thread.say("ca for remy calder, she was late to open on 11/20, she had a verbal CA 11/01/26");
    const reply = await thread.say("take the on file ones off please");
    expect(priorOf(stand), reply.content).toMatch(/11\/01\/2026/);
    expect(priorOf(stand), reply.content).not.toMatch(/10\/12\/2026/);
    expect(reply.content).toMatch(/Prior actions now: Verbal CA — 11\/01\/2026/);
  }),
];
