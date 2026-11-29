import { expect, vi } from "vitest";

import { setActivePermissionOverrides } from "@/lib/permissions";

import { KEARNEY, STAFF, type DirectoryRow, type ReplayCase, type ReplayContext } from "./cases";
import { lastResult, loopStandIn, type LoopDecision, type LoopView } from "./loop-stand-in";

/**
 * ============================================================================
 * THIS MORNING'S SILENT-FAILURE SCAN (QA, 29 Nov 2026): TWO COACHING CHATS OF 28 NOV, ON PRODUCTION'S LOOP
 * ============================================================================
 *
 * The manager's turns, word for word; the employee and the manager swapped for invented people (<P> = "Tamsin Quillon").
 *
 * Chat B (conv …9wuh), a Salon Director's login on the loop:
 *   T1 "Create a coaching form."
 *   T2 "coaching for tamsin for closing duties on 11/24 and being late on 11/7 11/12"
 *   T3 "this is seperate"
 * T3's turn called propose_form twice, the closing-duties card and then the lateness card. A reply carries one card: the
 * second replaced the first, the closing-duties card was never shown, and the reply began "And here's the Coaching Form
 * for **<P>** — lateness". (ONE_CARD_PER_INCIDENT_ENABLED.)
 *
 * Chat A (conv …xocq), an Assistant Salon Director whose role (the saved permissions) may create a Coaching Form but not
 * open Form Monitoring. She had made and finalized <P>'s closing-duties Coaching Form for 11/24 the evening before.
 *   "create a coaching form for tamsin for not doing all the closing duties on 11/24/26"
 * The card was made (propose_form's same-incident check reads as Form Monitoring does, so it saw nothing), and Create
 * refused it three times on the card with "<P> already has a Coaching for 11/24 (finalized 11/27). Do you want to open
 * that one, or is this a separate incident?". She typed "it wont let me open it" and "when i push create draft it says
 * there is one open already so i can not opn"; the chat knew nothing of the refusal and merged the incidents. The question
 * now comes in the chat, as Create would ask it, without offering to open a form her role cannot open; "make a seperate
 * incident" builds the card and Create saves it. (SAME_INCIDENT_CREATOR_READ_ENABLED.)
 *
 * Chat A's first turn: "make me a coching document for <P> being late to her shift. …" got "There's no \"coching
 * document\" form in the library", and she had to answer "create". (FORM_NAME_CLOSE_SPELLING_ENABLED.)
 *
 * Chat A, later: she created and finalized <P>'s 11/28 lateness form at 16:36; at 16:37 "okay" got "The Coaching Form
 * for **<P>** above (dated 11/28) is still open — press Create", and at 16:42 "you already have an open Coaching Form
 * draft … only one draft per person/form can be open at a time". The loop was told the open form's id only.
 * (OPEN_FORM_STATE_IN_LOOP_ENABLED.) Then "make a seperate incident" rebuilt the closing-duties card ("… on 11/24/26")
 * with no date: "Dated today — tell me if it was another day." (SEPARATED_CARD_KEEPS_DATE_ENABLED.)
 */

const REPORT_B = "QA's silent-failure scan (29 Nov 2026), production chat of 28 Nov: \"coaching for <P> for closing duties on 11/24 and being late on 11/7 11/12\", \"this is seperate\" — the reply said \"And here's … lateness\", and the closing-duties card was never shown";
const REPORT_A = "QA's silent-failure scan (29 Nov 2026), production chat of 28 Nov: an ASD's closing-duties coaching card for 11/24 was refused at Create (\"already has a Coaching for 11/24 … open that one, or is this a separate incident?\"); \"it wont let me open it\", \"when i push create draft it says there is one open already so i can not opn\"";

const TAMSIN: DirectoryRow = { id: "e-tamsin-quillon", firstName: "Tamsin", lastName: "Quillon", preferredFirstName: null, employmentStatus: "active", salonIds: ["loc-0309"], positionName: "Tanning Consultant" };
const ASD = "asd-delphine-vantreese";

