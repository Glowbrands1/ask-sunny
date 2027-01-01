import { expect, vi } from "vitest";

import { KEARNEY, STAFF, TWO_SALONS, type DirectoryRow, type ReplayAnswer, type ReplayCase, type ReplayContext } from "./cases";
import { evidenceFrom, headingWith, lastResult, loopStandIn, type LoopDecision, type LoopView } from "./loop-stand-in";

/**
 * ============================================================================
 * "THE SAME TYPE OF COACHING", A COACHING STILL TO BE GIVEN, AND A CHAT THAT COULD NOT ANSWER (daily scan, 31 Dec 2026)
 * ============================================================================
 *
 * Port from the sibling app: two production chats of one manager there, 30 Dec 2026 (same code here). The words are theirs as typed; every name is invented.
 *
 * COACHING. After one person's Coaching card: "I need to do the same type of coaching for <P> but she is the assistant over
 * Kearney". The model passed no account, so the card waited for one, while its reply wrote "**Details of Coaching:** …"
 * as if the card held it. "yes", "DM and <P> will review how to do WER's …" and "i will do this tomorrow" each got
 * "There's no Create button on this card yet: tell me what happened, and I'll add it." with no tool called.
 *
 * EXIT. With the exit draft open the reply was one line: "<P>'s last day worked is now saved as 12/27/2026. Just
 * confirming: …". The history leaves card lines out of an earlier reply, "Last Day Worked" is a card label, so the whole
 * reply became an empty message, which the API refuses: "correct" and every later message got "Sunny could not produce
 * an answer." (`loop-stand-in.ts` now refuses an empty message too.) On the turn before, the model's two tries to tick how
 * she left were refused (an option's key as the field, then its label as the value) with nothing saying what a tick takes.
 */
const REPORT = "Daily scan, 31 Dec 2026: \"There's no Create button on this card yet\" three times for a coaching, and \"Sunny could not produce an answer.\" four times on an exit form";
const FIRST: DirectoryRow = { id: "e-dec31-odalys-verrick", firstName: "Odalys", lastName: "Verrick", preferredFirstName: null, employmentStatus: "active", salonIds: ["loc-0307"], positionName: "Salon Director" };
const SECOND: DirectoryRow = { id: "e-dec31-merrin-tolliver", firstName: "Merrin", lastName: "Tolliver", preferredFirstName: null, employmentStatus: "active", salonIds: ["loc-0309"], positionName: "Assistant Salon Director" };
const LEAVER: DirectoryRow = { id: "e-dec31-brisa-calloway-roe", firstName: "Brisa", lastName: "Calloway Roe", preferredFirstName: null, employmentStatus: "active", salonIds: ["loc-0309"], positionName: "Tanning Consultant" };

const ASK_FIRST = "create a coaching form of going over Weekly employee reviews for Odalys Verrick";
const TOLD_FIRST = "yes we just went over how to do them and it is a weekly expectation";
const SAME = "I need to do the same type of coaching for Merrin Tolliver but she is the assistant over Kearney";
const PLANNED = "DM and Merrin will review how to do WER's and that this is a weekly expectation";
const TOMORROW = "i will do this tomorrow";
const FIRST_ACCOUNT = "Odalys and the manager went over how to do weekly employee reviews, which is a weekly expectation.";
const SECOND_ACCOUNT = "Going over how to do weekly employee reviews, which is a weekly expectation.";
const PLANNED_ACCOUNT = "DM and Merrin will review how to do WER's and that this is a weekly expectation.";
const NO_CREATE = /There's no Create button on this card yet/;
/** The app's own line, as the model is told to write it (its system prompt gives it). */
const waitingLine = (view: LoopView) => /There's no Create button on this card yet: [^"\n]*/.exec(view.system)?.[0] ?? "";
const noted = (view: LoopView) => view.turns.at(-1)?.text.includes("[app check]") ?? false;

const loopOnly = (replay: Omit<ReplayCase, "run"> & { run: (t: ReplayContext) => Promise<void> }): ReplayCase => ({
  ...replay,
  async run(t) {
    /* Stand-ins replay the model's turns: they prove what the app hands back and saves, never a live model's wording. */
    if (!t.loopOn?.() || process.env.AGENT_LOOP_LIVE === "1") return;
    await replay.run(t);
  },
});

const card = (view: LoopView, person: DirectoryRow, extra: Record<string, unknown> = {}, back = 0): LoopDecision => ({
  tool: "propose_form",
  input: { template_key: "coaching", employee_id: person.id, person_evidence: evidenceFrom(view, person.firstName, back), policy: headingWith(view, /conduct/i), ...extra },
});
/** The second person's card, asked for in this message (production's call had these words too). */
const newCard = (view: LoopView, extra: Record<string, unknown> = {}) => card(view, SECOND, { new_form_evidence: evidenceFrom(view, "the same type of coaching for Merrin Tolliver"), ...extra });
const issueOf = (reply: ReplayAnswer) => (reply.formProposal as { issue?: string } | null | undefined)?.issue ?? null;

