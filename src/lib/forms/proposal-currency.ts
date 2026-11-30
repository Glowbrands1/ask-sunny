import "server-only";

import { firstNameSuggestAccepted } from "@/lib/ai/first-name-suggest";
import { staleNeedsRosterPersonEnabled } from "@/lib/config/chat-quality-flags";
import { requestedForm } from "@/lib/ai/form-type-switch";
import { firstNameSuggestEnabled, partialNameCardCurrentEnabled, partialNameLooseMatchEnabled, severalFormsStayCurrentEnabled } from "@/lib/config/chat-quality-flags";
import { looseFitsOnly, type LoosePerson } from "./loose-name";

import { acceptedNameSuggestions } from "./employee-match";
import { isQuestion } from "./employment-change";
import { employeeState, managerContext, samePerson } from "./proposal";
import { detectTemplateIntent } from "./template-intent";
import { dateAnswerTurns } from "./incident-dates";
import { isPayrollAnswer } from "./payroll-words";
import { stateCodePlaceContext } from "./state-code-place";
import { sameNameAfterTitle } from "./title-before-name";
import { checkedReadingEnabled } from "@/lib/config/chat-quality-flags";
import type { ChatMessage } from "@/types";

/**
 * ============================================================================
 * AN OLD CARD MUST NEVER FILE A FORM FOR THE WRONG PERSON
 * ============================================================================
 *
 * Production QA, 30 September 2026: after the manager corrected the employee,
 * the card from BEFORE the correction was still on screen with its Create
 * button. The chat now marks such a card superseded and offers nothing on it
 * (`isProposalSuperseded`), but a card lives in browser storage and a button
 * the browser hides is not a guarantee. So creation checks again, here, what
 * the CONVERSATION now says — read by the same code that made the proposal:
 *
 *   THE EMPLOYEE   re-resolved from the manager's own turns with
 *                  `employeeState`. A different person, two people, or a person
 *                  the manager has since said it is NOT for — refused.
 *   THE FORM       the most recent form the manager ASKED FOR in a statement
 *                  (a question such as "is there a transfer form?" asks for
 *                  nothing). A different form — refused.
 *
 * WHAT THIS IS NOT. It is not an authorization check; the template's own
 * permission and the salon scope are enforced by the route as before, and the
 * manual builder may still file for any name typed into it. It answers one
 * question — is this proposal still the one the conversation stands behind? —
 * and where the conversation cannot say (the turns that named the person have
 * scrolled out of the window), it does not refuse on a guess.
 */
export type ProposalCurrency = { current: true } | { current: false; reason: string };

