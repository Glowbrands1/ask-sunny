import { expect, vi } from "vitest";

import { KEARNEY, STAFF, type ReplayCase, type ReplayContext } from "./cases";
import { evidenceFrom, lastResult, loopStandIn, type LoopDecision, type LoopView } from "./loop-stand-in";

/**
 * ============================================================================
 * "CORRECTIVE ACTION FOR TANNING CONSULTANT <NAME>": CREATE MAKES <NAME>'S FORM (ported from Ask Bubbles 0b5233f7 and
 * 28955d83; TITLE_BEFORE_NAME_ENABLED)
 * ============================================================================
 *
 * The sibling app's QA, 17h live test (11 Nov 2026): "Corrective action for <frontline title> <name>" lost the card,
 * and once the card named the person Create refused it ("the conversation now says the form is for <title> <name>, not
 * <name>"). Here, with this app's titles, on the agent loop (every Sunny chat in production): the loop makes the card
 * for <name> whatever the model looks up, and Create refuses it the same way — "… for Tanning Consultant Wren Tallis,
 * not Wren Tallis", "… for TC Wren Tallis", "… for Director Wren Tallis". The tester's wording with this app's titles;
 * the person is invented and on nobody's staff list.
 */
const NAME = "Wren Tallis";
const FIX = ["TITLE_BEFORE_NAME_ENABLED"];
const REPORT = "The sibling app's QA, 17h live test (11 Nov 2026): a job title before the name; Create refused the card";
const EVERY_SALON = { level: "global", primaryAreaId: null, alsoCoversAreaIds: [] };

type Role = "admin" | "salon_director";
type Card = { card?: { employee?: string }; ask_exactly?: string; reason_code?: string; error?: string; note?: string } | null;

/**
 * The live model: the Corrective Action card for <name> as typed after the title, quoting the manager's words for the
 * person (`evidence`), or — `lookup` — find_staff first with no quote, as a model also does. Replies with the tool's own
 * question when one comes back.
 */
function model(lookup: boolean) {
  return loopStandIn((view: LoopView): LoopDecision => {
    const card = lastResult(view, "propose_form") as Card;
    if (card) return { text: card.ask_exactly ?? (card.card ? `Here's the Corrective Action Form for **${card.card.employee}**.` : `REFUSED ${card.reason_code ?? ""}: ${card.error ?? ""}`) };
    const staff = lastResult(view, "find_staff") as Card;
    if (lookup && !staff) return { tool: "find_staff", input: { name: NAME } };
    if (staff?.ask_exactly) return { text: staff.ask_exactly };
    return { tool: "propose_form", input: { template_key: "dpoa", employee_name: NAME, ...(lookup ? {} : { person_evidence: evidenceFrom(view, NAME) }) } };
  });
}

function signIn(t: ReplayContext, role: Role, lookup = false) {
  vi.setSystemTime(new Date("2026-11-11T15:00:00Z"));
  t.directory([...STAFF]);
  t.as(role, role === "admin" ? EVERY_SALON : KEARNEY);
  expect(t.loopOn?.(), "the agent loop is off: this case is about the loop's card").toBe(true);
  t.loopModel!(model(lookup));
}

/** The card for <words>, created; the draft's values. */
async function draftFor(t: ReplayContext, role: Role, words: string, lookup = false): Promise<Record<string, string>> {
  signIn(t, role, lookup);
  const thread = t.thread();
  const reply = await thread.say(words);
  expect(thread.proposal?.templateKey, `no Corrective Action card:\n${reply.content}`).toBe("dpoa");
  expect(thread.proposal?.employeeName ?? null, `the card is not for ${NAME}:\n${reply.content}`).toBe(NAME);
  return t.values(await thread.create(role === "admin" ? "loc-0309" : undefined));
}

/** The titled request's draft is the plain-name request's draft: the same values (a Job Title the manager stated aside). */
async function sameDraftAsPlain(t: ReplayContext, role: Role, words: string, lookup = false): Promise<void> {
  const expected = await draftFor(t, role, `Corrective action for ${NAME}`, lookup);
  const values = await draftFor(t, role, words, lookup);
  expect(values.employee_name, JSON.stringify(values)).toBe(NAME);
  expect(values.observation ?? "", JSON.stringify(values)).not.toMatch(/\b(?:Tanning Consultant|TC|Salon Director|Director)\s+Wren Tallis/i);
  const rest = Object.fromEntries(Object.entries(values).filter(([field]) => field !== "job_title"));
  const plain = Object.fromEntries(Object.entries(expected).filter(([field]) => field !== "job_title"));
  expect(rest, `titled: ${JSON.stringify(values)}\nplain: ${JSON.stringify(expected)}`).toEqual(plain);
}

const OPEN = { open: "Create refuses the loop's card: \"the conversation now says the form is for <title> Wren Tallis, not Wren Tallis\"" } as const;

export const NOV11_TITLE_BEFORE_NAME_CASES: ReplayCase[] = [
  ...(
    [
      ["tanning-consultant", "salon_director", `Corrective action for Tanning Consultant ${NAME}`, false],
      ["create-tanning-consultant", "admin", `Create a corrective action for Tanning Consultant ${NAME}`, false],
      ["tc", "salon_director", `Corrective action for TC ${NAME}`, false],
      ["tc-looked-up", "salon_director", `Corrective action for TC ${NAME}`, true],
      ["salon-director", "admin", `Corrective action for Salon Director ${NAME}`, false],
      // Gate-Sunny's probe (12 Nov 2026): a time word after the name never joins it.
      ["trailing-today", "salon_director", `Corrective action for Tanning Consultant ${NAME} Today`, false],
    ] as const
  ).map(([key, role, words, lookup]): ReplayCase => ({
    id: `nov11-title-before-name-loop-${key}`,
    title: `"${words}" (${role}${lookup ? ", find_staff first" : ""}): the loop's card for ${NAME} passes Create, and the draft is the plain-name request's`,
    report: REPORT,
    status: OPEN,
    fixFlags: FIX,
    async run(t) {
      await sameDraftAsPlain(t, role, words, lookup);
    },
  })),
  {
    id: "nov11-title-before-name-loop-plain-name-unchanged",
    title: `NEVER-BREAK: "Corrective action for ${NAME}" (the loop): Create makes ${NAME}'s draft`,
    report: REPORT,
    status: "fixed",
    fixFlags: FIX,
    async run(t) {
      const values = await draftFor(t, "salon_director", `Corrective action for ${NAME}`);
      expect(values.employee_name, JSON.stringify(values)).toBe(NAME);
    },
  },
  {
    // The title is read as the same person only: a switch to somebody else on the staff list is still a switch.
    id: "nov11-title-before-name-loop-switch-still-refused",
    title: `NEVER-BREAK: "Corrective action for TC ${NAME}", then "actually this CA is for Juno Paxton, not ${NAME}" (no new card): Create refuses ${NAME}'s card`,
    report: REPORT,
    status: "fixed",
    fixFlags: FIX,
    async run(t) {
      signIn(t, "salon_director");
      const thread = t.thread();
      await thread.say(`Corrective action for TC ${NAME}`);
      expect(thread.proposal?.employeeName ?? null).toBe(NAME);
      t.loopModel!(loopStandIn(() => ({ text: "The card above is still open; press Create when it looks right." })));
      await thread.say(`actually this CA is for Juno Paxton, not ${NAME}`);
      await expect(thread.create(), `a card for the person the manager switched away from was created`).rejects.toThrow(/out of date/);
    },
  },
];