/** The first person's card, with its account. */
async function firstCard(t: ReplayContext) {
  vi.setSystemTime(new Date("2026-12-30T20:53:00Z"));
  t.directory([...STAFF, FIRST, SECOND]);
  t.as("salon_director", TWO_SALONS);
  const thread = t.thread();
  t.loopModel!(loopStandIn((view) => (lastResult(view, "propose_form") ? { text: "Here's the Coaching Form for **Odalys**." } : card(view, FIRST, { topic: "Going over Weekly employee reviews", topic_evidence: evidenceFrom(view, "going over Weekly employee reviews") }))));
  await thread.say(ASK_FIRST);
  t.loopModel!(loopStandIn((view) => (lastResult(view, "propose_form") ? { text: `Here's the Coaching Form for **Odalys**.\n\n**Details of Coaching:** ${FIRST_ACCOUNT}` } : card(view, FIRST, { what_happened: FIRST_ACCOUNT }, 1))));
  const told = await thread.say(TOLD_FIRST);
  expect(told.formProposal?.supportsInlineDraft, "the first card is ready").toBe(true);
  return thread;
}

/** The second person's card as production had it: no account, though the reply says it has one. The hint is not taken, and the card is still made. */
async function waitingCard(t: ReplayContext) {
  const thread = await firstCard(t);
  t.loopModel!(loopStandIn((view) => (lastResult(view, "propose_form") ? { text: "Here's the Coaching Form for **Merrin**." } : newCard(view))));
  const reply = await thread.say(SAME);
  expect(reply.formProposal?.supportsInlineDraft).toBe(false);
  return { thread, reply };
}

/** A later turn as production had it: words only, no tool; the app's check is what gets the card made. */
function wordsFirst(account: string, back: number, words: (view: LoopView) => string) {
  return loopStandIn((view) => {
    if ((lastResult(view, "propose_form") as { card?: unknown } | null)?.card) return { text: "Here's the Coaching Form for **Merrin**. The card above is ready." };
    return noted(view) ? card(view, SECOND, { what_happened: account }, back) : { text: words(view) };
  });
}

const EXIT_REPLY = "Brisa's last day worked is now saved as 12/27/2026. Just confirming: Brisa Calloway Roe gave a two-week notice but the company is accepting it effective immediately, so Brisa Calloway Roe won't work the notice out.";
const LAST_DAY = "last day work was 12/27/2026 she put in a two week notice but we are accepting her resignation effective immediately";
/*
 * Changed on purpose (QA on Ask Bubbles production, 1 Jan 2027): LAST_DAY and AGAIN say the company accepted the notice
 * effective immediately, which now decides the boxes itself (`jan1-accepted-notice-and-carried-salon-cases.ts`). The cases
 * about how a tick is SENT use words that leave the box to the model.
 */
const TICK_IT = "update how brisa left on the form";
const AGAIN = "brisa is not finishing her two weeks because we are accepting it effective immediately";

/** The exit draft, open, with nothing but the person on it. */
async function exitDraft(t: ReplayContext) {
  vi.setSystemTime(new Date("2026-12-30T21:13:00Z"));
  t.directory([...STAFF, LEAVER]);
  t.as("salon_director", KEARNEY);
  const thread = t.thread();
  t.loopModel!(loopStandIn((view) => (lastResult(view, "propose_form")
    ? { text: "Here's the Employee Exit Form for **Brisa Calloway Roe**.\n\nLast day worked isn't set; tell me the date." }
    : { tool: "propose_form", input: { template_key: "stc-exit", employee_id: LEAVER.id, person_evidence: evidenceFrom(view, "Brisa Calloway Roe"), exit_type: "resignation", exit_evidence: { ...evidenceFrom(view, "exit form for Brisa Calloway Roe"), kind: "asks_for_exit_form" } } })));
  await thread.say("okay exit form for Brisa Calloway Roe");
  const id = await thread.create();
  return { thread, id };
}
const ticked = (t: ReplayContext, id: string) => ((t.rows?.("form_instance_values") ?? []).find((row) => row.instance_id === id && row.field_key === "resignation_type")?.checked ?? []) as string[];

/** One edit_form call with these values, then the reply; the last result is kept. */
function editing(id: string, values: Record<string, string>) {
  const seen: { result: Record<string, unknown> | null } = { result: null };
  const model = loopStandIn((view) => {
    const result = lastResult(view, "edit_form");
    if (result) {
      seen.result = result;
      return { text: "Saved how Brisa left on the form." };
    }
    return { tool: "edit_form", input: { instance_id: id, values } };
  });
  return { model, seen };
}

