import { expect, vi } from "vitest";

import { KEARNEY, STAFF, type DirectoryRow, type ReplayCase, type ReplayContext } from "./cases";
import { evidenceFrom, headingWith, lastResult, loopStandIn, type LoopDecision, type LoopView } from "./loop-stand-in";

/**
 * ============================================================================
 * A NOTICE THE COMPANY ENDED AT ONCE, AND THE EARLIER CARD'S STORE (the owner's QA on Ask Bubbles production, 1 Jan 2027)
 * ============================================================================
 *
 * EXIT. "she put in a two week notice but we are accepting her resignation effective immediately" was ticked "Did not
 * fulfill required 14 day / 30 day notice". The employee gave notice and the company waived the rest: Immediate Voluntary
 * Resignation, with "Gave two-week notice; resignation accepted effective immediately." in Additional Details.
 *
 * COACHING. The first person's salon was picked on the card, so the saved form held it and the chat's record did not;
 * "the same type of coaching for <P>" then made a card with no salon.
 */
const REPORT = "QA on Ask Bubbles production, 1 Jan 2027: the wrong exit box for a two week notice accepted effective immediately, and \"same type of coaching\" without the earlier card's salon";
const LINE = "Gave two-week notice; resignation accepted effective immediately.";
const LAST_DAY = "last day work was 12/27/2026 she put in a two week notice but we are accepting her resignation effective immediately";
const ONE = "QA Test LM One";
const TWO = "QA Test LM Two";
const COACH = `I need to do a coaching form for ${ONE} for being late 3 times this week`;
const SAME = `I need to do the same type of coaching for ${TWO}`;
const LEAVER: DirectoryRow = { id: "e-jan1-brisa-calloway-roe", firstName: "Brisa", lastName: "Calloway Roe", preferredFirstName: null, employmentStatus: "active", salonIds: ["loc-0309"], positionName: "Tanning Consultant" };
const OTHER: DirectoryRow = { id: "e-jan1-odalys-verrick", firstName: "Odalys", lastName: "Verrick", preferredFirstName: null, employmentStatus: "active", salonIds: ["loc-0309"], positionName: "Tanning Consultant" };
const KNOWN: DirectoryRow = { id: "e-jan1-merrin-tolliver", firstName: "Merrin", lastName: "Tolliver", preferredFirstName: null, employmentStatus: "active", salonIds: ["loc-0307"], positionName: "Assistant Salon Director" };

const loopOnly = (replay: Omit<ReplayCase, "run"> & { run: (t: ReplayContext) => Promise<void> }): ReplayCase => ({
  ...replay,
  async run(t) {
    /* Stand-ins replay the model's turns: they prove what the app saves, never a live model's wording. */
    if (!t.loopOn?.() || process.env.AGENT_LOOP_LIVE === "1") return;
    await replay.run(t);
  },
});
const row = (t: ReplayContext, id: string, key: string) => (t.rows?.("form_instance_values") ?? []).find((entry) => entry.instance_id === id && entry.field_key === key);
const ticked = (t: ReplayContext, id: string, key = "resignation_type") => (row(t, id, key)?.checked ?? []) as string[];
const details = (t: ReplayContext, id: string) => String(row(t, id, "details")?.value ?? "");

/** The exit form's card, asked for with these words; `exitHow`: the box the model picks. */
const exitCard = (view: LoopView, extra: Record<string, unknown> = {}): LoopDecision => ({
  tool: "propose_form",
  input: { template_key: "stc-exit", employee_id: LEAVER.id, person_evidence: evidenceFrom(view, "Brisa Calloway Roe"), exit_type: "resignation", exit_evidence: { ...evidenceFrom(view, "exit form for Brisa Calloway Roe"), kind: "asks_for_exit_form" }, ...extra },
});
function start(t: ReplayContext) {
  vi.setSystemTime(new Date("2026-12-30T21:13:00Z"));
  t.directory([...STAFF, LEAVER, OTHER]);
  t.as("salon_director", KEARNEY);
  return t.thread();
}
async function exitDraft(t: ReplayContext) {
  const thread = start(t);
  t.loopModel!(loopStandIn((view) => (lastResult(view, "propose_form") ? { text: "Here's the Employee Exit Form for **Brisa Calloway Roe**." } : exitCard(view))));
  await thread.say("okay exit form for Brisa Calloway Roe");
  return { thread, id: await thread.create() };
}
/** The model's edit_form calls in order, then a reply. */
function edits(id: string, calls: readonly Record<string, string>[]) {
  const results: Record<string, unknown>[] = [];
  let sent = 0;
  const model = loopStandIn((view) => {
    const result = lastResult(view, "edit_form");
    if (result) results.push(result);
    return sent < calls.length ? { tool: "edit_form", input: { instance_id: id, values: calls[sent++]! } } : { text: "Saved on the form." };
  });
  return { model, results };
}