export function checkProposalIsCurrent(input: {
  conversation: readonly { id?: string; role: ChatMessage["role"]; content: string }[];
  templateKey: string;
  employeeName: string;
  /**
   * PREFERRED_NAME_CARD_CURRENT_ENABLED: other names the card's person goes
   * by on the manager's roster ("Kit Dovetail" for Katrin Dovetail), from
   * `preferredNamesOf`. What the conversation typed for one of them is the
   * card's person, and "this isn't for kit dovetail" excludes the card's
   * person; every other check still runs. Empty: as before.
   */
  alsoCalled?: readonly string[];
  /**
   * PARTIAL_NAME_LOOSE_MATCH_ENABLED: the manager's roster, from
   * `looseRosterFor`. Undefined: the typed name must begin the card's name.
   */
  looseRoster?: readonly LoosePerson[];
  /**
   * STALE_NEEDS_ROSTER_PERSON_ENABLED: the manager's roster, from
   * `rosterNamesFor`. Undefined: names are read as before.
   */
  rosterNames?: readonly string[];
  /**
   * QA (17 Nov 2026; Runner 2's saved-form run on 33863575, c003): for the agent loop's own card, the names the loop
   * settled as the card's person (`loopSettledNames`: the card's name and the typed spellings its recorded name questions
   * asked about). A settled name is the card's person; anybody else named is read as before. Undefined: as before.
   */
  isSettledName?: (name: string) => boolean;
}): ProposalCurrency {
  // An answer to "Which date goes on the form?" ("most recent") is not a name: see `dateAnswerTurns`.
  const answers = dateAnswerTurns(input.conversation);
  const turns = input.conversation.filter(
    (message) =>
      message.role === "user" &&
      typeof message.content === "string" &&
      message.content.trim() !== "" &&
      !answers.has(message.content.trim()) &&
      // PAYROLL_TYPO_NOT_A_NAME_ENABLED: "yes payrol ldeduct" answers the payroll question; it names nobody.
      !isPayrollAnswer(message.content),
  );
  const last = turns[turns.length - 1];
  if (!last) return { current: true };

  /*
   * SEVERAL_FORMS_STAY_CURRENT_ENABLED (audit, 29 Oct 2026): "create a coaching
   * form for Katrin Dovetail and a CA for Rowan Kestrel" — Sunny asks which to
   * start with, the manager answers "1", the Coaching Form card for Katrin
   * Dovetail is right, and Create refused it as the conversation "now names
   * more than one person". The message that asked for several forms still
   * stands behind each of its own cards while the turns after it name nobody
   * else, exclude nobody on it, and ask for no other form.
   */
  if (severalFormsStayCurrentEnabled() && severalStillStand(turns, input)) return { current: true };

  // An id is provenance only; one the history arrived without is simply absent.
  const prior = turns.slice(0, -1).map((turn) => ({ id: turn.id ?? "", role: turn.role, content: turn.content }));
  const context = managerContext(prior, { id: last.id, content: last.content });
  let state = employeeState(context);
  // STATE_CODE_NOT_A_PERSON_ENABLED: "at Dodge, NE" is a place; the turns are read again without it.
  const placed = stateCodePlaceContext(context, state.resolution);
  if (placed) state = employeeState(placed);
  const { excluded } = state;
  /*
   * STALE_NEEDS_ROSTER_PERSON_ENABLED. A manager's exit in the sibling app, 29 Oct
   * 2026: "… drop wage and forfeit bonus. not eligible for rehire …" — a right
   * card refused as the conversation "now names more than one person
   * (<the person>, drop wage, forfeit bonus)". With the manager's roster, a
   * name that is neither the card's person (as typed) nor somebody on the
   * roster is not another person; two people on the roster still refuse.
   */
  const settled = input.isSettledName;
  const isCardPerson = (name: string) => samePerson(name, input.employeeName) || Boolean(settled?.(name));
  const unsettled = notOtherPeople(state.resolution, input);
  /*
   * The loop's card (QA, 17 Nov 2026; Runner 2's c003, c039, c134, c210, c220, c232): the caller gives only the turns after
   * the card's own turn, and names the loop settled as this person are this person. In those turns another PERSON is a name
   * on the manager's roster: a job title or salon beside the name, metric words ("resubmit", "LPSVA"), or somebody named
   * only in a pasted write-up are nobody the form could be for. A switch to someone on the roster is still a switch.
   */
  const loopRoster = settled && input.rosterNames && input.rosterNames.length > 0 ? input.rosterNames : null;
  const somebody = (name: string) => isCardPerson(name) || !loopRoster || onRosterNamed(name, loopRoster);
  let resolution: typeof unsettled = unsettled;
  if (settled && unsettled.kind === "ambiguous") {
    const people = unsettled.candidates.filter(somebody);
    resolution = people.length === 0
      ? { kind: "missing" }
      : people.every(isCardPerson)
        ? { kind: "resolved", employeeName: input.employeeName }
        : people.length === 1
          ? { kind: "resolved", employeeName: people[0]! }
          : { ...unsettled, candidates: people };
  } else if (settled && unsettled.kind === "resolved" && !somebody(unsettled.employeeName)) {
    resolution = { kind: "missing" };
  }

  if (resolution.kind === "ambiguous") {
    return {
      current: false,
      reason: `This proposal is out of date: the conversation now names more than one person (${resolution.candidates.join(", ")}). Tell Sunny which one the form is for, then use the newest proposal.`,
    };
  }
  /*
   * "KATLIN" ANSWERED WITH "YES" TO "DID YOU MEAN KAITLYN SMITH?" is still the
   * same person: the manager chose the directory's spelling for what they
   * typed. Only a name they ACCEPTED in this conversation counts — see
   * `acceptedNameSuggestions`. The proposal path re-checked it against the
   * actor's scoped roster before the card ever offered it.
   */
  /*
   * FIRST_NAME_SUGGEST_ENABLED: a name accepted from "Is this for **…**?" /
   * "Did you mean …" covers what the manager typed for it — "katrin dov",
   * "katrin dovtail", "kit dov", "ashby": every word the conversation reads
   * begins a word of the accepted name, or the manager had already typed it
   * when they answered. A later turn naming somebody else is still a
   * correction.
   */
  /*
   * "This isn't for katrin dovetail" after "katrin dov" was accepted: the
   * manager excluded the card's own person, so neither acceptance below may
   * let the card through (audit, 29 Oct 2026). Only with those paths on.
   */
  if (
    (firstNameSuggestEnabled() || partialNameCardCurrentEnabled()) &&
    excluded.some((not) => samePerson(not, input.employeeName) || typedFor(not, input.employeeName))
  ) {
    return {
      current: false,
      reason: `This proposal is out of date: you said the form is not for ${input.employeeName}. Tell Sunny who it is for.`,
    };
  }
  const alsoCalled = input.alsoCalled ?? [];
  if (excluded.some((not) => alsoCalled.some((name) => samePerson(not, name) || typedFor(not, name)))) {
    return {
      current: false,
      reason: `This proposal is out of date: you said the form is not for ${input.employeeName}. Tell Sunny who it is for.`,
    };
  }
  const suggested = firstNameSuggestAccepted(input.conversation).some(
    ({ name, answeredAt }) =>
      name.trim().toLowerCase() === input.employeeName.trim().toLowerCase() &&
      resolution.kind === "resolved" &&
      (typedFor(resolution.employeeName, name) ||
        typedBy(input.conversation.slice(0, answeredAt + 1), resolution.employeeName) ||
        looselyTyped(resolution.employeeName, name, input.looseRoster)),
  );
  /*
   * PARTIAL_NAME_CARD_CURRENT_ENABLED: the AI reader filled "katrin dov" as
   * the roster's Katrin Dovetail, with no question asked; the card is still
   * the person the manager typed.
   */
  const partial =
    partialNameCardCurrentEnabled() &&
    resolution.kind === "resolved" &&
    (typedFor(resolution.employeeName, input.employeeName) || looselyTyped(resolution.employeeName, input.employeeName, input.looseRoster));
  const preferred =
    resolution.kind === "resolved" && alsoCalled.some((name) => typedFor(resolution.employeeName, name));
  const loopSettled = Boolean(settled) && resolution.kind === "resolved" && isCardPerson(resolution.employeeName);
  /*
   * The loop's card: its recorded settlement decides which typed names are its person, never a "Did you mean" read from a
   * reply's text, which accepted the card's name whoever the chat named after it (a later switch to another person passed).
   */
  /*
   * QA item 9 (20 Nov 2026; Pau's name/form lock): a loop card is accepted only by the names the loop settled as its person
   * (its record), or the person's own other names whole. The start rules (`typedFor`'s 2-letter starts, `looseFits`;
   * PARTIAL_NAME_*, FIRST_NAME_SUGGEST) accept a start the loop never settles ("remy ca" with two Remys): never for a loop
   * card. Cards from the old path keep them.
   */
  const startRules = !settled && (suggested || partial || preferred);
  const wholeOtherName = Boolean(settled) && resolution.kind === "resolved" && alsoCalled.some((name) => samePerson(resolution.employeeName, name));
  const accepted = startRules || wholeOtherName || loopSettled || (!settled && acceptedNameSuggestions(input.conversation).some(
    (name) => name.trim().toLowerCase() === input.employeeName.trim().toLowerCase(),
  ));
  /*
   * QA item 9: for a loop card, a name read after the card that is only part of the card's name and also part of another
   * roster person's ("Remy", Remy Calder and Remy Cassidy) is a name the loop would ask about: the card is not current,
   * though `samePerson` reads a first name as the person. The loop's settled names and the card's full name still pass.
   */
  if (
    settled && resolution.kind === "resolved" &&
    !settled(resolution.employeeName) && !(input.employeeName.trim().toLowerCase() === resolution.employeeName.trim().toLowerCase()) &&
    partOfName(resolution.employeeName, input.employeeName) && partOfOthers(resolution.employeeName, input.employeeName, input.rosterNames)
  ) {
    return {
      current: false,
      reason: `This proposal is out of date: the conversation now says the form is for ${resolution.employeeName}, and more than one person on your staff list has that name. Tell Sunny which one the form is for, then use the newest proposal.`,
    };
  }
  if (
    resolution.kind === "resolved" &&
    !samePerson(resolution.employeeName, input.employeeName) &&
    !accepted &&
    !(checkedReadingEnabled() && partOfName(resolution.employeeName, input.employeeName)) &&
    // TITLE_BEFORE_NAME_ENABLED: "for Tanning Consultant <name>" was read as "Tanning Consultant <name>"; the card's <name> is them.
    !sameNameAfterTitle(resolution.employeeName, input.employeeName, context.messages.map((message) => message.content))
  ) {
    return {
      current: false,
      reason: `This proposal is out of date: the conversation now says the form is for ${resolution.employeeName}, not ${input.employeeName}. Use the newest proposal.`,
    };
  }
  if (resolution.kind === "missing" && excluded.some((not) => samePerson(not, input.employeeName))) {
    return {
      current: false,
      reason: `This proposal is out of date: you said the form is not for ${input.employeeName}. Tell Sunny who it is for.`,
    };
  }

  /*
   * The loop's card (Runner 2's c210: "It needs to be a CA, not a coaching form", "Its a CA" after a pasted HR note that
   * names a "Kit Coaching Document"): the manager saying which form it is ("Its a CA") is that form, as a request is.
   */
  for (const message of [...context.messages].reverse()) {
    if (isQuestion(message.content)) continue;
    const intent = detectTemplateIntent(message.content);
    const asked =
      intent.kind === "explicit"
        ? intent.templateKey
        : intent.kind === "corrective_action" && (intent.requestedCreation || settled)
          ? "dpoa"
          : null;
    if (asked === null) continue;
    /*
     * The loop's card (c134; QA, 20 Nov 2026, Pau's rule): a later form request counts against this card only when it is
     * for this card's person or names no person. "Please write up a corrective action for <B>. On 11/12 <B> was seen …"
     * asks nothing of <A>'s open exit card. The same person asking for another form is still a switch.
     */
    if (settled && forSomebodyElse(message.content, isCardPerson, input.employeeName)) continue;
    if (asked !== input.templateKey) {
      return {
        current: false,
        reason: "This proposal is out of date: the conversation has since asked for a different form. Use the newest proposal.",
      };
    }
    break;
  }

  return { current: true };
}

