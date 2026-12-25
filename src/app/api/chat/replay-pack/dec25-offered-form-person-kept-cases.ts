import { expect, vi } from "vitest";

import { STAFF, type ReplayCase, type ReplayContext } from "./cases";
import { lastResult, loopStandIn, type LoopDecision, type LoopView } from "./loop-stand-in";

/**
 * ============================================================================
 * SUNNY OFFERS A FORM FOR SOMEONE, THE MANAGER SAYS YES: IT IS NOT ASKED WHO IT IS FOR (production chat, 24 Dec 2026)
 * ============================================================================
 *
 * A regional manager built a training plan for <P>, then gave its details, naming <P>'s trainer and district manager
 * (both on the roster). Sunny offered "I can start the **SDIT EPP** for <P> now … Want me to put that draft together?",
 * the manager said "sure, lets see what that looks like", and the reply was "Who is this SDIT EPP for?". The trainer's
 * name had ended <P>'s request (CARD_PERSON_THIS_REQUEST_ENABLED), so propose_form refused <P> twice, person_not_named.
 * The words are the manager's; the people are the pack's invented ones.
 */
const REPORT = "Daily scan, 25 Dec 2026: a manager accepts Sunny's offer of the SDIT EPP for the person the chat is about, and is asked who it is for";
const EVERY_SALON = { level: "global", primaryAreaId: null, alsoCoversAreaIds: [] };
const FORM = "SDIT EPP";
const REMY = "e-2";
const WREN = "Wren Tallis";
const DETAILS = "testing this output, start date january 4th. , tsd training will be with juno paxton, lets say the training will take place at 27th street location for all weeks, dm would be rowan kestrel in this instance,";
const offerFor = (who: string) => `The training plan itself isn't a card in the forms library. If you want something on file, I can start the **${FORM}** for ${who} now, using what we've worked out (TSD Juno Paxton, DM Rowan Kestrel, start Jan 4). Want me to put that draft together?`;
const said = (view: LoopView) => view.turns.filter((turn) => turn.role === "user").length;

/** The live model's replies up to the offer; then it proposes the form for `person`, as the live one did. */
function chat(t: ReplayContext, input: { offer: string; person: Record<string, unknown> }) {
  vi.setSystemTime(new Date("2026-12-24T01:47:51Z"));
  t.directory([...STAFF]);
  t.as("regional_manager", EVERY_SALON);
  t.loopModel!(loopStandIn((view): LoopDecision => {
    if (said(view) < 4) return { text: "Here's the training plan." };
    if (said(view) === 4) return { text: input.offer };
    const result = lastResult(view, "propose_form");
    if (result) return { text: typeof result.ask_exactly === "string" ? result.ask_exactly : "Here's the SDIT EPP." };
    return { tool: "propose_form", input: { template_key: "sdit-epp", ...input.person } };
  }));
  return t.thread();
}

async function upToTheOffer(thread: ReturnType<ReplayContext["thread"]>, who: string) {
  await thread.say("help me put together a training plan");
  await thread.say(`${who}, moving into a SDIT role,`);
  await thread.say(DETAILS);
  await thread.say("i think this looks good for a test.  what does the draft look like");
}

const replay = (id: string, title: string, run: (t: ReplayContext) => Promise<void>): ReplayCase => ({
  id,
  title,
  report: REPORT,
  status: "fixed",
  async run(t) {
    if (!t.loopOn?.() || process.env.AGENT_LOOP_LIVE === "1") return;
    await run(t);
  },
});