const admin = (t: ReplayContext, staff: readonly DirectoryRow[] = []) => {
  vi.setSystemTime(new Date("2027-01-01T00:18:00Z"));
  t.directory([...STAFF, ...staff]);
  t.as("admin", { level: "global", primaryAreaId: null, alsoCoversAreaIds: [] });
  return t.thread();
};
const coaching = (view: LoopView, person: Record<string, unknown>, name: string, extra: Record<string, unknown> = {}): LoopDecision => ({
  tool: "propose_form",
  input: { template_key: "coaching", ...person, person_evidence: evidenceFrom(view, name), policy: headingWith(view, /attendance/i), ...extra },
});
const hasCard = (view: LoopView) => Boolean((lastResult(view, "propose_form") as { card?: unknown } | null)?.card);
async function firstCoaching(t: ReplayContext, staff: readonly DirectoryRow[] = []) {
  const thread = admin(t, staff);
  t.loopModel!(loopStandIn((view) => (hasCard(view) ? { text: "Here's the Coaching Form. Which salon is this about?" } : coaching(view, { employee_name: ONE }, ONE, { what_happened: "Late 3 times this week." }))));
  const first = await thread.say(COACH);
  expect(first.formProposal?.locationId ?? null, "the first card has no salon until the manager picks one").toBeNull();
  return thread;
}
/** The second person's card, as the model made it; `facts` is what the app told it. */
function sameCoaching(person: Record<string, unknown>, name: string, said: string) {
  const seen: { facts: Record<string, unknown> } = { facts: {} };
  const model = loopStandIn((view) => {
    const result = lastResult(view, "propose_form") as { card?: unknown; facts?: Record<string, unknown> } | null;
    if (result?.card) {
      seen.facts = result.facts ?? {};
      return { text: "Here's the Coaching Form." };
    }
    return coaching(view, person, name, { what_happened: "Late 3 times this week.", same_card_evidence: { ...evidenceFrom(view, said), kind: "same_form" } });
  });
  return { model, seen };
}

