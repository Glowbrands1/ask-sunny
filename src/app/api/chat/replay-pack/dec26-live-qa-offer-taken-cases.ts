import { expect, vi } from "vitest";

import { STAFF, type ReplayCase, type ReplayContext } from "./cases";
import { lastResult, loopStandIn, type LoopDecision, type LoopView } from "./loop-stand-in";

/**
 * ============================================================================
 * THE OFFER IS TAKEN, AND THE CARD OPENS WITH THE TRAINER AND DM ON IT (live QA of the 24 Dec 2026 chat, 26 Dec 2026)
 * ============================================================================
 *
 * The real model played the manager's chat. "sure, lets see what that looks like" was read as "look like <C>'s form", so
 * a card that named <P>'s trainer or district manager was refused ("<C>'s form is only the format"); and an offer worded
 * another way ("I can start the … for <P> with these dates and names.") was not seen as one, so the manager was asked who
 * it is for. The words are the manager's and the live replies'; the people are the pack's invented ones.
 */
const REPORT = "Live QA, 26 Dec 2026: a yes to the EPP offer opened no card, dropped the trainer and DM, or asked who it is for";
const EVERY_SALON = { level: "global", primaryAreaId: null, alsoCoversAreaIds: [] };
const KEY = "sdit-epp";
const REMY = "e-2";
const DETAILS = "testing this output, start date january 4th. , tsd training will be with juno paxton, lets say the training will take place at 27th street location for all weeks, dm would be rowan kestrel in this instance,";
const ACCOUNT = "Remy is moving into a SDIT role, starting January 4, 2027. Training will be with Juno Paxton. The DM is Rowan Kestrel.";
/** The live reply, which ends or words its offer in a way `replyOffersFormFor` does not read. */
const LIVE_OFFER = "Want this on a form? I can start the **SDIT EPP** for Remy Calder with these dates and names.";
const READ_OFFER = "I can start the **SDIT EPP** for Remy now. Want me to put that draft together?";
const said = (view: LoopView) => view.turns.filter((turn) => turn.role === "user").length;

function chat(t: ReplayContext, input: { offer: string; record?: string; propose?: string; account?: string; cite?: boolean }) {
  vi.setSystemTime(new Date("2026-12-24T01:47:51Z"));
  t.directory([...STAFF]);
  t.as("regional_manager", EVERY_SALON);
  const seen: LoopView[] = [];
  t.loopModel!(loopStandIn((view): LoopDecision => {
    seen.push(view);
    if (said(view) < 3) return { text: "Here's the training plan." };
    if (said(view) === 3) {
      if (input.record && !lastResult(view, "offer_form")) return { tool: "offer_form", input: { template_key: KEY, employee_id: input.record } };
      return { text: input.offer };
    }
    const result = lastResult(view, "propose_form");
    if (result) return { text: typeof result.ask_exactly === "string" ? result.ask_exactly : "Here's the SDIT EPP." };
    const details = view.turns.find((turn) => turn.role === "user" && turn.text.includes("start date january 4th"));
    return { tool: "propose_form", input: { ...(input.cite ? { request_evidence: [{ message_id: details!.messageIds!.at(-1)!, quote: "start date january 4th" }] } : {}), template_key: KEY, employee_id: input.propose ?? REMY, incident_date: "2027-01-04", what_happened: input.account ?? ACCOUNT } };
  }));
  return { thread: t.thread(), seen };
}

async function upToTheOffer(thread: ReturnType<ReplayContext["thread"]>) {
  await thread.say("help me put together a training plan");
  await thread.say("remy calder, moving into a SDIT role,");
  await thread.say(DETAILS);
}

const refusals = (seen: readonly LoopView[]) => seen.map((view) => lastResult(view, "propose_form")?.reason_code).filter(Boolean);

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