const B1 = "Create a coaching form.";
const B2 = "coaching for tamsin for closing duties on 11/24 and being late on 11/7 11/12";
const B3 = "this is seperate";
const A1 = "create a coaching form for tamsin for not doing all the closing duties on 11/24/26";
const A2 = "make a seperate incident";
const A0 = "make me a coching document for tamsin being late to her shift. She was late 11/7/26 arrive at 10:15 and on 11/12/26 she arrived at 5:08.";

const CLOSING = "Tamsin did not do all the closing duties on 11/24/26.";
const LATE = "Tamsin was late on 11/7 and 11/12.";
const OFFER = "Want me to make a separate Coaching Form for Tamsin for 11/7 and 11/12 next?";

type Result = { card?: { observation?: string | null }; reason_code?: string; ask_exactly?: string } | null;
const said = (view: LoopView) => view.turns.filter((turn) => turn.role === "user" && !turn.text.includes("[app check]")).at(-1)?.text ?? "";
const proposeResults = (view: LoopView) => view.results.filter((result) => result.tool === "propose_form").map((result) => result.output as Result);
const skip = (t: ReplayContext) => !t.loopOn?.() || process.env.AGENT_LOOP_LIVE === "1";

const coaching = (whatHappened: string, date: string | null, extra: Record<string, unknown> = {}) => ({
  tool: "propose_form" as const,
  input: { template_key: "coaching", employee_id: TAMSIN.id, topic: "closing duties and lateness", what_happened: whatHappened, policy: "Other — Closing Duties", ...(date ? { incident_date: date } : {}), ...extra },
});

/** Chat B's model: the combined card at T2; at T3 the closing-duties card, then the lateness card, in one turn; "yes" builds the lateness one. */
const chatBModel = () =>
  loopStandIn((view): LoopDecision => {
    const turn = said(view);
    const results = proposeResults(view);
    if (turn === B1) return { text: "I can set that up. Who is this coaching form for?" };
    if (turn === B2) {
      if (results.length === 0) return coaching("Tamsin had issues with closing duties on 11/24 and was late on 11/7 and 11/12.", null);
      return { text: "Here's the Coaching Form for **Tamsin**.\n\nYou mentioned more than one date (**11/24**, **11/7**, **11/12**). Which date goes on the form?" };
    }
    if (turn === B3) {
      if (results.length === 0) return coaching(CLOSING, "2026-11-24");
      if (results.length === 1) return coaching(LATE, null);
      const second = results[1]!;
      if (second?.card) return { text: "And here's the Coaching Form for **Tamsin** — lateness.\n\n**Details of Coaching:** Tamsin was late on 11/7 and 11/12." };
      return { text: `Here's the Coaching Form for **Tamsin** — closing duties, 11/24.\n\n${second?.ask_exactly ?? `refused: ${second?.reason_code}`}` };
    }
    if (results.length === 0) return coaching(LATE, null);
    return { text: "Here's the separate Coaching Form for **Tamsin** — lateness." };
  });

async function chatB(t: ReplayContext) {
  vi.setSystemTime(new Date("2026-11-28T16:48:00Z"));
  t.directory([...STAFF, TAMSIN]);
  t.as("salon_director", KEARNEY);
  t.loopModel!(chatBModel());
  const thread = t.thread();
  await thread.say(B1);
  await thread.say(B2);
  const reply = await thread.say(B3);
  return { thread, reply };
}

/* Production's saved permissions for the role (24 Nov 2026): Coaching Forms, no Form Monitoring. */
const ASD_SAVED = ["ask_questions", "view_overview", "create_coaching", "view_daily_stats", "create_coaching_form", "view_videos", "view_ai_training", "view_knowledge", "view_manager_resources", "view_google_reviews"];