export const JAN1_ACCEPTED_NOTICE_AND_CARRIED_SALON_CASES: ReplayCase[] = [
  loopOnly({
    id: "jan1-accepted-notice-wrong-box-from-the-model",
    title: `"${LAST_DAY}": the model ticks "Did not fulfill …"; the form is ticked Immediate Voluntary Resignation and says so in Additional Details`,
    report: REPORT,
    status: "fixed",
    async run(t) {
      const { thread, id } = await exitDraft(t);
      const edit = edits(id, [{ last_day_worked: "12/27/2026" }, { resignation_type: "Did not fulfill required 14 day / 30 day notice" }]);
      t.loopModel!(edit.model);
      await thread.say(LAST_DAY);
      expect(ticked(t, id), JSON.stringify(edit.results)).toEqual(["immediate_voluntary_resignation"]);
      expect(ticked(t, id, "resignation_notice")).toEqual([]);
      expect(details(t, id)).toBe(LINE);
      expect(String(row(t, id, "last_day_worked")?.value)).toContain("27");
      expect(JSON.stringify(edit.results)).toContain("notice_accepted_immediately");
      /* Said the turn before, the wrong box on a later turn is not ticked over it. */
      t.loopModel!(edits(id, [{ notice_not_fulfilled: "yes" }]).model);
      await thread.say("correct");
      expect(ticked(t, id)).toEqual(["immediate_voluntary_resignation"]);
      expect(details(t, id), "the line is there once").toBe(LINE);
    },
  }),
  loopOnly({
    id: "jan1-accepted-notice-through-the-reviser",
    title: "The same words with edit_form given no values (as production's first call was): both boxes' answer and the line are saved, after what Additional Details holds",
    report: REPORT,
    status: "fixed",
    async run(t) {
      const { thread, id } = await exitDraft(t);
      t.loopModel!(edits(id, [{ details: "Brisa is moving out of state." }]).model);
      await thread.say("add to additional details: Brisa is moving out of state.");
      expect(details(t, id)).toBe("Brisa is moving out of state.");
      const edit = edits(id, [{}]);
      t.loopModel!(edit.model);
      await thread.say(LAST_DAY);
      expect(ticked(t, id), JSON.stringify(edit.results)).toEqual(["immediate_voluntary_resignation"]);
      expect(details(t, id)).toBe(`Brisa is moving out of state. ${LINE}`);
      expect(row(t, id, "last_day_worked")?.value).toBe("2026-12-27");
    },
  }),
  loopOnly({
    id: "jan1-accepted-notice-on-the-card",
    title: "The same words in the request itself: the card is filed as Immediate Voluntary Resignation and Create saves the box and the line",
    report: REPORT,
    status: "fixed",
    async run(t) {
      const thread = start(t);
      let result: Record<string, unknown> | null = null;
      t.loopModel!(loopStandIn((view) => {
        const last = lastResult(view, "propose_form");
        if (last) {
          result = last;
          return { text: "Here's the Employee Exit Form for **Brisa Calloway Roe**." };
        }
        return exitCard(view, { exit_how: "notice_not_fulfilled", exit_how_evidence: evidenceFrom(view, "put in a two week notice") });
      }));
      await thread.say(`exit form for Brisa Calloway Roe, ${LAST_DAY}`);
      expect(JSON.stringify(result)).toContain("Immediate Voluntary Resignation");
      expect(JSON.stringify(result)).not.toContain("Did not fulfill required");
      const id = await thread.create();
      expect(ticked(t, id)).toEqual(["immediate_voluntary_resignation"]);
      expect(details(t, id)).toContain(LINE);
    },
  }),
  ...([["tick", { notice_not_fulfilled: "yes" }], ["reviser", {}]] as [string, Record<string, string>][]).map(([how, values]) => loopOnly({
    id: `jan1-accepted-notice-corrected-by-${how}`,
    title: `"Actually she refused to work her notice" after the accepted notice (${how}): the box changes and the line leaves Additional Details`,
    report: "Review of the pull request, 1 Jan 2027",
    status: "fixed",
    async run(t) {
      const { thread, id } = await exitDraft(t);
      t.loopModel!(edits(id, [{}]).model);
      await thread.say(LAST_DAY);
      expect(details(t, id)).toBe(LINE);
      const edit = edits(id, [values]);
      t.loopModel!(edit.model);
      await thread.say("Actually she refused to work her notice");
      expect(ticked(t, id), JSON.stringify(edit.results)).toEqual(["notice_not_fulfilled"]);
      expect(details(t, id), JSON.stringify(edit.results)).toBe("");
    },
  })),
  loopOnly({
    id: "jan1-accepted-notice-stays-on-its-own-person",
    title: "The next person's exit form in the same chat never takes the first person's accepted notice",
    report: REPORT,
    status: "fixed",
    async run(t) {
      const thread = start(t);
      const make = (person: DirectoryRow, name: string, account: string) => loopStandIn((view) => (lastResult(view, "propose_form")
        ? { text: `Here's the form for **${name}**.` }
        : { tool: "propose_form", input: { template_key: "stc-exit", employee_id: person.id, person_evidence: evidenceFrom(view, name), exit_type: "resignation", exit_evidence: { ...evidenceFrom(view, `exit form for ${name}`), kind: "asks_for_exit_form" }, new_form_evidence: evidenceFrom(view, `exit form for ${name}`), what_happened: account } }));
      t.loopModel!(make(LEAVER, "Brisa Calloway Roe", "Brisa is moving out of state."));
      await thread.say(`exit form for Brisa Calloway Roe, ${LAST_DAY}. she is moving out of state`);
      expect(details(t, await thread.create())).toBe(`Brisa is moving out of state. ${LINE}`);
      t.loopModel!(make(OTHER, "Odalys Verrick", "Odalys is going back to school."));
      await thread.say("now an exit form for Odalys Verrick, she is going back to school, last day worked was 12/28/2026");
      const second = await thread.create();
      expect(details(t, second)).toBe("Odalys is going back to school.");
      expect(ticked(t, second)).toEqual([]);
    },
  }),
  loopOnly({
    id: "jan1-notice-not-worked-by-choice-stays-not-fulfilled",
    title: "An employee who gave notice and did not finish it, with nothing about the company accepting it at once, is still \"Did not fulfill …\"",
    report: REPORT,
    status: "fixed",
    async run(t) {
      const { thread, id } = await exitDraft(t);
      t.loopModel!(edits(id, [{ notice_not_fulfilled: "yes" }]).model);
      await thread.say("she put in a two week notice but did not finish her two weeks");
      expect(ticked(t, id)).toEqual(["notice_not_fulfilled"]);
      expect(details(t, id)).toBe("");
    },
  }),
  loopOnly({
    id: "jan1-same-coaching-carries-the-picked-salon",
    title: `"${SAME}": the salon picked on the first card is on the second, and the reply is told so`,
    report: REPORT,
    status: "fixed",
    async run(t) {
      const thread = await firstCoaching(t);
      await thread.create("loc-0309");
      const same = sameCoaching({ employee_name: TWO }, TWO, "the same type of coaching");
      t.loopModel!(same.model);
      const reply = await thread.say(SAME);
      expect(reply.formProposal?.locationId, JSON.stringify(same.seen.facts)).toBe("loc-0309");
      expect(JSON.stringify(same.seen.facts.salon_from_earlier_card)).toMatch(/Kearney.*same salon as the earlier card/);
      expect(same.seen.facts.which_salon).toBeUndefined();
      const id = await thread.create();
      expect((t.rows?.("form_instances") ?? []).find((entry) => entry.id === id)?.location_id).toBe("loc-0309");
    },
  }),
  loopOnly({
    id: "jan1-same-coaching-keeps-the-persons-own-salon",
    title: "The same, for someone the staff list has at another salon, or with a salon named: that salon, never the earlier card's",
    report: REPORT,
    status: "fixed",
    async run(t) {
      const thread = await firstCoaching(t, [KNOWN]);
      await thread.create("loc-0309");
      const own = sameCoaching({ employee_id: KNOWN.id }, "Merrin Tolliver", "the same type of coaching");
      t.loopModel!(own.model);
      const theirs = await thread.say("I need to do the same type of coaching for Merrin Tolliver");
      expect(theirs.formProposal?.locationId).toBe("loc-0307");
      expect(own.seen.facts.salon_from_earlier_card).toBeUndefined();
      const named = sameCoaching({ employee_name: TWO, salon: "Bellevue" }, TWO, "the same type of coaching");
      t.loopModel!(named.model);
      const said = await thread.say(`${SAME} at Bellevue`);
      expect(said.formProposal?.locationId).not.toBe("loc-0309");
      expect(named.seen.facts.salon_from_earlier_card).toBeUndefined();
    },
  }),
  loopOnly({
    id: "jan1-same-coaching-asks-when-the-earlier-card-had-no-salon",
    title: "With no salon ever picked on the first card, the second still asks; none is guessed",
    report: REPORT,
    status: "fixed",
    async run(t) {
      const thread = await firstCoaching(t);
      const same = sameCoaching({ employee_name: TWO }, TWO, "the same type of coaching");
      t.loopModel!(same.model);
      const reply = await thread.say(SAME);
      expect(reply.formProposal?.locationId ?? null).toBeNull();
      expect(same.seen.facts.salon_from_earlier_card).toBeUndefined();
    },
  }),
];