export const DEC26_LIVE_QA_OFFER_TAKEN_CASES: ReplayCase[] = [
  replay("dec26-looks-like-is-not-a-format", "\"sure, lets see what that looks like\": the card opens the first time, with the trainer and DM on it, and the form Create saves is dated today", async (t) => {
    const { thread, seen } = chat(t, { offer: READ_OFFER });
    await upToTheOffer(thread);
    const reply = await thread.say("sure, lets see what that looks like");
    expect(refusals(seen)).toEqual([]);
    expect(thread.proposal, reply.content).toMatchObject({ templateKey: KEY, employeeName: "Remy Calder" });
    const card = JSON.stringify(lastResult(seen.at(-1)!, "propose_form"));
    expect(card).toContain("Juno Paxton");
    expect(card).toContain("Rowan Kestrel");
    const id = await thread.create();
    const row = t.forms().find((form) => form.id === id);
    expect(row?.form_date, "dated the day it is written, never the training's start date").toBe("2026-12-23");
  }),
  replay("dec26-plan-start-date-never-a-past-year", "The model writes \"January 4, 2026\" for \"january 4th\": the card never holds the past year, and the model is told the next one", async (t) => {
    const { thread, seen } = chat(t, { offer: READ_OFFER, account: ACCOUNT.replace("2027", "2026") });
    await upToTheOffer(thread);
    const reply = await thread.say("sure, lets see what that looks like");
    expect(thread.proposal, reply.content).toMatchObject({ templateKey: KEY, employeeName: "Remy Calder" });
    const card = JSON.stringify(lastResult(seen.at(-1)!, "propose_form"));
    expect(card).not.toContain("January 4, 2026");
    expect(card).toContain("2027-01-04");
    expect(JSON.stringify(seen.at(-1)), "every turn is told the day it is, for a plan written in the chat").toContain("still to come, it is 2027-01-04");
  }),
  replay("dec26-plan-details-left-off-are-asked-for", "The model proposes the card with no plan on it: it is told to put the details the manager gave on it", async (t) => {
    const { thread, seen } = chat(t, { offer: READ_OFFER, account: "" });
    await upToTheOffer(thread);
    await thread.say("sure, lets see what that looks like");
    expect(JSON.stringify(lastResult(seen.at(-1)!, "propose_form"))).toContain("plan_details_missing");
  }),
  replay("dec26-details-message-naming-the-trainer-is-cited", "The model cites the manager's message with the plan's details, which names the trainer: it is Remy's request, and the card opens", async (t) => {
    const { thread, seen } = chat(t, { offer: READ_OFFER, cite: true });
    await upToTheOffer(thread);
    const reply = await thread.say("i think this looks good for a test.  what does the draft look like");
    expect(refusals(seen)).toEqual([]);
    expect(thread.proposal, reply.content).toMatchObject({ templateKey: KEY, employeeName: "Remy Calder" });
  }),
  replay("dec26-details-cited-but-the-answer-names-someone-else", "Control: the same message cited, and the answer names Juno Paxton: no card for Remy", async (t) => {
    const { thread } = chat(t, { offer: READ_OFFER, cite: true });
    await upToTheOffer(thread);
    const reply = await thread.say("sure, but lets do juno paxton first");
    expect(thread.proposal ?? null, reply.content).toBeNull();
  }),
  replay("dec26-recorded-offer-any-wording", "The live reply's own wording of the offer, saved by offer_form: the next message makes Remy's card, never \"Who is this\"", async (t) => {
    const { thread } = chat(t, { offer: LIVE_OFFER, record: REMY });
    await upToTheOffer(thread);
    const reply = await thread.say("i think this looks good for a test.  what does the draft look like");
    expect(reply.content).not.toMatch(/Who is this/);
    expect(thread.proposal, reply.content).toMatchObject({ templateKey: KEY, employeeName: "Remy Calder" });
  }),
  replay("dec26-recorded-offer-answer-names-someone-else", "Control: the answer names Juno Paxton: Remy's recorded offer does not seat Remy", async (t) => {
    const { thread } = chat(t, { offer: LIVE_OFFER, record: REMY });
    await upToTheOffer(thread);
    const reply = await thread.say("sure, but lets do juno paxton first");
    expect(thread.proposal ?? null, reply.content).toBeNull();
    expect(reply.content).toMatch(/Who is this/);
  }),
  replay("dec26-recorded-offer-for-someone-never-named", "Control: a recorded offer for Marnie, whom the manager never named, seats nobody", async (t) => {
    const { thread } = chat(t, { offer: LIVE_OFFER, record: "e-1", propose: "e-1" });
    await upToTheOffer(thread);
    const reply = await thread.say("sure, lets see what that looks like");
    expect(thread.proposal ?? null, reply.content).toBeNull();
    expect(reply.content).toMatch(/Who is this/);
  }),
  replay("dec26-another-persons-form-as-the-format-still-kept-off", "Control: \"it needs to look like juno paxtons\": Juno's name is still refused on Remy's card", async (t) => {
    const { thread, seen } = chat(t, { offer: READ_OFFER, account: "Remy is moving into a new role. Juno Paxton did well in it." });
    await upToTheOffer(thread);
    await thread.say("start the SDIT EPP for remy calder, it needs to look like juno paxtons");
    expect(refusals(seen)).toContain("right_person");
    expect(thread.proposal ?? null).toBeNull();
  }),
];