/**
 * AI_READS_CODE_CHECKS_ENABLED or LAST_FIRST_NAME_READ_ENABLED: the conversation's "Marlowe" (from "Marlowe,
 * Quinn") or "quinn" is part of the card's "Quinn Marlowe", not another
 * person. The card's full name came from the one roster person those words
 * fit (`ai/reader/check.ts`); the conversation reader only stops sooner.
 */
/**
 * QA item 9 (20 Nov 2026): for a loop card, a part of the card's name ("Remy") that is also part of another roster
 * person's name (Remy Cassidy) is a name the loop would ask about, not the card's person.
 */
function partOfOthers(said: string, card: string, roster: readonly string[] | undefined): boolean {
  return (roster ?? []).some((name) => !samePerson(name, card) && partOfName(said, name));
}

function partOfName(said: string, card: string): boolean {
  const words = (text: string) => text.toLowerCase().split(/[^a-z']+/).filter(Boolean);
  const full = words(card);
  const part = words(said);
  return part.length > 0 && part.every((word) => full.includes(word));
}

/**
 * A turn that names a person, none of whom is the card's person, and never says a word of the card's name: a form it asks
 * for is that person's. A turn naming nobody, or the card's person in any spelling, is not.
 */
function forSomebodyElse(content: string, isCardPerson: (name: string) => boolean, cardName: string): boolean {
  const { resolution } = employeeState(managerContext([], { content }));
  const named = resolution.kind === "resolved" ? [resolution.employeeName] : resolution.kind === "ambiguous" ? resolution.candidates : [];
  if (named.length === 0 || named.some(isCardPerson)) return false;
  const said = new Set(content.toLowerCase().match(/[a-z][a-z'’-]*/g) ?? []);
  return !(cardName.toLowerCase().match(/[a-z][a-z'’-]*/g) ?? []).some((word) => word.length >= 2 && said.has(word));
}

type FormRequest = { templateKey: string; employeeName: string };

/**
 * The forms one turn asked for, each with its person: "create a coaching form
 * for A and a CA for B" is coaching/A and dpoa/B. A part naming a form and no
 * person ("a coaching form and a CA for A") is not a request of its own.
 */
function formRequestsIn(content: string): FormRequest[] {
  if (isQuestion(content)) return [];
  const requests: FormRequest[] = [];
  for (const part of content.split(/\s*(?:[,;]|\band\b|\balso\b)\s*/i)) {
    const templateKey = askedTemplate(part, true);
    if (!templateKey) continue;
    const { resolution } = employeeState(managerContext([], { content: part }));
    if (resolution.kind !== "resolved") continue;
    if (!requests.some((one) => one.templateKey === templateKey && samePerson(one.employeeName, resolution.employeeName))) {
      requests.push({ templateKey, employeeName: resolution.employeeName });
    }
  }
  return requests;
}

/** The form a turn names: an explicit form, or a Corrective Action asked for ("a CA for …" counts in a list). */
function askedTemplate(content: string, inList = false): string | null {
  const intent = detectTemplateIntent(content);
  if (intent.kind === "explicit") return intent.templateKey;
  if (intent.kind === "corrective_action" && (intent.requestedCreation || inList)) return "dpoa";
  return null;
}

function severalStillStand(
  turns: readonly { id?: string; content: string }[],
  input: { templateKey: string; employeeName: string; alsoCalled?: readonly string[] },
): boolean {
  const cardPerson = (name: string) =>
    samePerson(name, input.employeeName) || (input.alsoCalled ?? []).some((other) => samePerson(name, other));
  for (let at = turns.length - 1; at >= 0; at -= 1) {
    const requests = formRequestsIn(turns[at]!.content);
    if (requests.length < 2) continue;
    if (!requests.some((request) => request.templateKey === input.templateKey && cardPerson(request.employeeName))) return false;
    const named = requests.map((request) => request.employeeName);
    const onTheRequest = (name: string) => named.some((one) => samePerson(one, name) || typedFor(name, one));
    const later = turns.slice(at + 1);
    for (const turn of later) {
      if (isQuestion(turn.content)) continue;
      const form = askedTemplate(turn.content);
      if (form === null) continue;
      // "make it a CA instead": a switch is a new request, never one of these.
      if (requestedForm(turn.content) !== null) return false;
      // "the coaching form" answers which to start with; a form for somebody must be one of the pairs asked for.
      const { resolution } = employeeState(managerContext([], { content: turn.content }));
      const pair =
        resolution.kind === "resolved"
          ? requests.some((request) => request.templateKey === form && (samePerson(request.employeeName, resolution.employeeName) || typedFor(resolution.employeeName, request.employeeName)))
          : resolution.kind === "missing" && requests.some((request) => request.templateKey === form);
      if (!pair) return false;
    }
    if (later.length === 0) return true;
    const latest = later.at(-1)!;
    const { resolution, excluded } = employeeState(
      managerContext(
        later.slice(0, -1).map((turn) => ({ id: turn.id ?? "", role: "user" as const, content: turn.content })),
        { id: latest.id, content: latest.content },
      ),
    );
    if (excluded.some((not) => cardPerson(not) || typedFor(not, input.employeeName))) return false;
    if (resolution.kind === "resolved") return onTheRequest(resolution.employeeName);
    if (resolution.kind === "ambiguous") return resolution.candidates.every(onTheRequest);
    return true;
  }
  return false;
}

/**
 * PARTIAL_NAME_LOOSE_MATCH_ENABLED: "marisol co" was typed for Marisol
 * Camarillo — a partial of her name ("co" has camarillo's letters in order),
 * and of nobody else's on the manager's roster. See `forms/loose-name.ts`.
 */
function looselyTyped(typed: string, name: string, roster: readonly LoosePerson[] | undefined): boolean {
  return Boolean(roster && roster.length > 0 && partialNameLooseMatchEnabled() && looseFitsOnly(typed, name, roster));
}

/** A name the manager's roster has: its first word a roster first name, and every word of it beginning a word of that person's name. */
function onRosterNamed(name: string, roster: readonly string[]): boolean {
  const said = name.toLowerCase().match(/[a-z][a-z'’-]*/g) ?? [];
  return roster.some((person) => {
    const words = person.toLowerCase().match(/[a-z][a-z'’-]*/g) ?? [];
    return said.length > 0 && said[0] === words[0] && (said.length === 1 || typedFor(name, person));
  });
}

function notOtherPeople(
  resolution: ReturnType<typeof employeeState>["resolution"],
  input: { employeeName: string; rosterNames?: readonly string[] },
): ReturnType<typeof employeeState>["resolution"] {
  const roster = input.rosterNames;
  if (!staleNeedsRosterPersonEnabled() || resolution.kind !== "ambiguous" || !roster || roster.length === 0) return resolution;
  const cardPerson = (name: string) => samePerson(name, input.employeeName) || typedFor(name, input.employeeName);
  const onRoster = (name: string) => {
    const said = name.toLowerCase().match(/[a-z][a-z'’-]*/g) ?? [];
    return roster.some((person) => {
      const words = person.toLowerCase().match(/[a-z][a-z'’-]*/g) ?? [];
      return said.length > 0 && said[0] === words[0] && (said.length === 1 || typedFor(name, person));
    });
  };
  const people = resolution.candidates.filter((name) => cardPerson(name) || onRoster(name));
  if (!people.some(cardPerson) || people.some((name) => !cardPerson(name))) return resolution;
  return { kind: "resolved", employeeName: people.find(cardPerson)! };
}

/** A manager turn up to the answer already said `typed`. */
function typedBy(turns: readonly { readonly role: string; readonly content: string }[], typed: string): boolean {
  const plain = (text: string) => ` ${(text.toLowerCase().match(/[a-z][a-z'’-]*/g) ?? []).join(" ")} `;
  const said = plain(typed);
  return said.trim().length > 0 && turns.some((turn) => turn.role === "user" && plain(turn.content).includes(said));
}

/** Every word of `typed` begins a word of `name`: "katrin dov" and "ashby" were typed for Katrin Dovetail and Quinn Ashby. */
function typedFor(typed: string, name: string): boolean {
  const words = (text: string) => text.toLowerCase().match(/[a-z][a-z'’-]*/g) ?? [];
  const full = words(name);
  const said = words(typed);
  return said.length > 0 && said.every((word) => word.length >= 2 && full.some((part) => part.startsWith(word)));
}