/** Tamsin's closing-duties Coaching Form for 11/24, made and finalized by this ASD on 11/27. */
function closingOnFile(t: ReplayContext): void {
  (t.forms() as Record<string, unknown>[]).push({
    id: "co-tamsin-1124", ...t.templateIds!("coaching"), variant_key: null, employee_role: null, location_id: KEARNEY.primaryAreaId, location_name: "NE Kearney",
    created_by: ASD, created_by_role: "assistant_salon_director", source: "ask_sunny", status: "finalized",
    follow_up_date: null, archived_at: null, revises_instance_id: null, template_key: "coaching", template_name: "Coaching Form",
    employee_name: "Tamsin Quillon", form_date: "2026-11-24", created_at: "2026-11-27T21:02:52Z", updated_at: "2026-11-27T21:03:36Z", finalized_at: "2026-11-27T21:03:36Z",
  });
  t.typeOnForm("co-tamsin-1124", { coaching_details: "Tamsin did not finish all closing duties correctly on Tuesday, November 24." });
}

/** Chat A's model: the closing-duties card for 11/24; told it is on file, it asks; told it is separate, it proposes again with those words. */
const chatAModel = () =>
  loopStandIn((view): LoopDecision => {
    const result = lastResult(view, "propose_form") as Result;
    if (result?.card) return { text: "Here's the Coaching Form for **Tamsin**." };
    if (result) return { text: result.ask_exactly ?? `refused: ${result.reason_code}` };
    const separate = said(view) === A2;
    return coaching(CLOSING, "2026-11-24", separate ? { separate_incident_evidence: { message_id: view.turns.filter((turn) => turn.role === "user").at(-1)?.messageIds?.at(-1) ?? "current", quote: "make a seperate incident" } } : {});
  });

async function chatA(t: ReplayContext) {
  vi.setSystemTime(new Date("2026-11-28T16:39:44Z"));
  t.directory([...STAFF, TAMSIN]);
  t.as("assistant_salon_director", KEARNEY, ASD);
  setActivePermissionOverrides({ assistant_salon_director: ASD_SAVED });
  closingOnFile(t);
  t.loopModel!(chatAModel());
  const thread = t.thread();
  const reply = await thread.say(A1);
  return { thread, reply };
}

/** The saved permissions are module state: every case that sets them puts the defaults back. */
async function withSavedPermissions(run: () => Promise<void>): Promise<void> {
  try {
    await run();
  } finally {
    setActivePermissionOverrides({});
  }
}

const LATE_TODAY = "today she arrived at 10:06 so you can put today as th date";
/* The chat's own first turn for the lateness card, so the person is named (her T1 named the person; this is its short form). */
const LATE_FIRST = "create a coaching form for tamsin being late to her shift, today she arrived at 10:06";

/** Chat A, later: the lateness card for today, created and then finalized on its form; then "okay". */
async function finalizedThenOkay(t: ReplayContext) {
  vi.setSystemTime(new Date("2026-11-28T16:35:24Z"));
  t.directory([...STAFF, TAMSIN]);
  t.as("salon_director", KEARNEY);
  const model = loopStandIn((view): LoopDecision => {
    if (said(view) === LATE_FIRST && !lastResult(view, "propose_form")) return coaching("Tamsin was late to the shift on 11/7/26 and 11/12/26. Today Tamsin arrived at 10:06.", "2026-11-28", { policy: "Attendance" });
    return { text: "Here's the Coaching Form for **Tamsin**." };
  });
  t.loopModel!(model);
  const thread = t.thread();
  await thread.say(LATE_FIRST);
  const id = await thread.create();
  const row = (t.forms() as Record<string, unknown>[]).find((form) => form.id === id)!;
  Object.assign(row, { status: "finalized", finalized_at: "2026-11-28T16:36:38Z" });
  const reply = await thread.say("okay");
  return { model, reply };
}