export const DEC31_PLANNED_COACHING_AND_EXIT_SAVED_CASES: ReplayCase[] = [
  loopOnly({
    id: "dec31-same-type-of-coaching-carries-the-account",
    title: `"${SAME}": a card proposed with no account says the earlier card has one, and is made ready with it`,
    report: REPORT,
    status: "fixed",
    async run(t) {
      const thread = await firstCard(t);
      const model = loopStandIn((view) => {
        const result = lastResult(view, "propose_form") as { card?: { observation?: string | null }; facts?: { earlier_card_account?: unknown } } | null;
        if (!result) return newCard(view);
        if (result.facts?.earlier_card_account) return newCard(view, { what_happened: SECOND_ACCOUNT, same_card_evidence: { ...evidenceFrom(view, "the same type of coaching"), kind: "same_form" } });
        return { text: "Here's the Coaching Form for **Merrin**." };
      });
      t.loopModel!(model);
      const reply = await thread.say(SAME);
      expect(issueOf(reply)).toBe(SECOND_ACCOUNT);
      expect(reply.formProposal?.supportsInlineDraft).toBe(true);
      expect(reply.content).not.toMatch(NO_CREATE);
      expect(await thread.create()).toBeTruthy();
    },
  }),
  loopOnly({
    id: "dec31-reply-never-reads-back-an-account-the-card-lacks",
    title: "A card with no account, and a reply that writes \"**Details of Coaching:** …\": it goes back, and the account is put on the card",
    report: REPORT,
    status: "fixed",
    async run(t) {
      const thread = await firstCard(t);
      t.loopModel!(loopStandIn((view) => {
        if (noted(view) && !view.results.some((result) => (result.output as { card?: { observation?: string | null } }).card?.observation)) return newCard(view, { what_happened: SECOND_ACCOUNT });
        return (lastResult(view, "propose_form") as { card?: unknown } | null)?.card ? { text: `Here's the Coaching Form for **Merrin**.\n\n**Details of Coaching:** ${SECOND_ACCOUNT}\n\n**Policy:** Standards of Conduct Policy, JBA Policy Manual p.12` } : newCard(view);
      }));
      const reply = await thread.say(SAME);
      expect(issueOf(reply), reply.content).toBe(SECOND_ACCOUNT);
      expect(reply.formProposal?.supportsInlineDraft).toBe(true);
    },
  }),
  loopOnly({
    id: "dec31-waiting-coaching-card-asks-what-it-covers",
    title: "A coaching card with no account asks what the coaching covers, never \"what happened\"",
    report: REPORT,
    status: "fixed",
    async run(t) {
      const { reply } = await waitingCard(t);
      expect(reply.content).toMatch(NO_CREATE);
      expect(reply.content).toMatch(/what the coaching covers/);
      expect(reply.content).not.toMatch(/tell me what happened/);
    },
  }),
  loopOnly({
    id: "dec31-yes-to-a-waiting-card-makes-it-ready",
    title: "\"yes\" to the card's details, answered with only the no-Create line: it goes back once and the card is made ready",
    report: REPORT,
    status: "fixed",
    async run(t) {
      const { thread } = await waitingCard(t);
      t.loopModel!(wordsFirst(SECOND_ACCOUNT, 1, waitingLine));
      const reply = await thread.say("yes");
      expect(reply.formProposal?.supportsInlineDraft, reply.content).toBe(true);
      expect(issueOf(reply)).toBe(SECOND_ACCOUNT);
      expect(reply.content).not.toMatch(NO_CREATE);
    },
  }),
  loopOnly({
    id: "dec31-planned-coaching-is-an-account",
    title: `"${PLANNED}", then "${TOMORROW}": a coaching still to be given goes on the card, dated today, and Create saves`,
    report: REPORT,
    status: "fixed",
    async run(t) {
      const { thread } = await waitingCard(t);
      t.loopModel!(wordsFirst(PLANNED_ACCOUNT, 0, (view) => `Here's the Coaching Form for **Merrin**.\n\n**Details of Coaching:** ${PLANNED_ACCOUNT}\n\n${waitingLine(view)}`));
      const planned = await thread.say(PLANNED);
      expect(planned.formProposal?.supportsInlineDraft, planned.content).toBe(true);
      expect(issueOf(planned)).toBe(PLANNED_ACCOUNT);
      t.loopModel!(loopStandIn((view) => ((lastResult(view, "propose_form") as { card?: unknown } | null)?.card ? { text: "Here's the Coaching Form for **Merrin**." } : card(view, SECOND, { what_happened: `${PLANNED_ACCOUNT} The manager will do this tomorrow.` }, 1))));
      const tomorrow = await thread.say(TOMORROW);
      expect(tomorrow.content).not.toMatch(NO_CREATE);
      expect(thread.proposal?.supportsInlineDraft).toBe(true);
      expect(await thread.create()).toBeTruthy();
    },
  }),
  loopOnly({
    id: "dec31-waiting-card-still-waits-when-nothing-was-said",
    title: "A waiting card and a message that says nothing about the coaching: checked once, and the card still waits",
    report: REPORT,
    status: "fixed",
    async run(t) {
      const { thread } = await waitingCard(t);
      const model = loopStandIn((view) => ({ text: waitingLine(view) }));
      t.loopModel!(model);
      const reply = await thread.say("ok");
      expect(reply.content).toMatch(NO_CREATE);
      expect(reply.formProposal ?? null).toBeNull();
      expect(model.calls).toBe(2);
    },
  }),
  loopOnly({
    id: "dec31-one-line-saved-reply-keeps-the-chat-answering",
    title: "After \"… last day worked is now saved as 12/27/2026. Just confirming: …\", \"correct\" and the repeats are answered, and the model still sees that reply",
    report: REPORT,
    status: "fixed",
    async run(t) {
      const { thread, id } = await exitDraft(t);
      t.loopModel!(loopStandIn((view) => (lastResult(view, "edit_form") ? { text: EXIT_REPLY } : { tool: "edit_form", input: { instance_id: id, values: { last_day_worked: "12/27/2026" } } })));
      expect((await thread.say(LAST_DAY)).content).toContain("Just confirming");
      for (const said of ["correct", "correct", AGAIN]) {
        const model = loopStandIn(() => ({ text: "Noted." }));
        t.loopModel!(model);
        const reply = await thread.say(said);
        expect(reply.content, said).toContain("Noted.");
        expect(model.views[0]!.turns.some((turn) => turn.role === "assistant" && turn.text.includes("Just confirming")), "the question being answered is gone from the history").toBe(true);
      }
    },
  }),
  loopOnly({
    id: "dec31-exit-type-ticked-by-label-or-option",
    title: "How the person left, given to edit_form as the box's label or as the box itself, is ticked; a box the form lacks is refused with the boxes it has",
    report: REPORT,
    status: "fixed",
    async run(t) {
      const { thread, id } = await exitDraft(t);
      const wrong = editing(id, { resignation_type: "Accepted early" });
      t.loopModel!(wrong.model);
      await thread.say(TICK_IT);
      expect(ticked(t, id)).toEqual([]);
      expect(JSON.stringify(wrong.seen.result)).toContain("Immediate Voluntary Resignation");
      const label = editing(id, { resignation_type: "Immediate Voluntary Resignation" });
      t.loopModel!(label.model);
      await thread.say("correct");
      expect(ticked(t, id), JSON.stringify(label.seen.result)).toEqual(["immediate_voluntary_resignation"]);
      const option = editing(id, { notice_not_fulfilled: "yes" });
      t.loopModel!(option.model);
      await thread.say(TICK_IT);
      expect(ticked(t, id), JSON.stringify(option.seen.result)).toEqual(["notice_not_fulfilled"]);
      /* Two boxes in one call are both kept (review of the pull request, 31 Dec 2026). */
      const both = editing(id, { immediate_voluntary_resignation: "yes", notice_not_fulfilled: "yes" });
      t.loopModel!(both.model);
      await thread.say(TICK_IT);
      expect([...ticked(t, id)].sort(), JSON.stringify(both.seen.result)).toEqual(["immediate_voluntary_resignation", "notice_not_fulfilled"]);
    },
  }),
  loopOnly({
    id: "dec31-involuntary-box-is-never-ticked-by-the-ai",
    title: "The exit form's involuntary box sent by edit_form, by key, label or the box itself: refused, nothing saved, and the manager is told to tick it",
    report: `${REPORT}; the owner, 31 Dec 2026: the AI never ticks it from chat`,
    status: "fixed",
    async run(t) {
      const { thread, id } = await exitDraft(t);
      const asked: Record<string, string>[] = [{ resignation_type: "immediate_involuntary_separation" }, { resignation_type: "Immediate involuntary separation" }, { immediate_involuntary_separation: "yes" }];
      for (const values of asked) {
        const edit = editing(id, values);
        t.loopModel!(edit.model);
        await thread.say(TICK_IT);
        expect(ticked(t, id), JSON.stringify(values)).toEqual([]);
        expect(edit.seen.result?.reason_code).toBe("final_action_by_hand");
        expect(edit.seen.result?.say_exactly).toMatch(/tick it on the form yourself/);
      }
      /* The other boxes still save. */
      t.loopModel!(editing(id, { immediate_voluntary_resignation: "yes" }).model);
      await thread.say(TICK_IT);
      expect(ticked(t, id)).toEqual(["immediate_voluntary_resignation"]);
    },
  }),
];
