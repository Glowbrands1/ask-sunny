import { expect, vi } from "vitest";

import { KEARNEY, STAFF, type DirectoryRow, type ReplayCase, type ReplayContext } from "./cases";
import { evidenceFrom, lastResult, loopStandIn, type LoopDecision, type LoopView } from "./loop-stand-in";

/**
 * ============================================================================
 * THE MANAGER PUTS IN THE FOLLOW-UP DATE (HR meeting, 9 Dec 2026; FOLLOW_UP_DATE_REQUIRED_ENABLED)
 * ============================================================================
 *
 * HR: "the manager submitting either the corrective action or the exit form they should always be the one to put in the
 * follow-up date. So it puts it on them to look at the schedule and assume that the follow-up date will be that
 * employee's next scheduled shift." … "we need a prompt telling the manager that they have to put in the follow-up
 * date." … "There may be some situations where they want me to approve it that day so they can actually administer it
 * on that date." Pau: "for the follow-up date for the normal CA, I have it set up wherein the AI fills in … a week after
 * it was created. So do we agree that we just remove all that and just make it required for the managers to just
 * manually put in the date?" HR: "Yeah, I think the managers need to look at the schedule, select that employee's next
 * shift, and, and use that as the follow-up date." Offer letters: "I would say 3 days."
 *
 * Through the real chat route, Create and the form's Finalize route, with production's flags and the loop on. Before
 * the flag, Create set the form date + 7 days (`nov20-agent-loop-follow-up-date-default-cases.ts`, unchanged with the
 * flag off). Every person is invented.
 */
const REPORT = `HR, 9 Dec 2026: "the manager submitting either the corrective action or the exit form they should always be the one to put in the follow-up date"`;
const FLAG = "FOLLOW_UP_DATE_REQUIRED_ENABLED";
const QUILLA: DirectoryRow = { id: "e-dec9-quilla-marchetti", firstName: "Quilla", lastName: "Marchetti", preferredFirstName: null, employmentStatus: "active", salonIds: ["loc-0309"], positionName: "Tanning Consultant" };
const CA_WORDS = "write up Quilla Marchetti for being late to her shift, $20 payroll deduct";
const QUILLA_ASK = "Follow-up date: not set — enter Quilla's next scheduled shift.";

/** Today at the salon: Wednesday 9 Dec 2026 (Central). */
function start(t: ReplayContext) {
  vi.setSystemTime(new Date("2026-12-09T18:00:00Z"));
  t.directory([...STAFF, QUILLA]);
  t.as("salon_director", KEARNEY);
  return t.thread();
}

const caCard = (view: LoopView): LoopDecision => ({
  tool: "propose_form",
  input: { payroll_evidence: evidenceFrom(view), template_key: "dpoa", employee_id: QUILLA.id, policy: "Attendance", what_happened: "Quilla Marchetti was late to her shift.", payroll_deduct: "yes" },
});

/** The facts of the last propose_form this model saw. */
function cardFacts(model: { views: LoopView[] }): Record<string, unknown> {
  const output = model.views.flatMap((view) => view.results).filter((result) => result.tool === "propose_form").at(-1)?.output as { facts?: Record<string, unknown> } & Record<string, unknown> | undefined;
  return { ...(output ?? {}), ...(output?.facts ?? {}) };
}

const followUpOf = (t: ReplayContext, id: string) => (t.rows?.("form_instances") ?? []).find((row) => String(row.id) === id)?.follow_up_date ?? null;