export const DEC25_OFFERED_FORM_PERSON_KEPT_CASES: ReplayCase[] = [
  replay("dec25-offered-form-accepted-keeps-person", "\"sure, lets see what that looks like\" to Sunny's offer of the SDIT EPP for Remy: the card for Remy Calder, never \"Who is this SDIT EPP for?\"", async (t) => {
    const thread = chat(t, { offer: offerFor("Remy"), person: { employee_id: REMY } });
    await upToTheOffer(thread, "remy calder");
    const reply = await thread.say("sure, lets see what that looks like");
    expect(reply.content).not.toMatch(/Who is this/);
    expect(thread.proposal, reply.content).toMatchObject({ templateKey: "sdit-epp", employeeName: "Remy Calder" });
  }),
  replay("dec25-offered-form-accepted-keeps-typed-name", "The same with the model passing the name, not the id", async (t) => {
    const thread = chat(t, { offer: offerFor("Remy"), person: { employee_name: "Remy Calder" } });
    await upToTheOffer(thread, "remy calder");
    const reply = await thread.say("sure, lets see what that looks like");
    expect(thread.proposal, reply.content).toMatchObject({ templateKey: "sdit-epp", employeeName: "Remy Calder" });
  }),
  replay("dec25-offered-form-accepted-keeps-off-roster-person", `The same for ${WREN}, who is not on the staff list`, async (t) => {
    const thread = chat(t, { offer: offerFor("Wren"), person: { employee_name: WREN } });
    await upToTheOffer(thread, WREN.toLowerCase());
    const reply = await thread.say("sure, lets see what that looks like");
    expect(reply.content).not.toMatch(/Who is this/);
    expect(thread.proposal, reply.content).toMatchObject({ templateKey: "sdit-epp", employeeName: WREN });
  }),
  replay("dec25-offered-form-other-person-still-asked", "Control: Sunny offered Remy's form and the model proposes it for Marnie, whom nobody named: no card, who is it for", async (t) => {
    const thread = chat(t, { offer: offerFor("Remy"), person: { employee_id: "e-1" } });
    await upToTheOffer(thread, "remy calder");
    const reply = await thread.say("sure, lets see what that looks like");
    expect(thread.proposal ?? null).toBeNull();
    expect(reply.content).toMatch(/Who is this SDIT EPP for\?/);
  }),
  replay("dec25-offered-form-named-only-by-sunny-still-asked", "Control: Sunny's offer names someone the manager never did: no card, who is it for", async (t) => {
    const thread = chat(t, { offer: offerFor("Marnie"), person: { employee_id: "e-1" } });
    await upToTheOffer(thread, "remy calder");
    const reply = await thread.say("sure, lets see what that looks like");
    expect(thread.proposal ?? null).toBeNull();
    expect(reply.content).toMatch(/Who is this SDIT EPP for\?/);
  }),
  replay("dec25-offered-form-answer-names-someone-else-still-asked", "Control: the answer to Remy's offer names Juno Paxton, and the model still proposes Remy: no card for Remy", async (t) => {
    const thread = chat(t, { offer: offerFor("Remy"), person: { employee_id: REMY } });
    await upToTheOffer(thread, "remy calder");
    const reply = await thread.say("sure, but lets do juno paxton first");
    expect(thread.proposal ?? null, reply.content).toBeNull();
    expect(reply.content).toMatch(/Who is this SDIT EPP for\?/);
  }),
  replay("dec25-offered-form-named-before-the-last-card-still-asked", "Control: Remy was named before a card made for Juno, which ended that request: Sunny's later offer alone does not seat Remy", async (t) => {
    vi.setSystemTime(new Date("2026-12-24T01:47:51Z"));
    t.directory([...STAFF]);
    t.as("regional_manager", EVERY_SALON);
    t.loopModel!(loopStandIn((view): LoopDecision => {
      if (said(view) === 1) return { text: "Here's the training plan." };
      if (said(view) === 3) return { text: offerFor("Remy") };
      const result = lastResult(view, "propose_form");
      if (result) return { text: typeof result.ask_exactly === "string" ? result.ask_exactly : "Here's the form." };
      return { tool: "propose_form", input: { template_key: "sdit-epp", employee_id: said(view) === 2 ? "e-3" : REMY } };
    }));
    const thread = t.thread();
    await thread.say("help me put together a training plan for remy calder");
    const card = await thread.say("start the SDIT EPP for juno paxton");
    expect(card.formProposal?.employeeName, card.content).toBe("Juno Paxton");
    await thread.say("looks good for a test");
    const reply = await thread.say("sure, lets see what that looks like");
    expect(reply.formProposal ?? null, reply.content).toBeNull();
    expect(reply.content).toMatch(/Who is this SDIT EPP for\?/);
  }),
  replay("dec25-form-asked-with-no-offer-still-asked", "Control: no offer from Sunny, the trainer named since: \"start the form\" still asks who it is for", async (t) => {
    const thread = chat(t, { offer: "That plan is ready to use.", person: { employee_id: REMY } });
    await upToTheOffer(thread, "remy calder");
    const reply = await thread.say("start the sdit epp");
    expect(thread.proposal ?? null, reply.content).toBeNull();
    expect(reply.content).toMatch(/Who is this SDIT EPP for\?/);
  }),
];
