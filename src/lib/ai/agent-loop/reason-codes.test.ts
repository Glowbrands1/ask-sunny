import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/*
 * PR 4 of the loop rebuild (Pau's audit, 15 Nov 2026): every refusal a tool returns carries a fixed `reason_code`, and the
 * trace's error_kind is that code (run.ts), never a reading of the error's wording. A source guard: a refusal added
 * without a code, or with a code outside this list, fails here. (The behaviour of each code that needs no evidence is a
 * replay case: nov15-agent-loop-pr4-reason-codes-cases.ts.)
 */
const DIR = __dirname;
const FILES = ["tools.ts", "data-tools.ts", "run.ts", "follow-up-owner-tool.ts"];

/** Every code a refusal or a roster outcome may carry. */
const KNOWN = new Set([
  // The Calendar (Pau, 26 Nov 2026): read_calendar's bad range, and propose_reminder's refusals (no title, not a real date,
  // another person's calendar, time off). On purpose.
  // not_attendee: read_meeting_details on a real meeting the Hub does not list for the person (the owner, 27 Nov 2026).
  "range", "no_title", "no_date", "not_for_others", "time_off", "no_meetings", "no_match", "not_attendee",
  "missing_input", "roster_failed", "not_on_roster", "ambiguous_person", "scope", "privacy_not_asked", "read_failed",
  "form_not_visible", "not_a_heading", "one_card", "wrong_tool", "whole_staff", "right_person", "draft_open", "date_not_stated", "follow_up_date_not_stated", "follow_up_date_passed",
  "salon_unknown", "not_stated", "name_correction_only", "date_after_today", "drafts_only", "unknown_field", "empty_account",
  "bad_level", "not_a_saved_form", "not_a_form_id", "write_failed", "finalized_revision_refused", "not_configured", "not_synced",
  "unknown_tool", "tool_threw",
  // PR 6 item 3: an edit_form with no values refused when the turn has no room for the reviser and a reply.
  "step_budget",
  // PR 6 item 1: propose_form's own name lookup got find_staff's Did you mean (which carries no code of its own).
  "name_to_confirm",
  // The rebuild plan's PR 1a (evidence args; QA's review of #1026): the privacy, exit and name-correction refusals.
  "privacy_not_this_person", "exit_not_stated", "name_evidence_missing", "name_correction_other_fields", "name_correction_no_name",
  "name_not_in_evidence", "name_correction_other_person", "name_correction_did_you_mean", "name_correction_needs_evidence",
  // PR 1b: the request and account evidence (requestTurns builds `${kind}_invalid` and the rest), and the open request.
  "request_evidence_invalid", "request_evidence_other_person", "request_evidence_not_this_request",
  "account_evidence_invalid", "account_evidence_other_person", "account_evidence_not_this_request", "account_evidence_missing", "open_requested",
  // Batch J5 (#1028): "late to open" proposed as Attendance; the words are the manual's Late Opening section.
  "wrong_heading",
  // Added on purpose (Pau's ruling, 20 Nov 2026, c091): a Corrective Action cites one heading or two, never three.
  "too_many_headings",
  // Added on purpose (PR 3, tools return exactly what was saved): propose_form's not_on_card codes, a field left off the card.
  "level_not_stated", "termination_not_stated", "payroll_not_stated", "amount_not_stated", "prior_actions_not_kept",
  "several_dates_not_chosen", "date_from_another_request", "not_on_this_form", "date_is_prior_action",
  // Fix batch item 1 (16 Nov 2026): a resignation told with no ask makes no exit card; the app offers the form.
  "exit_not_asked",
  // The retry guard (QA, 16 Nov 2026): a third call of a tool refused twice this turn for one reason_code is not run.
  "stop_retrying",
  // Item 5 follow-up (the 266 re-run's c219): a near name one edit from the card's person and another active person.
  "near_name_ambiguous",
  // Added on purpose (fix-name, live s10; Pau's ruling 16 Nov 2026): a corrected name on a card not yet created that is on nobody's roster.
  "name_correction_not_on_roster",
  // Added on purpose (QA, the live set on #1064, 16 Nov 2026): an answer to the card's name check keeps its form; a close
  // spelling the manager typed is asked even when the model chose the roster person's id.
  "name_answer_keeps_form", "close_spelling_not_confirmed",
  // Added on purpose (E3, owner's review, 28 Nov 2026): find_staff asks which former employee, or confirms a close one.
  "former_employee_to_confirm",
  // Added on purpose (QA, 16 Nov 2026; Runner 2's c014 T6): a heading on a non-CA card that the manager never named for it.
  "policy_not_for_this_card",
  // Added on purpose (Pau's job-title rule via QA, 23 Nov 2026): a job_title with no instruction quoted, or said beside the name.
  "job_title_not_instructed",
  // Added on purpose (port of Ask Bubbles #1077): a re-propose of the card on screen with no account goes back once.
  "card_account_missing",
  // Added on purpose (HR, 9 Dec 2026; OFFER_PAY_BOXES_ENABLED): an offer letter's pay with no per hour or per year, an
  // amount the manager did not say, and an amount the pay box refuses.
  "pay_unit_unclear", "pay_not_stated", "pay_refused",
  // Added on purpose (QA's item 9, 22 Nov 2026; Ask Bubbles' R21): a bare "Yes" that answers no policy question never sets one.
  "yes_sets_no_policy",
  // Added on purpose (audit of silent failures, 28 Nov 2026, finding 5): the same-incident check could not read the forms on file.
  "same_incident_unchecked",
  // QA (16 Nov 2026, live group E): an edit asked for a form type with forms on file and another card on screen.
  "edit_asked_forms_on_file",
  // Added on purpose (QA, 23 Nov 2026, the live duplicate exit form): an exit card for a person who already has an exit form on file.
  "exit_on_file",
  // QA item 7 (20 Nov 2026): another form proposed for the open card's person with no words asking for it.
  "form_locked",
  // QA item 8 (20 Nov 2026): a roster person nobody named, picked or confirmed in this chat.
  "person_not_named",
  "person_change_not_asked",
  // QA (16 Nov 2026, the 266 audit on train 4): c261/c263 dress code cited as another heading; c207 Must See Behaviors with no MSB said.
  "dress_code_heading", "msb_not_said",
  // Added on purpose (QA's review of #1137, 20 Nov 2026): an Attendance CA card with no attendance record, or one not in the manager's words.
  "attendance_not_given", "attendance_evidence_not_found",
  // Added on purpose (port from the sibling app, its QA's live re-test, 21 Nov 2026, A5): a Corrective Action account with no subject.
  "account_no_subject",
  // Added on purpose (port from the sibling app, its QA's round 2, 22 Nov 2026, R14): a one-word name that is the first word
  // of the full name the manager typed in this request goes back with that full name.
  "full_name_typed",
  // Added on purpose (port from the sibling app, its QA's round 2, 22 Nov 2026, U21): a card asked for the card on screen
  // for another person, with no account, goes back once to be proposed with that card's account.
  "same_card_account_missing",
  // Added on purpose (Pau, 21 Nov 2026; FORM_TOPIC_SEARCH_ENABLED off): find_past_forms asked for forms by topic alone
  // says plainly that searching by topic is not available yet.
  "topic_search_off",
  // Added on purpose (Pau, 7 Dec 2026; READ_VERB_NOT_CREATE_ENABLED): "look for the exit form for <P>" / "recall <P>'s
  // forms" asks for forms on file; propose_form makes no card and the model lists them with find_past_forms.
  "read_requested",
  // Added on purpose (port of Ask Bubbles #1111, board f099 on the loop): the form the manager asked for by its title is
  // another library form, or no form in the library; never a silent swap.
  "form_asked_is_another", "form_not_in_library",
  // Added on purpose (QA, 24 Nov 2026, live): a turn that asks for advice and no form gets no card and no who-question.
  "advice_not_form",
  // Added on purpose (owner, 24 Nov 2026, chat edits of a form waiting for HR): anybody but its creator, its senders and
  // HR is refused with the reason (edit_form).
  "held_for_hr",
  // Added on purpose (owner, 24 Nov 2026: "the chat should say "waiting for HR approval" instead of a general save
  // error"): edit_form on a form waiting for HR writes nothing and says it is waiting for HR approval.
  "waiting_for_hr_approval",
  // Added on purpose (port of Ask Bubbles #1123; Pau's review, 23 Nov 2026): a CA or Coaching card for a person and
  // incident date that already has that form on file is asked about ("open that one, or is this a separate incident?").
  "same_incident_on_file",
  // Added on purpose (Pau, 4 Dec 2026): an offer letter with no role named, or no candidate named.
  "offer_role", "offer_needs_name",
  // Added on purpose (the owner, 27 Nov 2026: hand a form's follow-up to someone else): set_follow_up_owner's refusals.
  "owner_not_stated", "owner_not_allowed", "owner_ambiguous", "no_follow_up",
  // Added on purpose (QA's silent-failure scan, 29 Nov 2026; ONE_CARD_PER_INCIDENT_ENABLED): a second card this turn for the
  // same person and form, another incident by its dates, is refused and offered next.
  "one_card_another_incident",
  // Added on purpose (the sibling app's daily scan, 31 Dec 2026): a coaching card proposed with no account while another
  // person's card of the same form in this chat has one goes back once ("the same type of coaching for <B>").
  "earlier_card_has_account",
  // Added on purpose (Pau, 7 Dec 2026; BLANK_TEMPLATE_PREVIEW_ENABLED, EXIT_REQUEST_NAME_IS_SUBJECT_ENABLED,
  // EXIT_TERM_SHORTHAND_ASKS_ENABLED): "show a blank <form>" makes no card; an exit card for someone else in the story
  // than the person the request names, or a name met only after a title; an exit with a termination word filed as a resignation.
  "blank_template_asked", "exit_subject_is_request_name", "exit_subject_is_a_title_mention", "exit_type_unclear",
]);
/** A line that returns a refusal: `error:` followed by a string, a template or a named message (not `error: Boolean(...)`). */
const REFUSAL = /\berror:\s*(?:["`]|[A-Z][A-Z_]+\b)/;

describe("every refusal has a reason code", () => {
  for (const file of FILES) {
    const lines = readFileSync(join(DIR, file), "utf8").split("\n");
    it(`${file}: no refusal without a reason_code`, () => {
      const missing = lines.flatMap((line, index) => (REFUSAL.test(line) && !/reason_code/.test(line) ? [`${file}:${index + 1}: ${line.trim().slice(0, 90)}`] : []));
      expect(missing).toEqual([]);
    });
    it(`${file}: every reason_code is a known code`, () => {
      const used = new Set(lines.flatMap((line) => [...line.matchAll(/reason_code:\s*"([a-z_]+)"/g)].map((match) => match[1]!)));
      expect([...used].filter((code) => !KNOWN.has(code))).toEqual([]);
    });
  }

  it("run.ts reads error_kind from reason_code and has no wording table", () => {
    const run = readFileSync(join(DIR, "run.ts"), "utf8");
    expect(run).not.toMatch(/ERROR_KINDS/);
    expect(run).toMatch(/record\.reason_code/);
  });
});