/** The form's Finalize, as the card's button sends it: the follow-up date control's value, or none. */
async function finalize(id: string, followUpDate: string | null) {
  const route = await import("@/app/api/forms/instances/[id]/route");
  const response = await route.POST(
    new Request(`https://app.test/api/forms/instances/${id}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "finalize", followUpDate, acknowledgeUnverifiedPolicy: true }),
    }),
    { params: Promise.resolve({ id }) },
  );
  return { status: response.status, body: (await response.json()) as { error?: string; code?: string; missing?: { key: string; label: string }[]; fields?: string[] } };
}

/** The form's GET, as the card loads it. */
async function cardLoads(id: string) {
  const route = await import("@/app/api/forms/instances/[id]/route");
  const response = await route.GET(new Request(`https://app.test/api/forms/instances/${id}`), { params: Promise.resolve({ id }) });
  return (await response.json()) as { followUpRequired?: { hint: string } };
}

const loopOnly = (replay: Omit<ReplayCase, "run"> & { run: (t: ReplayContext) => Promise<void> }): ReplayCase => ({
  ...replay,
  async run(t) {
    /* Stand-ins replay the model's turns: they prove the card's facts, Create and Finalize, not a live model's wording. */
    if (!t.loopOn?.() || process.env.AGENT_LOOP_LIVE === "1") return;
    await replay.run(t);
  },
});

export const DEC9_FOLLOW_UP_DATE_MANAGER_SETS_CASES: ReplayCase[] = [
  loopOnly({
    id: "dec9-follow-up-date-manager-sets-ca-asks-then-finalize-refuses",
    title: `"${CA_WORDS}": no automatic follow-up date; the card asks for Quilla's next scheduled shift; Finalize with none is refused; a same-day date is filed`,
    report: REPORT,
    status: "fixed", // Changed on purpose (10 Dec 2026): FOLLOW_UP_DATE_REQUIRED_ENABLED is on in Vercel production and production-flags.json.
    fixFlags: [FLAG],
    async run(t) {
      const thread = start(t);
      const model = loopStandIn((view) => (lastResult(view, "propose_form") ? { text: "Here's the Corrective Action Form for **Quilla**." } : caCard(view)));
      t.loopModel!(model);
      await thread.say(CA_WORDS);
      const facts = cardFacts(model);
      expect(facts.follow_up_on_create, "the card still promises an automatic follow-up date").toBeUndefined();
      expect(facts.follow_up_not_set, "the card does not ask the manager for the follow-up date").toEqual({ say_exactly: QUILLA_ASK });

      const id = await thread.create();
      expect(followUpOf(t, id), "Create set a follow-up date the manager never gave").toBeNull();
      expect((await cardLoads(id)).followUpRequired?.hint, "the form's date control does not say it is required").toBe(
        "Required: check the schedule and enter Quilla's next scheduled shift. Today is fine if it needs approving today.",
      );

      /* CLAUDE.md §5: the AI's follow-up reader still answers, and lists no date the form does not have. */
      const reader = loopStandIn((view: LoopView) => (lastResult(view, "read_follow_ups") ? { text: "Here are your follow-ups." } : { tool: "read_follow_ups", input: {} }));
      t.loopModel!(reader);
      await t.thread().say("how many follow-ups are overdue?");
      const read = reader.views.flatMap((view) => view.results).filter((result) => result.tool === "read_follow_ups").at(-1)?.output as { error?: string; counts?: unknown; follow_ups?: { employee: string }[] } | undefined;
      expect(read?.error, JSON.stringify(read)).toBeUndefined();
      expect(read?.counts, JSON.stringify(read)).toBeDefined();
      expect((read?.follow_ups ?? []).map((row) => row.employee)).not.toContain("Quilla Marchetti");

      const refused = await finalize(id, null);
      expect(refused.status, JSON.stringify(refused.body)).toBe(422);
      expect(refused.body.code).toBe("required_fields_blank");
      expect(refused.body.missing, JSON.stringify(refused.body)).toContainEqual({ key: "follow_up_date", label: "Follow-up date" });
      expect(refused.body.error).toMatch(/follow-up date is required[\s\S]*Quilla's next scheduled shift/);

      /* "they want me to approve it that day": today is a follow-up date. */
      const filed = await finalize(id, "2026-12-09");
      expect(filed.body.missing?.map((part) => part.key) ?? [], JSON.stringify(filed.body)).not.toContain("follow_up_date");
    },
  }),
  loopOnly({
    id: "dec9-follow-up-date-manager-sets-stated-date-wins",
    title: `"${CA_WORDS}, follow up 12/14": the date the manager stated is the follow-up date, on the card and on the form`,
    report: REPORT,
    // Holds with the flag off as well: a stated date always won (nov20-agent-loop-ca-follow-up-date-stated-wins).
    status: "fixed",
    fixFlags: [FLAG],
    async run(t) {
      const thread = start(t);
      const model = loopStandIn((view) => (lastResult(view, "propose_form") ? { text: "Here's the Corrective Action Form for **Quilla**." } : caCard(view)));
      t.loopModel!(model);
      await thread.say(`${CA_WORDS}, follow up 12/14`);
      expect((cardFacts(model).follow_up_on_create as { date?: string } | undefined)?.date).toBe("2026-12-14");
      expect(cardFacts(model).follow_up_not_set).toBeUndefined();
      const id = await thread.create();
      expect(followUpOf(t, id)).toBe("2026-12-14");
    },
  }),
  loopOnly({
    id: "dec9-follow-up-date-manager-sets-exit-asks-then-finalize-refuses",
    title: "\"create exit for Quilla Marchetti, last day worked 12/8, quit without notice\": the exit card asks for her next scheduled shift, and Finalize with no follow-up date is refused naming it",
    report: REPORT,
    status: "fixed", // Changed on purpose (10 Dec 2026): FOLLOW_UP_DATE_REQUIRED_ENABLED is on in Vercel production and production-flags.json.
    fixFlags: [FLAG],
    async run(t) {
      const thread = start(t);
      const said = "create exit for Quilla Marchetti, last day worked 12/8, quit without notice";
      const model = loopStandIn((view): LoopDecision =>
        lastResult(view, "propose_form")
          ? { text: "Here's the Resignation/Exit Form for **Quilla**." }
          : { tool: "propose_form", input: { template_key: "stc-exit", employee_id: QUILLA.id, exit_type: "resignation", exit_evidence: { ...evidenceFrom(view, "create exit for Quilla Marchetti"), kind: "asks_for_exit_form" } } },
      );
      t.loopModel!(model);
      const reply = await thread.say(said);
      expect(thread.proposal?.templateKey, `no exit card:\n${reply.content}`).toBe("stc-exit");
      expect(cardFacts(model).follow_up_not_set).toEqual({ say_exactly: QUILLA_ASK });
      const id = await thread.create();
      expect(followUpOf(t, id)).toBeNull();
      const refused = await finalize(id, null);
      expect(refused.status, JSON.stringify(refused.body)).toBe(422);
      expect(refused.body.missing?.map((part) => part.key)).toContain("follow_up_date");
      expect(refused.body.error).toMatch(/Quilla's next scheduled shift/);
    },
  }),
  loopOnly({
    id: "dec9-follow-up-date-manager-sets-offer-letter-three-days",
    title: "\"asd offer letter for Rowan Pell\": the offer letter card asks for a follow-up date \"usually within 3 days\", and Finalize with none is refused with that guidance",
    report: 'HR, 9 Dec 2026: "what will our guidance be to the managers for a follow-up date when it\'s an offer letter?" — "I would say 3 days."',
    status: "fixed", // Changed on purpose (10 Dec 2026): FOLLOW_UP_DATE_REQUIRED_ENABLED is on in Vercel production and production-flags.json.
    fixFlags: [FLAG],
    async run(t) {
      const thread = start(t);
      const model = loopStandIn((view): LoopDecision =>
        lastResult(view, "propose_form")
          ? { text: "Here's the offer letter for **Rowan Pell**." }
          : { tool: "propose_form", input: { template_key: "asd-offer-letter", employee_name: "Rowan Pell", person_evidence: evidenceFrom(view, "Rowan Pell") } },
      );
      t.loopModel!(model);
      const reply = await thread.say("asd offer letter for Rowan Pell");
      expect(thread.proposal?.templateKey, `no offer letter card:\n${reply.content}`).toBe("asd-offer-letter");
      expect(cardFacts(model).follow_up_not_set).toEqual({ say_exactly: "Follow-up date: not set — enter one, usually within 3 days." });
      const id = await thread.create();
      const refused = await finalize(id, null);
      expect(refused.status, JSON.stringify(refused.body)).toBe(422);
      expect(refused.body.missing?.map((part) => part.key)).toContain("follow_up_date");
      expect(refused.body.error).toMatch(/usually within 3 days/);
    },
  }),
  loopOnly({
    id: "dec9-follow-up-date-manager-sets-coaching-not-affected",
    title: "\"coaching form for Quilla Marchetti, she was late to her shift, I'll follow up with her next week\": no automatic date, no question, and Finalize takes it without one (HR does not track coaching)",
    report: REPORT,
    status: "fixed", // Changed on purpose (10 Dec 2026): FOLLOW_UP_DATE_REQUIRED_ENABLED is on in Vercel production and production-flags.json.
    fixFlags: [FLAG],
    async run(t) {
      const thread = start(t);
      t.draftWrites({ coaching_details: "Quilla will arrive ten minutes before each shift. We will follow up next week to review her progress." });
      const model = loopStandIn((view): LoopDecision =>
        lastResult(view, "propose_form")
          ? { text: "Here's the Coaching Form for **Quilla**." }
          : { tool: "propose_form", input: { template_key: "coaching", employee_id: QUILLA.id, policy: "Attendance", what_happened: "Quilla Marchetti was late to her shift." } },
      );
      t.loopModel!(model);
      await thread.say("coaching form for Quilla Marchetti, she was late to her shift, I'll follow up with her next week");
      expect(cardFacts(model).follow_up_not_set).toBeUndefined();
      const id = await thread.create();
      expect(followUpOf(t, id), "a Coaching Form got an automatic follow-up date").toBeNull();
      expect((await cardLoads(id)).followUpRequired).toBeUndefined();
      const filed = await finalize(id, null);
      expect(filed.body.missing?.map((part) => part.key) ?? [], JSON.stringify(filed.body)).not.toContain("follow_up_date");
    },
  }),
];