/** Chat A, later: the closing-duties card (11/24), then the lateness card (today), then "make a seperate incident". */
const SEPARATE_CARD_MODEL = () =>
  loopStandIn((view): LoopDecision => {
    if (lastResult(view, "propose_form")) return { text: "Here's the separate Coaching Form for **Tamsin** (closing duties)." };
    if (said(view) === LATE_FIRST) return coaching("Tamsin was late to the shift. Today Tamsin arrived at 10:06.", "2026-11-28", { policy: "Attendance" });
    /* As the live card's record shows (its source was this message alone): a new request starts here. */
    if (said(view) === A2) return coaching(CLOSING, null, { new_form_evidence: { message_id: view.turns.filter((turn) => turn.role === "user").at(-1)?.messageIds?.at(-1) ?? "current", quote: A2 } });
    if (said(view) === "yes put it all together") return coaching(`Tamsin was late to the shift. Today Tamsin arrived at 10:06. ${CLOSING}`, "2026-11-28", { policy: "Attendance" });
    if (said(view) === "seperate") return coaching("Tamsin was late to the shift. Today Tamsin arrived at 10:06.", "2026-11-28", { policy: "Attendance" });
    return coaching(CLOSING, "2026-11-24");
  });

export const NOV29_SILENT_FAILURE_SCAN_CASES: ReplayCase[] = [
  {
    id: "nov29-finalized-form-is-never-still-open",
    title: "<P>'s 11/28 Coaching Form created and finalized, then \"okay\": the loop is told the open form is FINALIZED (nothing to create) and that there is no one-draft-per-person rule, never only its id",
    report: "QA's silent-failure scan (29 Nov 2026), production chat of 28 Nov: \"The Coaching Form for **<P>** above (dated 11/28) is still open — press Create\" after it was finalized; then \"only one draft per person/form can be open at a time\"",
    status: "fixed", // 29 Nov 2026: its flag is on in production (production-flags.json), so it holds with production's flags.
    fixFlags: ["OPEN_FORM_STATE_IN_LOOP_ENABLED"],
    async run(t) {
      if (skip(t)) return;
      const { model } = await finalizedThenOkay(t);
      const system = model.views.at(-1)?.system ?? "";
      expect(system, "the loop was never told the open form is finalized").toMatch(/the Coaching Form for Tamsin Quillon dated 11\/28\/2026 \(read_form shows it\)\. It is FINALIZED/);
      expect(system).toContain("The app has no rule of one draft per person or per form");
    },
  },
  {
    id: "nov29-separated-card-keeps-its-date",
    title: "The closing-duties card (11/24), the lateness card (today) created and finalized, \"yes put it all together\", \"seperate\", then \"make a seperate incident\" with the closing-duties account and no date: the card is dated 11/24, never today",
    report: "QA's silent-failure scan (29 Nov 2026), production chat of 28 Nov: \"make a seperate incident\" got the closing-duties card (\"… on 11/24/26\") with \"Dated today — tell me if it was another day.\"",
    status: "fixed", // 29 Nov 2026: its flag is on in production (production-flags.json), so it holds with production's flags.
    fixFlags: ["SEPARATED_CARD_KEEPS_DATE_ENABLED"],
    async run(t) {
      if (skip(t)) return;
      vi.setSystemTime(new Date("2026-11-28T16:39:44Z"));
      t.directory([...STAFF, TAMSIN]);
      t.as("salon_director", KEARNEY);
      t.loopModel!(SEPARATE_CARD_MODEL());
      const thread = t.thread();
      await thread.say(A1);
      expect(thread.proposal?.formDate, "no 11/24 card first (the case proves nothing)").toBe("2026-11-24");
      await thread.say(LATE_FIRST);
      expect(thread.proposal?.formDate, "no lateness card for today (the case proves nothing)").toBe("2026-11-28");
      /* As in the live chat: the lateness form is created and finalized, so it is the form open on her screen. */
      const id = await thread.create();
      Object.assign((t.forms() as Record<string, unknown>[]).find((form) => form.id === id)!, { status: "finalized", finalized_at: "2026-11-28T16:43:41Z" });
      /* Her next turns, word for word: the merge she was steered into, then the split. */
      await thread.say("yes put it all together");
      await thread.say("seperate");
      const reply = await thread.say(A2);
      expect(thread.proposal?.issue ?? "", reply.content).toMatch(/closing duties/);
      expect(thread.proposal?.formDate ?? null, `the separated card lost its date:\n${reply.content}`).toBe("2026-11-24");
    },
  },
  {
    id: "nov29-separated-card-control-date-said-now",
    title: "Control: \"make a seperate incident, it was on 11/23\": the date said now wins",
    report: "QA's silent-failure scan (29 Nov 2026): control for SEPARATED_CARD_KEEPS_DATE",
    status: "fixed",
    fixFlags: ["SEPARATED_CARD_KEEPS_DATE_ENABLED"],
    async run(t) {
      if (skip(t)) return;
      vi.setSystemTime(new Date("2026-11-28T16:39:44Z"));
      t.directory([...STAFF, TAMSIN]);
      t.as("salon_director", KEARNEY);
      t.loopModel!(loopStandIn((view): LoopDecision => {
        if (lastResult(view, "propose_form")) return { text: "Here's the Coaching Form for **Tamsin**." };
        if (said(view) === A1) return coaching(CLOSING, "2026-11-24");
        return coaching("Tamsin did not do all the closing duties on 11/23/26.", "2026-11-23");
      }));
      const thread = t.thread();
      await thread.say(A1);
      await thread.say("make a seperate incident, it was on 11/23");
      expect(thread.proposal?.formDate).toBe("2026-11-23");
    },
  },
  {
    id: "nov29-seperate-keeps-the-first-card",
    title: "\"coaching for tamsin for closing duties on 11/24 and being late on 11/7 11/12\", then \"this is seperate\" with two cards proposed in one turn: the closing-duties card stays on screen and the reply offers the lateness card next, never \"And here's …\" with one card",
    report: REPORT_B,
    status: "fixed", // 29 Nov 2026: its flag is on in production (production-flags.json), so it holds with production's flags.
    fixFlags: ["ONE_CARD_PER_INCIDENT_ENABLED"],
    async run(t) {
      if (skip(t)) return;
      const { thread, reply } = await chatB(t);
      expect(thread.proposal?.issue ?? "", `the closing-duties card was replaced:\n${reply.content}`).toMatch(/closing duties/);
      expect(thread.proposal?.formDate ?? null).toBe("2026-11-24");
      expect(reply.content, "the reply speaks of a card that is not there").not.toMatch(/^And here's/);
      expect(reply.content).toContain(OFFER);
    },
  },
  {
    id: "nov29-seperate-yes-builds-the-second-card",
    title: "After the offer, \"yes\": the lateness card is made, for Tamsin (the second incident is one answer away, never lost)",
    report: REPORT_B,
    status: "fixed", // 29 Nov 2026: its flag is on in production (production-flags.json), so it holds with production's flags.
    fixFlags: ["ONE_CARD_PER_INCIDENT_ENABLED"],
    async run(t) {
      if (skip(t)) return;
      const { thread } = await chatB(t);
      expect(thread.proposal?.issue ?? "", "no closing-duties card first (the case proves nothing)").toMatch(/closing duties/);
      const reply = await thread.say("yes");
      expect(thread.proposal?.issue ?? "", reply.content).toMatch(/late on 11\/7 and 11\/12/);
    },
  },
  {
    id: "nov29-asd-same-incident-asked-in-chat",
    title: "An ASD who may create a Coaching Form but not open Form Monitoring: \"create a coaching form for tamsin for not doing all the closing duties on 11/24/26\" with her own 11/24 closing-duties form finalized on file: no card; the chat asks \"Tamsin already has a Coaching for 11/24 (finalized 11/27). Is this a separate incident?\", never offering to open a form she cannot open",
    report: REPORT_A,
    status: "fixed", // 29 Nov 2026: its flag is on in production (production-flags.json), so it holds with production's flags.
    fixFlags: ["SAME_INCIDENT_CREATOR_READ_ENABLED"],
    async run(t) {
      if (skip(t)) return;
      await withSavedPermissions(async () => {
        const { thread, reply } = await chatA(t);
        expect(thread.proposal ?? null, `a second closing-duties card for 11/24 was put up with no word of hers on file:\n${reply.content}`).toBeNull();
        expect(reply.content).toContain("Tamsin already has a Coaching for 11/24 (finalized 11/27). Is this a separate incident?");
        expect(reply.content, "offered to open a form her role cannot open").not.toMatch(/open that one/);
      });
    },
  },
  {
    id: "nov29-asd-separate-incident-creates",
    title: "Then \"make a seperate incident\": the card is made for 11/24, and Create saves it (never held on the card again)",
    report: REPORT_A,
    status: "fixed", // 29 Nov 2026: its flag is on in production (production-flags.json), so it holds with production's flags.
    fixFlags: ["SAME_INCIDENT_CREATOR_READ_ENABLED"],
    async run(t) {
      if (skip(t)) return;
      await withSavedPermissions(async () => {
        const { thread } = await chatA(t);
        const reply = await thread.say(A2);
        expect(thread.proposal?.templateKey, reply.content).toBe("coaching");
        expect(thread.proposal?.formDate).toBe("2026-11-24");
        const id = await thread.create();
        expect(id, "Create was held").toBeTruthy();
      });
    },
  },
  {
    id: "nov29-coching-document-is-the-coaching-form",
    title: "\"make me a coching document for tamsin being late to her shift. …\": the Coaching Form's card, never \"There's no \\\"coching document\\\" form in the library\"",
    report: "QA's silent-failure scan (29 Nov 2026), production chat of 28 Nov: \"There's no \\\"coching document\\\" form in the library. The forms you can create are **Coaching Form** and **Follow-Up Coaching Form**. Which one do you want?\"",
    status: "fixed", // 29 Nov 2026: its flag is on in production (production-flags.json), so it holds with production's flags.
    fixFlags: ["FORM_NAME_CLOSE_SPELLING_ENABLED"],
    async run(t) {
      if (skip(t)) return;
      await withSavedPermissions(async () => {
        vi.setSystemTime(new Date("2026-11-28T16:33:47Z"));
        t.directory([...STAFF, TAMSIN]);
        t.as("assistant_salon_director", KEARNEY, ASD);
        setActivePermissionOverrides({ assistant_salon_director: ASD_SAVED });
        t.loopModel!(loopStandIn((view): LoopDecision => {
          const result = lastResult(view, "propose_form") as Result;
          if (result?.card) return { text: "Here's the Coaching Form for **Tamsin**." };
          if (result) return { text: result.ask_exactly ?? `refused: ${result.reason_code}` };
          const id = view.turns.filter((turn) => turn.role === "user").at(-1)?.messageIds?.at(-1) ?? "current";
          return coaching("Tamsin was late to the shift on 11/7/26, arriving at 10:15, and on 11/12/26, arriving at 5:08.", null, { policy: "Attendance", form_asked_evidence: { message_id: id, quote: "coching document" } });
        }));
        const thread = t.thread();
        const reply = await thread.say(A0);
        expect(reply.content, "the misspelt form name was read as no form").not.toMatch(/no "?coching document"? form/i);
        expect(thread.proposal?.templateKey, reply.content).toBe("coaching");
      });
    },
  },
  {
    id: "nov29-asd-control-other-day-no-question",
    title: "Control: the same ASD's coaching card for another day (closing duties on 11/26) with the 11/24 form on file: the card is made, no question",
    report: REPORT_A,
    status: "fixed",
    fixFlags: ["SAME_INCIDENT_CREATOR_READ_ENABLED"],
    async run(t) {
      if (skip(t)) return;
      await withSavedPermissions(async () => {
        vi.setSystemTime(new Date("2026-11-28T16:39:44Z"));
        t.directory([...STAFF, TAMSIN]);
        t.as("assistant_salon_director", KEARNEY, ASD);
        setActivePermissionOverrides({ assistant_salon_director: ASD_SAVED });
        closingOnFile(t);
        t.loopModel!(loopStandIn((view): LoopDecision => (lastResult(view, "propose_form") ? { text: "Here's the Coaching Form for **Tamsin**." } : coaching("Tamsin did not do all the closing duties on 11/26/26.", "2026-11-26"))));
        const thread = t.thread();
        const reply = await thread.say("create a coaching form for tamsin for not doing all the closing duties on 11/26/26");
        expect(thread.proposal?.formDate, reply.content).toBe("2026-11-26");
        expect(reply.content).not.toMatch(/already has|separate incident/);
      });
    },
  },
];
