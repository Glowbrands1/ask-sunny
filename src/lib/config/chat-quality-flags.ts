/**
 * Chat-quality flags. Each one defaults off.
 *
 * Unset, empty, "0", "false", and "off" leave the existing chat path
 * untouched. Only an explicit on-value turns a feature on, so a preview can
 * try one change without the others.
 */

import { flagFromEnv } from "./default-on";

const ON = new Set(["1", "true", "on", "yes"]);

/**
 * A flag's value from the environment. A flag in `DEFAULT_ON` (Pau, 3 Nov
 * 2026, "(E) batch 1") is on unless its variable says "0"/"false"/"off"/"no";
 * every other flag is off unless its variable says on. See `default-on.ts`.
 */
export function envFlag(name: string): boolean {
  return flagFromEnv(name, process.env[name]);
}

/** Claude tool-use reading of a form turn, and routing that reading off search. */
export function formToolsEnabled(): boolean {
  return envFlag("FORM_TOOLS_ENABLED");
}

/** Keyword + vector fusion via match_knowledge_chunks_hybrid. */
export function hybridSearchEnabled(): boolean {
  return envFlag("HYBRID_SEARCH_ENABLED");
}

/** Haiku reading of any manager message before routing and retrieval. */
export function queryRewriteEnabled(): boolean {
  return envFlag("QUERY_REWRITE_ENABLED");
}

/** Extra system-prompt rules for name, payroll, and a chosen corrective action. */
export function chatStyleRulesEnabled(): boolean {
  return envFlag("CHAT_STYLE_RULES_ENABLED");
}

/** Write one chat_traces row per turn. Off leaves the table untouched. */
export function chatTraceEnabled(): boolean {
  return envFlag("CHAT_TRACE_ENABLED");
}

/**
 * Top-N keyword and vector candidates with no similarity floor, fuzzy
 * section titles, and a Haiku pick. Off keeps the existing cutoff.
 */
export function retrievalRecallEnabled(): boolean {
  return envFlag("RETRIEVAL_RECALL_ENABLED");
}

/**
 * Send a longer history window plus a stored summary of older turns.
 * Off keeps the last 10 messages.
 */
export function longContextEnabled(): boolean {
  return envFlag("LONG_CONTEXT_ENABLED");
}

/**
 * Read-only review and sales tools, and the password-reset help text.
 * Off leaves both off the answer.
 */
export function chatDataToolsEnabled(): boolean {
  return envFlag("CHAT_DATA_TOOLS_ENABLED");
}

/**
 * A corrective action may be created when no prior coaching form is in the
 * app. Off, the existing intake still treats that history as required.
 */
export function priorCoachingOptionalEnabled(): boolean {
  return envFlag("PRIOR_COACHING_OPTIONAL_ENABLED");
}

/**
 * Carry a salon, employee name, or job title from anywhere in the
 * conversation onto the current turn. Off, the proposal reads the turn
 * exactly as it does today.
 */
export function slotRetentionEnabled(): boolean {
  return envFlag("SLOT_RETENTION_ENABLED");
}

/**
 * Restate a month-day the date reader skips, and a payroll amount it
 * skips, in a shape that reader already accepts. Off, those words are
 * left as typed.
 */
export function fieldAccuracyEnabled(): boolean {
  return envFlag("FIELD_ACCURACY_ENABLED");
}

/**
 * A resent create for the same employee and form reopens that draft.
 * Off, a new card still files a new draft.
 */
export function draftDedupeEnabled(): boolean {
  return envFlag("DRAFT_DEDUPE_ENABLED");
}

/**
 * SECOND_REQUEST_OWN_ACCOUNT_ENABLED (QA's audit, 7 Nov 2026; default off). With a Corrective Action for <A> already
 * created in a chat, a second request for <A> ("I need another corrective action for <A>, his cash drawer was short")
 * reopened the first draft (the reopen lookup read every turn of the chat as the incident), or its card carried the
 * first request's policy ("Late Opening, as you said"), Action Plan and, when not worded as a create request, its
 * account. On: a turn that starts a new form request does not carry the saved policy heading (`ai/form-state.ts`,
 * `ai/form-card-slots.ts`). Off, as before.
 */
export function secondRequestOwnAccountEnabled(): boolean {
  return envFlag("SECOND_REQUEST_OWN_ACCOUNT_ENABLED");
}

/**
 * A follow-up or second document is not revised into the form on screen.
 * Off, the open form keeps the revision path it has now.
 */
export function secondFormEnabled(): boolean {
  return envFlag("SECOND_FORM_ENABLED");
}

/**
 * Write a JBA Policy Manual name and printed page onto a coaching form
 * (and an empty Corrective Action policy line). Off, those fields are
 * written exactly as they are today.
 */
export function policyCitationEnabled(): boolean {
  return envFlag("POLICY_CITATION_ENABLED");
}

/**
 * Per-user memory tools and the recalled-memory prompt block.
 * Off, nothing is read or written and the prompt is unchanged.
 */
export function chatMemoryEnabled(): boolean {
  return envFlag("CHAT_MEMORY_ENABLED");
}

/**
 * Grouped Comp Report and Sales Totals breakdowns.
 * Off, chat keeps the existing one-block data read.
 */
export function reportBreakdownEnabled(): boolean {
  return envFlag("REPORT_BREAKDOWN_ENABLED");
}

/**
 * An employee, salon, or policy counts only when it resolves against the
 * Woven roster, the salon list, or the JBA manual. Off, a typed name is
 * accepted exactly as it is today.
 */
export function groundedEntitiesEnabled(): boolean {
  return envFlag("GROUNDED_ENTITIES_ENABLED");
}

/**
 * Read and write the per-conversation form state before asking again.
 * Off, nothing is read or written and the question is unchanged.
 */
export function formStateEnabled(): boolean {
  return envFlag("FORM_STATE_ENABLED");
}

/**
 * "Show draft with edits" merges into the open draft. Offense and Action
 * Plan are left as they are unless the manager named that field to clear.
 * Off, a show request still opens the draft and does not write it.
 */
export function draftMergeEnabled(): boolean {
  return envFlag("DRAFT_MERGE_ENABLED");
}

/**
 * The Corrective Action plan is the review sentence and the required
 * closing, and nothing else. Off, the plan Pau's module already builds
 * is written, including a payroll sentence when payroll applies.
 */
export function actionPlanSentencesEnabled(): boolean {
  return envFlag("ACTION_PLAN_SENTENCES_ENABLED");
}

/**
 * One Claude tool call reads the turn into slots, then each slot is checked
 * against the roster, the salon list, or the manual before it is kept.
 * Off, the question is answered exactly as it is today.
 */
export function intentExtractionEnabled(): boolean {
  return envFlag("INTENT_EXTRACTION_ENABLED");
}

/**
 * Similar highly rated past exchanges, this company only, as examples.
 * Off, nothing is read and the prompt is unchanged.
 */
export function fewShotExamplesEnabled(): boolean {
  return envFlag("FEWSHOT_EXAMPLES_ENABLED");
}

/**
 * Check a citation, the action plan, and the employee before the reply is sent.
 * Off, the reply is sent as it was written.
 */
export function selfCheckEnabled(): boolean {
  return envFlag("SELF_CHECK_ENABLED");
}

/**
 * Cache the static system prompt and the policy-manual block.
 * Off, both are sent exactly as they are today.
 */
export function promptCacheEnabled(): boolean {
  return envFlag("PROMPT_CACHE_ENABLED");
}

/**
 * A 45 second model timeout, two retries, and a plain message when the
 * model is overloaded. Off, the client keeps the SDK defaults and the
 * existing failure text.
 */
export function modelRetryEnabled(): boolean {
  return envFlag("MODEL_RETRY_ENABLED");
}

/**
 * The reply lists template fields the proposal has not filled yet.
 * Off, the reply is unchanged. A typed name fills Employee Name; not
 * being in Woven is not a missing field.
 */
export function requiredFieldCheckEnabled(): boolean {
  return envFlag("REQUIRED_FIELD_CHECK_ENABLED");
}

/**
 * A second create of the same conversation and proposal returns the draft.
 * Off, a repeated card is still matched the way it is today.
 */
export function conversationProposalDedupeEnabled(): boolean {
  return envFlag("CONVERSATION_PROPOSAL_DEDUPE_ENABLED");
}

/**
 * Drop a JBA Policy Manual citation whose heading or page is not in the
 * current manual chunks. Off, citations are left as they were written.
 */
export function citationVerifyEnabled(): boolean {
  return envFlag("CITATION_VERIFY_ENABLED");
}

/**
 * After a match, keep the current JBA Policy Manual edition and collapse
 * identical sections. Off, the rows the database returned are used as they
 * are. The 0.78 similarity floor is unchanged.
 */
export function currentManualScopeEnabled(): boolean {
  return envFlag("CURRENT_MANUAL_SCOPE_ENABLED");
}

/**
 * A name that is not in the roster stays as typed. "Who is this for?" does
 * not block the form. A close roster match is one note under the card —
 * "Woven has Jane Doe" — in the same turn. It is not a question and it does
 * not hold the card. No note when nothing is close. Off, a close match is
 * still a question that holds the card.
 */
export function typedNameProceedsEnabled(): boolean {
  return envFlag("TYPED_NAME_PROCEEDS_ENABLED");
}

/**
 * Tardiness cites the Attendance policy by name and page. Off, the ticked
 * box label is what Policy Violated carries.
 */
export function attendancePolicyCitationEnabled(): boolean {
  return envFlag("ATTENDANCE_POLICY_CITATION_ENABLED");
}

/**
 * A form that resolves a manual section cites that section's name and page.
 * Off, a citation can be only the offense box.
 */
export function policyPageRequiredEnabled(): boolean {
  return envFlag("POLICY_PAGE_REQUIRED_ENABLED");
}

/**
 * The employee-performance and daily-stats prompts share one order of
 * authority. Off, each block keeps its own list.
 */
export function unifiedAuthorityOrderEnabled(): boolean {
  return envFlag("UNIFIED_AUTHORITY_ORDER_ENABLED");
}

/**
 * The payroll amount on a corrective action is only an amount the manager
 * stated. Off, a Yes with no amount can still take the one figure Direct
 * policy quotes ("$25.00" under Late Opening) into the action-plan sentence.
 * The visible amount field is a separate flag.
 */
export function managerPayrollAmountOnlyEnabled(): boolean {
  return envFlag("MANAGER_PAYROLL_AMOUNT_ONLY_ENABLED");
}

/**
 * The Corrective Action card and PDF show "Payroll deduction amount" after
 * the payroll Yes/No. The figure is one the manager stated. Off, that line
 * is not on the document, not asked, and not written.
 */
export function payrollAmountFieldEnabled(): boolean {
  return envFlag("PAYROLL_AMOUNT_FIELD_ENABLED");
}

/**
 * REQUIRED_FIELDS_AT_FINALIZE_ENABLED (HR via Pau, 19 Nov 2026; default off). A field a published version marks
 * `required` (revision 9 of the Corrective Action Form: the policy manual's signed date and the past 90 days' history)
 * must hold a value before Finalize; a draft may stay blank. Off, a blank required field files as before.
 */
export function requiredFieldsAtFinalizeEnabled(): boolean {
  return envFlag("REQUIRED_FIELDS_AT_FINALIZE_ENABLED");
}

/**
 * ALL_FIELDS_REQUIRED_ENABLED (Pau, 25 Nov 2026; default off; same flag in both apps; QA audits, then flips it): "update
 * all forms so that they cannot submit for approval if all field are not filled out". On: Finalize and "Finalize and
 * send for approval" refuse a form with anything its creator fills still blank (`required-fields.ts`
 * blankBeforeSubmission; signatures, hand-filled and employee lines are done in person and never asked for), and a
 * blank Corrective Action history box is written "N/A" instead of refused. Off, only fields a version marks `required`
 * are checked, and only with REQUIRED_FIELDS_AT_FINALIZE_ENABLED on.
 */
export function allFieldsRequiredEnabled(): boolean {
  return envFlag("ALL_FIELDS_REQUIRED_ENABLED");
}

/**
 * PRIOR_ON_FILE_ON_CARD_ENABLED (Pau, 26 Nov 2026; same flag in both apps): "Ai saw prior forms but i need them here".
 * On: a Corrective Action card's Prior actions hold this person's forms on file (finalized, or a draft with HR) on their
 * own, each saying what it is, and the reply no longer offers them. Off, they are offered in one line, as before.
 */
export function priorOnFileOnCardEnabled(): boolean {
  return envFlag("PRIOR_ON_FILE_ON_CARD_ENABLED");
}

/**
 * PRIOR_STATED_ONLY_ENABLED (Pau, 7 Dec 2026; decided; default off; same flag in both apps): "when a manager types prior
 * actions ("previous coaching: ..."), ONLY those go on the card. Never add forms-on-file on top of them. Instead, ask one
 * short question". On: a Corrective Action card whose manager stated prior actions holds those only, and the reply asks
 * once about the forms on file ("There's also a Written CA from 10/12/2026 on file — add it?"); a form on file already
 * offered is never added unasked. With no stated steps, PRIOR_ON_FILE_ON_CARD_ENABLED still decides. See
 * `agent-loop/prior-on-file-choice.ts`.
 */
export function priorStatedOnlyEnabled(): boolean {
  return envFlag("PRIOR_STATED_ONLY_ENABLED");
}

/**
 * ON_FILE_REMOVE_CLEARS_ENABLED (Pau, 7 Dec 2026; default off; same flag in both apps): "Remove everything listed as on
 * file" clears the forms on file from the card's Prior actions and they stay off (they are never added back unasked),
 * and the reply says what Prior actions holds now. Off, PRIOR_ON_FILE_ON_CARD_ENABLED put them back on the next card.
 */
export function onFileRemoveClearsEnabled(): boolean {
  return envFlag("ON_FILE_REMOVE_CLEARS_ENABLED");
}

/**
 * SOFT_LINE_BREAK_JOINED_ENABLED (Pau, 7 Dec 2026; default off; same flag in both apps): a sentence the manager broke
 * across lines ("<P> posted in⏎Woven asking if anyone could cover her shift …") is read as one sentence when the card's
 * added facts are read, so the Issue never holds a fragment ("…; <P> posted in; …", a live Ask Bubbles card, 19 Nov 2026; port). See
 * `forms/soft-line-breaks.ts`. Off, each line is read on its own, as before.
 */
export function softLineBreakJoinedEnabled(): boolean {
  return envFlag("SOFT_LINE_BREAK_JOINED_ENABLED");
}

/**
 * TERMINATION_FINALIZE_SENDS_TO_HR_WORDING_ENABLED (Pau, 7 Dec 2026; default off; same flag in both apps; the wording is
 * Pau's decision): a termination card says that "Finalize and send for approval" is how HR approval is requested, instead
 * of "Termination needs your DM/HR approval before you finalize." (`forms/termination-stated.ts` terminationApprovalLine).
 */
export function terminationFinalizeSendsToHrWordingEnabled(): boolean {
  return envFlag("TERMINATION_FINALIZE_SENDS_TO_HR_WORDING_ENABLED");
}

/**
 * EXIT_ALL_FIELDS_REQUIRED_ENABLED (Pau, 25 Nov 2026; default off; same flag in both apps): "On the Exit Form, can the
 * parameters be set so that every field must be completed or the form will not submit to HR?" On: the exit form is
 * held to `blankBeforeSubmission` at Finalize and "Finalize and send for approval" even while ALL_FIELDS_REQUIRED_ENABLED
 * is off (with it on, every form already is), so it also refuses an exit form with no Resignation Details box ticked.
 */
export function exitAllFieldsRequiredEnabled(): boolean {
  return envFlag("EXIT_ALL_FIELDS_REQUIRED_ENABLED");
}

/**
 * PAYROLL_AMOUNT_SAME_MESSAGE_ENABLED (the sibling app's live chat, 5 Nov 2026; same flag in both apps; default
 * off). "…the register was off $20. which will be payroll deducted from <name>'s check. … payroll deduct applies"
 * still asked "**Payroll deduction amount**?". On: an amount followed by "which / that / this / it … (payroll)
 * deducted" is the stated amount (`forms/payroll-deduct-answer.ts` payrollAmountWording, which reads the env
 * itself because that file imports nothing). Off, as before.
 */
export function payrollAmountSameMessageEnabled(): boolean {
  return envFlag("PAYROLL_AMOUNT_SAME_MESSAGE_ENABLED");
}

/**
 * A blank Direct policy does not hold the card or the finalize. The field
 * stays empty. A value somebody typed that was never verified still asks
 * for an acknowledgement. Off, a blank policy field still blocks finalize.
 *
 * The browser reads `NEXT_PUBLIC_POLICY_GATE_NONBLOCKING_ENABLED` because
 * the form card is a client component. The server reads the name without
 * that prefix. Either one turns the gate off.
 */
export function policyGateNonblockingEnabled(): boolean {
  return (
    envFlag("POLICY_GATE_NONBLOCKING_ENABLED") ||
    envFlag("NEXT_PUBLIC_POLICY_GATE_NONBLOCKING_ENABLED")
  );
}

/**
 * One chunk per section heading among the current year's manuals. Off, two
 * copies of the same section with different text both stay.
 */
export function manualSectionDedupeEnabled(): boolean {
  return envFlag("MANUAL_SECTION_DEDUPE_ENABLED");
}

/**
 * A citation uses the printed page. The PDF sheet column (`page`, often
 * printed + 1) is not a citation. Off, a chunk with no printed page can
 * still be cited by that sheet column.
 */
export function printedPageCitationEnabled(): boolean {
  return envFlag("PRINTED_PAGE_CITATION_ENABLED");
}

/**
 * Slots, the employee name, the salon, a yes/no, the date, and the printed
 * page are decided in code. The model does not write Employee. Off, those
 * paths stay as they are.
 */
export function codeSlotsEnabled(): boolean {
  return envFlag("CODE_SLOTS_ENABLED");
}

/**
 * A global non-admin is asked which salon once. The draft is still built.
 * A salon they already named — this turn, an earlier turn, a short name, or
 * a one-character typo — is filled in and the question is not asked.
 * Off, a global account files with no salon, as it does today.
 */
export function globalSalonAskEnabled(): boolean {
  return envFlag("GLOBAL_SALON_ASK_ENABLED");
}

/**
 * Time off, sick days, W-2 and direct deposit.
 *
 * On, a chat question pins those JBA sections by heading. A policy question
 * whose top results contain no current JBA Policy Manual chunk continues
 * into the heading scan instead of stopping at the similarity floor. A
 * pinned topic that did not name the manual still gets the manual note, so
 * the answer is not "I don't have that" while the section is in the sources.
 * A form or a corrective action does not take these pins.
 *
 * Off, retrieval is unchanged: those sections stay wherever vector search
 * ranked them, and a score at the floor still returns immediately.
 */
export function manualTopicPinEnabled(): boolean {
  return envFlag("MANUAL_TOPIC_PIN_ENABLED");
}

/**
 * Put the whole current policy manual in the prompt for a policy question,
 * cached with Anthropic's ephemeral cache. Off, the answer still comes from
 * the retrieved chunks.
 */
export function fullManualContextEnabled(): boolean {
  return envFlag("FULL_MANUAL_CONTEXT_ENABLED");
}

/**
 * FULL_MANUAL_KEEPS_RETRIEVAL_ENABLED (QA, 10 Nov 2026; default off). With FULL_MANUAL_CONTEXT on (production), a turn the
 * normalizer labels "policy" put only the JBA Policy Manual in the prompt and skipped retrieval, so "how do i coach on the
 * spray tan booth reset step after cleaning?" was answered "I don't have a Tanning Consultant Manual"
 * (conv_mwb2gsx52k6reh7, conv_mwb2iugw2fxzr9z). On: retrieval still runs on that path, and the rows from documents other
 * than the policy manual are given beside it as [S#] sources (Ask Bubbles' shape). Off, as before.
 */
export function fullManualKeepsRetrievalEnabled(): boolean {
  return envFlag("FULL_MANUAL_KEEPS_RETRIEVAL_ENABLED");
}

/**
 * One read of the whole conversation fills the form. A field is kept only
 * when this chat stated it. A later turn replaces that field. A blank read
 * does not erase one. Off, the card is filled exactly as it is today.
 */
export function formFullRemapEnabled(): boolean {
  return envFlag("FORM_FULL_REMAP_ENABLED");
}

/**
 * The warning level kept for a Corrective Action is only one the manager
 * stated: read from their own turns, never from Ask Sunny's ("You'll set the
 * verbal/written warning level" is not "written"), never from the slot
 * model's guess, and a bare "Yes" only where Ask Sunny's turn just before it
 * asked one yes/no question about that exact level. Off, the intent reading
 * grounds the level as it does today.
 */
export function warningLevelManagerOnlyEnabled(): boolean {
  return envFlag("WARNING_LEVEL_MANAGER_ONLY_ENABLED");
}

/**
 * The Job title and the Observation of Offense read only the manager's own
 * words. The lines the app writes onto the question ("Job title: CA. It
 * happened at KS Lawrence.", "It happened on 9/28/2026.") are not read as
 * what the manager said, and a turn that only says where the employee
 * works is not an offense. Off, both readers are unchanged.
 */
export function managerWordsOnlyEnabled(): boolean {
  return envFlag("MANAGER_WORDS_ONLY_ENABLED");
}

/**
 * The remap path's What happened, prior actions and policy, read from the
 * manager's words and the manual. The request ("create a corrective action
 * form for …") is not the incident and not the action plan. "previous
 * coaching: …" is the prior-action list. A policy is "as you said" only
 * when the manager named it; otherwise the manual section and printed page
 * the account resolves are cited on the card. Off, the remap reads these
 * fields as before.
 */
export function remapIncidentFixEnabled(): boolean {
  return envFlag("REMAP_INCIDENT_FIX_ENABLED");
}

/**
 * POLITE_REQUEST_OWN_TURNS_ENABLED (Pau's scan, sf-s37, 7 Nov 2026; same flag in both apps; default off). Three
 * requests in one chat, each "Can you create me a coaching document for <name> for …": the second card's Observation
 * of Offense read back the first employee's request. A request opened with "can / could / would / will you" was not
 * read as a request, so a card read every earlier turn as its account. On: that lead is set aside before the request
 * is read (`ai/remap-incident.ts` currentRequestStart). Off, as before.
 */
export function politeRequestOwnTurnsEnabled(): boolean {
  return envFlag("POLITE_REQUEST_OWN_TURNS_ENABLED");
}

/**
 * The intent read takes a payroll amount and the Yes/No only from the
 * manager's own turns. A figure the assistant quoted from policy ("reimburse
 * the company $25 via payroll deduction") is not an amount, and "verbal, no
 * payroll" is No (ported from Ask Bubbles, conv_mvmf4x1i2qxha7u). Off, every
 * turn is read for an amount, as before.
 */
export function intentPayrollManagerOnlyEnabled(): boolean {
  return envFlag("INTENT_PAYROLL_MANAGER_ONLY_ENABLED");
}

/**
 * One draft per form in a conversation. A new card for the same form and
 * employee in the same chat opens the draft this chat already made, unless a
 * manager turn since that draft asked for another document. Off, every new
 * card creates as it does today.
 */
export function conversationDraftReuseEnabled(): boolean {
  return envFlag("CONVERSATION_DRAFT_REUSE_ENABLED");
}

/**
 * DRAFT_REUSE_SAME_CHAT_ONLY_ENABLED: an open draft is reused only when this
 * chat made it, for the same employee, form and incident or date. A card
 * dated differently from the chat's own draft makes a new draft, and a reuse
 * says so on the card ("Updated your open draft from <date>"). A draft from
 * another chat is never reopened, so it is never overwritten (QA, B18–B20,
 * 25 Oct 2026). Off, every lookup is as it was.
 */
export function draftReuseSameChatOnlyEnabled(): boolean {
  return envFlag("DRAFT_REUSE_SAME_CHAT_ONLY_ENABLED");
}

/**
 * DRAFT_REUSE_OWN_ONLY_ENABLED (QA, 25 Oct 2026; rebuilt 6 Nov 2026; default
 * off): a create from chat reopens an existing draft only when the manager
 * creating made it (`created_by`). Every lookup that can hand the create
 * route an existing draft reads only this manager's drafts, in the query
 * itself, and a create with no acting user reuses nothing. Another manager's
 * draft for the same employee, form and incident is never handed over: a new
 * draft is filed. It holds whatever DRAFT_REUSE_SAME_CHAT_ONLY_ENABLED says
 * and whatever chat key the browser sends. Opening or editing a named draft at
 * the same salon, and DRAFT_MERGE, are not a reuse and are not changed. Off,
 * every lookup is as it was.
 */
export function draftReuseOwnOnlyEnabled(): boolean {
  return envFlag("DRAFT_REUSE_OWN_ONLY_ENABLED");
}

/**
 * Keep other conversations out of the reply text. The person-memory recall
 * quotes another chat only when the manager refers back to it ("again", "last
 * time", "like before", "same as …"); a name read from a turn that is only
 * that name ("asdasd") is recalled only when it is on the roster; the prompt
 * labels the block as records from other conversations; and a reply sentence
 * that still says the manager raised or sent something in another chat or on
 * another date is taken out (QA, conv_mvmtj8ia2qwr8pu and conv_mvmvugx525mtd2v).
 * Off, recall and the reply are exactly as before.
 */
export function crossChatReplyGuardEnabled(): boolean {
  return envFlag("CROSS_CHAT_REPLY_GUARD_ENABLED");
}

/**
 * "Delete that draft" deletes the draft on screen where the manager may
 * delete forms (the forms API's own rule), and says truthfully who can where
 * they may not; "same incident", answering "is this the same incident as the
 * <form> for <name>?", opens that form instead of asking for a phrase to type
 * (QA F8, 21–22 Oct 2026). Off, both turns are answered as before.
 */
export function draftActionsEnabled(): boolean {
  return envFlag("DRAFT_ACTIONS_ENABLED");
}

/**
 * A late opening, read as one (QA, 24 Oct 2026). "late to open 10-19" is the
 * manual's Late Opening section and is dated 19 October: a yearless dashed
 * month-day after a date cue is a date, the newest one the manager states
 * dates the form, a late opening cites Late Opening only, and "payroll deduct
 * is not applicable" is No in the saved state. Off, as before.
 */
export function lateOpenDateEnabled(): boolean {
  return envFlag("LATE_OPEN_DATE_ENABLED");
}

/**
 * A request to start a corrective action ("create a Verbal CA for …", "I need
 * a CA for someone opening the salon late") is the Corrective Action Form
 * when the intent read has no model reading. The template reader calls that
 * request the progression, and the intent slots used to keep no form for it,
 * so the next answer ("verbal", "no payroll") was not a form turn (QA F4,
 * 24 Oct 2026). A metric with no behaviour stays the progression, as in the
 * form proposal. Off, the form slot is left as before.
 */
export function caTemplateMapEnabled(): boolean {
  return envFlag("CA_TEMPLATE_MAP_ENABLED");
}

/**
 * The form is the one the manager named in their own words, newest turn
 * first. The model's formType, the assistant's "**Corrective Action Form**"
 * and the state lines never pick it, and a "Policy reference:" line is not a
 * form request. "Disciplinary Action" (the discipline procedure) is never the
 * violated policy, so the card's source follows the policy the reply names
 * (QA, 24 Oct 2026: coaching and Policy Review requests became a Corrective
 * Action). Off, the form is read as before.
 */
export function formChoiceStatedEnabled(): boolean {
  return envFlag("FORM_CHOICE_STATED_ENABLED");
}

/**
 * FORMS_GUIDE_ENABLED (port of Ask Bubbles' forms guide, the owner's ask: "guide managers on the differences of each
 * form, like what is a CA, what is coaching and so on. Read the forms and that should be the answer."; default off,
 * same flag in both apps). "What is a ca?", "difference between coaching and ca", "which forms can I create here?" are
 * answered from this app's own published form templates and role matrix (`lib/forms/forms-guide.ts`), never from
 * model memory or a knowledge-base miss: on the chat route's own path, and in the agent loop through read_forms_guide
 * (the tool and its prompt line exist only with the flag on). Off, those turns are answered exactly as before.
 */
export function formsGuideEnabled(): boolean {
  return envFlag("FORMS_GUIDE_ENABLED");
}

/**
 * A policy or document phrase is not a place (ported from Ask Bubbles,
 * conv_mvmcetjw2i4vtwz). Off, the salon readers are unchanged. On, the
 * "<place>, <state>" reader reads each manager turn on its own and skips a
 * span that names a policy, manual, section or similar document, so "cite
 * animals in the workplace policy" followed by "at Kearney, NE" is not read
 * as a place called "the workplace policy at Kearney"; and a labelled
 * current or new location that names a document ("per the new salon
 * policy") is not kept as the salon. Also on, a field label is a place cue
 * and the newest turn's salon replaces the saved one: "location st joe"
 * after "salon is wornall" is St Joseph (QA Round 4).
 */
export function placeSpanGuardEnabled(): boolean {
  return envFlag("PLACE_SPAN_GUARD_ENABLED");
}

/**
 * The salon the newest manager turn names is the card's salon, whichever turn
 * that is. "change salon location to <place>, <state>" and then "create a
 * Corrective Action Form for Test Employee"" kept the place the first turn
 * named (sibling app conv_mvnsstvq2cywp78 / conv_mvnu3j932gpohx4, 25 Oct
 * 2026). On, the intent reading looks at the manager's turns newest first and
 * takes the first that names exactly one salon, a field label or "<place>,
 * <state>" counting as a naming. Off, only this turn's labelled salon wins
 * (PLACE_SPAN_GUARD_ENABLED) and the salon is grounded as before.
 */
export function newestPlaceTurnEnabled(): boolean {
  return envFlag("NEWEST_PLACE_TURN_ENABLED");
}

/**
 * Prior actions read the way managers write them. A list after "received …
 * coaching 9/8" keeps its later comma items that name a step; "prior verbal
 * 9-1-26" and "Her prior coaching is her policy manual acknowledgement on
 * 9/01" are earlier steps; a date governed by "previous / prior / coached /
 * jba manual / policy manual acknowledgement" never dates the form; and an
 * action plan that is only the history label is dropped. Off, the readers
 * are unchanged.
 */
export function priorActionsParseEnabled(): boolean {
  return envFlag("PRIOR_ACTIONS_PARSE_ENABLED");
}

/**
 * Words that are not a person never become the employee: a placeholder
 * ("blank", "n/a", "unknown"), a phrase that starts with a verb ("require
 * practice"), a product or service this business sells, a place on the
 * salon roster, and the app's own lines and lists (the stored "Policy
 * reference: …" line, an assistant reply, a bulleted or priced offer list).
 * Off, the readers take names as they do today.
 */
export function notANameGuardEnabled(): boolean {
  return envFlag("NOT_A_NAME_GUARD_ENABLED");
}

/**
 * The exit form's intake reads what the manager typed (ported from the
 * sibling app's live QA, 25 Oct 2026). A Details answer ("items returned") or
 * the Permanent Address the manager typed is never taken for the employee;
 * "change the reason for resignation to: …" replaces the reason; a yearless
 * "last day 10-24" is the most recent 24 October; "gave notice 9/25 –
 * fulfilled 10/9" fills the fulfilled date; the Permanent Address is read;
 * and "did not call in for her last two shifts" is No Call No Show. Same
 * name in the sibling app. Off, the exit readers read as before.
 */
export function exitIntakeFixEnabled(): boolean {
  return envFlag("EXIT_INTAKE_FIX_ENABLED");
}

/**
 * A reading note beside the JBA Policy Manual p.19 cell-phone sentence when
 * the grounding holds it: "not in back pockets, charging in the break room,
 * or sitting on top of a drawer till" lists three places the phone may NOT
 * be (sibling app conv_mvnoscyz200gtat, QA 25 Oct 2026). The note goes in the
 * per-turn grounding block, never in the manual text or a cached manual
 * block. Off, the grounding is exactly as before.
 */
export function manualNegatedListNoteEnabled(): boolean {
  return envFlag("MANUAL_NEGATED_LIST_NOTE_ENABLED");
}

/**
 * The form's employee stays the employee. A person the manager's account
 * mentions ("onboarding with new hire Test Newhire") does not replace them on
 * a later turn (QA round 10, conv_mvnjix4r2wm7u7r). Here: "Which date goes on
 * the form?" is answered in the manager's words; the lines the app writes
 * onto the question ("The employee is test employee. It happened on
 * 10/16/2026.") are not an answer, so "create the ca" after that question is
 * not dropped from the name readers. Off, a turn is a date answer as before.
 */
export function keepFormEmployeeEnabled(): boolean {
  return envFlag("KEEP_FORM_EMPLOYEE_ENABLED");
}

/**
 * A directory title counts as stated only as a whole word, and a short
 * all-capitals title ("HR") only as the manager typed it. "throught the
 * rest" is not "HR", and neither is "1 hr late" (QA round 10,
 * conv_mvnjo8k22hy75ii). A title the slot model typed is kept only when the
 * manager's words carry it. Off, the title is grounded as before.
 */
export function titleWholeWordEnabled(): boolean {
  return envFlag("TITLE_WHOLE_WORD_ENABLED");
}

/**
 * The Corrective Action Form's Action Plan is the manager's, or blank (Pau,
 * 25 Oct 2026). A plan they typed ("action plan: …") goes on the card and the
 * form word for word. With none typed, nothing is written: no "Management
 * will review …" sentence, no closing, no model summary. Off, the plan is
 * built as it is today.
 */
export function actionPlanManagerOnlyEnabled(): boolean {
  return envFlag("ACTION_PLAN_MANAGER_ONLY_ENABLED");
}

/**
 * A reformat turn keeps the sources of the answer it reformats. "Make this a
 * downloadable document", "put that in a table", "summarize that" is searched
 * again with the question the previous answer was written for, and those rows
 * go first, so the reply does not "correct" claims whose sources it can no
 * longer see (QA, conv_mufp73ez8pl7992). Removing [S#] markers also never
 * leaves their grammar behind ("two markers, and, that"). Off, retrieval and
 * marker stripping are as before.
 */
export function reformatKeepsSourcesEnabled(): boolean {
  return envFlag("REFORMAT_KEEPS_SOURCES_ENABLED");
}

/**
 * The coaching framework covers an issue it does not name. With the framework
 * among the sources, the prompt tells the model to answer from its general
 * sections (root cause, performance vs behavior, conversation structure), cite
 * them, and say only that no section names this exact issue, instead of "the
 * knowledge base does not have it" (QA, sibling app conv_mvb28ztb85z53mc).
 * Off, the prompt is byte-for-byte as before.
 */
export function frameworkGeneralSectionsEnabled(): boolean {
  return envFlag("FRAMEWORK_GENERAL_SECTIONS_ENABLED");
}

/**
 * A question is answered, never routed into a form (P0, live replay 25 Oct
 * 2026: "how many hours is a part-time tanning consultant?" came back as
 * "Which form did you mean?", "smoking policy" as "Who is this Corrective
 * Action Form for?"). On, a turn `question-not-form.ts` reads as a question
 * skips the slot reader, the remap, the proposal and the open-form correction
 * and revision paths, and is answered. Off, every turn is routed as before.
 */
export function questionNotFormEnabled(): boolean {
  return envFlag("QUESTION_NOT_FORM_ENABLED");
}

/**
 * An edit typed in chat is applied to its field or answered, and dates follow
 * the incident (QA history replay, 25 Oct 2026). "change observation of
 * offense to: …" replaces that line with the manager's text; "add that …"
 * appends their clause; "clean up my grammar", "change the salon to …" and
 * "can you edit the form I already finalized" are never appended to the
 * Observation. "X instead of Y" names X. A prior action's date is never the
 * form's Date or its Follow-up, Follow-up comes only from a follow-up or
 * review phrase, and "today" dates the form today. Off, every reader is as
 * before.
 */
export function formEditDateRulesEnabled(): boolean {
  return envFlag("FORM_EDIT_DATE_RULES_ENABLED");
}

/**
 * A follow-up that names its own documents or nouns ("The NCR and
 * Fitzpatrick Skin Type Chart, EFT Agreements") is searched on them when the
 * retrieval rewrite kept none of them and searched only the earlier turn's
 * subject ("Employment Verification"). Off, the rewritten query is searched
 * as it is. Same name in both apps. Default off.
 */
export function followupNewTopicRetrievalEnabled(): boolean {
  return envFlag("FOLLOWUP_NEW_TOPIC_RETRIEVAL_ENABLED");
}

/**
 * The exit form's How Employee Resigned line also reads a resignation the
 * manager says was given verbally ("she told me verbally", "verbal notice"),
 * as "Verbal" (Pau's decision, 25 Oct 2026). A bare "she resigned" still
 * leaves the line blank, and "verbal warning" is never a method. Off, the
 * methods read are exactly as before.
 */
export function resignMethodFollowupEnabled(): boolean {
  return envFlag("RESIGN_METHOD_FOLLOWUP_ENABLED");
}

/**
 * A form the manager named is kept only as itself (QA, 25 Oct 2026, ported
 * from Ask Bubbles, which ships it unflagged). A named template that is not
 * published opens no card, and the slot model's or the saved form does not
 * stand in for it; a named kind of form ("… interview form") keeps only a
 * form of that kind. Off, the form is read as before.
 */
export function namedFormExactEnabled(): boolean {
  return envFlag("NAMED_FORM_EXACT_ENABLED");
}

/**
 * A full-remap card names the manager's turns it was read from (QA H1, 25 Oct
 * 2026, found in the sibling app), so Create draft prefills the form from them
 * instead of filing it blank. Off, the remap card names no turns, as before.
 * See `lib/ai/remap-draft-sources.ts`.
 */
export function remapDraftSourcesEnabled(): boolean {
  return envFlag("REMAP_DRAFT_SOURCES_ENABLED");
}

/**
 * The browser's reading of REMAP_DRAFT_SOURCES_ENABLED, for the Create step
 * (`chat/create-inline-form.ts`): a draft whose notes are empty is written
 * from the card's own lines only with this on. Only a statically written
 * `process.env.NEXT_PUBLIC_…` is inlined by Next, so it is read here, not
 * through `envFlag`. Off, a card with no usable turns files a blank draft and
 * says so, as before.
 */
export function remapDraftSourcesClientEnabled(): boolean {
  return flagOn(process.env.NEXT_PUBLIC_REMAP_DRAFT_SOURCES_ENABLED);
}

/**
 * A new form asked for is never read as "show me the form on file" (QA B22,
 * 25 Oct 2026, both apps): "… for no call no show on 10/22" read "show" as
 * the verb and put another chat's corrective action back in the thread. On,
 * incident phrases that contain a reopen verb ("no call no show", "didn't
 * show up") are not read as one, and a turn that opens by asking for a
 * document ("Draft a …", "Write up …", "I need a …") is never a reopen. Off,
 * the reopen reading is exactly as before.
 */
export function reopenVerbGuardEnabled(): boolean {
  return envFlag("REOPEN_VERB_GUARD_ENABLED");
}

/**
 * A form on file is asked for with any verb that opens it, not only "edit"
 * (QA, 6 Nov 2026; QA's history review of a location manager's chats, 5 Nov
 * 2026: "bring up <name>'s corrective action", "bring up an old coaching form
 * for <first name>" started over). On, a request that leads with "bring up",
 * "pull up", "open" or "find" and names a person and a form opens that
 * person's form on file through the "edit" reopen path (a finalized one as a
 * new draft of it), or says none is on file; and a form named only as "CA" /
 * "corrective action" ("Change <name> CA") counts as named. A request to
 * create one ("write up", "create", "make") still creates. Off, the reopen
 * reading is exactly as before.
 */
export function reopenByAnyOpenVerbEnabled(): boolean {
  return envFlag("REOPEN_BY_ANY_OPEN_VERB_ENABLED");
}

function flagOn(value: string | undefined): boolean {
  if (typeof value !== "string") return false;
  return ON.has(value.trim().toLowerCase());
}

/**
 * A typed question waits until stored history has loaded, and a conversation
 * created during that wait is kept.
 *
 * Off (the default) leaves hydration and send exactly as they are.
 *
 * The chat screen and the store are client components. Next inlines a
 * statically written `process.env.NEXT_PUBLIC_*` name into that bundle and
 * does not expose any other name there, so the browser reads
 * `NEXT_PUBLIC_SEND_AFTER_HYDRATE_ENABLED` that way. The server and the
 * tests read `SEND_AFTER_HYDRATE_ENABLED`. Either spelling turns it on.
 */
export function sendAfterHydrateEnabled(): boolean {
  return (
    envFlag("SEND_AFTER_HYDRATE_ENABLED") ||
    envFlag("NEXT_PUBLIC_SEND_AFTER_HYDRATE_ENABLED") ||
    flagOn(process.env.NEXT_PUBLIC_SEND_AFTER_HYDRATE_ENABLED)
  );
}

/**
 * Finalized-form edits carry a reason and a revision number, and the
 * revision chain shows: "Revised <date> (supersedes <ref>)" on a revision and
 * "Superseded <date> by <ref>" on the original, on the PDF and the form view,
 * plus "Revision N of <ref>" with a link to the previous version.
 *
 * Off (the default) leaves the shipped revise flow exactly as it is: no
 * reason is asked for or recorded, the history route answers 404, and the
 * PDF footer is byte-identical. On, the server refuses an edit of a
 * finalized form that gives no reason.
 *
 * The browser reads `NEXT_PUBLIC_FORM_REVISIONS_ENABLED` (see
 * `formRevisionsUiEnabled`). Turn both on together: the server refuses an
 * edit without a reason, and only the browser flag shows the reason dialog.
 * Either spelling turns the server side on.
 */
export function formRevisionsEnabled(): boolean {
  return envFlag("FORM_REVISIONS_ENABLED") || envFlag("NEXT_PUBLIC_FORM_REVISIONS_ENABLED");
}

/**
 * The browser half of `formRevisionsEnabled`: the reason dialog, the marks
 * and the history on the form card, the form page and the register row.
 * Next inlines only a statically written `process.env.NEXT_PUBLIC_*` name
 * into a client bundle, so the name is written out here.
 */
export function formRevisionsUiEnabled(): boolean {
  return flagOn(process.env.NEXT_PUBLIC_FORM_REVISIONS_ENABLED);
}

/**
 * The composer's reading of CHAT_LONG_MESSAGE_ENABLED. Only a statically
 * written `process.env.NEXT_PUBLIC_*` name reaches a client bundle, so the
 * browser reads the public twin and nothing else. Off, the composer renders
 * and sends exactly as it did.
 */
export function chatLongMessageClientEnabled(): boolean {
  const inlined = process.env.NEXT_PUBLIC_CHAT_LONG_MESSAGE_ENABLED;
  return typeof inlined === "string" && ON.has(inlined.trim().toLowerCase());
}

/**
 * A chat message may be up to 12,000 characters instead of 4,000
 * (`LONG_MESSAGE_LIMIT` in `lib/chat/message-limit.ts`). Over the limit the
 * route returns a 400 that says how long the message is; nothing is cut.
 * Off (the default), the route keeps the 4,000-character check and its
 * wording exactly as they are.
 *
 * The composer is a client component, so the browser reads
 * `NEXT_PUBLIC_CHAT_LONG_MESSAGE_ENABLED`, written out statically for Next
 * to inline. The server reads either spelling, so a deployment that sets
 * only the public name never shows a 12,000 limit the route refuses.
 */
export function chatLongMessageEnabled(): boolean {
  return (
    envFlag("CHAT_LONG_MESSAGE_ENABLED") ||
    envFlag("NEXT_PUBLIC_CHAT_LONG_MESSAGE_ENABLED") ||
    flagOn(process.env.NEXT_PUBLIC_CHAT_LONG_MESSAGE_ENABLED)
  );
}

/**
 * The form's date is the incident date the manager stated, or the day the
 * form is created — never a deadline, due date, assignment date, prior-action
 * date or a "by <date>" (Pau's coordinator, 25 Oct 2026, D3). Off, the date
 * readers keep main's reading.
 */
export function formDateIncidentOnlyEnabled(): boolean {
  return envFlag("FORM_DATE_INCIDENT_ONLY_ENABLED");
}

/**
 * A terse "ca <name> <what happened> <date> verbal 25 deduct" line is written
 * out as the long form before it is read, so the name, salon, date, warning
 * level and payroll amount are read as they are from a full sentence (Ask
 * Sunny conv_mvoffldz24z2t0u, 25 Oct 2026). See `ai/terse-slots.ts`. Off, the
 * turn is read as typed.
 */
export function terseSlotReadEnabled(): boolean {
  return envFlag("TERSE_SLOT_READ_ENABLED");
}

/**
 * Chat answers never repeat a default-password format or Social Security
 * digits from the knowledge base (QA P0, 25 Oct 2026; same flag in both
 * apps). The sentence is taken out of the excerpts the model is given and of
 * the reply and its cited excerpts, and the person is told to ask their
 * manager or HR to reset it. Knowledge rows are not changed. Off, the text is
 * as retrieved.
 */
export function sensitiveDefaultsRedactEnabled(): boolean {
  return envFlag("SENSITIVE_DEFAULTS_REDACT_ENABLED");
}

/**
 * "I forgot my password" (any spelling) is answered about this app first:
 * click "Forgot your password?" on the log-in screen (QA and Pau, 25 Oct
 * 2026; same flag in both apps). Another system is talked about only when
 * the manager names it. Off, the turn is answered as before.
 */
export function appPasswordHelpEnabled(): boolean {
  return envFlag("APP_PASSWORD_HELP_ENABLED");
}

/**
 * Cleaning left undone cites the manual's Care and Cleaning of Equipment and
 * Facilities section, chosen by the code (Code 3, policy reading; QA T5,
 * 25 Oct 2026): "cleaning duties not being completed", "weren't done",
 * "didn't get done", "left dirty". Other duties left undone in those words are
 * the Standards of Conduct. Off, the policy is read exactly as before.
 */
export function policyCleaningIncidentEnabled(): boolean {
  return envFlag("POLICY_CLEANING_INCIDENT_ENABLED");
}

/**
 * Specific incidents cite their own manual section, chosen by the code (Code 9,
 * policy reading; QA, 26 Oct 2026): no wet floor sign -> Safety in the
 * Workplace, a long break -> Meal and Rest Policy, a social media post ->
 * Social Media Policy, sexual comments -> Sexual and Other Forms of
 * Harassment, a pet at work -> Animals in the Workplace, theft, cash
 * shortages, insubordination and talking badly about coworkers -> the page of
 * the Standards of Conduct that lists them. A coaching form's "other" topic
 * is no longer primed with "Punctuality". Off, the policy and the topic are
 * read exactly as before.
 */
export function policySpecificTopicsEnabled(): boolean {
  return envFlag("POLICY_SPECIFIC_TOPICS_ENABLED");
}

/**
 * A prior action's date is not a follow-up date (QA Sunny tester batch 13,
 * S16 and S19, 26 Oct 2026). "She already had a verbal on 06/25/2026 and a
 * written on 07/28/2026" listed both under Prior actions and also as
 * "Follow-up: 6/25/2026" and "Follow-up: 7/28/2026": the card counted every
 * date that was not the incident's as a follow-up, and PRIOR_ACTIONS_PARSE
 * takes the earlier steps' dates out of the incident dates. On, a date the
 * earlier-step reader lists is never a Follow-up line. Off, the card's
 * Follow-up lines are exactly as before.
 */
export function followUpNotPriorEnabled(): boolean {
  return envFlag("FOLLOW_UP_NOT_PRIOR_ENABLED");
}

/**
 * A US state code after a place ("Dodge, NE", "lawrence, ks") is never a
 * second person when a chat card is created (production, 26 Oct 2026: "…at
 * Dodge, NE. She did not clock in…" was refused as naming "Odalys
 * Merriweather, NE"; same flag in both apps). See
 * `forms/state-code-place.ts`. Off, the conversation is read as typed.
 */
export function stateCodeNotAPersonEnabled(): boolean {
  return envFlag("STATE_CODE_NOT_A_PERSON_ENABLED");
}

/**
 * A Google review question gets the Google Reviews page's month-to-date
 * figures, goal and pace for the caller's salons, and only with View Google
 * reviews. Off, review questions keep the existing path.
 */
export function googleReviewsInChatEnabled(): boolean {
  return envFlag("GOOGLE_REVIEWS_IN_CHAT_ENABLED");
}

/**
 * Every daily (incremental) Apify run re-reads the current and the previous
 * calendar month (Central), so a review Google removed from either is marked
 * (or a restored one unmarked) on the next run, not only when a run happens to
 * cover it again (two District Managers and a Regional Director, 10 Dec 2026:
 * November showed 10+ for salons that finished below 10). See
 * `lib/reviews/apify/recheck.ts`. Off, the cutoff and the limit are as before.
 */
export function googleReviewsRecheckRecentMonthsEnabled(): boolean {
  return envFlag("GOOGLE_REVIEWS_RECHECK_RECENT_MONTHS_ENABLED");
}

/**
 * A closed month's Google review figure also says how many reviews counted in
 * it Google removed after the month ended (the page, the chat block and the
 * loop's read_reviews), so a figure that dropped after the 1st is explained,
 * not silent (10 Dec 2026). See `lib/reviews/closed-month-changes.ts`. Off,
 * nothing reads the removed reviews and every reader is as before.
 */
export function googleReviewsClosedMonthChangesEnabled(): boolean {
  return envFlag("GOOGLE_REVIEWS_CLOSED_MONTH_CHANGES_ENABLED");
}

/**
 * A Corrective Action or coaching draft is never filed blank (found in the
 * sibling app's production, 26 Oct 2026: `drafted` with no fields and nothing
 * rejected, from Create clicks fired several at once). The model's tool call
 * is read when its `values` / `checked` came back JSON-encoded, one object per
 * section, keyed by label, or with a single option as text; a model call that
 * threw (429, 529, overloaded), answered with no tool call, or left no
 * narrative although the notes hold an account is tried again up to twice
 * (after 1 s, then 3 s), as is a failed framework read; if it is still empty,
 * the Observation is the manager's own incident clause. Every reason goes on
 * a drafted event, with `{"fallback": "manager_words"}` where used. See
 * `forms/draft-never-blank.ts`. Off, the draft route is unchanged.
 */
export function draftNeverBlankEnabled(): boolean {
  return envFlag("DRAFT_NEVER_BLANK_ENABLED");
}

/**
 * NAME_BEFORE_TITLE_ENABLED (QA, 26 Oct 2026): "ca for <first> <last>, team member at
 * <salon>" in lowercase left the Employee unread, and "for <First> <Last> Team
 * Member at <salon>" dropped the surname. A two-word name right before a job
 * title is read as the name, with the title after a comma. See
 * `ai/name-before-title.ts`. Off, the turn is read as typed.
 */
export function nameBeforeTitleEnabled(): boolean {
  return envFlag("NAME_BEFORE_TITLE_ENABLED");
}

/**
 * With LATE_OPEN_DATE_ENABLED on, payroll deduct is read from this form only
 * (QA, 26 Oct 2026; same flag in both apps): what the manager's own turns
 * state, and a bare Yes/No only as the reply to the payroll question just
 * asked on a Corrective Action Form. A bare "Yes" after an exit form, a
 * resignation or a Coaching Form is never stored as payroll deduct. See
 * `latePayrollFromForm` in `ai/intent-slots.ts`. Off, exactly as before.
 */
export function latePayrollFromFormEnabled(): boolean {
  return envFlag("LATE_OPEN_PAYROLL_FROM_FORM_ENABLED");
}

/**
 * The stored-slot lines put ahead of a turn ("The form is the Corrective
 * Action Form. The employee is … Policy reference: …") are not a new request
 * for the form (Sunny tester, 26 Oct 2026: "no payroll deduct" restarted the
 * Corrective Action, and its card was drafted from that turn alone). On, the
 * proposal decides whether a turn starts a new form from the manager's own
 * words. Off, as before.
 */
export function storedSlotsNotARequestEnabled(): boolean {
  return envFlag("STORED_SLOTS_NOT_A_REQUEST_ENABLED");
}

/**
 * A coaching or prior step said as its own sentence on a Corrective Action
 * (QA, 26 Oct 2026, Ask Sunny production; same flag in both apps): "i coached
 * her on 10-16 about being late", "coached her 10-16, written warning on
 * 10-20" are Prior actions rows, never the form's Date, and never the
 * Observation of Offense in place of the incident ("she was late again
 * today" stays). See `heldStepSpans` in `forms/form-date-answer.ts` and
 * `withObservation` in `ai/keep-filled-slots.ts`. Off, read as before.
 */
export function priorSentenceFixEnabled(): boolean {
  return envFlag("PRIOR_SENTENCE_FIX_ENABLED");
}

/**
 * A Corrective Action whose policy is Attendance gets Pau's attendance Action
 * Plan, with no follow-up date (26 Oct 2026; same flag in both apps). See
 * `forms/attendance-action-plan.ts`. Off, the plan is built as before.
 */
export function attendanceActionPlanEnabled(): boolean {
  return envFlag("ATTENDANCE_ACTION_PLAN_ENABLED");
}

/**
 * The yellow note "Woven does not see a matching policy in the knowledge base,
 * so the policy fields are left for you to complete." is not shown on the form
 * (Pau, 26 Oct 2026; same flag in both apps). The policy fields still stay
 * blank for the manager as before; only the note goes. A real failure, such as
 * the manual not being searchable, still says so. Off, the note shows.
 */
export function hideNoPolicyMatchNoticeEnabled(): boolean {
  return envFlag("HIDE_NO_POLICY_MATCH_NOTICE_ENABLED");
}

/**
 * A payroll answer with typos ("yes payrol ldeduct") is never read as the
 * employee's name, so the card is not called out of date for "payrol ldeduct"
 * (manager, 26 Oct 2026; same flag in both apps). See `forms/payroll-words.ts`.
 * Off, names are read as before.
 */
export function payrollTypoNotANameEnabled(): boolean {
  return envFlag("PAYROLL_TYPO_NOT_A_NAME_ENABLED");
}

/**
 * The manager's answer to "Which date goes on the form?" sets the form's date
 * (QA, 26 Oct 2026; same flag in both apps): "10-15", "the 15th" and "most
 * recent" are answers, also after a turn in between ("She is at Kearney"),
 * and "most recent" is never read as a person. See `incident-dates.ts`. Off,
 * read as before.
 */
export function dateAnswerAppliedEnabled(): boolean {
  return envFlag("DATE_ANSWER_APPLIED_ENABLED");
}

/**
 * ANSWER_NOT_A_NAME_ENABLED (default off): the employee-name reader in
 * `proposal.ts` skips a payroll answer ("yes payrol ldeduct") and a date answer
 * ("most recent"), so the card's sources do not restart at it. Reads through
 * PAYROLL_TYPO_NOT_A_NAME_ENABLED and DATE_ANSWER_APPLIED_ENABLED, which must
 * also be on. See `forms/answer-not-a-name.ts`.
 */
export function answerNotANameEnabled(): boolean {
  return envFlag("ANSWER_NOT_A_NAME_ENABLED");
}

/**
 * A one-line request carries its own account (QA, 26 Oct 2026; same flag in
 * both apps): in "create a verbal ca for <name> at kearney ne, she was late on
 * 10-15-26" the clause after the comma is what happened, so a draft the model
 * left blank is retried and then written from it (DRAFT_NEVER_BLANK). See
 * `managerAccountClause` in `forms/draft-never-blank.ts`. Off, as before.
 */
export function requestLineAccountEnabled(): boolean {
  return envFlag("REQUEST_LINE_ACCOUNT_ENABLED");
}

/**
 * "not payroll deductible" is a No (manager, 26 Oct 2026): it was not read,
 * and "Is payroll deduct applicable?" was asked on every turn. The reader
 * (`forms/payroll-deduct-answer.ts`, which imports nothing) reads the same
 * variable itself. Off, as before.
 */
export function notDeductibleReadEnabled(): boolean {
  return envFlag("NOT_DEDUCTIBLE_READ_ENABLED");
}

/**
 * An earlier step told in a sentence is a Prior actions row (managers, 26 Oct
 * 2026): "note a verbal ca was given on 9-1-26" and "she was issued a verbal
 * ca on 10.1 for this same thing" listed none. See `sentenceSteps` in
 * `forms/prior-actions.ts`. Off, as before.
 */
export function priorStepSentenceEnabled(): boolean {
  return envFlag("PRIOR_STEP_SENTENCE_ENABLED");
}

/**
 * A notice worked to the last day was fulfilled on it (manager, 26 Oct 2026):
 * "her last day worked was 9-28-26" with "gave and worked 2 week notice" left
 * "Date that notice was fulfilled" blank. See `readExitFacts` in
 * `forms/exit-facts.ts`. Off, as before.
 */
export function exitFulfilledIsLastDayEnabled(): boolean {
  return envFlag("EXIT_FULFILLED_IS_LAST_DAY_ENABLED");
}

/**
 * A Prior actions row dated after today is never kept (QA LS-B11 in the
 * sibling app, 26 Oct 2026; same flag in both apps): a typo "11-1-26" the
 * manager corrected to "11-1-25" left "Coaching — signed 11/01/2026" on the
 * draft. See `groundPriorActions` in `forms/prior-actions.ts`. Off, as before.
 */
export function futurePriorRowDropEnabled(): boolean {
  return envFlag("FUTURE_PRIOR_ROW_DROP_ENABLED");
}

/**
 * With no employee named, the chat asks one plain question — "Who is this
 * form for? Tell me the employee's full name." — never a list of details
 * (Pau, 26 Oct 2026; same flag in both apps). This covers the Corrective
 * Action intake ("ca", "blank corrective action form"); the coaching card's
 * list in the protected `ai/form-proposal.ts` follows on Pau's approval. Off,
 * as before.
 */
export function nameQuestionOnlyEnabled(): boolean {
  return envFlag("NAME_QUESTION_ONLY_ENABLED");
}

/**
 * A missed meeting with no lateness keeps the general Action Plan, not the
 * attendance (lateness) wording (QA LS-B8 / SX1, 26 Oct 2026; same flag in
 * both apps). The policy pick is unchanged. See `missedMeetingNotLateness` in
 * `forms/attendance-action-plan.ts`. Off, as before.
 */
export function meetingNotLatenessPlanEnabled(): boolean {
  return envFlag("MEETING_NOT_LATENESS_PLAN_ENABLED");
}

/**
 * The Action Plan says the deduction: "<name> will be payroll deducted $3.25."
 * when payroll deduct is Yes and the manager stated an amount (QA SX2 / SX3,
 * 26 Oct 2026; same flag in both apps). See `forms/plan-payroll-sentence.ts`.
 * Off, as before.
 */
export function planPayrollSentenceEnabled(): boolean {
  return envFlag("PLAN_PAYROLL_SENTENCE_ENABLED");
}

/**
 * A job title is never the incident (manager, 26 Oct 2026): "create corrective
 * action form for <name>, Salon Director" filed "Observed: Salon Director."
 * With the flag on the manager's-words fallback skips a clause that is only a
 * job title. See `issueFromRequest` in `forms/draft-never-blank.ts`. Off, as
 * before.
 */
export function jobTitleNotIncidentEnabled(): boolean {
  return envFlag("JOB_TITLE_NOT_INCIDENT_ENABLED");
}

/**
 * A drafted Prior actions row dated on an incident date is invented (QA BT4,
 * 26 Oct 2026; same flag in both apps): "Verbal coaching on lateness —
 * 10/15/2026" from "verbal" and "10-15", when the manager named no step on
 * 10/15. Such a row is removed unless the manager named a step on that day or
 * a form on file has it. See `groundPriorActions` in `forms/prior-actions.ts`.
 * Off, as before.
 */
export function priorRowNotOnIncidentDateEnabled(): boolean {
  return envFlag("PRIOR_ROW_NOT_ON_INCIDENT_DATE_ENABLED");
}

/**
 * On top of DATE_ANSWER_APPLIED_ENABLED (QA BT4, 26 Oct 2026; same flag in both
 * apps): the date question stays on every card until answered, the answer
 * counts after other answers (the app's own lines around it are skipped), and
 * a reply with two dates picks neither. Off, the live date answer is unchanged.
 * See `incident-dates.ts`.
 */
export function dateAnswerKeepsOpenEnabled(): boolean {
  return envFlag("DATE_ANSWER_KEEPS_OPEN_ENABLED");
}

/**
 * An animal anywhere in a sentence about being at work is the Animals in the
 * Workplace incident, and "cite <policy>" names that policy (QA SX5, Pau 27 Oct
 * 2026; same flag in both apps): "came into the salon to show her team her
 * new puppy" cited Standards of Conduct. See `specific-policy-topics.ts` and
 * `named-policy-section.ts`. Off, as before.
 */
export function animalAnywhereEnabled(): boolean {
  return envFlag("ANIMAL_ANYWHERE_ENABLED");
}

/**
 * The job title the manager typed is the card's Job Title, as typed (ported
 * from Ask Bubbles, QA item 3, 27 Oct 2026; same flag in both apps): "<name>
 * was a <title> at <salon> location" left Job Title empty when the title is
 * not one of this company's. See `ai/job-title-from-words.ts`. Off, as before.
 */
export function jobTitleFromWordsEnabled(): boolean {
  return envFlag("JOB_TITLE_FROM_WORDS_ENABLED");
}

/**
 * A Corrective Action card with no account asks what happened (QA P1, 26 Oct
 * 2026; same flag in both apps): "create corrective action form for <name>,
 * Salon Director" drafted with no account and no question. See
 * `ai/ca-what-happened.ts`. Off, as before.
 */
export function caAsksWhatHappenedEnabled(): boolean {
  return envFlag("CA_ASKS_WHAT_HAPPENED_ENABLED");
}

/**
 * A duty not done is an account (Pau, sf-s28, 5 Nov 2026; same flag in both
 * apps): "can i give a ca for not signing off on the cleaning check list" then
 * "can you write me a ca for <name>" was answered "You haven't told me what
 * happened yet". See `ai/ca-what-happened.ts`. Off, as before.
 */
export function omissionIsAccountEnabled(): boolean {
  return envFlag("OMISSION_IS_ACCOUNT_ENABLED");
}

/**
 * The ask is not the account (Pau, sf-s28, 5 Nov 2026; same flag in both
 * apps): "can i give a ca for not signing off on the cleaning check list" was
 * the card's whole Observation of Offense. See `ai/remap-incident.ts`
 * managerAccount. Off, as before.
 */
export function observationWithoutAskEnabled(): boolean {
  return envFlag("OBSERVATION_WITHOUT_ASK_ENABLED");
}

/**
 * A step's date is not the incident date (QA SF4, 27 Oct 2026; same flag in
 * both apps): "for opening salon late on 9-28-26" / "note a verbal ca was given
 * on 9-1-26" left the card's Date blank and dated the form today. See
 * `forms/step-sentence-dates.ts`. Off, as before.
 */
export function stepDateNotIncidentEnabled(): boolean {
  return envFlag("STEP_DATE_NOT_INCIDENT_ENABLED");
}

/**
 * A warning level stated in an "and"-clause of its own is the card's level (QA
 * S12 / SF4, 27 Oct 2026; same flag in both apps): "this should be a written
 * and note a verbal ca was given on 9-1-26" left the level blank. See
 * `ai/warning-level-clause.ts`. Off, as before.
 */
export function warningLevelAndClauseEnabled(): boolean {
  return envFlag("WARNING_LEVEL_AND_CLAUSE_ENABLED");
}

/**
 * The title set off by a comma right after the name is the typed title (QA
 * S12, 27 Oct 2026; same flag in both apps): "<name>, tan consultant at
 * manhattan". On top of JOB_TITLE_FROM_WORDS_ENABLED, which fills an empty Job
 * Title only. See `ai/job-title-from-words.ts`. Off, as before.
 */
export function jobTitleAppositionEnabled(): boolean {
  return envFlag("JOB_TITLE_APPOSITION_ENABLED");
}

/**
 * The card's "Follow-up:" read-back lists only a date the manager gave a
 * follow-up word to (QA SF9, 27 Oct 2026; same flag in both apps): "jba manual
 * 11-1-25", a corrected prior coaching date, was read back as "Follow-up:
 * 11/1/2025" though the draft has no follow-up. See `ai/form-card-slots.ts`.
 * Off, as before.
 */
export function followUpReadbackCueEnabled(): boolean {
  return envFlag("FOLLOW_UP_READBACK_CUE_ENABLED");
}

/**
 * The exit form's read-back shows the Job Title the card and the draft have
 * (ported from Ask Bubbles, QA 27 Oct 2026; same flag in both apps): with
 * JOB_TITLE_FROM_WORDS it said "Left blank for you to review: Job Title" while
 * the draft had the typed title. See `ai/job-title-from-words.ts`. Off, as
 * before.
 */
export function exitReadbackJobTitleEnabled(): boolean {
  return envFlag("EXIT_READBACK_JOB_TITLE_ENABLED");
}

/**
 * The Follow-Up Coaching Form's policy citation goes with the Original
 * Expectation (QA P5, 27 Oct 2026; same flag in both apps): it went into
 * Follow-Up Observation, which stays blank until the follow-up has happened,
 * so that field read "Policy reference: …". See `ai/policy-citation-fields.ts`.
 * Off, as before.
 */
export function followUpCitationFieldEnabled(): boolean {
  return envFlag("FOLLOW_UP_CITATION_FIELD_ENABLED");
}

/**
 * A request to the app ("can you clean up my grammar and capitalizing on proper
 * nouns?") is not the account, and a grammar request is answered (QA P5, 27 Oct
 * 2026; same flag in both apps): it was added to the card's Observation word
 * for word and never answered. See `ai/keep-filled-slots.ts`. Off, as before.
 */
export function grammarAskNotAccountEnabled(): boolean {
  return envFlag("GRAMMAR_ASK_NOT_ACCOUNT_ENABLED");
}

/**
 * A Job Title read in lower case is written in title case (QA S1 live, 27 Oct
 * 2026; same flag in both apps): "tan consultant" was saved as typed. See
 * `ai/job-title-from-words.ts`. Off, as before.
 */
export function jobTitleCaseEnabled(): boolean {
  return envFlag("JOB_TITLE_CASE_ENABLED");
}

/**
 * A job title the manager typed keeps an initialism upper case: "she is an HR
 * assistant" (or "an hr assistant") is "HR Assistant" on the card, never "Hr
 * Assistant" (QA, #207; the title casing of `job-title-from-words.ts`). Only
 * HR, IT, DM and GM; every other word is Capitalized as before. Off, as
 * before.
 */
export function titleInitialismCaseEnabled(): boolean {
  return envFlag("TITLE_INITIALISM_CASE_ENABLED");
}

/**
 * A clause that only sets the warning level or only lists a prior step is not
 * the account (QA S12, 27 Oct 2026; same flag in both apps): "this should be a
 * written and note a verbal ca was given on 9-1-26" went into the card's
 * Observation of Offense. See `ai/account-clauses.ts`. Off, as before.
 */
export function levelStepNotAccountEnabled(): boolean {
  return envFlag("LEVEL_STEP_NOT_ACCOUNT_ENABLED");
}

/**
 * The reply's "Job title:" line says the card's title (QA live, 27 Oct 2026;
 * same flag in both apps): with JOB_TITLE_CASE the draft said "Tan
 * Consultant" and the read-back "tan consultant". See
 * `ai/job-title-from-words.ts`. Off, as before.
 */
export function jobTitleReadbackCaseEnabled(): boolean {
  return envFlag("JOB_TITLE_READBACK_CASE_ENABLED");
}

/**
 * A prior step's date is no candidate in the date question (QA live, 27 Oct
 * 2026; same flag in both apps): with STEP_DATE_NOT_INCIDENT on, "note a verbal
 * ca was given on 9-1-26" still made the reply ask "You mentioned more than one
 * date (9/1, 9/28)" although the card was 9/28. See `forms/incident-dates.ts`
 * (`incidentDates`). Off, as before.
 */
export function stepDateNoQuestionEnabled(): boolean {
  return envFlag("STEP_DATE_NO_QUESTION_ENABLED");
}

/**
 * The date reader also reads "2 october", "the 2nd of october", "on 10.2" and
 * "on the 2nd" (QA, 27 Oct 2026; same flag in both apps). See
 * `forms/wider-dates.ts`. Off, as before.
 */
export function widerDateReaderEnabled(): boolean {
  return envFlag("WIDER_DATE_READER_ENABLED");
}

/**
 * The name question uses the first name the manager gave, and is never asked
 * twice in the same words (QA S15, 27 Oct 2026; same flag in both apps): "I
 * have an employee ivy …" then "Yes" got "Who is this form for? Tell me the
 * employee's full name." twice. See `ai/first-name-ask.ts`. Off, as before.
 */
export function firstNameAskEnabled(): boolean {
  return envFlag("FIRST_NAME_ASK_ENABLED");
}

/**
 * The AI reads the form request, the code checks it (Pau, 27 Oct 2026; same
 * flag in both apps). One extra Haiku call per form turn returns each field
 * with the manager's own words it came from; a field is kept only when its
 * quote, the roster, the date readers and the manual agree, and it fills only
 * what today's readers left open, never what they settled. A failed or slow
 * call leaves the turn on today's readers. See `ai/reader/`. Off, as before.
 */
export function aiReadsCodeChecksEnabled(): boolean {
  return envFlag("AI_READS_CODE_CHECKS_ENABLED");
}

/**
 * "Marlowe, Quinn" is read as Quinn Marlowe without a model (QA, 27 Oct 2026;
 * same flag in both apps): the AI reader's one measured win, by the reader's own
 * checks alone. A "Last, First" pair in the manager's turns that fits exactly one
 * person on the scoped roster fills an employee today's readers left open, and
 * the Create check takes the part-of-name card. See `ai/reader/last-first.ts`.
 * Off, as before.
 */
export function lastFirstNameReadEnabled(): boolean {
  return envFlag("LAST_FIRST_NAME_READ_ENABLED");
}

/** A checked reading is merged into the turn: the AI reader's, or the Last, First one. */
export function checkedReadingEnabled(): boolean {
  return aiReadsCodeChecksEnabled() || lastFirstNameReadEnabled();
}

/**
 * A bare "$25" right after the payroll amount question is read back and put on
 * the card (QA, 27 Oct 2026; Sunny-only): the routed turn's slot lines hid it
 * from the bare-figure reader. See `ai/amount-answer-saved.ts`. Off, as before.
 */
export function amountAnswerSavedEnabled(): boolean {
  return envFlag("AMOUNT_ANSWER_SAVED_ENABLED");
}

/**
 * A turn that only answers the payroll amount ("i dont know the amount",
 * "$25") is not added to the Observation of Offense (QA, 27 Oct 2026; same
 * flag in both apps). See `forms/amount-answer.ts`. Off, as before.
 */
export function amountAnswerNotAccountEnabled(): boolean {
  return envFlag("AMOUNT_ANSWER_NOT_ACCOUNT_ENABLED");
}

/**
 * One user's traced model calls per UTC day are capped at MODEL_CALL_DAILY_CAP
 * (default 40); over it, the chat answers without calling the model (Pau,
 * 27 Oct 2026; same flag in both apps). See `ai/spend-guard.ts`. Off, as before.
 */
export function modelCallDailyCapEnabled(): boolean {
  return envFlag("MODEL_CALL_DAILY_CAP_ENABLED");
}

/**
 * This month's traced model spend, at list prices, is held under
 * MONTHLY_BUDGET_USD (default 10); at it, no question reaches the model (Pau,
 * 27 Oct 2026; same flag in both apps). See `ai/spend-guard.ts`. Off, as before.
 */
export function monthlyBudgetGuardEnabled(): boolean {
  return envFlag("MONTHLY_BUDGET_GUARD_ENABLED");
}

/**
 * A bare "the 2nd" in the manager's notes is read against today when a draft's
 * dates are checked (QA, 27 Oct 2026; same flag in both apps): the drafted
 * "December 2, 2025" was kept beside a form dated 10/02/2026. See
 * `forms/form-date-grounding.ts`. Off, as before.
 */
export function ordinalDateInDraftEnabled(): boolean {
  return envFlag("ORDINAL_DATE_IN_DRAFT_ENABLED");
}

/**
 * The draft's policy search reads the manager's account only, never a payroll
 * or amount answer, and the drafting rules forbid an opening, shift or role the
 * manager did not write (QA, 27 Oct 2026; same flag in both apps). See
 * `forms/account-only-policy-query.ts`. Off, as before.
 */
export function accountOnlyPolicyQueryEnabled(): boolean {
  return envFlag("ACCOUNT_ONLY_POLICY_QUERY_ENABLED");
}

/**
 * The date reader also reads "last tuesday", "this past monday", "on tuesday",
 * "yesterday" and "today" from the business date (QA, 27 Oct 2026; same flag
 * in both apps). See `forms/relative-dates.ts`. Off, as before.
 */
export function relativeDateReaderEnabled(): boolean {
  return envFlag("RELATIVE_DATE_READER_ENABLED");
}

/**
 * RELATIVE_DAY_PART_WORDS (QA's Sunny live check, 13 Nov 2026; default off): "she no-call no-showed tonight" gave a
 * card with no Date. With the flag "tonight", "this morning", "this afternoon" and "this evening" read as the business
 * today and "last night" as the business yesterday (`forms/relative-dates.ts`, with RELATIVE_DATE_READER). Off, as
 * before.
 */
export function relativeDayPartWordsEnabled(): boolean {
  return envFlag("RELATIVE_DAY_PART_WORDS_ENABLED");
}

/**
 * A card with no date says which of the manager's words it could not read as
 * one and asks for the date (QA, 27 Oct 2026; same flag in both apps). See
 * `ai/unread-date-ask.ts`. Off, as before.
 */
export function unreadDateAskEnabled(): boolean {
  return envFlag("UNREAD_DATE_ASK_ENABLED");
}

/**
 * "yesturday", "tuesdy" and "last tusday" are read by the relative date reader
 * as the day words they can only be (QA, 27 Oct 2026; same flag in both
 * apps). See `forms/typo-match.ts`. Off, as before.
 */
export function dayWordTyposEnabled(): boolean {
  return envFlag("DAY_WORD_TYPOS_ENABLED");
}

/**
 * The chat's readers see the manager's turns with each typo read as the one
 * known word it can only be; employee names never (QA, 27 Oct 2026; same flag
 * in both apps). See `ai/typo-reading-copy.ts`. Off, as before.
 */
export function typoReadingCopyEnabled(): boolean {
  return envFlag("TYPO_READING_COPY_ENABLED");
}

/**
 * The form routes' readers (the draft's notes; the create route's payroll
 * amount) see the manager's words with each typo read as the one known word it
 * can only be; stored text stays as typed (QA, 27 Oct 2026; same flag in both
 * apps). See `ai/typo-reading-copy.ts`. Off, as before.
 */
export function typoReadingRoutesEnabled(): boolean {
  return envFlag("TYPO_READING_ROUTES_ENABLED");
}

/**
 * "i dont know the amount", right after the amount question, is answered with
 * one line instead of the card alone (QA, 27 Oct 2026; same flag in both
 * apps). See `ai/amount-unknown-ack.ts`. Off, as before.
 */
export function amountUnknownAckEnabled(): boolean {
  return envFlag("AMOUNT_UNKNOWN_ACK_ENABLED");
}

/**
 * A salon-scoped manager who names a salon they are not assigned to is told
 * so in the reply (QA, 28 Oct 2026; same flag in both apps). See
 * `ai/out-of-scope-place.ts`. Off, as before.
 */
export function outOfScopePlaceSaidEnabled(): boolean {
  return envFlag("OUT_OF_SCOPE_PLACE_SAID_ENABLED");
}

/**
 * A card never holds a salon the manager is not assigned to: it goes back to
 * the manager's own, or asks which (Pau, 28 Oct 2026; same flag in both
 * apps). See `ai/keeps-own-place.ts`. Off, as before.
 */
export function outOfScopePlaceKeepsOwnEnabled(): boolean {
  return envFlag("OUT_OF_SCOPE_PLACE_KEEPS_OWN_ENABLED");
}

/**
 * While the card is open, "change to coaching" / "change to ca" switch it to
 * the other form (Pau, 28 Oct 2026; same flag in both apps). See
 * `ai/form-type-switch.ts`. Off, as before.
 */
export function formTypeSwitchEnabled(): boolean {
  return envFlag("FORM_TYPE_SWITCH_ENABLED");
}

/**
 * After the form was created, "change to coaching" starts the other form and
 * the reply says the existing one is left as it is (Pau, 28 Oct 2026; same
 * flag in both apps). See `ai/form-type-switch.ts`. Off, as before.
 */
export function formTypeSwitchAfterCreateNoteEnabled(): boolean {
  return envFlag("FORM_TYPE_SWITCH_AFTER_CREATE_NOTE_ENABLED");
}

/**
 * Payroll deduct changed in a finalized form's Change something panel rebuilds
 * the new draft's Action Plan (Pau, 28 Oct 2026; same flag in both apps). See
 * the forms instance route's PATCH. Off, the panel asks the manager to check
 * the plan, as before.
 */
export function cardChangePlanRebuildEnabled(): boolean {
  return envFlag("CARD_CHANGE_PLAN_REBUILD_ENABLED");
}

/**
 * Every Claude call is counted toward the monthly budget, not only the chat
 * answer and the reader: retries, helpers, form revision, the Create card's
 * draft, Sales Totals and template ingest (Pau and QA, 28 Oct 2026; same flag
 * in both apps). See `ai/spend-meter.ts`. Counting only — nothing is blocked
 * that was not before. Off, the guard counts as before.
 */
export function spendGuardAllCallsEnabled(): boolean {
  return envFlag("SPEND_GUARD_ALL_CALLS_ENABLED");
}

/**
 * A first name alone ("quinn") is asked about from the manager's own roster —
 * "Did you mean **Quinn Marlowe** or **Quinn Ashby**?" or "Is this for
 * **Quinn Marlowe**?" — instead of a card for the bare name or a plain "who is
 * this for" (QA and Pau, 28 Oct 2026; same flag in both apps). See
 * `ai/first-name-suggest.ts`. Off, as before.
 */
export function firstNameSuggestEnabled(): boolean {
  return envFlag("FIRST_NAME_SUGGEST_ENABLED");
}

/**
 * A ticked "Other" box is never left with its write-in empty: the write-in
 * gets what happened in the manager's words, else "Other" is unticked (QA,
 * 29 Oct 2026; same flag in both apps). See `forms/other-write-in.ts`. Off,
 * the draft as the model returned it.
 */
export function otherWriteInGuardEnabled(): boolean {
  return envFlag("OTHER_WRITE_IN_GUARD_ENABLED");
}

/**
 * The Other write-in is never a question the manager asked: "Which forms can I
 * create here?" a turn before the coaching request came back as the topic (QA,
 * 30 Oct 2026; same flag in both apps). See `forms/other-write-in.ts`. Off, as
 * before.
 */
export function otherWriteInNotAQuestionEnabled(): boolean {
  return envFlag("OTHER_WRITE_IN_NOT_A_QUESTION_ENABLED");
}

/**
 * The history-state read counts turns in batches of conversation ids, so an
 * account with thousands of chats no longer gets a 503 from
 * GET /api/chat/conversations/import (QA, 31 Oct 2026; same flag in both
 * apps). See `chat/store.ts` `ownHistoryState`. Off, as before.
 */
/**
 * A new request's card reads back as its Observation of Offense only the
 * turns of that request, never an earlier incident in the same chat (QA live
 * check, 3 Nov 2026: "…rugs untl 12;30pm <name> for being late to opening this
 * morning" on the late-opening card). See `ai/keep-filled-slots.ts`. Off, as
 * before.
 */
export function cardObservationOwnRequestEnabled(): boolean {
  return envFlag("CARD_OBSERVATION_OWN_REQUEST_ENABLED");
}

/**
 * "fix her last name …" on a Corrective Action changes the Employee Name on
 * the card and the draft, and says so (Pau, 3 Nov 2026) — only to a name that
 * shares a first or last name with the form's and that exactly one person on
 * the roster has. See `forms/ca-name-from-chat.ts`. Off, as before.
 */
export function caNameFromChatEnabled(): boolean {
  return envFlag("CA_NAME_FROM_CHAT_ENABLED");
}

/**
 * With the card's policy section in force (NEXT_PUBLIC_CARD_POLICY_TO_DRAFT),
 * the "Policy Violated" line cites the sections Direct policy quotes, the
 * card's first — not the box's own section (QA live check, 3 Nov 2026: the
 * quote was Late Opening p.15, the line "Attendance Policy, JBA Policy Manual
 * p.14"). See the draft route. Off, as before.
 */
export function cardPolicyLabelEnabled(): boolean {
  return envFlag("CARD_POLICY_LABEL_ENABLED");
}

/**
 * A card's name that follows a house number in the manager's turns ("coaching
 * form for 123 Main Street") is an address, not a person: the card asks who
 * the form is for, and the next request does not keep it (QA live check, 3 Nov
 * 2026). See `forms/person-guard.ts` `withAddressNotPerson`. Off, as before.
 */
export function addressNotPersonEnabled(): boolean {
  return envFlag("ADDRESS_NOT_PERSON_ENABLED");
}

/**
 * A card that still needs something never repeats the last reply word for
 * word: it says first that it is still waiting on the same answer (the team
 * card's salon/store question, asked twice; the replay pack, 3 Nov 2026).
 * Same flag in both apps. See `forms/reply-guards.ts` `withoutRepeatedAsk`.
 * Off, as before.
 */
export function sameAskNoRepeatEnabled(): boolean {
  return envFlag("SAME_ASK_NO_REPEAT_ENABLED");
}

export function chatHistoryStateChunkedEnabled(): boolean {
  return envFlag("CHAT_HISTORY_STATE_CHUNKED_ENABLED");
}

/**
 * A freshly signed-in browser shows the account's chats even when the
 * history-state read fails: the list the server returned is merged on its own
 * (QA, 31 Oct 2026; same flag in both apps). Read in the browser, so only a
 * statically written `process.env.NEXT_PUBLIC_…` is inlined, at build time.
 * See `store/app-store.tsx`. Off, as before.
 */
/**
 * The draft cites the policy the card cited (QA live check, 3 Nov 2026: the
 * card read "Late Opening p.15", the draft made from it "Attendance p.14").
 * The browser sends the card's heading with the draft request; the draft
 * route uses it where the pinned manual has it. Read on both sides, so a
 * statically written `process.env.NEXT_PUBLIC_…`, inlined at build time. See
 * `forms/card-policy.ts`. Off, as before.
 */
export function cardPolicyToDraftEnabled(): boolean {
  const inlined = process.env.NEXT_PUBLIC_CARD_POLICY_TO_DRAFT_ENABLED;
  return typeof inlined === "string" && ON.has(inlined.trim().toLowerCase());
}

export function chatHistoryTolerantEnabled(): boolean {
  const inlined = process.env.NEXT_PUBLIC_CHAT_HISTORY_TOLERANT_ENABLED;
  return typeof inlined === "string" && ON.has(inlined.trim().toLowerCase());
}

/**
 * An import of a chat this account does not hold yet must prove it is its
 * own: every answered turn recorded for this account; a chat with no turn on
 * record is declined (independent review, 31 Oct 2026; same flag in both
 * apps). The activity read is batched. See `chat/store.ts`. Off, as before.
 */
export function chatImportProvenOwnEnabled(): boolean {
  return envFlag("CHAT_IMPORT_PROVEN_OWN_ENABLED");
}

/**
 * With a Coaching Form draft open, details given in plain words, "make that
 * update", and "update the draft with these details" (the previous answer's)
 * are written into the draft by the open-form revision (ported from Ask
 * Bubbles, QA 30 Oct 2026; same flag in both apps). See
 * `forms/form-content-turn.ts`. Off, as before.
 */
export function formEditPlainWordsEnabled(): boolean {
  return envFlag("FORM_EDIT_PLAIN_WORDS_ENABLED");
}

/**
 * With a form open, an answer that changed nothing never says it updated the
 * form (ported from Ask Bubbles, QA 30 Oct 2026; same flag in both apps). See
 * `forms/form-content-turn.ts` `honestFormReply`. Off, as before.
 */
export function formEditHonestReplyEnabled(): boolean {
  return envFlag("FORM_EDIT_HONEST_REPLY_ENABLED");
}

/**
 * One answer to "is this a person?" for every reader of who a form is for:
 * somebody on the roster always is; a policy ("Must See Behaviors"), a
 * practice run ("Practice") or a metric ("Avg Club") never is (QA, 3 Nov
 * 2026; same flag in both apps). See `forms/person-guard.ts`. Off, as before.
 */
export function personGuardEnabled(): boolean {
  return envFlag("PERSON_GUARD_ENABLED");
}

/**
 * A reply that would open with the same paragraph as the one before it, with
 * no card, is not said again — one line says what moves it on ("It also gave
 * the same refusal 3 times", the 2 Nov 2026 scan; same flag in both apps). See
 * `forms/reply-guards.ts`. Off, as before.
 */
export function refusalNoRepeatEnabled(): boolean {
  return envFlag("REFUSAL_NO_REPEAT_ENABLED");
}

/**
 * "my DM told me …" is the manager's own District Manager, never the
 * employee's title on the card (the 2 Nov 2026 scan; same flag in both apps).
 * See `forms/reply-guards.ts`. Off, as before.
 */
export function titleNotSpeakersManagerEnabled(): boolean {
  return envFlag("TITLE_NOT_SPEAKERS_MANAGER_ENABLED");
}

/**
 * A new form request for a person already in the chat draws its card from its
 * own turns, not an earlier request's ("a new late-opening request reused an
 * older trash-and-rugs incident", the 2 Nov 2026 scan; same flag in both apps).
 * See `forms/this-persons-turns.ts`. Off, as before.
 */
export function newRequestOwnTurnsEnabled(): boolean {
  return envFlag("NEW_REQUEST_OWN_TURNS_ENABLED");
}

/**
 * With a draft open, a turn that names no form, no other person and is not a
 * question is content for that draft — never a new card (the 2 Nov 2026 scan:
 * a Corrective Action's next message started a new draft without what the
 * manager had typed, and that one was finalized; same flag in both apps). See
 * `forms/open-draft-turn.ts`. Off, as before.
 */
export function openDraftKeepsTurnsEnabled(): boolean {
  return envFlag("OPEN_DRAFT_KEEPS_TURNS_ENABLED");
}

/**
 * With a Coaching draft open, "yes, do that", "the details we just
 * discussed!!!" and "include the details of …" are written into the draft's
 * Details, and the answer's "Updating the draft now" / "That's on the card"
 * claims are caught too (ported from Ask Bubbles: a Location Manager, 30 Oct
 * 2026, 2 stars; same flag in both apps). See `forms/form-content-turn.ts`.
 * Off, as before.
 */
export function formEditRefersBackEnabled(): boolean {
  return envFlag("FORM_EDIT_REFERS_BACK_ENABLED");
}

/**
 * A policy named with more in the same message: the rest goes to the revision
 * of the same draft, and the reply never says "everything else is as it was"
 * over a sentence it dropped (the 2 Nov 2026 scan: "Previous Coaching is when
 * she signed the Policy manual May 2025" left Prior Actions empty; same flag
 * in both apps). See `forms/policy-rest-of-turn.ts`. Off, as before.
 */
export function policyChangeRestOfTurnEnabled(): boolean {
  return envFlag("POLICY_CHANGE_REST_OF_TURN_ENABLED");
}

/**
 * No reply says the form changed, or that something was checked against the
 * records, unless this turn changed the form: "now reads …", "Confirmed
 * against records … matching Woven" are caught on every line about the form,
 * the name or the record (the 2 Nov 2026 scan; same flag in both apps). See
 * `forms/form-content-turn.ts`. Off, as before.
 */
export function claimGuardEnabled(): boolean {
  return envFlag("CLAIM_GUARD_ENABLED");
}

/**
 * "fix her last name …", "the name is supposed to be …", "the correct way is
 * …" correct the name on the open draft, as "change her name to …" does (the
 * 2 Nov 2026 scan; same flag in both apps). See `forms/name-correction-words.ts`.
 * Off, as before.
 */
export function nameCorrectionWordsEnabled(): boolean {
  return envFlag("NAME_CORRECTION_WORDS_ENABLED");
}

/**
 * With a draft open, a reply never offers a form selection ("Based on what
 * you've described, I can prepare:") — that heading was all the manager saw
 * (the 2 Nov 2026 scan; same flag in both apps). Off, as before.
 */
export function openFormNoSelectionEnabled(): boolean {
  return envFlag("OPEN_FORM_NO_SELECTION_ENABLED");
}

/**
 * NO_SELECTION_ON_OPEN_CARD_ENABLED (coding 6, 10 Nov 2026; default off;
 * Pau's sf-b6, twin). With a Corrective Action card on screen, a turn adding
 * a detail ended "Based on what you've described, I can prepare:" above a
 * choice offering the same form again. On: when the card on screen's form is
 * among the choices, the choice and its lead are left off. See
 * `forms/no-selection-on-open-card.ts`. Off, as before.
 */
export function noSelectionOnOpenCardEnabled(): boolean {
  return envFlag("NO_SELECTION_ON_OPEN_CARD_ENABLED");
}

/**
 * A revised or drafted field never keeps an all-caps angle-bracket token such
 * as "<UNKNOWN>" (Sunny live check, 31 Oct 2026; same flag in both apps). See
 * `forms/drafted-text.ts`. Off, as before.
 */
export function anglePlaceholderGuardEnabled(): boolean {
  return envFlag("ANGLE_PLACEHOLDER_GUARD_ENABLED");
}

/**
 * A chat revision whose value for a field is the text already there is not a
 * change, so the reply never says "Updated" for it (Sunny live check A3, 31
 * Oct 2026; same flag in both apps; protected-file edit approved by Pau in
 * writing). See `forms/chat-revision.ts`. Off, as before.
 */
export function revisionSameValueEnabled(): boolean {
  return envFlag("REVISION_SAME_VALUE_ENABLED");
}

/**
 * REVISED_FORM_POINTS_TO_NEWER_ENABLED (coding 5, 14 Nov 2026; default off; QA, from a live runtime error; same flag in
 * both apps). "Edit as new draft" (or the change panel, or the reason dialog) pressed on a card loaded while its form
 * was finalized, after a revision of it was finalized elsewhere, threw "That form has already been revised." as a 500:
 * the manager saw "Something went wrong" and a card that still looked editable. On: the refusal is a 409 with
 * `form_already_revised` and a line pointing to the newer version (`forms/revision-chain.ts`); the card reloads and shows
 * "Revised" with its link. Nothing is revised automatically. Off, as before.
 */
export function revisedFormPointsToNewerEnabled(): boolean {
  return envFlag("REVISED_FORM_POINTS_TO_NEWER_ENABLED");
}

/**
 * "Do the same coaching form for <another>": the new person's draft gets the
 * content of the manager's own earlier form of that template, name swapped
 * (ported from Ask Bubbles, QA 30 Oct 2026; same flag in both apps). See
 * `forms/same-form-copy.ts`. Off, as before.
 */
export function sameFormCopyEnabled(): boolean {
  return envFlag("SAME_FORM_COPY_ENABLED");
}

/**
 * SAME_FORM_COPY_NEW_PERSON_ENABLED (coding3, 5 Nov 2026; same flag in both
 * apps; default off). "can you create the same draft that we did with <C> by
 * changing the name and position?" with <C>'s own form open (or no form open
 * and <C>'s own form on file), the new person not named yet: asks who the new
 * form is for, leaves <C>'s form alone and makes no card for <C>. The reply
 * carries the form to copy from (`pendingCopy`); the next turn naming one
 * roster person starts that person's card with `copyFromInstanceId`, and
 * Create copies that form's content onto the new draft (creator and visibility
 * re-checked) — never re-read from the wording. Any other turn drops it. See
 * `forms/same-form-copy.ts`. Off, as before.
 */
export function sameFormCopyNewPersonEnabled(): boolean {
  return envFlag("SAME_FORM_COPY_NEW_PERSON_ENABLED");
}

/**
 * "A coaching form for my whole staff": no card for everyone. Several salons
 * in scope and none named → asks which; one → lists its staff from the scoped
 * Woven directory (name and position) and asks who the form is for (ported
 * from Ask Bubbles; Pau, 30 Oct 2026; same flag in both apps). See
 * `forms/staff-picker.ts`. Off, as before.
 */
export function staffPickerEnabled(): boolean {
  return envFlag("STAFF_PICKER_ENABLED");
}

/**
 * The whole-staff list shows the salon's staff only — salon titles, not the
 * office accounts the directory also affiliates with a salon (QA, 31 Oct 2026;
 * same flag in both apps). See `forms/staff-picker.ts`. Off, as before.
 */
export function staffPickerStoreTitlesEnabled(): boolean {
  return envFlag("STAFF_PICKER_STORE_TITLES_ENABLED");
}

/**
 * A card cites this person's own request turns, not the person before them
 * (QA, live check B2, 31 Oct 2026; same flag in both apps; protected-file edit
 * approved by Pau in writing). See `forms/this-persons-turns.ts`. Off, as before.
 */
export function thisPersonsTurnsEnabled(): boolean {
  return envFlag("THIS_PERSONS_TURNS_ENABLED");
}

/**
 * An Assistant Salon Director's Corrective Action counts the employee's
 * earlier warnings filed by anyone at their salons, shown by level and date
 * only (Pau, 31 Oct 2026, "Yes option A"; same flag in both apps). See
 * `forms/prior-forms.ts`. Off, only their own forms, as before.
 */
export function amPriorWarningsEnabled(): boolean {
  return envFlag("AM_PRIOR_WARNINGS_ENABLED");
}

/**
 * A chat answer cut off at max_tokens is asked once more with a larger budget,
 * and never shown cut off (QA, live, 1 Nov 2026; ported from Ask Bubbles, where
 * it is always on). See `ai/truncation.ts`. Off, as before.
 */
export function truncationRetryEnabled(): boolean {
  return envFlag("TRUNCATION_RETRY_ENABLED");
}

/**
 * With TRUNCATION_RETRY_ENABLED, a first attempt that took over 50 s starts no
 * retry, so a turn never stacks past the chat route's 120 s ceiling (QA, 1 Nov
 * 2026; same flag in both apps). See `ai/truncation.ts`. Off, as before.
 */
export function truncationRetryBudgetEnabled(): boolean {
  return envFlag("TRUNCATION_RETRY_BUDGET_ENABLED");
}

/**
 * The app's own report names ("Daily Stats", "Sales Totals") are never read as
 * an employee (QA, live, 1 Nov 2026; same flag in both apps). See
 * `ai/not-a-person.ts`. Off, as before.
 */
export function reportNameNotAPersonEnabled(): boolean {
  return envFlag("REPORT_NAME_NOT_A_PERSON_ENABLED");
}

/**
 * The manager's own name is only for addressing them, never an employee's in an
 * answer (QA, live, 1 Nov 2026; same flag in both apps). See
 * `ai/manager-name-guard.ts`. Off, as before.
 */
export function managerNameNotEmployeeEnabled(): boolean {
  return envFlag("MANAGER_NAME_NOT_EMPLOYEE_ENABLED");
}

/**
 * /api/chat streams a slow answer (a 200 with keep-alive bytes, then the
 * answer), so nothing between the browser and the function cuts it off at 30 s
 * (QA, live, 1 Nov 2026; same flag in both apps). See
 * `api/streamed-response.ts`. Off, as before.
 */
export function chatResponseStreamEnabled(): boolean {
  return envFlag("CHAT_RESPONSE_STREAM_ENABLED");
}

/**
 * With a draft open, a turn that is only "for whole staff" is the staff list,
 * not another card for the person the conversation last named (QA, live, 31 Oct
 * 2026; same flag in both apps). See `forms/staff-picker.ts`. Off, as before.
 */
export function staffPickerBareAnswerEnabled(): boolean {
  return envFlag("STAFF_PICKER_BARE_ANSWER_ENABLED");
}

/**
 * "coaching form for all team members" makes the team Coaching card ("All
 * team members", one salon) for every role that may create a coaching form,
 * in every chat — the staff picker no longer refuses it (ported from Ask
 * Bubbles: a Location Manager, 2 Nov 2026, rated 1 star; Pau, 3 Nov: "I need
 * all managers to have it"). Same flag in both apps. See
 * `forms/whole-team-coaching.ts`. Off, as before.
 */
export function wholeTeamCoachingEnabled(): boolean {
  return envFlag("WHOLE_TEAM_COACHING_ENABLED");
}

/**
 * With a draft open, "make me a CA for <the same person> for being late to
 * opening this morning" — a request for a form, for that person, mostly about
 * something not said before — is a new card, and the open draft is not
 * touched (QA live check, 3 Nov 2026: the open draft was redrafted from both
 * incidents). See `forms/new-request-open-draft.ts`. Off, as before.
 */
export function newRequestOpenDraftEnabled(): boolean {
  return envFlag("NEW_REQUEST_OPEN_DRAFT_ENABLED");
}

/**
 * Each line of a Corrective Action's "List previously received coaching
 * and/or corrective action with date signed" read from Form Monitoring names
 * the earlier form's policy: "Verbal corrective action (Attendance) — signed
 * 11/02/2026" (Pau, 3 Nov 2026). Coaching lines are unchanged: a Coaching Form
 * has no policy violated. Same flag in both apps. See `forms/prior-forms.ts`.
 * Off, as before.
 */
export function priorActionsPolicyEnabled(): boolean {
  return envFlag("PRIOR_ACTIONS_POLICY_ENABLED");
}

/**
 * PRIOR_ACTIONS_NO_SIGNED_ENABLED (QA, a location manager's chat in the sibling app, 5 Nov 2026; default off).
 * "this is a verbal warning. previous coaching policy manual 10-15-26" drafted Prior actions that said the
 * earlier steps were SIGNED; nothing was ever signed or given. Rule (Pau / QA): list only finalized forms, and
 * never say "signed" unless the record or the manager says so. On: the drafting prompt no longer asks for
 * "— signed <date>", `groundPriorActions` drops a "signed" the manager did not write for that date, and the
 * code's own lines read "<step> — finalized MM/DD/YYYY" for a form on file and "<step> — MM/DD/YYYY" for a step
 * the manager told ("signed" only when they said so). The list parsers read every format. Off, as before.
 */
export function priorActionsNoSignedEnabled(): boolean {
  return envFlag("PRIOR_ACTIONS_NO_SIGNED_ENABLED");
}

/**
 * PRIOR_COACHING_DENIAL_ENABLED (QA, 5 Nov 2026; default off): "There's no
 * prior coaching on file." was quoted back by PRIOR_COACHING_OPTIONAL_ENABLED
 * as "Prior coaching note: prior coaching on file." — the protected note
 * reader starts at "prior coaching" and drops the "no". With the flag on, the
 * caller hands it the manager's turns with each sentence that denies prior
 * coaching left out, unless it names a further step after "except", "other
 * than" or "but" ("no prior coaching except a verbal in July", "… except a
 * verbal warning"; Pau's decision B, 6 Nov 2026), which is kept as that step
 * (`ai/prior-coaching-denial.ts`). Off, the turns as before.
 */
export function priorCoachingDenialEnabled(): boolean {
  return envFlag("PRIOR_COACHING_DENIAL_ENABLED");
}

/**
 * Two more team-card wordings (QA live check, 3 Nov 2026), read only with
 * WHOLE_TEAM_COACHING on: "salon wide everyone needs the reminder to call a
 * manager for cash drawer shortages" — the team, then what it needs, with no
 * "coaching" in it — is the team Coaching card when no draft is open; and
 * words that only name the audience ("for the whole salon") are not handed on
 * as the card's content, so the Observation does not echo them. Same flag in
 * both apps. See `forms/whole-team-coaching.ts`. Off, as before.
 */
export function teamCardWordingEnabled(): boolean {
  return envFlag("TEAM_CARD_WORDING_ENABLED");
}

/**
 * Words that only name a policy ("must see behaviors") are not read back as
 * the Observation of Offense on the card (QA live check, 3 Nov 2026: "can you
 * create a CA for must see behaviors" → "**Observation of Offense:** must see
 * behaviors" under "Who is this form for?"). Same flag in both apps where the
 * read-back exists. See `forms/person-guard.ts` `namesOnlyAPolicy`. Off, as
 * before.
 */
export function observationNotPolicyNameEnabled(): boolean {
  return envFlag("OBSERVATION_NOT_POLICY_NAME_ENABLED");
}

/**
 * COMPLAINT_ACCOUNT_ENABLED (QA's audit, 7 Nov 2026; default off). "verbal warning The date she complained was Oct
 * 31st . The customer said …" made the Observation of Offense open "verbal warning The date she complained was …": the
 * warning level is the form's Type of Warning, never the account. On: a sentence that opens with the level the app
 * reads as this form's (`forms/warning-level.ts` statedWarningLevel) runs on without it (`ai/keep-filled-slots.ts`
 * withAccount). Off, as before.
 */
export function complaintAccountEnabled(): boolean {
  return envFlag("COMPLAINT_ACCOUNT_ENABLED");
}

/**
 * The staff picker reads a short salon name ("kearney") among the account's
 * own salons and reuses the salon this conversation already settled, instead
 * of asking "Which salon's staff…" again (same report; same flag in both
 * apps). See `forms/staff-picker.ts`. Off, as before.
 */
export function staffPickerRememberLocationEnabled(): boolean {
  return envFlag("STAFF_PICKER_REMEMBER_LOCATION_ENABLED");
}

/**
 * A directory row that is a shared or salon login ("<Salon> Account") is
 * never a team member: not listed, suggested or matched (same report; same
 * flag in both apps). See `forms/employee-match.ts`. Off, as before.
 */
export function sharedLoginNotStaffEnabled(): boolean {
  return envFlag("SHARED_LOGIN_NOT_STAFF_ENABLED");
}

/**
 * Once the staff picker has listed a salon's staff in this conversation,
 * another whole-staff turn is told what to do next in one line, never the
 * same refusal and list again (same report; same flag in both apps). See
 * `forms/staff-picker.ts`. Off, as before.
 */
export function staffPickerNoRepeatEnabled(): boolean {
  return envFlag("STAFF_PICKER_NO_REPEAT_ENABLED");
}

/**
 * "Create this coaching form for everyone on my team": one DRAFT Coaching Form
 * per person at the open draft's salon, each with the open draft's Details,
 * after one confirmation listing who (ported from Ask Bubbles; Pau, 3 Nov
 * 2026: "also having to replicate that coaching verbiage to all coaching forms
 * so she doesn't have to copy paste"; same flag in both apps). See
 * `forms/coaching-for-everyone.ts`. Off, as before.
 */
export function coachingForEveryoneEnabled(): boolean {
  return envFlag("COACHING_FOR_EVERYONE_ENABLED");
}

/**
 * A chat another account wrote is never saved to this one: in the sibling app
 * an Assistant Manager's Import on a Location Manager's browser copied the
 * manager's chats into their account (QA, 30 Oct 2026; same flag in both apps).
 * See `chat/store.ts` `saveOwnConversation`. Off, as before.
 */
export function chatImportOwnOnlyEnabled(): boolean {
  return envFlag("CHAT_IMPORT_OWN_ONLY_ENABLED");
}

/**
 * "She was late last week" with no date read and the form left at today: the
 * Corrective Action draft is told today is not the incident's date, today is
 * not treated as a date the manager gave, and the manager is told to set the
 * date (QA, 29 Oct 2026; same flag in both apps). See
 * `forms/unread-day-date.ts`. Off, as before.
 */
export function unreadDayNotIncidentDateEnabled(): boolean {
  return envFlag("UNREAD_DAY_NOT_INCIDENT_DATE_ENABLED");
}

/**
 * The card's question about a day it cannot read says plainly that it can't
 * guess, and shows the format to type: I can't guess "last week" - what date
 * was it? Type it like 9/11/26. (Pau, 29 Oct 2026; same flag in both apps.)
 * Only with UNREAD_DATE_ASK_ENABLED, which asks the question. Off, the
 * question reads as before.
 */
export function unreadDatePlainAskEnabled(): boolean {
  return envFlag("UNREAD_DATE_PLAIN_ASK_ENABLED");
}

/**
 * Create accepts a card whose roster name the manager typed in part ("katrin
 * dov" for Katrin Dovetail, filled by the AI reader): every word they typed
 * begins a word of the card's name. A later turn naming somebody else still
 * makes the card stale (QA and Pau, 29 Oct 2026; same flag in both apps). See
 * `forms/proposal-currency.ts`. Off, as before.
 */
export function partialNameCardCurrentEnabled(): boolean {
  return envFlag("PARTIAL_NAME_CARD_CURRENT_ENABLED");
}

/**
 * Create accepts a card whose roster person was typed by preferred name and
 * last name ("kit dovetail" for Katrin Dovetail, preferred name Kit) — the
 * creation check otherwise reads the typed name as somebody else (audit, 29
 * Oct 2026; same flag in both apps). See `forms/preferred-name-current.ts`.
 * Off, as before.
 */
export function preferredNameCardCurrentEnabled(): boolean {
  return envFlag("PREFERRED_NAME_CARD_CURRENT_ENABLED");
}

/**
 * A switch turn that names a form of its own ("make it a follow up coaching")
 * is read as typed, not as "change this to a coaching form" (audit, 29 Oct
 * 2026; same flag in both apps). See `ai/form-type-switch.ts`. Off, as
 * before.
 */
export function switchKeepsNamedFormEnabled(): boolean {
  return envFlag("SWITCH_KEEPS_NAMED_FORM_ENABLED");
}

/**
 * Each card from a message that asked for several forms ("a coaching form for
 * A and a CA for B") stays current at Create after later turns that name
 * nobody else, exclude nobody on it and ask for no other form (audit, 29 Oct
 * 2026; same flag in both apps). See `forms/proposal-currency.ts`. Off, as
 * before.
 */
export function severalFormsStayCurrentEnabled(): boolean {
  return envFlag("SEVERAL_FORMS_STAY_CURRENT_ENABLED");
}

/**
 * A card whose name, as typed, is a first or preferred name and the start of
 * a surname ("marisol co") is asked about from the manager's roster — "Is
 * this for **Marisol Corvane**?" or "Did you mean …" — in code, whatever the
 * AI reader read (QA and Pau, 29 Oct 2026; same flag in both apps). See
 * `ai/first-name-suggest.ts`. Needs FIRST_NAME_SUGGEST_ENABLED. Off, as before.
 */
export function partialSurnameAskEnabled(): boolean {
  return envFlag("PARTIAL_SURNAME_ASK_ENABLED");
}

/**
 * An answer to the first-name question ("no, jordan testperson") replaces
 * the whole name the manager typed ("marisol co"), not the first name alone
 * (QA live, 29 Oct 2026; same flag in both apps). See
 * `ai/first-name-suggest.ts`. Off, as before.
 */
export function suggestAnswerReplacesTypedEnabled(): boolean {
  return envFlag("SUGGEST_ANSWER_REPLACES_TYPED_ENABLED");
}

/**
 * At Create, a typed surname piece that does not begin the card's surname
 * but has its letters in order ("marisol co" for Marisol Camarillo,
 * "dovtail" for Dovetail) is the card's person when nobody else on the
 * manager's roster fits (QA and Pau, 29 Oct 2026; same flag in both apps).
 * See `forms/loose-name.ts`. Off, as before.
 */
export function partialNameLooseMatchEnabled(): boolean {
  return envFlag("PARTIAL_NAME_LOOSE_MATCH_ENABLED");
}

/**
 * At Create, a name in the conversation that is neither the card's person nor
 * anybody on the manager's roster ("drop wage", "forfeit bonus" in an exit
 * request) does not make the card name "more than one person" (a manager in
 * the sibling app, 29 Oct 2026; same flag in both apps). See
 * `forms/proposal-currency.ts`. Off, as before.
 */
export function staleNeedsRosterPersonEnabled(): boolean {
  return envFlag("STALE_NEEDS_ROSTER_PERSON_ENABLED");
}

/**
 * On an open card, "actually this is for <another person>" makes the card
 * that person: the intent slots and the card's name no longer fall back to
 * the first person named in the conversation (QA live, 29 Oct 2026; same
 * flag in both apps). See `ai/corrected-employee.ts`. Off, as before.
 */
export function correctedEmployeeSlotEnabled(): boolean {
  return envFlag("CORRECTED_EMPLOYEE_SLOT_ENABLED");
}

/**
 * A name candidate made only of the exit form's own words ("drop wage",
 * "forfeit bonus", "salon key not returned") is not a person: the chat does
 * not ask "Which of them … — <the person>, drop wage or forfeit bonus?" (a
 * manager in the sibling app, 29 Oct 2026; same flag in both apps). See
 * `forms/answer-not-a-name.ts`. Off, as before.
 */
export function exitTermsNotNamesEnabled(): boolean {
  return envFlag("EXIT_TERMS_NOT_NAMES_ENABLED");
}

/**
 * The exit form's shortcuts fill their fields: "drop wage" the minimum-wage
 * line, "deducted for salon key" the key line, "called to quit" How Employee
 * Resigned, "immediate voluntary term" / "quit, no notice given" the
 * Immediate Voluntary box, "abandoned job" / "job abandonment" No Call No
 * Show (Pau, 29 Oct 2026: "recognize all form wording … prioritize the exit form";
 * same flag in both apps). See `forms/exit-details.ts`, `forms/exit-facts.ts`.
 * Off, as before.
 */
export function exitShortcutWordsEnabled(): boolean {
  return envFlag("EXIT_SHORTCUT_WORDS_ENABLED");
}

/**
 * The Corrective Action form's shortcuts fill their fields: "no PD", "PD
 * applies", "deduct 25" the payroll deduction (Pau, 29 Oct 2026: "recognize
 * all form wording … so when manager type shortcuts, it can understand it";
 * same flag in both apps). Read inline by `forms/payroll-deduct-answer.ts`,
 * which imports nothing. Off, as before.
 */
export function caShortcutWordsEnabled(): boolean {
  return envFlag("CA_SHORTCUT_WORDS_ENABLED");
}

/**
 * CA_REQUEST_NOT_PRIOR_COACHING_ENABLED (Pau's scan, sf-s35, 7 Nov 2026; same flag in both apps; default off). "Can you
 * draw me up a CA for <name> for being late on 10/23/26. <first> has signed a coaching document for being late on
 * 10/14/26. …" opened a Coaching Form: the coaching named as history was read as the form asked for. On: a form named
 * after a Corrective Action request in the same message is a detail of that request, unless the manager switches to
 * it (`forms/template-intent.ts` requestedNaming). Off, as before.
 */
export function caRequestNotPriorCoachingEnabled(): boolean {
  return envFlag("CA_REQUEST_NOT_PRIOR_COACHING_ENABLED");
}

/**
 * A name candidate inside a street address ("Ne Oakfield Lane", "kearney ne"
 * in "125 Ne Oakfield Lane, kearney, NE. 68847") is not a person (QA, 29 Oct
 * 2026; same flag in both apps). See `forms/answer-not-a-name.ts`. Off, as
 * before.
 */
export function streetAddressNotANameEnabled(): boolean {
  return envFlag("STREET_ADDRESS_NOT_A_NAME_ENABLED");
}

/**
 * A job title the manager typed keeps a word that is also a field label:
 * "assistant salon manager" is not cut to "assistant" at "salon" (QA, Sunny
 * live, 30 Oct 2026; same flag in both apps). See `ai/form-card-slots.ts`.
 * Off, as before.
 */
export function titleKeepsLabelWordsEnabled(): boolean {
  return envFlag("TITLE_KEEPS_LABEL_WORDS_ENABLED");
}

/**
 * A directory title is not read from the first words of a different title
 * the manager typed: "assistant salon manager" is not "Assistant Salon" (the
 * start of "Assistant Salon Director") (QA, Sunny live, 30 Oct 2026). See
 * `ai/keep-filled-slots.ts`. Off, as before.
 */
export function spokenTitleWholeEnabled(): boolean {
  return envFlag("SPOKEN_TITLE_WHOLE_ENABLED");
}

/**
 * A level request with a date before "for" ("create a written on 10/20 for
 * <name>, she was late again") is the request, not the account: the card's
 * Observation and a draft written from the manager's words start with what
 * happened (QA, live, 30 Oct 2026; same flag in both apps). See
 * `ai/remap-incident.ts` and `forms/draft-never-blank.ts`. Off, as before.
 */
export function levelRequestDateEnabled(): boolean {
  return envFlag("LEVEL_REQUEST_DATE_ENABLED");
}

/**
 * A job title shortcut prints spelled out: "asd", "sdit", "tsd", "dmit" and
 * "fttc" are still read as the title, and the card and the reply say
 * "Assistant Salon Director", "Salon Director in Training", "Training Salon
 * Director", "District Manager in Training", "Full-Time Tanning Consultant"
 * (Pau, 30 Oct 2026; this app only). See `ai/job-title-from-words.ts`. Off,
 * the acronym as before.
 */
export function titleSpelledOutEnabled(): boolean {
  return envFlag("TITLE_SPELLED_OUT_ENABLED");
}

/**
 * With a card open, a turn that asks to create a form for one other named
 * person ("also create a ca for <another> …", "now create a coaching form for
 * <another> …") starts that person's form instead of asking "Which of them"
 * or keeping the first person (QA, 30 Oct 2026; Pau: "OK"; same flag in both
 * apps). See `ai/new-person-request.ts`. Off, as before.
 */
export function newPersonRequestEnabled(): boolean {
  return envFlag("NEW_PERSON_REQUEST_ENABLED");
}

/**
 * "also create a ca for <name>, he was late on 10/20" ("now", "and", "then"
 * too) is read as the request, so the card's Observation is what happened,
 * not the request (QA, live, 30 Oct 2026; this app only). See
 * `ai/remap-incident.ts`. Off, as before.
 */
export function requestLeadFillerEnabled(): boolean {
  return envFlag("REQUEST_LEAD_FILLER_ENABLED");
}

/**
 * A new create request that states its own date ("also create a ca for
 * <name>, she was late on 10/21") is dated by that date, not left blank by
 * the earlier form's date in the same chat (QA, live, 30 Oct 2026). See
 * `ai/edit-date-rules.ts`. Off, as before.
 */
export function newRequestOwnDateEnabled(): boolean {
  return envFlag("NEW_REQUEST_OWN_DATE_ENABLED");
}

/**
 * Name checks and the staff list read only the manager's own salons' active
 * people from the Woven-synced directory, paged under the database's 1,000-row
 * cap, minus the reviewed shared logins in `forms/roster-non-person.ts` (master
 * plan step 1, 3 Nov 2026; same flag in both apps). See `readStoreRoster` in
 * `forms/employee-roster.ts`. Off, as before: the whole directory is read and
 * scoped in memory.
 */
export function rosterStoreScopedEnabled(): boolean {
  return envFlag("ROSTER_STORE_SCOPED_ENABLED");
}

/**
 * With a form open, a capitalised word in the manager's edit is "another
 * person" only when it matches somebody active at the manager's own salons
 * (master plan step 2, 3 Nov 2026; same flag in both apps). See
 * `forms/roster-name-gate.ts`. Off, as before.
 */
export function formEditNameGateRosterEnabled(): boolean {
  return envFlag("FORM_EDIT_NAME_GATE_ROSTER_ENABLED");
}

/**
 * "TBD", "TBA", "TBC", "to be determined", "to be confirmed" in a drafted field
 * are placeholders like `[Follow-Up Date]`: the sentence carrying one is left
 * out, and a field that was only that is left empty for the manager (master
 * plan step 5, 3 Nov 2026; same flag in both apps). "N/A" is one only as the
 * whole value of a field the model wrote, never on a payroll or prior-actions
 * field. See `forms/drafted-text.ts`. Off, as before.
 */
export function formPlaceholderWordsEnabled(): boolean {
  return envFlag("FORM_PLACEHOLDER_WORDS_ENABLED");
}

/**
 * "primary salon is X" says where the employee usually works; it is not an
 * edit of the form's salon (replay set s21, 3 Nov 2026; same flag in both
 * apps). See `ai/edit-date-rules.ts`. Off, as before.
 */
export function primarySalonNotEditEnabled(): boolean {
  return envFlag("PRIMARY_SALON_NOT_EDIT_ENABLED");
}

/**
 * "Yes" to "Is this for <name>?" keeps the form request the manager made in a
 * later turn than the one that gave the first name (replay set b2, 3 Nov 2026;
 * same flag in both apps). See `ai/first-name-suggest.ts`. Off, as before.
 */
export function firstNameYesKeepsRequestEnabled(): boolean {
  return envFlag("FIRST_NAME_YES_KEEPS_REQUEST_ENABLED");
}

/**
 * QA live check, 3 Nov 2026 (16:27 UTC): "Corrective action for the primary
 * salon manager: on Monday 10/05/2026 <name> was working …", the name typed in
 * lower case and not on the roster, came back "Who is this Corrective Action
 * Form for?". The slot reading held the name, but on a turn it does not call a
 * form turn only a capitalised name the code reads was put in front of the
 * question, and the proposal reads capitalised names only. On, a name the slot
 * reading holds that the manager typed in this very request, and that the code
 * reads nobody else in, is put in front as "The employee is …". See
 * `ai/intent-slots.ts` `withSlotEmployeeLine`. Off, as before.
 */
export function slotNameOnFormRequestEnabled(): boolean {
  return envFlag("SLOT_NAME_ON_FORM_REQUEST_ENABLED");
}

/**
 * A chat edit or a redraft of an open form is read as a patch (field, value,
 * how, the manager's words it came from) and merged by code: typed fields are
 * never blanked, a "replace" on one needs the manager's own words, dates and
 * amounts must be ones the manager stated, prior actions are de-duplicated
 * (Step B, 3 Nov 2026; same flag in both apps). See `forms/form-reducer.ts`
 * and `forms/form-patch-model.ts`. Nothing reads it yet. Off, as before.
 */
export function formPatchReducerEnabled(): boolean {
  return envFlag("FORM_PATCH_REDUCER_ENABLED");
}

/**
 * The reply to a form edit says what the saved form now holds: "Changed
 * <Label> to <value>" per changed field, or that nothing changed — never
 * "Updated" without a change (Step B, 3 Nov 2026; same flag in both apps).
 * See `forms/form-diff-reply.ts`. Nothing reads it yet. Off, as before.
 */
export function formReplyFromDiffEnabled(): boolean {
  return envFlag("FORM_REPLY_FROM_DIFF_ENABLED");
}

/**
 * One writer for every form edit (Step 2a, 4 Nov 2026; ported from Ask
 * Bubbles, same flag in both apps): a chat correction, a redraft, a same-form
 * copy, a policy change, a reopen, the stated facts and the Action Plan's sync
 * hand their values to `writeFormEdits` (`forms/form-write.ts`), which runs
 * them through the form reducer — all or nothing, protected values and dropped
 * words refused — and saves through the existing writers. Independent of the
 * Step B flags. Off, every path calls its old writer and `form-write` is never
 * loaded.
 */
export function formEditSingleWriterEnabled(): boolean {
  return envFlag("FORM_EDIT_SINGLE_WRITER_ENABLED");
}

// --- coding 5 flags (Step B edit reader; placed after FORM_EDIT_SINGLE_WRITER, not at a block end, so merges do not collide) ---

/**
 * FORM_EDIT_SAID_REPLACEMENT_ENABLED (QA's Step B gate, 6 Nov 2026; default
 * off; only with FORM_EDIT_SINGLE_WRITER_ENABLED; ported from Ask Bubbles
 * #519 by coding 5, who owns Step B since 7 Nov). The single writer refused
 * "fix her last name, it is Laine" (drops_words) and an offense changed to
 * "absenteeism" (unknown_option). With this flag on, an old word the new text
 * replaces in place with a word the manager's latest message says may go, and
 * an old offense box is written as the box that replaced it; a word dropped
 * with nothing in its place is still refused (`forms/form-reducer.ts`). Off,
 * as before.
 */
export function formEditSaidReplacementEnabled(): boolean {
  return envFlag("FORM_EDIT_SAID_REPLACEMENT_ENABLED") && formEditSingleWriterEnabled();
}

/**
 * FORM_PATCH_READER_FIXES_ENABLED (coding 5, 7 Nov 2026; QA's Step B target, the real "I haven't changed the
 * <form>" refusals; same flag in both apps, ported from Ask Bubbles; default off). Step B's reader, fixed
 * where the real-AI trace (6 Nov) refused faithful edits. Active only with FORM_PATCH_REDUCER_ENABLED. On:
 *   (1) a patch whose values are already on the form answers "<Field> already says that" (never "Updated"); an
 *       empty or "other" reading goes to the old path, whose writes may not repeat the field, echo the instruction
 *       or (after an empty reading) add nothing new;
 *   (2) the evidence and word checks read the form's own employee name as said (a "<Name> must practice …"
 *       for "Add that she Must Practice …"), match a word by its stem ("missed" for "missing"), and hold every
 *       FACT word — a number, a date, a capitalised word inside a sentence — to the manager's words or the
 *       form; only a few other added words (at most 2, or 15% of them) may be unsaid;
 *   (3) Pau's "yes rewrite" (7 Nov 2026): the reader may answer how "reword" when the latest message asks for
 *       the wording to change; the field's text is rewritten in new words, every fact still the manager's or
 *       the form's, every protected value (name, date, amount) kept (prompt lines added, never edited);
 *   (4) the form's Job Title is a field the reader may set, only to words of the latest message ("change her
 *       position to Tanning Consultant"), written as the manager's own edit.
 * Off, the reader, the schema, the prompt and the reducer are byte for byte as before.
 */
export function formPatchReaderFixesEnabled(): boolean {
  return envFlag("FORM_PATCH_READER_FIXES_ENABLED") && formPatchReducerEnabled();
}

/**
 * EDIT_POLICY_ASK_ENABLED (QA's live run, 7 Nov 2026; coding 5; same flag in both apps; default off; only with
 * FORM_PATCH_REDUCER_ENABLED). "I need you to make it about showing up late and please list the policy make the
 * date for 10/14/26." on an open Coaching Form changed Details and said nothing about the policy. On: the patch
 * reader says whether the latest message asks for the policy (`policy_asked`, a prompt line added after the
 * approved text), and the app lists it the way a first draft does — the manual sections the account reads as, as
 * its own "Policy reference" line on the account field — or the reply says it found none and asks which applies
 * (`forms/edit-policy-ask.ts`). Off, as before.
 */
export function editPolicyAskEnabled(): boolean {
  return envFlag("EDIT_POLICY_ASK_ENABLED") && formPatchReducerEnabled();
}
/**
 * EXIT_LETTER_SIGNER_NOT_SUBJECT_ENABLED (ported from the sibling app: QA's round-6 live test there, 9 Nov 2026; coding
 * 5; same flag in both apps; default off). A termination letter signed "<C>, District Manager'" offered <C> and
 * "District Manager'" as the exit form's person beside the one the manager named. On: when the turn names the form's
 * person, the proposal reads it without a letter's closing "<Name>, <Title>" sign-off of another person
 * (`ai/letter-signer.ts`). Off, as before.
 */
export function exitLetterSignerNotSubjectEnabled(): boolean {
  return envFlag("EXIT_LETTER_SIGNER_NOT_SUBJECT_ENABLED");
}
/**
 * POSSESSIVE_PLACE_NOT_PERSON_ENABLED (ported from the sibling app: QA's round-6 live test there, 9 Nov 2026; coding 5;
 * same flag in both apps; default off). "create a CA for Hadley's Crossing Plaza, she was late on 10-20-26" made a card
 * for Employee "Hadley". On: a card whose person is only ever the possessive of a place ("<Name>'s … Plaza") loses that
 * name and asks who the form is for (`forms/possessive-place.ts`, after PERSON_GUARD in the chat route). Off, as before.
 */
export function possessivePlaceNotPersonEnabled(): boolean {
  return envFlag("POSSESSIVE_PLACE_NOT_PERSON_ENABLED");
}
/**
 * OFF_ROSTER_ASK_BEFORE_CARD_ENABLED (ported from the sibling app: QA's round-6 live test there, 9 Nov 2026; coding 5;
 * same flag in both apps; default off). "create a coaching form for <full name not on the roster>" gave a ready card
 * with no question. On: for a salon-scoped manager, such a card is held back once and the reply asks "I can't find
 * <name> on your roster — is that the right name, or are they at another salon?", with OFF_ROSTER_CONFIRM's "reply use
 * <name>" offer (`forms/off-roster-ask.ts`). District, region and global managers are never held up. Off, as before.
 */
export function offRosterAskBeforeCardEnabled(): boolean {
  return envFlag("OFF_ROSTER_ASK_BEFORE_CARD_ENABLED");
}

/**
 * OFF_ROSTER_STORE_ANSWER_ONLY_ENABLED (Coding-2, 12 Nov 2026; default off; QA's ruling on Ask Bubbles' #735 gate, both
 * apps). Under the off-roster ask ("I can't find **<A>** … reply **use <A>**"), a reply that is only a salon set the
 * salon and made the card for <A> at once, skipping the "use <A>" confirmation (live with production's flags). On: a
 * salon-only answer sets the salon and the name still needs "use <A>": the card is held, with its salon, and the ask is
 * made again (`forms/off-roster-ask.ts`). Off, as before.
 */
export function offRosterStoreAnswerOnlyEnabled(): boolean {
  return envFlag("OFF_ROSTER_STORE_ANSWER_ONLY_ENABLED");
}

/**
 * OFF_ROSTER_PLACE_ANSWER_ENABLED (Coding-2, 12 Nov 2026; default off; QA's priority live bug, Sunny 37b, a gap in
 * OFF_ROSTER_STORE_ANSWER_ONLY). An all-salon admin, "CA for <C>, do not terminate yet, she was late" → the "reply use
 * <C>" offer → "IA Altoona": the salon, written state-first as the directory writes it, became the employee "Ia
 * Altoona"; the Observation and date were lost and "use <C>" was not asked again. On, for any scope: while the offer is
 * open, a reply that is only a place ("<ST> <City>", "<City>, <ST>", or a directory salon or city) is never a person.
 * The card is drafted again from the turn that typed the name (its account, date and policy kept), the salon is set
 * where the directory knows it and the scope allows, and the question and offer are asked again
 * (`forms/off-roster-place-answer.ts`). Off, as before.
 */
export function offRosterPlaceAnswerEnabled(): boolean {
  return envFlag("OFF_ROSTER_PLACE_ANSWER_ENABLED");
}

/**
 * OFFERED_NAME_ACCEPTED_ENABLED (Coding-2, 12 Nov 2026; default off; QA, top priority: "an offer the bot makes must be
 * acceptable"). An all-salon admin: "CA for <C>, do not terminate yet, she was late" → "reply use <C>" → "use <C>" was
 * refused: "\"<C>\" isn't a person on your team". The request's slot reader takes "<C>," before the account as a
 * capitalised list item, so the person guard ruled the name out on every turn, the one that takes the offer too. On:
 * the name the manager took with "use <C>" this turn is a person (`forms/person-guard.ts`). Off, as before.
 */
export function offeredNameAcceptedEnabled(): boolean {
  return envFlag("OFFERED_NAME_ACCEPTED_ENABLED");
}
/**
 * EXIT_LETTER_ADDRESSEE_ENABLED (QA, the live Sunny test of rounds 7c and 8, 9 Nov 2026; coding 5; same flag in both
 * apps; default off; with EXIT_LETTER_SIGNER_NOT_SUBJECT_ENABLED). "I need an exit form with this information." and a
 * termination letter to <A> signed "<C>, District Manager" gave the exit card the signer's title, and the first
 * no-show date as the Resignation Date. On: the letter's salutation names the form's person when no "form for <X>"
 * does, so the sign-off of another person is not read (`ai/letter-signer.ts`), and a stated "terminated, effective
 * <date>" is the Resignation Date over the incident's dates. Off, as before.
 */
export function exitLetterAddresseeEnabled(): boolean {
  return envFlag("EXIT_LETTER_ADDRESSEE_ENABLED");
}

/**
 * MISSED_SHIFT_CITES_ATTENDANCE_ENABLED (ported from the sibling app: QA's round-7 live test there, 9 Nov 2026; coding
 * 5; same flag in both apps; default off). "create a CA for <A>, not showing up to her shifts on 11/7 and 11/8" read as
 * no policy here too; the live card's Attendance line came only from the model's heading. On: an account that names no
 * policy and says a shift was not shown up to, missed, skipped or not worked reads as Attendance, said on the card as
 * "Attendance — read from this request" (`forms/ca-policy.ts`). Off, as before.
 */
export function missedShiftCitesAttendanceEnabled(): boolean {
  return envFlag("MISSED_SHIFT_CITES_ATTENDANCE_ENABLED");
}
/**
 * LETTER_GREETING_NOT_NAME_ENABLED (QA, 9 Nov 2026; coding 5; same flag in both apps; default off). A letter opening
 * "Dear <A>," gave the exit card the employee "Dear <A>", no Job Title and no salon, on the roster or off it. On: a
 * letter's salutation word (Dear, Hi, Hello, Hey, To, Attn, Good morning, …) before the addressee is not part of the
 * name; the proposal reads "<A>," (`ai/letter-signer.ts`). Off, as before.
 */
export function letterGreetingNotNameEnabled(): boolean {
  return envFlag("LETTER_GREETING_NOT_NAME_ENABLED");
}

/**
 * LATE_READS_ATTENDANCE_ENABLED (QA, the Sunny round-10 live test, 9 Nov 2026; coding 5; same flag in both apps; default
 * off). "create a CA for <P>, she was late on 11/6/26" gave Late Opening in 1 of 6 runs (the model's heading). On: an
 * account of an employee late or tardy with no "open" word reads as Attendance, whatever the heading
 * (`forms/ca-policy.ts`); "late opening the salon" stays Late Opening. Off, as before.
 */
export function lateReadsAttendanceEnabled(): boolean {
  return envFlag("LATE_READS_ATTENDANCE_ENABLED");
}

/**
 * LATE_SLOT_READS_ATTENDANCE_ENABLED (QA, live Sunny after #784, 10 Nov 2026; default off; same flag in both apps). "create a
 * corrective action for <T>, she was late on 11/3/26": the Policy line said Attendance (LATE_READS_ATTENDANCE) but the
 * card's Action Plan and Sources said Late Opening p.15, from the model's heading kept in the slots. On: that heading is
 * Attendance too when the manager's words say an employee was late and never say "open" (`ai/late-slot-attendance.ts`,
 * read in `ai/intent-slots.ts`). Off, as before.
 */
export function lateSlotReadsAttendanceEnabled(): boolean {
  return envFlag("LATE_SLOT_READS_ATTENDANCE_ENABLED");
}

/**
 * EXIT_FORM_DATE_FROM_TERMINATION_ENABLED (QA, the live Sunny round 11, 9 Nov 2026; coding 5; same flag in both apps;
 * default off). A termination letter "… is terminated, effective 11/08/2026 … no-call no-shows on 11/3, 11/5 and 11/7"
 * gave the exit card the Date November 7 (the last no-show) beside Resignation Date November 8 (round 10 had November 8).
 * On: an exit card whose manager states the termination's effective date is dated that day, in the card and in the
 * reply's Date line (`forms/exit-form-date.ts`). Off, as before.
 */
export function exitFormDateFromTerminationEnabled(): boolean {
  return envFlag("EXIT_FORM_DATE_FROM_TERMINATION_ENABLED");
}

/**
 * CREATE_FROM_CONVERSATION_POINTS_TO_CARD_ENABLED (QA's P6, Sunny live, 10 Nov 2026; coding 5; same flag in both apps;
 * default off; with CREATE_COMMAND_POINTS_TO_CARD_ENABLED). "Create a form from this conversation." with a card open
 * repeated the card's reply word for word. On: that wording, and "make a new draft from our chat", "create the form
 * based on this" and the like, are a create command, answered as "create it" is (`ai/card-meta-turn.ts`). Off, as before.
 */
export function createFromConversationPointsToCardEnabled(): boolean {
  return envFlag("CREATE_FROM_CONVERSATION_POINTS_TO_CARD_ENABLED");
}

/**
 * OBSERVATION_OWN_PERSON_ONLY_ENABLED (QA's P7, Sunny live, 10 Nov 2026; coding 5; same flag in both apps; default off).
 * "Make me a coaching form for <A>, <B>, and <C> for not closing duties correctly" → "create draft for failure to do
 * closing duties and staying over hours" gave the Observation "<B>, and <C> for not closing duties correctly create draft
 * for …". On: the Observation line never keeps a lead of other people's names or of the manager's command to the app;
 * the reason after it is kept (`ai/observation-own-person.ts`). Off, as before.
 */
export function observationOwnPersonOnlyEnabled(): boolean {
  return envFlag("OBSERVATION_OWN_PERSON_ONLY_ENABLED");
}

/**
 * POLICY_TOPIC_INTO_FIELD_ENABLED (ported from the sibling app: QA, a manager's 1★ rating there, 10 Nov 2026; coding 5;
 * same flag in both apps; default off). "In details of coaching inlude our woven policy on finding a cover for your
 * shift" on a saved draft wrote a sentence telling the manager to refer to the policy manual. On: an edit asking for
 * "our policy on <topic>" in a field writes the manual's section for that topic, quoted with its "Policy reference: …,
 * JBA Policy Manual p.N" line, or says no section matches and asks; never a pointer to the manual
 * (`forms/policy-topic-field.ts`). Off, as before.
 */
export function policyTopicIntoFieldEnabled(): boolean {
  return envFlag("POLICY_TOPIC_INTO_FIELD_ENABLED");
}

/**
 * EXCERPT_BRAND_FILTER_ENABLED (ported from the sibling app, where it is on main; QA's October triage of #232, 10 Nov
 * 2026; coding 5; default off). The JBA Policy Manual covers every brand, and a retrieved chunk's text was shown whole
 * as its source excerpt, so the p.42 PTO excerpt under a Sun Tan City answer showed "o Buff City Soap – November 1 and
 * December 31". On: a line, bullet, sentence or labelled block of a JBA Policy Manual excerpt that names a brand in
 * `EXCERPT_HIDDEN_BRANDS` (`lib/brand/knowledge.ts`) is left out; what is kept is verbatim
 * (`lib/knowledge/excerpt-brand-filter.ts`; `mappers.ts`, the card and remap citations). Retrieval, ranking, the
 * prompt, pages and titles are unchanged. Off, as before.
 */
export function excerptBrandFilterEnabled(): boolean {
  return envFlag("EXCERPT_BRAND_FILTER_ENABLED");
}

/**
 * EXCERPT_EMPTY_CARD_DROP_ENABLED (QA via Coding-5, 11 Nov 2026; default off; ships with EXCERPT_BRAND_FILTER). With the
 * brand filter on, a manual block that is all the sibling company (p.43 "Buff City Soap:" holidays) became a source card
 * with an empty excerpt, labelled "Page 43 — Buff City Soap". On, such a card is not shown and a hidden brand never labels
 * a card (`knowledge/empty-card-drop.ts`). Off, as before.
 */
export function excerptEmptyCardDropEnabled(): boolean {
  return envFlag("EXCERPT_EMPTY_CARD_DROP_ENABLED");
}

/**
 * EXIT_TYPO_WORDS_ENABLED (Pau's P17, Sunny production, 10 Nov 2026; coding 5; same flag in both apps; default off).
 * "salon items will be returneded … they are eligiable for rehire" left Store Items Returned and Eligible for Rehire
 * blank. On: the exit answer readers read a word one or two letters off "returned", "eligible", "rehire" and the like as
 * that word (`forms/exit-details.ts`). Off, as before.
 */
export function exitTypoWordsEnabled(): boolean {
  return envFlag("EXIT_TYPO_WORDS_ENABLED");
}

/**
 * A misspelled "submitted" before the notice ("she submited her notice on
 * 9/29/26", QA's October triage, 10 Nov 2026) names the notice date, as
 * "submitted" does. Without it the notice date stayed blank. Off, as before.
 */
export function exitNoticeVerbTyposEnabled(): boolean {
  return envFlag("EXIT_NOTICE_VERB_TYPOS_ENABLED");
}

/**
 * ADD_THAT_IS_ACCOUNT_ENABLED (ported from the sibling app: QA's live test there on a saved Corrective Action draft,
 * 10 Nov 2026; coding 5; same flag in both apps; default off). "add that she was reminded of the policy" was read as a
 * policy to add ("I couldn't find a section called …") and nothing reached the Observation. On: an add that introduces a
 * clause ("add that she …", "note that he was told …") is the account, never a policy change (`forms/policy-change.ts`).
 * Off, as before.
 */
export function addThatIsAccountEnabled(): boolean {
  return envFlag("ADD_THAT_IS_ACCOUNT_ENABLED");
}

/**
 * WOVEN_TEXT_NUL_STRIP_ENABLED (QA, 10 Nov 2026: three Woven tanning-bed manuals stuck "failed" since 4 Nov 2026; coding
 * 5; same flag in both apps; default off). "MT - Evolution 660 / Excellence 880", "MT-Affinity 500-600-800 Schematics"
 * and "MT - Affinity 500, 600, & 800" failed with "Chunks could not be saved: unsupported Unicode escape sequence": their
 * extracted text holds NUL characters (U+0000), which Postgres text and jsonb refuse. On: every extracted segment's
 * text, locator and section lose their NUL characters before chunking (`ingestion/extract/strip-nul.ts`), for an
 * upload and a Woven sync alike. Off, as before.
 */
export function wovenTextNulStripEnabled(): boolean {
  return envFlag("WOVEN_TEXT_NUL_STRIP_ENABLED");
}

/**
 * WOVEN_OCR_PAGE_BATCHES_ENABLED (ported from the sibling app: QA, 10 Nov 2026, a 45-page scan there was refused at the
 * 40-page OCR cap; coding 5; same flag in both apps; default off). On: a scanned PDF over 40 pages, up to 100 (the
 * API's PDF page limit), is read in requests of at most 20 pages each, run together, each asked for its own page range
 * of the same file (`ingestion/extract/pdf-ocr.ts`). The run's page budget is unchanged. Off, as before.
 */
export function wovenOcrPageBatchesEnabled(): boolean {
  return envFlag("WOVEN_OCR_PAGE_BATCHES_ENABLED");
}

/**
 * WOVEN_FAILED_RETRY_ENABLED (QA, 10 Nov 2026: six scanned Woven PDFs stuck "No text could be extracted ... run OCR"
 * since 4 Nov 2026 although WOVEN_PDF_OCR is on; coding 5; same flag in both apps; default off). They were never
 * re-attempted: "no_text" was a permanent failure (retry count set to the maximum, so a `continue` run skips the item),
 * and a full sync applies previously failed items last, so the 14:13Z sync's time budget deferred them. On: with
 * WOVEN_PDF_OCR on, "no_text" is retryable (OCR can now read it), and a full sync applies previously failed items right
 * after the retirements, before the rest (`knowledge-sync/engine.ts` `orderDue`, `knowledge-sync/sink.ts`). Off, as
 * before.
 */
export function wovenFailedRetryEnabled(): boolean {
  return envFlag("WOVEN_FAILED_RETRY_ENABLED");
}

/**
 * WOVEN_DOCUMENT_KEEP_OUT_ENABLED (QA, 10 Nov 2026; Pau: "hide the duplicates"; coding 5; same flag in both apps;
 * default off). An administrator could keep out only a whole Woven audience, not one document: "14K Gold Rush" held the
 * Nothing But Bronze sheet, and three titles were one wiring schematic. On: the Content view offers "Keep out of Ask
 * Sunny" per document, stored beside the audience decisions (`document:<ref>`); every sync retires it if live and
 * never ingests it while the choice stands; "Undo" removes the choice (`knowledge-sync/reconcile.ts`,
 * `/api/admin/knowledge-sync/woven/documents`). Off, as before (a stored choice is ignored).
 */
export function wovenDocumentKeepOutEnabled(): boolean {
  return envFlag("WOVEN_DOCUMENT_KEEP_OUT_ENABLED");
}

/**
 * WOVEN_DUPLICATE_CONTENT_HOLD_ENABLED (QA, 10 Nov 2026; Pau: the sync must never create duplicate live sources;
 * coding 5; same flag in both apps; default off). Different Woven titles with identical text were all indexed ("14K Gold
 * Rush" = "Nothing But Bronze"; three schematics, 411 chunks three times over). On: a Woven file whose extracted text
 * matches another live document with a different title is not indexed; it fails with "Same file as <title>" and the
 * sync lists it under Needs attention, not retried (`ingestion/pipeline.ts`, `knowledge-sync/sink.ts`, `engine.ts`).
 * The first one indexed stays. Off, as before.
 */
export function wovenDuplicateContentHoldEnabled(): boolean {
  return envFlag("WOVEN_DUPLICATE_CONTENT_HOLD_ENABLED");
}

/**
 * DRAFT_NO_INVENTED_PLAN_ENABLED (QA's October triage of #256, 10 Nov 2026, rebuilt on main; coding 5; default off).
 * The Corrective Action Form's Observation (and the Coaching Form) carries no AI-written "Going Forward" section (QA,
 * 25 Oct 2026, D-draft): a plan or commitment the manager never typed is not part of the HR record. What the employee
 * does next is the Action Plan, which is the manager's own. Only a Going Forward inside an observation narrative is
 * dropped; a negated "going forward" is no plan (`forms/narrative-draft.ts`, the draft route). Off, as before.
 */
export function draftNoInventedPlanEnabled(): boolean {
  return envFlag("DRAFT_NO_INVENTED_PLAN_ENABLED");
}

/**
 * HUMAN_REPLIES_ENABLED (QA's October triage, 10 Nov 2026: the sibling's #200 still live; this app's #268 closed
 * unmerged; rebuilt on main; coding 5; default off). Every turn of a Corrective Action chat repeated the whole opener
 * and the long save notice. On: the first card turn for a form and employee is as built; a later one opens with one
 * line on what changed, read from the card's own fields, leaves out lines the manager already read, and says
 * "Nothing's saved until you tap **Create draft**." where the long notice was. Questions and the card are unchanged
 * (`ai/human-replies.ts`, the last step of the chat route). Off, as before.
 */
export function humanRepliesEnabled(): boolean {
  return envFlag("HUMAN_REPLIES_ENABLED");
}

/**
 * INGEST_FAILURE_KEEPS_LAST_GOOD_ENABLED (ported from the sibling app: QA, 10 Nov 2026, a searchable Woven document
 * there dropped out of search when a newer file failed to read; coding 5; same flag in both apps; default off). A failed
 * re-ingest marked the whole document "failed", hiding its last good version's chunks. On: when a new version of a
 * document that was indexed before fails and an earlier version's chunks are stored, the row is put back on that
 * version (status "indexed"), and the next version number is past every version in its history
 * (`ingestion/pipeline.ts` `keepLastGoodVersion`). Off, as before.
 */
export function ingestFailureKeepsLastGoodEnabled(): boolean {
  return envFlag("INGEST_FAILURE_KEEPS_LAST_GOOD_ENABLED");
}

// --- end coding 5 flags ---

/**
 * The edit tool in the main call (Step 3, 4 Nov 2026; ported from Ask
 * Bubbles, same flag in both apps): with a draft form open and a turn that is
 * not a correction or a policy change (a question-phrased turn too, Pau's
 * ruling A3), the answering call is
 * offered one tool, `edit_form`, with the open form as JSON in one extra data
 * block. A tool call is written through `writeFormEdits` (path "tool", all or
 * nothing) and the reply is the saved diff; the model's text is not shown. No
 * call, a refusal or nothing changed: the turn goes to the redraft, the copy
 * and the revision as before. One model call, no tool result round trip. See
 * `forms/form-edit-tool.ts`. Needs FORM_EDIT_SINGLE_WRITER_ENABLED too: off
 * unless both are on. Off, the main request is byte for byte as before and the
 * Step B patch turn runs as it did.
 */
export function formEditToolInStreamEnabled(): boolean {
  return envFlag("FORM_EDIT_TOOL_IN_STREAM_ENABLED") && formEditSingleWriterEnabled();
}

/**
 * The abbreviation glossary (QA's overnight scan, 4 Nov 2026, sf-s12: "I need
 * to make a corrective action for msb"; ported from Ask Bubbles, 40146f84,
 * #419). The approved table, `CHAT_GLOSSARY` in `ai/chat-glossary.ts`, is sent
 * as one extra context block in the main answering call and in the
 * form-intake calls that read the employee from the manager's words, and a
 * name candidate that is a term in it ("msb") is never the employee: the
 * manager is asked who the form is for instead. Off, every request and every
 * reader is byte for byte as before.
 */
export function chatGlossaryEnabled(): boolean {
  return envFlag("CHAT_GLOSSARY_ENABLED");
}

/**
 * Sales and MSB corrective actions cite the Standards of Conduct (client
 * request relayed by Pau, 4 Nov 2026; ported from Ask Bubbles #422, same flag
 * in both apps). A Corrective Action whose account reads as the Under
 * Performance offense type (results against a sales or performance target, the
 * reading `ca-policy.ts` already makes) or uses a term from the approved chat
 * glossary (MSB, Must See Behaviors) is read as the Standards of Conduct: the
 * card says so, the draft ticks that box and Direct policy cites the manual's
 * section by heading and page. The drafting model is also told so, in one
 * added line. The glossary is `ai/chat-glossary.ts`, read through
 * `foldsToGlossaryTerm` (which ignores CHAT_GLOSSARY_ENABLED, as in Ask
 * Bubbles). Off, every reading, card line, prompt and draft is byte for byte as before.
 * See `forms/ca-sales-policy.ts`.
 */
export function caSalesPolicyEnabled(): boolean {
  return envFlag("CA_SALES_POLICY_ENABLED");
}

/**
 * CA_PERFORMANCE_REASON_ENABLED (QA, coding-3 item 5, 5 Nov 2026; default
 * off; same flag in both apps; only effective with CA_SALES_POLICY_ENABLED).
 * "can you write me a Ca for <name> for performance for october" got "You
 * haven't told me what happened yet": the bare "performance" is neither a
 * metric named and judged (`statesMetricShortfall`) nor the removed Under
 * Performance box's name. On, the sentence that asks for the Corrective
 * Action naming performance (the EPP reader's existing performance pattern,
 * `namesPerformance` in `forms/epp-policy.ts`), with nothing else read from
 * the account, is the sales-performance reading: the card cites the
 * Standards of Conduct and does not ask what happened. See `withSalesPolicy`
 * in `forms/ca-policy.ts`. Off, as before.
 */
export function caPerformanceReasonEnabled(): boolean {
  return envFlag("CA_PERFORMANCE_REASON_ENABLED");
}

/**
 * WOVEN_TRAINING_CONDUCT_ENABLED (Pau's ruling, 6 Nov 2026; default off). Three managers asking for a Corrective
 * Action for assigned Woven policy acknowledgements or training not completed by a deadline got three answers: a
 * tentative Standards of Conduct, "Woven does not see a section … for \"not signing the woven\" … so I won't cite
 * one", and no policy line at all, with "the applicable company policy" in the Action Plan. On: such an account is
 * the Standards of Conduct, said on the card with the manual's section and page, ticked and quoted on the draft
 * (`forms/ca-policy.ts` wovenWork, `forms/named-policy-section.ts`), and a section the manual lacks is said in
 * the app's own voice ("I don't see a section …"), not with the product as its subject. Off, as before.
 */
export function wovenTrainingConductEnabled(): boolean {
  return envFlag("WOVEN_TRAINING_CONDUCT_ENABLED");
}

/**
 * Step 5, names from the roster: first piece, the overnight scan's sf-s19
 * "metrics read as people". A metric is never read as a person (Pau, 4 Nov
 * 2026: "I need a corrective action verbal for <name>. This is for Under
 * Performance on PPTA, LPSVA, Club Average, Club Close %, and Spa %.").
 *
 * When the message names somebody on the roster (an exact or close match, or
 * a roster first or preferred name typed in lowercase: "for perpetua"), a
 * name candidate that matches nobody exactly or closely and is not shaped
 * like anyone on the roster (`forms/roster-shape.ts`: a 2+ word candidate
 * whose first word is nobody's first name, one word that is nobody's first or
 * last name) is not put in the grounding step's unmatched list; with the
 * person guard's roster read this turn the name reader drops it too, so it is
 * never the card's employee (`forms/answer-not-a-name.ts`). A message that
 * names nobody on the roster is read as before, with one exception (QA for
 * Pau, 4 Nov 2026): one word typed all in lowercase that is nobody's first,
 * preferred or last name on the roster is never the employee ("CA for under
 * performance on Club Close % and Spa %" made the card "for **under**"); the
 * reply asks who the form is for.
 *
 * Works with CA_SALES_POLICY_ENABLED off too (QA, 4 Nov 2026). It used to
 * need the sales policy, on the reading that without it a message like Pau's
 * is answered as metric-only (no card). Production showed otherwise: with the
 * sales policy off, "I need a corrective action for Coaching Form. This is
 * for Under Performance on Club Close % and Spa %." (a form's name pasted
 * where the person's goes) made a Coaching Form card for "Club Close" — the
 * named form is not a Corrective Action, so the metric-only answer never
 * runs. The request slot and the list rule need no sales policy.
 *
 * Part 2 (QA for Pau, 5 Nov 2026), roster-free: when the message's first
 * sentence asks for a form "… for <Name>", that name is its only employee
 * candidate, and a capitalised item of a list of three or more is never one
 * (`forms/request-slot.ts`). A first name typed with a surname that is not
 * close to a roster person's is never offered as them ("Remy Fenn" is not
 * Remy Calder). Off, as before.
 */
export function formNameFromRosterEnabled(): boolean {
  return envFlag("FORM_NAME_FROM_ROSTER_ENABLED");
}

/**
 * No false "Updated" after a form edit (Step 4, 4 Nov 2026). The one writer
 * refuses, on the tool, patch, revision and correction paths, an op that sets
 * a field to the value it already has (`same_value`) and an op whose value
 * holds the manager's whole latest message of 3 words or more
 * (`copies_message`, the overnight scan's sf-s11); both hand the turn off as
 * any refusal does. On a turn the edit tool was offered, the reply about the
 * form comes only from the saved diff ("Changed <label> to "<value>"."), and an
 * empty diff says "I didn't change anything on the form. Tell me which part
 * to change and what it should say." See `forms/form-noop-reply.ts`. Needs
 * FORM_EDIT_SINGLE_WRITER_ENABLED: off unless both are on. Off, nothing
 * changes.
 */
export function formEditNoopGuardEnabled(): boolean {
  return envFlag("FORM_EDIT_NOOP_GUARD_ENABLED") && formEditSingleWriterEnabled();
}

/**
 * KEEP_ROSTER_EXACT_NAME_ENABLED (QA, 4 Nov 2026, default off). Live, Pau's
 * message 1 for the QA test account's own roster entry (two short words, an
 * all-capitals word, "One"): the reply said "I'll draft a Corrective Action
 * Form for <that name>" and the card's Employee was empty. The slot keeper
 * (`ai/keep-filled-slots.ts` keptName) reads a name with a not-a-name word in
 * it ("one") as a fragment and drops it — after the reply sentence was
 * written from the name. On, a name that is somebody's exact roster name is
 * never a fragment: the card keeps it. Off, as before.
 */
export function keepRosterExactNameEnabled(): boolean {
  return envFlag("KEEP_ROSTER_EXACT_NAME_ENABLED");
}

/**
 * An incident the policy reading's specific topics find in the manager's
 * words ("he brought his new kitten to the store") is an account: the
 * Corrective Action card never says "You haven't told me what happened yet"
 * beside a citation "from what you described" (coordinator via QA,
 * production, 5 Nov 2026). Off, the account is read exactly as before.
 */
export function describedTopicIsAccountEnabled(): boolean {
  return envFlag("DESCRIBED_TOPIC_IS_ACCOUNT_ENABLED");
}

/**
 * PAST_FORMS_BEFORE_LIBRARY_ENABLED (Pau, 5 Nov 2026; overnight scan sf-s29,
 * default off). "are there any coaching and ca's for <name>" was answered
 * from the forms library ("Yes. **Corrective Action Form** — …") instead of
 * the forms on file for that person. On: when the forms-library check
 * (`detectInventoryQuestion`) would answer a message that names a person or
 * asks about forms already on file, the past-forms lookup
 * (`chat-form-records.ts`) runs for it instead and the library answer steps
 * aside. "do we have a coaching form?" still gets the library answer. Off, as
 * before.
 */
export function pastFormsBeforeLibraryEnabled(): boolean {
  return envFlag("PAST_FORMS_BEFORE_LIBRARY_ENABLED");
}

/**
 * COACHING_ASKS_WHAT_HAPPENED_ENABLED (Pau, 5 Nov 2026, sf-s27; default off).
 * "Create a coaching form." → "<name>" answered "Everything I need is here …
 * I have the employee and the salon." with no incident and no draft. On: a
 * Coaching Form card for a person with no account in the manager's turns for
 * it does not say it has everything; it asks what happened, once per card
 * (`ai/ca-what-happened.ts`, the Corrective Action's same test). Off, as
 * before.
 */
export function coachingAsksWhatHappenedEnabled(): boolean {
  return envFlag("COACHING_ASKS_WHAT_HAPPENED_ENABLED");
}

/**
 * The turn that asked for the form stays in the bounded manager window when
 * later turns push it out (the coordinator's replays R6/R7, 5 Nov 2026; see
 * `forms/bounded-context.ts`). The window is computed on the server (the
 * card) and in the browser (the draft), so there are two variables:
 * REQUEST_KEPT_IN_WINDOW_ENABLED for the server and
 * NEXT_PUBLIC_REQUEST_KEPT_IN_WINDOW_ENABLED for the browser. FLIP BOTH
 * TOGETHER: with one on and the other off the card and the draft read
 * different turns. NEXT_PUBLIC_ is inlined at build time, so a flip needs a
 * redeploy. Off, the window is exactly as before.
 */
export function requestKeptInWindowEnabled(): boolean {
  if (typeof window === "undefined") return envFlag("REQUEST_KEPT_IN_WINDOW_ENABLED");
  const inlined = process.env.NEXT_PUBLIC_REQUEST_KEPT_IN_WINDOW_ENABLED;
  return typeof inlined === "string" && ON.has(inlined.trim().toLowerCase());
}

/**
 * ROSTER_NAME_IN_CANDIDATE_ENABLED (QA, 5 Nov 2026, R2 checked in this app;
 * default off). One employee's story that names their district manager in
 * passing ("When <employee> spoke with District manager <name> …"): with
 * FORM_NAME_FROM_ROSTER_ENABLED on, the candidate "When <employee>" is set
 * aside as shaped like nobody on the roster (its first word is nobody's first
 * name), and the card went to the district manager, the only other roster
 * person the turn names. On: a candidate whose last words are a roster
 * person's first name, or a roster-shaped name, could be that person
 * (`forms/roster-shape.ts` couldBeOnRoster). Off, as before.
 */
export function rosterNameInCandidateEnabled(): boolean {
  return envFlag("ROSTER_NAME_IN_CANDIDATE_ENABLED");
}

/**
 * TITLE_OF_THE_EMPLOYEE_ENABLED (port from the sibling app; QA, 5 Nov 2026,
 * R2; default off). One employee's story named their district manager in
 * passing, and the card's Job title was "District Manager", the other
 * person's. On: a title the manager's turns only ever attach to another named
 * person is not the employee's; the card has none
 * (`ai/title-of-the-employee.ts`). Off, as before.
 */
export function titleOfTheEmployeeEnabled(): boolean {
  return envFlag("TITLE_OF_THE_EMPLOYEE_ENABLED");
}

/**
 * APPROVER_TITLE_NOT_EMPLOYEE_ENABLED (QA's r37 live check, 12 Nov 2026; default off). "CA for <A>, probably termination
 * once the DM approves" put "Job title: District Manager" on the card: "DM" there names who approves. On: a title the
 * manager wrote only in a clause about who approves, signs off or is waited on is not the employee's; the card has none
 * and its "Job title:" line goes (`forms/approver-title.ts`, `ai/title-of-the-employee.ts`). Off, as before.
 */
export function approverTitleNotEmployeeEnabled(): boolean {
  return envFlag("APPROVER_TITLE_NOT_EMPLOYEE_ENABLED");
}

/**
 * ROSTER_NEAR_MISS_ENABLED (port from the sibling app; QA's testers, 5 Nov
 * 2026, R3/R5/R7; default off, on with FORM_NAME_FROM_ROSTER_ENABLED). A real,
 * active roster person's surname typed with one letter wrong: with FORM_NAME
 * on there, the card's Employee was "Not yet", the Action Plan still named the
 * person, and the reply asked "Who is this form for?"; here, with the flip's
 * flags, the empty card's reply names the person. On: (a) a near-miss of
 * exactly one roster name is asked "Is this for <roster full name>?" as a first
 * name typed alone is, and the card waits (`forms/roster-only-names.ts`); (b)
 * with no employee on the card, no reply text names the person who is not on
 * it. Off, as before.
 */
export function rosterNearMissEnabled(): boolean {
  return envFlag("ROSTER_NEAR_MISS_ENABLED");
}

/**
 * NEAR_MISS_DETAILS_ACCEPT_ENABLED (ported from the sibling app: QA's gate there on 4d42c342, 7 Nov 2026; default
 * off). With FORM_NAME on, a full name typed close to one roster person ("Corvina Ashdown Vellacot") got "Is this for
 * **<roster name>**? Tell me if that should change.", and the next turn ("verbal warning, no payroll deduct, …") got
 * the same question again: the answer reader took only "yes" or a name, the details were dropped and no card came.
 * On: a turn after that question that gives form details (a warning level or a payroll answer, by the app's own
 * readers) and does not turn the name down accepts the asked name, when the manager typed that person's first name and a
 * surname close to theirs (`ai/first-name-suggest.ts` chosenName). A first name typed alone is still asked, as
 * before. Off, as before.
 */
export function nearMissDetailsAcceptEnabled(): boolean {
  return envFlag("NEAR_MISS_DETAILS_ACCEPT_ENABLED");
}

/**
 * REPLY_MATCHES_CARD_ENABLED (port from the sibling app; QA for Pau, 5 Nov
 * 2026; default off). The last step of every chat turn compares the finished
 * reply with the finished card and makes the reply agree with it: no employee
 * on the card, no person named and "Who is this form for?"; an employee on the
 * card, never asked who; one policy, the card's; no removed Type of Offense
 * label; never "You haven't told me what happened yet" beside an account
 * (`ai/reply-matches-card.ts`). Off, as before.
 */
export function replyMatchesCardEnabled(): boolean {
  return envFlag("REPLY_MATCHES_CARD_ENABLED");
}

/**
 * CITATION_LINE_KEPT_ON_REVISION_ENABLED (QA's production-flags read and
 * bisect, 5 Nov 2026; default off): with POLICY_CITATION_ENABLED on in
 * production, the app appends "Policy reference: …, JBA Policy Manual p.N" to
 * a Coaching draft's Details. A chat edit ("fix her last name, it is Laine")
 * whose revision did not repeat that line was refused: keepsSubstance found
 * the line's page numbers missing, so nothing was written and the reply said
 * "I haven't changed the Coaching Form". With the flag on, a wording or
 * additive revision keeps the app's own trailing line (`forms/app-citation-line.ts`),
 * so the edit lands and the citation stays. Off, as before.
 */
export function citationLineKeptOnRevisionEnabled(): boolean {
  return envFlag("CITATION_LINE_KEPT_ON_REVISION_ENABLED");
}

/**
 * STALE_PROMPT_LINES_OFF_ENABLED (QA, 5 Nov 2026; default off). Two lines of
 * the Corrective Action draft's prompt describe boxes the current template no
 * longer has: "name the topic in the matching write-in field" (revision 7 has
 * no write-in beside Other) and "under_performance is for results against a
 * sales or performance target" (revision 7 has no Under Performance box). With
 * the flag on, each line is left out when the version being drafted lacks what
 * it describes, read from the version's own fields and options
 * (`ai/stale-prompt-lines.ts`). A version that still has them keeps the line.
 * Off, the prompt is byte for byte as before.
 */
export function stalePromptLinesOffEnabled(): boolean {
  return envFlag("STALE_PROMPT_LINES_OFF_ENABLED");
}

/**
 * METRIC_GUARD_ENABLED (the sibling app's LIVE=1, 5 Nov 2026; default off). With the smaller set
 * (CA_SALES + REPLY_MATCHES_CARD + TITLE, FORM_NAME off), a metrics CA for a person typed short was asked
 * "Which of them is this Corrective Action Form for — **Club Close**, **<first name>** or **Under**?": the
 * metric guards are all behind FORM_NAME_FROM_ROSTER_ENABLED. On: the final reply never offers a metric or
 * offense word as a choice (`forms/roster-only-names.ts` withoutMetricChoices). Off, as before.
 */
export function metricGuardEnabled(): boolean {
  return envFlag("METRIC_GUARD_ENABLED");
}

/**
 * CA_REASON_DUE_TO_ENABLED (ported from the sibling app, QA, live, 4 Nov 2026; default off). "CA for <name> due
 * to …" reads the reason after the person whatever CA_SALES_POLICY says, and a drafted Observation the model
 * began with the request ("CA for <name> due to …", or "create a ca for <name> at <salon>, she was late …")
 * begins with the request's reason or the account after its comma (`forms/request-observation.ts`). Off, as
 * before.
 */
export function caReasonDueToEnabled(): boolean {
  return envFlag("CA_REASON_DUE_TO_ENABLED");
}

/**
 * METRIC_CHOICE_ONE_QUESTION_ENABLED (QA, 7 Nov 2026; default off). The same doubled ask as the sibling app's FORM_NAME
 * re-flip gate regression, under METRIC_GUARD_ENABLED: a choice question with its own "Tell me and I'll …" after it,
 * every choice a metric, became "Who is this form for? Tell me the employee's full name. Tell me and I'll fill in …".
 * On: the question's tail goes with a choice that is replaced, and stays with one still asked
 * (`forms/roster-only-names.ts` withoutMetricChoices). Off, as before.
 */
export function metricChoiceOneQuestionEnabled(): boolean {
  return envFlag("METRIC_CHOICE_ONE_QUESTION_ENABLED");
}

/**
 * COACHING_OBSERVED_KEPT_ENABLED (Pau's scan, sf-s37, 7 Nov 2026; same flag in both apps; default off). Three Coaching
 * Forms for "not hitting her numbers for the month of October" were saved with no "Observed:" section and with
 * Underperformance unticked: the framing guard (`forms/coaching-framing.ts`) did not read the account as a shortfall,
 * so it struck every "did not meet …" sentence and the label left empty. On: a metric named and judged — the reader
 * the progression already uses (`forms/metric-shortfall.ts` statesMetricShortfall) — is a shortfall too, and the
 * guard leaves the draft alone. Off, as before.
 */
export function coachingObservedKeptEnabled(): boolean {
  return envFlag("COACHING_OBSERVED_KEPT_ENABLED");
}

/**
 * CLEANING_OTHER_EVERY_WORDING_ENABLED (QA's live eval ca-sales-negative-cleaning-duties and replay, 6 Nov 2026;
 * same flag in both apps; default off; Pau's ruling: cleaning left undone is Other, never the Standards of
 * Conduct). With CA_SALES_POLICY_ENABLED on, "for not completing his daily cleaning duties" and "for not
 * completing closing cleaning tasks" got no Policy line and a draft ticked Standards of Conduct (the cleaning
 * reader missed "completing"), and the live model's own reply named the Standards of Conduct for "he did not
 * complete daily cleaning duties". On: the cleaning reader also reads "not completing / finishing / doing …
 * cleaning", an account that reads only as cleaning is Other (`forms/ca-policy.ts` withCleaningOther), and the
 * final reply's **Policy:** line is the Other line whenever the account reads so (`ai/reply-matches-card.ts`).
 * Off, as before.
 */
export function cleaningOtherEveryWordingEnabled(): boolean {
  return envFlag("CLEANING_OTHER_EVERY_WORDING_ENABLED");
}

/**
 * AS_YOU_SAID_MANAGER_WORDS_ENABLED (live chats, 4 Nov 2026; default off). "**Policy:** Late Opening, as you said"
 * for leaving early and taking the spray booths down early, and "Standards of Conduct, as you said" for "it should be
 * must see behaviors": the manager never named either. The intent reader's heading is written back onto the turn as
 * the app's own line ("Policy reference: <heading>, JBA Policy Manual p.N.", `ai/form-state.ts`), and the policy
 * reader took it as the manager naming that policy. On: the reader that decides "as you said"
 * (`forms/ca-policy.ts` readCaPolicy) reads without the app's lines (`ai/app-sentences.ts` withoutAppLines).
 * Off, as before.
 */
export function asYouSaidManagerWordsEnabled(): boolean {
  return envFlag("AS_YOU_SAID_MANAGER_WORDS_ENABLED");
}

/**
 * UNDER_PERFORMANCE_EXPLAINED_ENABLED (Pau, 6 Nov 2026; the Sunny tester
 * after the flip: "it should be under performance not standard of conduct";
 * default off). When the manager's message names Under Performance and the
 * card cites the Standards of Conduct, the reply says why, once: "Under
 * Performance isn't on the CA form. Sales performance CAs use the Standards
 * of Conduct." (`ai/under-performance-explained.ts`). Off, as before.
 */
export function underPerformanceExplainedEnabled(): boolean {
  return envFlag("UNDER_PERFORMANCE_EXPLAINED_ENABLED");
}

/**
 * SALES_SHORTFALL_OBJECT_ENABLED (QA, 6 Nov 2026, tester batch 1 after the
 * Sunny flip; default off). "Not meeting sales requirements for the month of
 * October" got a Corrective Action with no policy: the stated-shortfall reader
 * (`forms/metric-shortfall.ts`) named "sales" only as "sales are / is", so the
 * CA_SALES_POLICY_ENABLED reading never fired. With this flag on, "sales" is a
 * named metric where a shortfall verb of the reader's own judged list governs
 * it, with only determiners or possessives between ("not meeting her sales
 * goals"); "missing from the sales floor" is not. Off, as before.
 */
export function salesShortfallObjectEnabled(): boolean {
  return envFlag("SALES_SHORTFALL_OBJECT_ENABLED");
}

/**
 * TWO_FORMS_OWN_PERSON_ENABLED (QA, Sunny tester after the flip, 6 Nov 2026,
 * row 6; default off). "Coaching form for <R>. Also a CA for <R2>." gave one
 * Coaching card whose employee was R2, the other form's person. With this flag
 * on, when one message asks for two forms the card keeps its employee only
 * when its own clause names them, or it is emptied and asks who; the reply
 * names the other request back (`ai/two-forms-own-person.ts`). Off, as before.
 */
export function twoFormsOwnPersonEnabled(): boolean {
  return envFlag("TWO_FORMS_OWN_PERSON_ENABLED");
}

/**
 * PLACE_FROM_CUE_ENABLED (QA's Sunny gate, 6 Nov 2026, sf-s28; default off).
 * "can you write me a ca for <name> from o street", from a manager not
 * assigned to O Street: "from" was no place cue, so the salon was not read and
 * (with CA_SALES_POLICY_ENABLED on) the card silently took the employee's own
 * salon with no word about O Street. With this flag on, "for <name> from
 * <salon>" names the salon (`forms/location-scope.ts`), so a salon outside the
 * assignment gets the "isn't a salon on your assignment" question on every
 * path. Other "from"s ("transferred from", "a call from the salon", "from
 * 10/5") are left alone. Off, as before.
 */
export function placeFromCueEnabled(): boolean {
  return envFlag("PLACE_FROM_CUE_ENABLED");
}

/**
 * BARE_NOT_DENIAL_ENABLED (QA's Sunny gate, 6 Nov 2026; default off). With
 * CA_SALES_POLICY_ENABLED on, a clause is "only what did not happen" when it
 * denies a fault ("never late", "wasn't late"); a bare "not late" was missed,
 * so it was read as the account and a Corrective Action was drafted instead of
 * "You haven't told me what happened". With this flag on, a clause that starts
 * with a bare "not" before one of the same fault words is a denial too
 * (`forms/draft-never-blank.ts` deniesAFaultWithBareNot). "not meeting sales
 * requirements" stays an account. Off, as before.
 */
export function bareNotDenialEnabled(): boolean {
  return envFlag("BARE_NOT_DENIAL_ENABLED");
}

/**
 * TITLE_ENDS_AT_LINE_ENABLED (QA's Sunny gate, 6 Nov 2026, s16; default off).
 * With TITLE_OF_THE_EMPLOYEE_ENABLED on, an exit form typed as lines
 * ("<name>\nTanning Consultant \nNE Kearney\n…") lost the employee's own job
 * title: the capitalised words on the NEXT line (the salon) were read as
 * another person beside the title. With this flag on, the name after a title
 * must be on the title's own line (`forms/title-of-another-person.ts`); a
 * typed list's name on the line before still owns the title below it, and
 * "District manager <name>" on one line is still that person's. Off, as before.
 */
export function titleEndsAtLineEnabled(): boolean {
  return envFlag("TITLE_ENDS_AT_LINE_ENABLED");
}

/**
 * FULL_POSITION_TITLE_ENABLED (QA, 10 Nov 2026; default off; same flag in both apps). An exit form typed as lines,
 * "<name>\nTanning Consultant Weekends Only\n<salon>…", for an employee with no position of her own on the roster, left
 * the Job Title blank: with TITLE_ENDS_AT_LINE the words after the title on its line ("Weekends Only") were read as a
 * person, so the title was taken off the card as theirs. With the flag on, a title that begins the line right under the
 * employee's name line is the employee's (`forms/title-of-another-person.ts`). Off, as before.
 */
export function fullPositionTitleEnabled(): boolean {
  return envFlag("FULL_POSITION_TITLE_ENABLED");
}

/**

 * ROSTER_COMPOUND_SURNAME_ENABLED (the re-flip's rollback, 5 Nov 2026; default
 * off). The flip's live testers (R3/R5/R7): a real employee's surname is two
 * words, and the manager typed one with a transposed or swapped letter. The
 * matcher compared only the typed last word with the whole two-word surname,
 * so it was never close: with FORM_NAME + ROSTER_NEAR_MISS the card emptied and
 * asked who. On: a compound surname is compared word by word
 * (`forms/employee-match.ts` compoundSurnameScore). Off, as before.
 */
export function rosterCompoundSurnameEnabled(): boolean {
  return envFlag("ROSTER_COMPOUND_SURNAME_ENABLED");
}

/**
 * ROSTER_NOT_FOUND_ANY_PHRASING_ENABLED (QA-A/QA-B, the re-flip's live testers, 5 Nov 2026; default off). With
 * FORM_NAME + ROSTER_NEAR_MISS on, an off-roster full name got no "I couldn't find **<name>** in the Woven roster"
 * note when the request did not put it straight after "for" with a comma or period ("i have an employee, <name>
 * that needs …", or "… for <name>" at the end). On: the note also reads "employee, <Name>" and "for <Name>" at the
 * end of the message, Title Case names only (`forms/roster-only-names.ts` notFoundName). Off, as before.
 */
export function rosterNotFoundAnyPhrasingEnabled(): boolean {
  return envFlag("ROSTER_NOT_FOUND_ANY_PHRASING_ENABLED");
}

/**
 * EXIT_STATED_ONLY_ENABLED (QA, 5 Nov 2026, severe; default off). A salon director pasted a termination letter and
 * asked for an exit form: How Employee Resigned became "Text message" (the text that caused the termination), Salon
 * Key Returned "returned" (the letter told the employee to return them), and Last Day Worked the final paycheck's
 * "hours worked through" date. On: an Exit field is filled only from what the manager said happened — a termination
 * is not a resignation, an instruction or condition to return is not a return, a pay period is not a last day
 * (`forms/exit-details.ts`, `forms/exit-facts.ts`). Off, as before.
 */
export function exitStatedOnlyEnabled(): boolean {
  return envFlag("EXIT_STATED_ONLY_ENABLED");
}

/**
 * OFF_ROSTER_CONFIRM_ENABLED (port of the sibling app's flip-3 gate, QA, 6 Nov 2026; default off; ships with
 * FORM_NAME_FROM_ROSTER). With the name flags a card's employee comes from the roster only, so a form for somebody
 * not in Woven (an exit form for someone just removed) asked "Who is this form for?" on every answer and never made a
 * card. On: the not-found note offers "reply **use <name>**"; that, "yes", or the same name again puts the typed name
 * on the card, which says it is not from Woven. Another name is looked up as any name is
 * (`forms/off-roster-confirm.ts`). Off, as before.
 */
export function offRosterConfirmEnabled(): boolean {
  return envFlag("OFF_ROSTER_CONFIRM_ENABLED");
}

/**
 * POLICY_CHANGE_RELEVANT_ENABLED (ported from the sibling app: QA, 5 Nov 2026, severe; default off). There, a location manager's revision of a
 * Corrective Action ("in the previously recieved coaching include that <name> signed the jba policy manual on
 * 10-15-26") cited the manual's 401k sheet headed "Warning": the bare "that" read as a reference back, and the
 * app's own "**Verbal Warning** or **Written Warning**?" named the heading. On: a message whose only "policy" is
 * the manual's own name changes no policy; a reference back must refer to a policy; an earlier turn names a
 * section only as one (`forms/chat-policy-change.ts`). Off, as before.
 */
export function policyChangeRelevantEnabled(): boolean {
  return envFlag("POLICY_CHANGE_RELEVANT_ENABLED");
}

/**
 * CA_OFFER_KEEPS_ACCOUNT_ENABLED (QA's MSB case M5, 5 Nov 2026; same flag in
 * the sibling app; default off). "<name> did not follow must see behaviors
 * which violates standards of conduct policy" → the one Corrective Action
 * offer (CA_SALES_POLICY_ENABLED) → "yes": the card read "What happened: The
 * policy is Standards of Conduct", because "yes" was rewritten into the
 * request the offer accepts and the card read that sentence as her account.
 * With the flag on, the accepted yes is the turn the offer answered — her own
 * words — asked for as a Corrective Action Form, so the card's account is read
 * from what she said and never from the rewritten request (`ai/ca-offer.ts`
 * `acceptedCaOfferTurn`). Off, as before.
 */
export function caOfferKeepsAccountEnabled(): boolean {
  return envFlag("CA_OFFER_KEEPS_ACCOUNT_ENABLED");
}

/**
 * OWN_BRAND_ONLY_ENABLED (Pau, 6 Nov 2026, for the sibling app; same flag in both apps; default off). A reply quoting
 * the manual listed every brand ("across all brands — <this brand>, <other brands> — …"); each app names only its own.
 * On: the finished reply names only this company's brand — a list of brands holding it becomes it, a line headed by
 * another brand goes, any other sentence naming one goes; a quotation is kept or dropped whole, never reworded
 * (`ai/own-brand-only.ts`). The brands are read from existing config and patterns, not written anew; the JBA office is
 * not a brand and its sentences stay (Pau, answer "A"). Off, as before.
 */
export function ownBrandOnlyEnabled(): boolean {
  return envFlag("OWN_BRAND_ONLY_ENABLED");
}

/**
 * WOVEN_PDF_OCR_ENABLED (ported from the sibling app; QA's plan, approved by Pau, 7 Nov 2026; same flag in both apps;
 * default off). Scanned Woven PDFs have no text layer, so the sync left them in ERROR ("no_text") and their knowledge
 * never reached an answer. On: a Woven sync has a PDF with no text at all transcribed page by page by Claude
 * (`ingestion/extract/pdf-ocr.ts`), capped per document and per run, and indexes it like any PDF. Uploads, and PDFs
 * with any text, are unchanged. Off, as before.
 */
export function wovenPdfOcrEnabled(): boolean {
  return envFlag("WOVEN_PDF_OCR_ENABLED");
}

// --- coding 4 flags ---

/**
 * MSB_PHRASE_SOC_ENABLED (Pau via QA, 7 Nov 2026; same flag in both apps; default off). With CA_SALES_POLICY_ENABLED
 * on, "create a ca for MSB for <name>" cites the Standards of Conduct, and "create a ca for must see behaviors for
 * <name>" cited no policy: the glossary term was matched word by word. On: the phrase the approved glossary spells
 * the term out as counts as the term (`forms/ca-policy.ts` withSalesPolicy). Off, as before.
 */
export function msbPhraseSocEnabled(): boolean {
  return envFlag("MSB_PHRASE_SOC_ENABLED");
}

/**
 * AS_YOU_SAID_APP_READ_ENABLED (QA's Sunny gate, 7 Nov 2026: 45 regressions from AS_YOU_SAID_MANAGER_WORDS; ships
 * with it; same flag in both apps; default off). With AS_YOU_SAID on, an attendance or late-opening CA whose only
 * Policy line was "<policy>, as you said" (read from the app's own line) lost the line. On: the policy the app's own
 * lines named is kept as its reading and said as one ("**Policy:** Late Opening — read from this request …"),
 * never "as you said" and never nothing (`forms/ca-policy.ts` readCaPolicy, caPolicyProposalLine). Off, as before.
 */
export function asYouSaidAppReadEnabled(): boolean {
  return envFlag("AS_YOU_SAID_APP_READ_ENABLED");
}

/**
 * EDIT_MAKE_IT_ABOUT_ENABLED (Pau's scan, sf-s34, 7 Nov 2026; Pau-approved 7 Nov; same flag in both apps; default
 * off). On an open Coaching draft, "I need you to make it about showing up late and please list the policy make the
 * date for 10/14/26." was scoped to the date alone, so the Details rewrite was refused and the reply said nothing
 * changed. On: "make it / this / the form … about …" also allows the form's account (Coaching Details, or a CA's
 * Observation) in `forms/revision.ts` scopeRevision. Off, as before.
 */
export function editMakeItAboutEnabled(): boolean {
  return envFlag("EDIT_MAKE_IT_ABOUT_ENABLED");
}

// --- coding 2 flags ---

// coding 2: PRIOR_STEP_PREVIOUSLY
/**
 * PRIOR_STEP_PREVIOUSLY_ENABLED (port from the sibling app; A2, one of Pau's 7; QA 6 Nov 2026; default off).
 * "in the previously recieved coaching include that <name> signed the jba policy manual on 10-15-26" listed no
 * Prior actions row. With this flag on, a dated step that "previous(ly) / prior / earlier" leads is an earlier
 * step (`forms/prior-actions.ts`). Off, as before.
 */
export function priorStepPreviouslyEnabled(): boolean {
  return envFlag("PRIOR_STEP_PREVIOUSLY_ENABLED");
}

/**
 * NO_NOTICE_NO_DATE_ENABLED (port of the sibling app's, QA, 6 Nov 2026;
 * default off). "exit form for <X>, resigned 11-3-26 with no notice" printed
 * "Date that notice was given: November 3, 2026": "resigned" is a notice-given
 * cue. With this flag on, a stated "no notice" leaves the notice date empty,
 * and the date stays the resignation's (`forms/exit-facts.ts`). Off, as before.
 */
export function noNoticeNoDateEnabled(): boolean {
  return envFlag("NO_NOTICE_NO_DATE_ENABLED");
}

// coding 2: SALES_OBSERVATION_ACCOUNT
/**
 * SALES_OBSERVATION_ACCOUNT_ENABLED (QA's Sunny flip-4 gate, 7 Nov 2026;
 * default off; only with SALES_SHORTFALL_OBJECT_ENABLED). With "on
 * performance" read as the account, the card's Observation of Offense was the
 * request's own words: "<name> on performance", "performance for october not
 * pay roll deductable". With this flag on, an Observation sentence loses the
 * request head, the leading employee name, the request's reason and a payroll
 * answer (`forms/ca-policy.ts` observationAccount). Off, as before.
 */
export function salesObservationAccountEnabled(): boolean {
  return envFlag("SALES_OBSERVATION_ACCOUNT_ENABLED");
}

/**
 * BARE_NOT_AFTER_REQUEST_ENABLED (QA's live Sunny re-check, 6 Nov 2026;
 * default off). "ca for <A> not late" asked nothing: the clause starts with
 * the request, so BARE_NOT_DENIAL's clause-start "not" missed it. With this
 * flag on, the CA what-happened test also reads each clause without its
 * request head and the employee's name (`ai/ca-what-happened.ts`). Off, as
 * before.
 */
export function bareNotAfterRequestEnabled(): boolean {
  return envFlag("BARE_NOT_AFTER_REQUEST_ENABLED");
}

// coding 2: OBSERVATION_NO_LEVEL_LEAD
/**
 * OBSERVATION_NO_LEVEL_LEAD_ENABLED (the flip-3 tester's D, in this app; QA 6–7 Nov 2026; default off). "create a
 * CA for <name>, verbal, she was late on 10-20-26" made the Observation "verbal, she was late on 10-20-26". With
 * this flag on, a clause that is only a warning level is not part of the account (`ai/remap-incident.ts`
 * managerAccount). Off, as before.
 */
export function observationNoLevelLeadEnabled(): boolean {
  return envFlag("OBSERVATION_NO_LEVEL_LEAD_ENABLED");
}

/**
 * SOURCE_NOTE_GUARD_ENABLED (QA, 5 Nov 2026; default off). A reply reached a
 * manager with the model's own note about a source in it: "[S1 doesn't actually
 * cover general tardiness — it only covers failing to open the salon…]". The
 * marker stripping removes only a bare marker ("[S1]") or a group of them, so
 * a bracket that starts with a source tag and goes on in prose stayed. With the
 * flag on, the answer's last step removes such a bracket; a citation marker,
 * a group of markers, or a tag with only a page or section after it is kept
 * for the marker stripping as before (`ai/source-note.ts`). Off, as before.
 */
export function sourceNoteGuardEnabled(): boolean {
  return envFlag("SOURCE_NOTE_GUARD_ENABLED");
}

// coding 2: TWO_FORMS_EACH_PERSON
/**
 * TWO_FORMS_EACH_PERSON_ENABLED (QA, Sunny live tester after flip 7, 7 Nov 2026; default off). "Coaching form for <A>.
 * Also a CA for <B>." gave one Coaching card with no employee and "ask for <B>'s CA on its own". With this flag on,
 * the card is A's (answered again from A's own request if need be) and B's form is offered; "yes" starts it
 * (`ai/two-forms-own-person.ts`). Off, as before.
 */
export function twoFormsEachPersonEnabled(): boolean {
  return envFlag("TWO_FORMS_EACH_PERSON_ENABLED");
}

// coding 2: REMOVE_POLICY_NOT_NAMED
/**
 * REMOVE_POLICY_NOT_NAMED_ENABLED (port from the sibling app; A1, QA 6 Nov 2026; default off). "take the
 * attendance policy off the form" got "Policy: Attendance, as you said". With this flag on, a policy the turn
 * takes off ("take … off", "drop …") is not the one it names (`forms/ca-policy.ts` statedIn). Off, as before.
 */
export function removePolicyNotNamedEnabled(): boolean {
  return envFlag("REMOVE_POLICY_NOT_NAMED_ENABLED");
}

/**
 * CARD_POLICY_OWN_REQUEST_ENABLED (QA's live tester, flip 7, 7 Nov 2026; same flag in both apps; default off).
 * "Coaching form for <A> for being on her phone …", then "Coaching form for <B>": B's card cited Cell Phone/Smart
 * Watch from A's request, because the form answer's policy line is read over every manager turn of the chat. On: the
 * policy line and citations are read from the latest form request that names the card's employee, when no earlier
 * turn names them (`ai/card-policy-request.ts`). Off, as before.
 */
export function cardPolicyOwnRequestEnabled(): boolean {
  return envFlag("CARD_POLICY_OWN_REQUEST_ENABLED");
}

/**
 * REQUEST_PARTICIPLE_LEAD_ENABLED (QA's round-5 live Sunny check, 8 Nov 2026; default off). "I need a corrective
 * action made for under performance. <A> was below on PPTA, …" made the card's Observation of Offense start "made for
 * under performance.": "made / done / written up for" after the form was not read as the request. With the flag on it
 * is, and a request sentence whose rest is only a sales reason ("under performance") is left out of the Observation
 * when another sentence holds the account (`ai/remap-incident.ts` requestLead, accountSentences). Off, as before.
 */
export function requestParticipleLeadEnabled(): boolean {
  return envFlag("REQUEST_PARTICIPLE_LEAD_ENABLED");
}

/**
 * PRIOR_STEP_DATE_LIST_ENABLED (ported from the sibling app, QA round 5, 8 Nov 2026; same flag in both apps; default
 * off). "she already received a verbal warning and coaching on 9/8/2026, 9/15/2026 and 9/25/2026" listed only
 * "Coaching — 09/08/2026". On: a step told with a list of dates is one row per date, and a step named just before it
 * with "and" is listed with no date, since the manager tied no date to it (`forms/prior-actions.ts`). Off, as before.
 */
export function priorStepDateListEnabled(): boolean {
  return envFlag("PRIOR_STEP_DATE_LIST_ENABLED");
}

/**
 * PROPOSAL_MAKE_IT_ABOUT_ENABLED (coding 5, QA's Sunny flip-9 tester item 9, 8 Nov 2026; same flag in both apps;
 * default off). On a proposal card (no draft yet), "I need you to make it about showing up late and please list
 * the policy make the date for 10/14/26." was read as more account: the card's Observation and the drafting
 * model's notes at Create held the instruction word for word. On: a "make it / this / the form … about <X>"
 * sentence makes <X> the account from that turn on: the card's Observation (`ai/keep-filled-slots.ts`) and the
 * draft's notes (`forms/instances/[id]/draft/route.ts`) read <X>, never the instruction, and the account said
 * before it is set aside (`ai/make-it-about.ts`). The date and policy asks in the same sentence stay with their own
 * readers. Off, as before.
 */
export function proposalMakeItAboutEnabled(): boolean {
  return envFlag("PROPOSAL_MAKE_IT_ABOUT_ENABLED");
}

/**
 * PROPOSAL_POLICY_SET_ASIDE_ENABLED (coding 5; QA, 8 Nov 2026: live in both apps; same flag in both apps; default
 * off). On a proposal card, "take the attendance policy off the form", sent after the manager had named that policy,
 * left the Attendance citation and "Policy: Attendance, as you said" on the card, and the sentence was read back as
 * account. REMOVE_POLICY_NOT_NAMED covers only the take-off sentence naming the policy. On: a policy the manager took
 * off (named, or "the policy" for whatever the card cites) is set aside until named again: the card drops its policy
 * row and manual citations and says so (`ai/keep-filled-slots.ts`), the take-off sentence is no account, and at
 * Create the draft leaves it off its policy fields and "Policy reference" lines (`forms/instances/[id]/draft/
 * route.ts`). See `forms/policy-set-aside.ts`. Off, as before.
 */
export function proposalPolicySetAsideEnabled(): boolean {
  return envFlag("PROPOSAL_POLICY_SET_ASIDE_ENABLED");
}

/**
 * EXIT_DATE_LINE_AGREES_ENABLED (QA round 5, 8 Nov 2026; same flag in both apps; default off). "exit form for <name>,
 * last day 11/05, gave no notice": the reply listed "Date: the day the draft is created" above a card dated 11/5/2026,
 * and the form was created dated 11/5. On, with REPLY_MATCHES_CARD: an exit card's own date is the list's Date line
 * (`ai/reply-matches-card.ts`). Off, as before.
 */
export function exitDateLineAgreesEnabled(): boolean {
  return envFlag("EXIT_DATE_LINE_AGREES_ENABLED");
}

/**
 * CARD_POLICY_PLAN_ONLY_ENABLED (QA, 8 Nov 2026; default off). An under-performance Corrective Action whose Policy
 * line was Standards of Conduct sometimes planned to "review the Standards of Conduct and Evaluations and Raises
 * policies" with a second source, "Evaluations and Raises" p.34. With this flag on, on a Corrective Action card with a
 * Policy line, the Action Plan, the citation lines and the reply's citations keep only the policy that line names
 * (`ai/card-policy-plan-only.ts`). No Policy line, or nothing left: unchanged. Off, as before.
 */
export function cardPolicyPlanOnlyEnabled(): boolean {
  return envFlag("CARD_POLICY_PLAN_ONLY_ENABLED");
}

/**
 * LIST_POLICY_IS_EDIT_ENABLED (QA, 8 Nov 2026; default off; works with EDIT_POLICY_ASK_ENABLED). With a form open, a
 * turn that was only "please list the policy" read as a question and was answered as a general policy question, so
 * EDIT_POLICY_ASK never saw it. With this flag on, such a turn is not a question and the edit path takes it
 * (`ai/list-policy-ask.ts`); "what policy covers lateness?" is still a question. Off, as before.
 */
export function listPolicyIsEditEnabled(): boolean {
  return envFlag("LIST_POLICY_IS_EDIT_ENABLED");
}

/**
 * FORM_DATE_SAID_SETTLES_ENABLED (coding 5; QA, 8 Nov 2026; same flag in both apps; default off). "… make the date for
 * 10/14/26." on a card about a meeting missed on 10/10/26 still asked "You mentioned more than one date (10/10,
 * 10/14)". On: a date the manager says the form takes ("make / set / change the date to …", "date it …", "the date
 * should be …") is the form's Date, and the question is not asked (`forms/form-date-said.ts`, `forms/incident-dates.ts`
 * decideFormDate). Off, as before.
 */
export function formDateSaidSettlesEnabled(): boolean {
  return envFlag("FORM_DATE_SAID_SETTLES_ENABLED");
}

/**
 * CONDUCT_INCIDENT_CITES_PAGE_ENABLED (coding 5; QA's live tester, 8 Nov 2026, the managers' Woven wordings; same flag
 * in both apps; default off). "create a verbal corrective action for <A> for missing the 10-15-26 woven deadline" got
 * "Policy: this reads as Standards of Conduct …" with no section or page; "… a verbal due to not completing her woven
 * courses by the deadline" got no Policy line at all. WOVEN_TRAINING_CONDUCT (narrowed to acknowledgements) covers
 * neither. On: "not completing / not finishing <task>" is unfinished assigned work (`forms/ca-policy.ts`), and the
 * card keeps its "Standards of Conduct Policy, JBA Policy Manual p.12" line: REPLY_MATCHES_CARD's one-policy rule read
 * "this reads as **Standards of Conduct**" as another heading and dropped it (`ai/reply-matches-card.ts`). Off, as
 * before.
 */
export function conductIncidentCitesPageEnabled(): boolean {
  return envFlag("CONDUCT_INCIDENT_CITES_PAGE_ENABLED");
}

/**
 * REOPEN_NOT_OPEN_FORM_ENABLED (QA's Sunny round-4 gate, 8 Nov 2026; default off; same flag in both apps). With
 * REOPEN_BY_ANY_OPEN_VERB on, "I need the CA for the Must see behaviors … Make it in the format that I explained
 * above" with that CA open was answered "… is still a draft, so it's open to edit." with no edit ("see" read as a
 * show verb). With this flag on, a reopen of the form already open whose verb is not the request at the start of the
 * turn steps aside (`forms/chat-reopen.ts`); "show me the draft" still shows it. Off, as before.
 */
export function reopenNotOpenFormEnabled(): boolean {
  return envFlag("REOPEN_NOT_OPEN_FORM_ENABLED");
}

/**
 * NO_ACCOUNT_NO_APP_POLICY_ENABLED (QA's Sunny flip-9 live tester, 8 Nov 2026; default off). "ca for <A> not late"
 * asked "You haven't told me what happened yet" and, beside it, said "**Policy:** Attendance — read from this
 * request" (AS_YOU_SAID_APP_READ's reading of the app's own line, for a fault the manager denied), "Attendance Policy,
 * JBA Policy Manual p.14" and an Action Plan to "review the Attendance policy". QA's rule: no account, so no policy is
 * cited anywhere on that card; a policy the manager named stays. With this flag on, a Corrective Action card that asks
 * what happened, with no policy the manager named, loses that Policy line, its citation lines and citations, and its
 * Action Plan names "the applicable company policy" (`ai/no-account-policy-line.ts`). Off, as before.
 */
export function noAccountNoAppPolicyEnabled(): boolean {
  return envFlag("NO_ACCOUNT_NO_APP_POLICY_ENABLED");
}

/**
 * AMOUNT_BEFORE_PAYROLL_DEDUCT_ENABLED (QA's Sunny flip-9 live tester, 8 Nov 2026; default off). "$20 payroll deduct
 * applies" read payroll deduct Yes and then asked "**Payroll deduction amount**?": the amount reader reads a figure
 * before "deducted" or "deduction", never before the bare "payroll deduct" the Yes reader reads. With this flag on, a
 * figure right before "payroll deduct" (or "payroll deduction") is the amount (`forms/payroll-deduct.ts`). The word
 * "payroll" is required: "$20 deduct" alone is not read. Off, as before.
 */
export function amountBeforePayrollDeductEnabled(): boolean {
  return envFlag("AMOUNT_BEFORE_PAYROLL_DEDUCT_ENABLED");
}

/**
 * PAYROLL_AMOUNT_AFTER_PAYROLL_ENABLED (coding 6, 12 Nov 2026; default off; same flag in both apps; QA, from the
 * sibling app's gate NO-GO on INTENT_PAYROLL_MANAGER_ONLY). With INTENT_PAYROLL_MANAGER_ONLY on (live here), "…showed
 * up late on october 1, 2026. payroll $25." and "…payroll of 25.00 dollars" kept no payroll amount. On: "payroll $N",
 * "payroll of N dollars", "payroll is $N", "payroll: $N" are the stated amount (`forms/payroll-deduct-answer.ts`
 * payrollAmountWording, which reads the env itself).
 * Off, as before.
 */
export function payrollAmountAfterPayrollEnabled(): boolean {
  return envFlag("PAYROLL_AMOUNT_AFTER_PAYROLL_ENABLED");
}

/**
 * COPY_OWN_SALON_ENABLED (QA's Sunny flip-9 live tester, 8 Nov 2026; default off). "copy this form for <B>" — and
 * "the same draft that we did with <A> by changing the name and position?" → "<B>" (SAME_FORM_COPY_NEW_PERSON) —
 * gave B's card A's salon: the card took the salon the conversation named for A, though the ask says "Their own
 * position and location go on it". With this flag on, a card that copies another person's form takes the new
 * person's own salon when the roster gives them exactly one in the manager's scope (`forms/same-form-copy.ts`
 * withCopyOwnSalon). Several, or none: the card is left as it was. Off, as before.
 */
export function copyOwnSalonEnabled(): boolean {
  return envFlag("COPY_OWN_SALON_ENABLED");
}

/**
 * ACCOUNT_VERB_NOT_A_NAME_ENABLED (QA round 5, sf-s38, 8 Nov 2026; same flag in both apps; default off). "make me CA
 * for <first name> failing to complete shifts" made the card for "<First> Failing". On, with NOT_A_NAME_GUARD: a verb
 * that opens the account ("failing", "missing", "not", "being", …) is never part of a name, so the card goes to the
 * roster person already named in the chat (`forms/not-a-name.ts`). Off, as before.
 */
export function accountVerbNotANameEnabled(): boolean {
  return envFlag("ACCOUNT_VERB_NOT_A_NAME_ENABLED");
}

/**
 * OUT_OF_DATE_IS_THE_PROPOSAL_ENABLED (QA round 5, sf-s38, 8 Nov 2026; default off). After Create refused a card as
 * "This proposal is out of date: …", "what does out of date mean" was answered from the knowledge base. On: a question
 * about "out of date" in a chat with a proposal card is answered about that card, with no retrieval
 * (`ai/out-of-date-is-the-proposal.ts`). Off, as before.
 */
export function outOfDateIsTheProposalEnabled(): boolean {
  return envFlag("OUT_OF_DATE_IS_THE_PROPOSAL_ENABLED");
}

/**
 * FINAL_REPLY_MARKER_GUARD_ENABLED (QA's live Sunny tester after round 4, 8 Nov 2026; default off). With
 * SOURCE_NOTE_GUARD on, a Corrective Action turn answered on the form path ("I need a corrective action for under
 * performance" → "must see behaviors", intent form|no_card) still reached the manager with "…their eyewear [S4][S3]."
 * and "…not an employee name [S1][S2]." — the guard never ran on that answer — and the bare-marker step itself left the
 * first of two side-by-side tags, or a tag followed by a dash ("…context [S1]- don't cover it.", coding 4's sf-s38).
 * With this flag on: the chat route runs the bare-marker step once more on the final reply, as the very last step on
 * every exit, whatever path made it; and the step takes a run of tags side by side as one, a dash after it no bar
 * (`ai/source-note.ts`). Off, as before.
 */
export function finalReplyMarkerGuardEnabled(): boolean {
  return envFlag("FINAL_REPLY_MARKER_GUARD_ENABLED");
}

/**
 * FORM_RECORDS_NO_JUDGEMENT_ENABLED (coding 5, port from the sibling app: QA's live test there, 8 Nov 2026; same flag in
 * both apps; default off). Listing someone's forms added "a notable number of Corrective Actions in under two weeks for
 * one person" and "worth reviewing … before deciding what comes next". On: the Form Monitoring block tells the model
 * to list each form with its date and status only, and `withoutRecordJudgement` drops such sentences from a records
 * answer (`forms/chat-form-records.ts`). Off, as before.
 */
export function formRecordsNoJudgementEnabled(): boolean {
  return envFlag("FORM_RECORDS_NO_JUDGEMENT_ENABLED");
}

/**
 * SIGNED_STEP_NOT_A_REQUEST_ENABLED (ported from the sibling app, QA's live tester there, round 4, 8 Nov 2026; same flag
 * in both apps; default off). "… <A> has signed a coaching document for being late on 10/14/26. …" beside a CA request
 * read as a second form request (here, with TWO_FORMS_EACH_PERSON, "Do you want a Coaching Form for <A> next?"). On: a
 * clause that tells a step already signed, given or received, and asks for nothing, is no form request
 * (`forms/form-requests.ts`); it stays the CA's Prior actions. Off, as before.
 */
export function signedStepNotARequestEnabled(): boolean {
  return envFlag("SIGNED_STEP_NOT_A_REQUEST_ENABLED");
}

/**
 * CREATE_COMMAND_POINTS_TO_CARD_ENABLED (QA's sf-s38, 8 Nov 2026; default off). With only a card open, "create it" and
 * "create  the draft" each sent the same proposal text again. With this flag on, such a turn keeps the card and says,
 * in one line, to press **Create draft** on it (`ai/card-meta-turn.ts`). Off, as before.
 */
export function createCommandPointsToCardEnabled(): boolean {
  return envFlag("CREATE_COMMAND_POINTS_TO_CARD_ENABLED");
}

/**
 * CARD_COMPLAINT_NOT_ACCOUNT_ENABLED (QA's sf-s38, 8 Nov 2026; default off). "this proposal is out od fate" with a card
 * open became the card's "**Observation of Offense:**". With this flag on, a complaint about the proposal, card or form
 * keeps the card as it was (its account unchanged) and asks what to change (`ai/card-meta-turn.ts`). Off, as before.
 */
export function cardComplaintNotAccountEnabled(): boolean {
  return envFlag("CARD_COMPLAINT_NOT_ACCOUNT_ENABLED");
}

/**
 * PROPOSAL_NAME_CORRECTION_ENABLED (QA, round 5, 8 Nov 2026; ported from Ask Bubbles; default off; reads with
 * NAME_CORRECTION_WORDS_ENABLED, live). On a card not yet created, "fix her last name <surname>" (and "her last name
 * is …", "it's spelled …") was not applied: the card kept the old name, and "it's spelled <surname>" put "Spelled
 * <surname>" on the card. With this flag on, the turn is read as "change her name to <the name>" against the card's
 * employee, and the roster decides as for any typed name (`forms/proposal-name-correction.ts`, called from the chat
 * route). Off, as before.
 */
export function proposalNameCorrectionEnabled(): boolean {
  return envFlag("PROPOSAL_NAME_CORRECTION_ENABLED");
}

/**
 * UNKNOWN_NAME_ASK_ENABLED (port of the sibling app's flag; QA's round-6 audit, 8 Nov 2026, ran its BF7 chain here;
 * default off). A typed name not on the directory was never read, and "Who is this **<form>** for? Give me their name
 * …" came back on every turn. On: the typed name is named back once and the question is never shown twice in a row
 * (`ai/unknown-name-ask.ts`). Off, as before.
 */
export function unknownNameAskEnabled(): boolean {
  return envFlag("UNKNOWN_NAME_ASK_ENABLED");
}

/**
 * NO_NAME_REPLY_WORDING_ENABLED (QA, Sunny round 22 live test, 11 Nov 2026; default off). "create a CA for ima employee"
 * made no card, but the reply said "for the the employee" twice and "You can create it now" with no Create button. On,
 * the name's stand-in is never re-replaced and a card with no employee says it can be created once the name is given
 * (`forms/no-name-reply-wording.ts`). Off, as before.
 */
export function noNameReplyWordingEnabled(): boolean {
  return envFlag("NO_NAME_REPLY_WORDING_ENABLED");
}

/**
 * DEAD_END_SAYS_WHERE_ENABLED (QA item 25, the production audit, 20 Nov 2026; default off). An Assistant Salon Director
 * (view_daily_stats, no view_reports) asking for the latest Daily Stats was told "I don't have access to view reports";
 * a Regional Manager asking to add to the DM L10 was told it is not one of the forms Sunny prepares. On: the prompt says
 * where in the app to go, by this person's real permissions (`WhereToGo` in `ai/prompts.ts`): Daily Stats on the Home
 * page's Performance section, the L10 page under Resources, or who to ask. Prompt only. Off, as before.
 */
export function deadEndSaysWhereEnabled(): boolean {
  return envFlag("DEAD_END_SAYS_WHERE_ENABLED");
}

/**
 * STARTER_FOLLOW_UP_EXAMPLE_ENABLED (QA item 24, the production audit, 20 Nov 2026; default off). The home starters
 * "Create a coaching form." and "Show me training related to this issue.", sent as a chat's first message, got "who?"
 * or "which issue?" and three managers left. On: that follow-up carries one short example answer
 * (`ai/starter-follow-up.ts`). Off, as before.
 */
export function starterFollowUpExampleEnabled(): boolean {
  return envFlag("STARTER_FOLLOW_UP_EXAMPLE_ENABLED");
}

/**
 * FORM_TOPIC_SEARCH_ENABLED (Pau, 21 Nov 2026; default off; QA flips it). The agent loop's find_past_forms with a topic
 * and no employee ("any forms about cash handling at my salons this month?", "who's been written up for dress code?")
 * searches the saved text of every form this manager may see in Form Monitoring (`forms/form-topic-search.ts`). Off, a
 * topic-only call is refused with a plain "not available yet".
 */
export function formTopicSearchEnabled(): boolean {
  return envFlag("FORM_TOPIC_SEARCH_ENABLED");
}

/**
 * CORRECTED_DATE_KEPT_ENABLED (QA's round-5 trace of corrective-action-conversation-qa Q6, 8 Nov 2026; coding 5;
 * default off). "the meeting was actually on 10-19-26" after a request dated 10-20-26: PRIOR_SENTENCE_FIX's date step
 * saw two incident dates and dated the card null, so Create saved today's date. On: the incident date the manager
 * corrected to is the card's date; a corrected prior step's date never is (`forms/corrected-incident-date.ts`). Off, as
 * before.
 */
export function correctedDateKeptEnabled(): boolean {
  return envFlag("CORRECTED_DATE_KEPT_ENABLED");
}

/**
 * DATE_QUESTION_KEPT_ENABLED (QA's round-5 trace of Q6, 8 Nov 2026; coding 5; default off). When PRIOR_SENTENCE_FIX's
 * date step (`ai/keep-filled-slots.ts`) left the card's date open between several dates, it dated the card null and
 * dropped its own "Which date goes on the form?", so the manager was never asked and Create dated the form the day it
 * was pressed. On: that question is added to the reply when the reply does not already ask it. Off, as before.
 */
export function dateQuestionKeptEnabled(): boolean {
  return envFlag("DATE_QUESTION_KEPT_ENABLED");
}

/**
 * POLICY_CORRECTION_NOT_ACCOUNT_ENABLED (QA's Sunny round-5 live tester, 8 Nov 2026, item 3; default off; same flag in
 * both apps). "it should be under performance not standard of conduct", turn 4 of a sales Corrective Action, was pasted
 * into the Observation of Offense. With this flag on, a short sentence that only says which policy or category applies
 * ("it should be X not Y", "it's X not Y", "wrong policy") is no account (`ai/policy-correction-turn.ts`); the turn
 * stays in the request for the policy readers. Off, as before.
 */
export function policyCorrectionNotAccountEnabled(): boolean {
  return envFlag("POLICY_CORRECTION_NOT_ACCOUNT_ENABLED");
}

/**
 * REVISION_EDIT_NEEDS_EDIT_ENABLED / NEXT_PUBLIC_REVISION_EDIT_NEEDS_EDIT_ENABLED (QA's Sunny round-5 live tester,
 * 8 Nov 2026, item 1; default off; same flags in both apps). "Change <A> CA" opened a new draft of the finalized form
 * whose banner said "You edited the policy wording: … was changed by hand" when nobody had edited anything: on a
 * revision, every carried policy field without verified provenance counted as an edit. With this flag on, a revision
 * counts as edited only once it has an edit of its own (`forms/policy-verification.ts`). The banner is shown in the
 * browser and Finalize reads the same rule on the server, so there are two variables: FLIP BOTH TOGETHER
 * (NEXT_PUBLIC_ is inlined at build time). Off, as before.
 */
export function revisionEditNeedsEditEnabled(): boolean {
  if (typeof window === "undefined") return envFlag("REVISION_EDIT_NEEDS_EDIT_ENABLED");
  const inlined = process.env.NEXT_PUBLIC_REVISION_EDIT_NEEDS_EDIT_ENABLED;
  return typeof inlined === "string" && ON.has(inlined.trim().toLowerCase());
}

/**
 * MISSED_SHIFT_NOT_LATENESS_ENABLED (QA's Sunny live Create test, round 5, 8 Nov 2026; sf-s38; coding 5; same flag in
 * both apps; default off). A Corrective Action for missed weekend shifts was saved with the Attendance lateness plan
 * ("expected to arrive on time … Continued lateness …"), not the plan the card showed. On: an account of a missed or
 * no-show shift, a call-out or an absence that says nothing about lateness keeps the general plan, as a missed meeting
 * does under MEETING_NOT_LATENESS_PLAN (`forms/attendance-action-plan.ts`). Off, as before.
 */
export function missedShiftNotLatenessEnabled(): boolean {
  return envFlag("MISSED_SHIFT_NOT_LATENESS_ENABLED");
}

/**
 * PAYROLL_CLAUSE_NOT_ACCOUNT_ENABLED (QA's Sunny round-5 live tester, 8 Nov 2026, item 2a; default off). "… she was
 * late today, $20 payroll deduct applies" kept "$20 payroll deduct applies Payroll deduction amount: $20." in the
 * Observation of Offense. With this flag on, the account loses the app's "Payroll deduction amount: $X." line and a bare
 * payroll answer clause; a payroll clause that says what it is for keeps its reason (`ai/payroll-clause-not-account.ts`).
 * Off, as before.
 */
export function payrollClauseNotAccountEnabled(): boolean {
  return envFlag("PAYROLL_CLAUSE_NOT_ACCOUNT_ENABLED");
}

/**
 * EXIT_TERMINATION_STATED_ENABLED (QA's Sunny round-5 live tester, 8 Nov 2026, item 4; default off; only with
 * EXIT_STATED_ONLY for the reason). A termination letter pasted for an exit form: with EXIT_STATED_ONLY the card invented
 * nothing but also left the stated facts blank. With this flag on, "your employment … is terminated, effective
 * 11/06/2026" ticks the involuntary separation and is the Resignation Date, and the letter's stated reason ("This
 * decision follows …") is the Reason (`forms/exit-facts.ts`, `forms/exit-details.ts`). Keys or property "to return"
 * are still not returned, and "hours worked through" is still no last day. Off, as before.
 */
export function exitTerminationStatedEnabled(): boolean {
  return envFlag("EXIT_TERMINATION_STATED_ENABLED");
}

/**
 * UNDATED_ACCOUNT_BRIEF_ENABLED (QA's live Create test, 8 Nov 2026; coding 5; same flag in both apps; default off). An
 * account with no date ("missing her saturday and sunday shifts …") was saved as "… scheduled shifts on November 8,
 * 2026", the day the form was created: the draft brief told the model the form's date was the incident's. On: with no
 * date stated (a stated "today" is one), the brief says the form is dated the day it is created and no date goes into
 * the account (`forms/form-date-grounding.ts` formDateBrief). Off, as before.
 */
export function undatedAccountBriefEnabled(): boolean {
  return envFlag("UNDATED_ACCOUNT_BRIEF_ENABLED");
}

/**
 * TWO_FORMS_CARD_NOT_ASKED_ENABLED (QA, 8 Nov 2026, live check conv ef902fec; default off). A card that already names
 * its employee is never asked "Which of them is this <form> for — <that employee> or …?": the line is left out of the
 * final reply (`forms/card-not-asked.ts`). Off, as before.
 */
export function twoFormsCardNotAskedEnabled(): boolean {
  return envFlag("TWO_FORMS_CARD_NOT_ASKED_ENABLED");
}

/**
 * EXIT_OTHER_PERSON_NOT_SUBJECT_ENABLED (QA's Sunny round-5 live tester, 8 Nov 2026, item 4b; default off; same flag in
 * both apps). A termination letter naming "your Salon Director, <B>" was answered "Which of them is this
 * **Resignation/Exit Form** for — **<B>** or **<A>**?" with "**Job title:** Salon Director" under it. With this flag on, a
 * candidate named only right after a title is not offered as the subject, and that title line goes with them
 * (`ai/exit-other-person.ts`, one server-ask.ts step). Off, as before.
 */
export function exitOtherPersonNotSubjectEnabled(): boolean {
  return envFlag("EXIT_OTHER_PERSON_NOT_SUBJECT_ENABLED");
}

/**
 * POSSESSIVE_NO_APOSTROPHE_ENABLED (QA, 8 Nov 2026, from the sibling app's live tester with round 5; default off; same flag in both
 * apps; only with REOPEN_BY_ANY_OPEN_VERB). "bring up <first name>s corrective action" — the possessive typed without
 * its apostrophe, one roster person by that first name — asked "Who is this form for?" with a blank card, while
 * "<first name>'s" opened the form on file. With this flag on, a first name the roster does not have as typed is tried
 * without its final "s" ("ss" never), by the same one-person rule (`forms/chat-reopen.ts`). Off, as before.
 */
export function possessiveNoApostropheEnabled(): boolean {
  return envFlag("POSSESSIVE_NO_APOSTROPHE_ENABLED");
}

/**
 * KEPT_REQUEST_SAME_FORM_ENABLED / NEXT_PUBLIC_KEPT_REQUEST_SAME_FORM_ENABLED (QA's round-6 item, 8 Nov 2026; default
 * off; only with REQUEST_KEPT_IN_WINDOW). "Create a Coaching Form from this conversation", asked well after "create
 * corrective action for <A> for Late Opening …", kept that Corrective Action request in the window, so the Coaching
 * card read <A> from the window and no longer said "I took <A> from earlier in this conversation — if this form is for
 * somebody else, tell me who." With this flag on, an earlier request is kept only when the current turn asks for the
 * same form or for none; a turn that asks for a different form keeps the window as it was without the flag, so the
 * person is carried from earlier turns with its notice (`forms/bounded-context.ts`). Same pair as
 * REQUEST_KEPT_IN_WINDOW: the server (the card) and the browser (the draft) read the window, so FLIP BOTH TOGETHER.
 * Off, as before.
 */
export function keptRequestSameFormEnabled(): boolean {
  if (typeof window === "undefined") return envFlag("KEPT_REQUEST_SAME_FORM_ENABLED");
  const inlined = process.env.NEXT_PUBLIC_KEPT_REQUEST_SAME_FORM_ENABLED;
  return typeof inlined === "string" && ON.has(inlined.trim().toLowerCase());
}

/**
 * CARRIED_PERSON_NOTICE_ENABLED (QA's round-6 item, 8 Nov 2026; default off; same flag in both apps). On the route,
 * production's INTENT_EXTRACTION, SLOT_RETENTION and REQUEST_KEPT_IN_WINDOW each made a card that carried a person from
 * earlier turns drop "I took <A> from earlier in this conversation — if this form is for somebody else, tell me who."
 * With this flag on, a performance-form card whose person is not named in the manager's own last six turns, but is
 * named before them, says so (`ai/carried-person-notice.ts`, one server-ask.ts step). Off, as before.
 */
export function carriedPersonNoticeEnabled(): boolean {
  return envFlag("CARRIED_PERSON_NOTICE_ENABLED");
}

/**
 * FIELD_LABEL_NOT_A_QUESTION_ENABLED (QA, 8 Nov 2026, from the sibling app's live tester; the same here; default off;
 * same flag in both apps). On an open exit card, "how employee resigned - told management" was answered as a policy
 * question with no card: "how" read as a question. With this flag on, a clause that opens with one of the exit form's
 * field labels and gives its value is no question (`ai/question-not-form.ts`); with "?" it still is. Off, as before.
 */
export function fieldLabelNotAQuestionEnabled(): boolean {
  return envFlag("FIELD_LABEL_NOT_A_QUESTION_ENABLED");
}

/**
 * FIRST_NAME_ANSWER_KEEPS_ACCOUNT_ENABLED (QA, Sunny live test, 8 Nov 2026; default off; same flag in both apps).
 * "make me CA for <first name> failing to complete shifts" → "Is this for **<full name>**?" → "make me CA for <full
 * name> failing to complete shifts 11/7 and 11/8" (or "<full name> 11/7 and 11/8") lost the dates: an answer that
 * named the person in full was read as the name alone. With this flag on, what the answer says besides the name is
 * kept (`ai/first-name-suggest.ts`). Off, as before.
 */
export function firstNameAnswerKeepsAccountEnabled(): boolean {
  return envFlag("FIRST_NAME_ANSWER_KEEPS_ACCOUNT_ENABLED");
}

/**
 * SHIFT_ACCOUNT_IS_INCIDENT_ENABLED (QA, Sunny live test, 8 Nov 2026; default off; same flag in both apps). "make me CA
 * for <name> not showing up to her shifts on 11/7 and 11/8" had no Observation: a shift not shown up to, not completed
 * or missed, told with no subject and no "for", was read as the request alone. With this flag on it is an account
 * (`forms/corrective-action-intake.ts` describesIncident). Off, as before.
 */
export function shiftAccountIsIncidentEnabled(): boolean {
  return envFlag("SHIFT_ACCOUNT_IS_INCIDENT_ENABLED");
}

/**
 * MODEL_POLICY_DEFERS_TO_TOPIC_ENABLED (QA, round-7c live test, 9 Nov 2026; default off; same flag in both apps). "I need
 * another corrective action for <P>, his cash drawer was short $20 on 11/3" cited theft and Handling Theft: the slot model's
 * policy heading ("Handling Theft") was written in front of the turn and read as the manager's. Where the manager's own
 * words name an incident the code reads, a model heading outside that incident's sections is not taken
 * (`ai/intent-slots.ts`). Off, as before.
 */
export function modelPolicyDefersToTopicEnabled(): boolean {
  return envFlag("MODEL_POLICY_DEFERS_TO_TOPIC_ENABLED");
}

/**
 * WORK_AREA_ABSENCE_CITES_CONDUCT_ENABLED (Pau's decision, 9 Nov 2026, via QA; default off; same flag in both apps).
 * "leaving the front desk unattended" (the desk, register, counter, work area or floor left unattended during the shift)
 * cites the Standards of Conduct line "Unauthorized absence from the work area during the workday", never Attendance, and
 * only it, whatever else the account says (`forms/specific-policy-topics.ts`). Off, as before.
 */
export function workAreaAbsenceCitesConductEnabled(): boolean {
  return envFlag("WORK_AREA_ABSENCE_CITES_CONDUCT_ENABLED");
}

/**
 * ONE_CARD_ONE_PAGE_ENABLED (QA, Sunny round 9 live, 9 Nov 2026; default off; same flag in both apps). A CA card read
 * "**Policy:** … **Standards of Conduct** (page 13)" and "Standards of Conduct Policy, JBA Policy Manual p.12" under it.
 * The card's citation line takes the page the card already gives that section, and a card whose Policy line names a section
 * with its page gets the citation line (`ai/form-card-slots.ts`). Off, as before.
 */
export function oneCardOnePageEnabled(): boolean {
  return envFlag("ONE_CARD_ONE_PAGE_ENABLED");
}

/**
 * OTHER_POLICY_AGREES_ENABLED (QA's ruling on the Sunny sanitation report, 10 Nov 2026 18:49Z; default off; Pau's rule
 * stands: cleaning or sanitation left undone is Other, the account its reason). "please make a ca for <name> for not
 * doing th e10 minute sanitaion": the card cited "Care and Cleaning of Equipment and Facilities Policy, JBA Policy Manual
 * p.21"; Create saved Other with the EMERGENCY passage as Direct policy. On: (1) sanitation reads as cleaning left undone
 * (`forms/ca-policy.ts`); (2) the card shows Other with the account and cites no section for it
 * (`ai/form-card-slots.ts`); (3) with Other ticked and no pinned section, Direct policy is blank, never an unrelated
 * retrieved passage (`forms/policy-fields.ts`). Off, as before.
 */
export function otherPolicyAgreesEnabled(): boolean {
  return envFlag("OTHER_POLICY_AGREES_ENABLED");
}

/**
 * OTHER_NOT_A_POLICY_NAME_ENABLED (QA's ruling on the Sunny sanitation report, 11 Nov 2026; default off). A Corrective Action
 * saved with Policy Violated "Other" got the Action Plan "Management will review the Other policy with <first>.": "Other" is
 * a box, not a policy. On, a bare "Other" is never a policy name (`forms/ca-action-plan.ts`, protected:
 * docs/patches/other-not-a-policy-name.patch) and the plan reads "the applicable company policy". Off, as before.
 */
export function otherNotAPolicyNameEnabled(): boolean {
  return envFlag("OTHER_NOT_A_POLICY_NAME_ENABLED");
}

/**
 * ACCOUNT_TYPOS_FIXED_ENABLED (QA, the Sunny sanitation report, 10 Nov 2026 18:49Z; default off). "not doing th e10 minute
 * sanitaion" went onto the card word for word. On, the card's account keeps the manager's words with obvious slips mended
 * ("the 10-minute sanitation"; `forms/account-spelling.ts`). The stored messages and the record keep what was typed. Off,
 * as before.
 */
export function accountTyposFixedEnabled(): boolean {
  return envFlag("ACCOUNT_TYPOS_FIXED_ENABLED");
}

/**
 * SURNAME_PARTICLES_ENABLED (QA's audit item 17b, 10 Nov 2026; default off). "create a ca for marisol de la vega, she
 * was late on 11/3" put "Marisol De" on the card: the typed-name reader stopped at the particle. On, a first name
 * followed by particles ("de la", "van der", "von", …) and a surname word reads the whole surname
 * (`forms/surname-particles.ts`, used by the protected `forms/proposal.ts` reader). Off, as before.
 */
export function surnameParticlesEnabled(): boolean {
  return envFlag("SURNAME_PARTICLES_ENABLED");
}

/**
 * ANOTHER_REQUEST_LEAD_ENABLED (QA, Sunny round 7c and 9 live, 9 Nov 2026; default off; same flag in both apps). "I need
 * another corrective action for <P>, his cash drawer was short $20 on 11/3" was the card's whole Observation: "another" was
 * not read as the request's own word. With the flag on, "another", "one more" and "a second / separate / different / new"
 * before the form are (`ai/remap-incident.ts` requestLead). Off, as before.
 */
export function anotherRequestLeadEnabled(): boolean {
  return envFlag("ANOTHER_REQUEST_LEAD_ENABLED");
}

/**
 * BARE_COACHING_REQUEST_LEAD_ENABLED (coding 6, 12 Nov 2026; default off; QA, Sunny round 31 live). "create a coaching
 * for <A>, she told a client …" put the request words at the head of the card's Observation: "coaching" without "form"
 * was not read as the form in the request lead. On: it is, only when "for" follows (`ai/remap-incident.ts`). Off, as
 * before.
 */
export function bareCoachingRequestLeadEnabled(): boolean {
  return envFlag("BARE_COACHING_REQUEST_LEAD_ENABLED");
}

/**
 * STEP_B_MAKE_IT_ABOUT_ACCOUNT_ENABLED (ported from Ask Bubbles; QA's live draft test there, 8 Nov 2026; default off; same
 * flag in both apps). On a saved draft, "I need you to make it about showing up late" was read as the Other topic alone,
 * and the account stayed about the old incident. A turn that says what the form is about, whose patch does not set the
 * account, goes to the old path's revision, which rewrites it (`forms/form-patch-turn.ts`, `forms/form-patch-prompt.ts`).
 * Off, as before.
 */
export function stepBMakeItAboutAccountEnabled(): boolean {
  return envFlag("STEP_B_MAKE_IT_ABOUT_ACCOUNT_ENABLED");
}

/**
 * STEP_B_DATE_SAID_ENABLED (ported from Ask Bubbles; QA's live test there, 8 Nov 2026; default off; same flag in both
 * apps). "… make the date for 10/14/26" on a saved draft left the Date: the reader is never offered it. A date the manager
 * says the form takes (`forms/form-date-said.ts`) is written as their own statement, and the reply says "Changed Date to
 * …" (`forms/form-patch-turn.ts`). Off, as before.
 */
export function stepBDateSaidEnabled(): boolean {
  return envFlag("STEP_B_DATE_SAID_ENABLED");
}

/**
 * STEP_B_DATE_WITH_ABOUT_ENABLED (ported from Ask Bubbles; its round-5 gate, 8 Nov 2026; default off; same flag in both
 * apps). With STEP_B_MAKE_IT_ABOUT_ACCOUNT and STEP_B_DATE_SAID on, "make it about showing up late … make the date for
 * 10/14/26" was handed to the old path and the Date stayed. A turn that also says the form's date stays on Step B: the
 * reader's edits and the date are written, and the reply says the account was kept (`forms/form-patch-turn.ts`). Off,
 * as before.
 */
export function stepBDateWithAboutEnabled(): boolean {
  return envFlag("STEP_B_DATE_WITH_ABOUT_ENABLED");
}

/**
 * MADE_ABOUT_ALL_OR_NOTHING_ENABLED (ported from Ask Bubbles; QA's live round-7 test there, 9 Nov 2026; default off; same
 * flag in both apps). "make it about leaving the front desk unattended on 11/6/26" on a saved Coaching draft must change
 * the topic, the Date and the account together, or none: the old path's revision may drop the old date only while Step B
 * writes the Date and the topic with it, and Step B reads the topic from the manager's words when the reader read none
 * (`forms/form-patch-turn.ts`, `forms/form-write.ts`). Off, as before.
 */
export function madeAboutAllOrNothingEnabled(): boolean {
  return envFlag("MADE_ABOUT_ALL_OR_NOTHING_ENABLED");
}

/**
 * MADE_ABOUT_UNDATED_TOGETHER_ENABLED (QA's round-11 gate, 9 Nov 2026; default off; same flag in both apps). "I need you to
 * make it about showing up late" (no date) on a saved Coaching draft rewrote Details and left Other on the old topic. An
 * undated made-about turn changes the account and the topic together, or neither; the Date stays, and the reply says so
 * (`forms/form-patch-turn.ts`). Off, as before.
 */
export function madeAboutUndatedTogetherEnabled(): boolean {
  return envFlag("MADE_ABOUT_UNDATED_TOGETHER_ENABLED");
}

/**
 * MADE_ABOUT_POLICY_LINE_ENABLED (QA's live round-11 test, 9 Nov 2026; default off; same flag in both apps). "make it
 * about leaving the front desk unattended on 11/6/26" rewrote a Coaching draft's Details, and the old account's "Policy
 * reference: Attendance Policy, JBA Policy Manual p.14" went with it: none was written for the new one. With the flag on,
 * the rewritten account's reference is written again from the manual, as the card cites it (`forms/made-about-policy-line.ts`).
 * Off, as before.
 */
export function madeAboutPolicyLineEnabled(): boolean {
  return envFlag("MADE_ABOUT_POLICY_LINE_ENABLED");
}

/**
 * MADE_ABOUT_REWRITE_FINISHES_ENABLED (QA's live round-13 test, 9 Nov 2026; default off). On a saved Coaching draft,
 * "make it about leaving the front desk unattended on 11/6/26" ran the made-about revision (Details rewritten), then the
 * turn left the patch path with nothing more written, and the old path's revision ran a second time: "Updated … Details
 * of Coaching", Other and the Date stayed. With the flag on, once the account is rewritten the turn always finishes
 * there: a refused reader patch falls back to the topic read from the manager's words, the Date is still written, and
 * an error after the rewrite answers from what was saved. The old account's policy reference kept by the revision is
 * replaced from the new account (`forms/made-about-policy-line.ts`). Off, as before.
 */
export function madeAboutRewriteFinishesEnabled(): boolean {
  return envFlag("MADE_ABOUT_REWRITE_FINISHES_ENABLED");
}

/**
 * MADE_ABOUT_READER_ACCOUNT_ENABLED (ported from Ask Bubbles; QA's live round-9 test there, 9 Nov 2026; default off; same
 * flag in both apps). "make it about leaving the front desk unattended on 11/6/26" on a saved Coaching draft changed Other
 * and Details and left the Date: the reader set Details itself (the new incident added under the old one), so the
 * made-about path that writes the Date never ran. With the flag on, a dated made-about turn's own account edit from the
 * reader is set aside, and the account is rewritten with the Date and the topic, all or nothing (`forms/form-patch-turn.ts`).
 * Off, as before.
 */
export function madeAboutReaderAccountEnabled(): boolean {
  return envFlag("MADE_ABOUT_READER_ACCOUNT_ENABLED");
}

/**
 * NEAR_MISS_QUESTION_RULES_ENABLED (QA's Sunny round-4 gate, 8 Nov 2026; default off; ships with the name set,
 * FORM_NAME_FROM_ROSTER and ROSTER_NEAR_MISS). Two rules for "Is this for **<roster name>**? Tell me if that should
 * change.": (a) a reply that turns it down ("no, verbal warning, …") never gets a card for that name, whichever reader
 * would seat it (`forms/near-miss-question-rules.ts`); (b) a card already on screen is never replaced by the bare
 * question: a near-miss of the card's own employee keeps the card in the roster's spelling, another name keeps the
 * card's details with the question under it (`forms/roster-only-names.ts`). Off, as before.
 */
export function nearMissQuestionRulesEnabled(): boolean {
  return envFlag("NEAR_MISS_QUESTION_RULES_ENABLED");
}

// coding 2: FORM_NAME_OFF_ROSTER_ASK
/**
 * FORM_NAME_OFF_ROSTER_ASK_ENABLED (QA, 10 Nov 2026, the Sunny roster-set gate; default off; ships with the name set, the
 * eighth FORM_NAME companion). With FORM_NAME on, three replies the off-roster flow should own went another way:
 * (a) a termination letter's own person ("Dear <name>,", a letter that opens "<name>,") was never offered as typed
 * ("reply **use <name>**"), only asked who; (b) for a salon manager, a full name not on the roster got "I couldn't find
 * **<name>** in the Woven roster, so that name is not on the form." under an empty card, never OFF_ROSTER_ASK_BEFORE_CARD's
 * "I can't find **<name>** on your roster — is that the right name, or are they at another salon?" with the card held;
 * (c) "create a CA for <Name>'s Crossing Plaza, …" said the place back as a name not found, never POSSESSIVE_PLACE's
 * question. On: (a) those letter places count as a person's (`forms/roster-only-names.ts` personPlaces); (b) the
 * not-found note and offer are OFF_ROSTER_ASK's question and offer, once per name, the card held (`forms/off-roster-
 * ask.ts`), salon managers only, as OFF_ROSTER_ASK; (c) a possessive place is asked as POSSESSIVE_PLACE asks it. Off, as
 * before.
 */
export function formNameOffRosterAskEnabled(): boolean {
  return envFlag("FORM_NAME_OFF_ROSTER_ASK_ENABLED");
}

/**
 * CHAT_STAGE_TIMINGS_ENABLED (QA, 9 Nov 2026; default off; same flag in both apps). Each awaited step of a chat turn
 * before the answering model (intent extraction, query rewrite, retrieval, the memory, example, context, data and
 * grounding loads) is timed into `chat_traces.slots.stages`: names and milliseconds only (`ai/chat-stage-timings.ts`).
 * Changes nothing the manager sees. Off, as before.
 */
export function chatStageTimingsEnabled(): boolean {
  return envFlag("CHAT_STAGE_TIMINGS_ENABLED");
}

/**
 * CHAT_PARALLEL_LOADS_ENABLED (QA, 9 Nov 2026; default off; same flag in both apps). The chat turn's reads that need
 * nothing more of the turn (the few-shot examples, the cited-manual grounding, the Google-reviews block and the chat
 * data block) start after the turn's last early return (the framework refusals), and the two loads that write
 * (recalled memory, the long-context summary) start right before the system prompt is built (nothing between there and
 * their awaits can throw), instead of each being awaited one after another before the answer. Each is awaited where
 * it was with the same inputs, so the prompt and the reply are the same (`ai/server-ask.ts`). Off, as before.
 */
export function chatParallelLoadsEnabled(): boolean {
  return envFlag("CHAT_PARALLEL_LOADS_ENABLED");
}

/**
 * CHAT_PARALLEL_REWRITE_ENABLED (QA, 9 Nov 2026; default off; same flag in both apps). The message normalizer
 * (`normalizeForChat`, a Haiku call) starts alongside intent extraction instead of after it, and is used only when
 * extraction leaves the question and the history as they were; otherwise it runs again from the extracted turn, as
 * before (`ai/server-ask.ts`). The same input, so the same reading. Cost: on a turn whose extraction changes the
 * question, the early call is dropped and the normalizer runs again, one extra Haiku call that the turn's spend
 * counts (it was paid for); with CHAT_STAGE_TIMINGS that step is named "query_normalize_rerun". And a turn that
 * extraction answers with a clarifying question ("which salon?") returns before the normalizer: its early call was made
 * and not used (one Haiku call; its rejection, if any, is held). Second half (owner, 25 Nov 2026): the search rewrite's
 * heading pick (`manualHeadingQuery`, a Haiku call reading only the question, the turns before it and the headings)
 * also starts as the turn arrives, with the same rule: used only for the same turn and scope, else run again where it
 * ran ("query_rewrite_rerun"). The same inputs, so the same query. Off, as before.
 */
export function chatParallelRewriteEnabled(): boolean {
  return envFlag("CHAT_PARALLEL_REWRITE_ENABLED");
}

/**
 * PARALLEL_READS_ENABLED (the owner, 29 Nov 2026, from the chat latency report; default off; same flag in both apps).
 * Independent reads on the agent-loop path run side by side instead of one after another: the turn's setup reads before
 * the first model call (the chat's loop records, the open form as saved, the form library, the attached files; the
 * policy manual already ran beside them), and the forms-on-file reader's two independent reads of the caller (forms
 * visibility, HR approver). The card's on-file reads (prior actions, forms with HR, same-day forms, …) read that caller
 * once per turn instead of once each (a failed read is never kept). The same reads with the same inputs, awaited where
 * they were, so a failed read fails as before and the results are the same. Off, as before (the agent loop's `run.ts`
 * and `tools.ts`, `forms/chat-form-records.ts`).
 */
export function parallelReadsEnabled(): boolean {
  return envFlag("PARALLEL_READS_ENABLED");
}

/**
 * POLICY_REFERENCE_NOT_ACCOUNT_ENABLED (coding 6, 10 Nov 2026; default off;
 * QA's overnight scan sf-s16, sf-s17). "you can reference the standards of
 * conduct for a policy" and "In the past we have quoted the standards of
 * conduct for creating a ca due to underperformance", after the CA card,
 * were handed to the drafting model as part of what happened. On: a turn
 * that only says which policy to quote, cite or reference is left out of the
 * account the draft is written from; the policy readers still read it. See
 * `ai/policy-reference-turn.ts`. Off, as before.
 */
export function policyReferenceNotAccountEnabled(): boolean {
  return envFlag("POLICY_REFERENCE_NOT_ACCOUNT_ENABLED");
}

/**
 * LEVEL_AFTER_FORM_NAME_ENABLED (coding 6, 10 Nov 2026; default off; QA's
 * overnight scan sf-s19). "I need a corrective action verbal for <A>" named
 * the level after the form and the card left it unset; "Corrective Action"
 * on the next turn still made no Verbal card. On: "corrective action
 * verbal", "ca written", "c/a verbal" are the form's level unless the
 * sentence says it is a step already taken. Read in `forms/warning-level.ts`
 * (which imports no flags; this function is for callers and the parity
 * list). Off, as before.
 */
export function levelAfterFormNameEnabled(): boolean {
  return envFlag("LEVEL_AFTER_FORM_NAME_ENABLED");
}

/**
 * TEAM_CARD_NOT_PRODUCT_ENABLED (coding 6, 10 Nov 2026; default off; QA's
 * overnight scan sf-s13). "a coaching form for the team at Kearney on selling
 * Spray Tan Kits …" made a card for "Spray Tan Kits", and "The employee needs
 * to be left blank for now" went into its Observation. On: a coaching card
 * whose name is nobody on the roster and was only written as the topic
 * ("selling …", "on …"), in a request for the team (or one that leaves the
 * employee blank), is the team card, and the blank-employee turn is no
 * account. See `forms/team-card-not-product.ts`. Off, as before.
 */
export function teamCardNotProductEnabled(): boolean {
  return envFlag("TEAM_CARD_NOT_PRODUCT_ENABLED");
}

/**
 * REOPEN_CLOSE_SPELLING_ENABLED (coding 6, 10 Nov 2026; default off; Pau via
 * QA, sf-s26, 5 Nov 2026). "Edit Thesaly Brant CA" with Thessaly Brandt's CA
 * on file was answered "Who is this form for?". On: when a reopen request
 * names nobody it can find, the one employee on the forms the manager may
 * open whose every name word it spells closely (same first letter, one or two
 * letters off) is the one meant, and that form is opened. Nothing is created
 * or written. See `forms/reopen-close-spelling.ts`. Off, as before.
 */
export function reopenCloseSpellingEnabled(): boolean {
  return envFlag("REOPEN_CLOSE_SPELLING_ENABLED");
}

/**
 * MADE_ABOUT_TOPIC_EVIDENCE_ENABLED (ported from Ask Bubbles: QA's live round 13 there, 9 Nov 2026; default off; same flag
 * in both apps). "make it about being late on 11/5/26" left Other on the old topic: the topic read from the manager's
 * words ("Being late") came with "being late" as its evidence, two words, under the reducer's floor, so it was refused.
 * With the flag on, its evidence is the whole made-about clause the manager wrote (`forms/form-patch-turn.ts`). Off, as
 * before.
 */
export function madeAboutTopicEvidenceEnabled(): boolean {
  return envFlag("MADE_ABOUT_TOPIC_EVIDENCE_ENABLED");
}

/**
 * FORM_DATE_SAID_ALONE_ENABLED (ported from Ask Bubbles: QA's live round 13 there, 9 Nov 2026; default off; same flag in
 * both apps). "make the date 11/7/26" as the first edit of a fresh draft answered "I haven't changed …": the reader did
 * not read the turn as this form's. With the flag on, a turn that says the date the form takes (STEP_B_DATE_SAID's
 * reading) is this form's, and the Date is written (`forms/form-patch-turn.ts`). Off, as before.
 */
export function formDateSaidAloneEnabled(): boolean {
  return envFlag("FORM_DATE_SAID_ALONE_ENABLED");
}

/**
 * MADE_ABOUT_SAID_DATE_ENABLED (QA's live Sunny round 14, 10 Nov 2026; default off; same flag in both apps). "I need you to
 * make it about showing up late and please list the policy make the date for 10/14/26" on a saved draft already about
 * another incident answered "I haven't changed …": the reader wrote the policy into Details, its patch was refused whole,
 * and the old path's revision would not drop the old account's date. With the flag on, such a refused patch (a made-about
 * turn that says the form's date apart from the topic, whose reader edited the account) is retried by the made-about
 * path: the account rewritten with the said date as the incident's, the reader's other edits written without it, then
 * the Date and the policy (`forms/form-patch-turn.ts`, `forms/form-write.ts`). A turn whose patch is not refused is
 * unchanged. Off, as before.
 */
export function madeAboutSaidDateEnabled(): boolean {
  return envFlag("MADE_ABOUT_SAID_DATE_ENABLED");
}

/**
 * MADE_ABOUT_POLICY_LINE_REPLACES_ENABLED (QA's live Sunny round 15, 10 Nov 2026; default off; same flag in both apps). Two
 * made-about turns in a row: the second saved "Policy reference: Standards of Conduct Policy, JBA Policy Manual p.13;
 * Attendance Policy, JBA Policy Manual p.14", the first turn's reference kept beside the new one. The revision kept the old
 * line in a shape the splitter did not read (a trailing period, or not the last paragraph). With the flag on, every
 * "Policy reference: …" line the rewritten account carries is taken off before its reference is read again from the new
 * account's own words (`forms/made-about-policy-line.ts`). Off, as before.
 */
export function madeAboutPolicyLineReplacesEnabled(): boolean {
  return envFlag("MADE_ABOUT_POLICY_LINE_REPLACES_ENABLED");
}

/**
 * SECTION_BREAKS_KEPT_ENABLED (QA's live Sunny round 15, 10 Nov 2026; default off; same flag in both apps). The P9 save
 * wrote Details of Coaching as one paragraph ("Observed: … Expectation: … Going Forward: …") over a field written in
 * sections: the reader returned the new account on one line. With the flag on, each heading such a value runs inline
 * starts its own paragraph again (`forms/section-breaks.ts`). Off, as before.
 */
export function sectionBreaksKeptEnabled(): boolean {
  return envFlag("SECTION_BREAKS_KEPT_ENABLED");
}

/**
 * ADD_NOT_REPEATED_ENABLED (ported from Ask Bubbles: QA's live round 15 there, 10 Nov 2026; default off; same flag in both
 * apps). After "make it about being late on 11/5/26", "add that she was reminded of the policy" saved the whole
 * Observed/Expectation/Going Forward block twice, then the new line: the reader returned the field's text (on one line)
 * and the new sentence as an "add". With the flag on, an "add" that repeats the field's text word for word adds only what
 * follows it (`forms/added-tail.ts`). Off, as before.
 */
export function addNotRepeatedEnabled(): boolean {
  return envFlag("ADD_NOT_REPEATED_ENABLED");
}

/**
 * MADE_FOR_IS_MADE_ABOUT_ENABLED (QA's live Sunny r20, 10 Nov 2026; default off; same flag in both apps). "can you make it
 * for missing out monthly meeting" on a saved Coaching draft was refused ("I haven't changed …"): only "make it about
 * <topic>" was read as a made-about. With the flag on, "make it for <what happened, an -ing account>" is read the same way
 * (`ai/make-it-about.ts`, `madeAbout`). Off, as before.
 */
export function madeForIsMadeAboutEnabled(): boolean {
  return envFlag("MADE_FOR_IS_MADE_ABOUT_ENABLED");
}

/**
 * PAYROLL_SPLIT_WORDS_ENABLED (coding 6, 10 Nov 2026; default off; sf-s23,
 * Pau 5 Nov 2026). "not pay roll deductable" was not read as the payroll
 * answer: the card asked again and put it in the Observation. On, the
 * payroll reader reads "pay roll" as "payroll" and "deductable" /
 * "deductible" as "deduct". Read in `forms/payroll-deduct-answer.ts` (which
 * imports nothing). Off, as before.
 */
export function payrollSplitWordsEnabled(): boolean {
  return envFlag("PAYROLL_SPLIT_WORDS_ENABLED");
}

/**
 * SAME_REQUEST_OTHER_PERSON_ENABLED (coding 6, 10 Nov 2026; default off). With
 * <A>'s card on screen or <A>'s form just created, "Can you do the same thing
 * for <B> but switch it to a written" and "also make a coaching form for <B>"
 * gave <A>'s card back (the request sentence in <A>'s Observation, or a
 * Coaching card for <A>). On: a short turn of that shape naming one roster
 * person other than the card's subject is answered as a new request for that
 * person — <A>'s request with <A>'s name swapped for <B>'s and the level
 * switched ("the same thing"), or a plain request for the named form ("also
 * make") — without <A>'s card, open form or turns. <A>'s card and form are
 * never written. See `forms/same-request-other-person.ts`. Off, as before.
 */
export function sameRequestOtherPersonEnabled(): boolean {
  return envFlag("SAME_REQUEST_OTHER_PERSON_ENABLED");
}

/**
 * COACHING_OBSERVED_SAVED_ENABLED (coding 6, 10 Nov 2026; default off; QA's
 * P12, live in both apps). "make me a coaching form for <name> not hitting
 * October numbers" → Create saved Details of Coaching with no "Observed:", or
 * an empty one. On: a coaching narrative about to be saved with text but no
 * heading gets "Observed:" over it; one with no Observed text gets
 * "Observed:" first, with the manager's own words. An Observed with text is
 * left as it is. See `forms/coaching-observed-saved.ts`. Off, as before.
 */
export function coachingObservedSavedEnabled(): boolean {
  return envFlag("COACHING_OBSERVED_SAVED_ENABLED");
}

/**
 * APP_INSTRUCTIONS_NOT_ACCOUNT_ENABLED (coding 6, 10 Nov 2026; default off;
 * QA's P12 part 2, Sunny production 6 Nov). "… for not hitting her numbers
 * for the month of October. Please word it in a professional way. I need the
 * policy attached as well." — every card's Observation kept the last two
 * sentences. On: a sentence that only asks for the wording or for the policy
 * on the form is left out of the card's Observation and the draft's account.
 * See `ai/app-instructions.ts`. Off, as before.
 */
export function appInstructionsNotAccountEnabled(): boolean {
  return envFlag("APP_INSTRUCTIONS_NOT_ACCOUNT_ENABLED");
}

/**
 * GUEST_ATTITUDE_CONDUCT_ENABLED (coding 6, 10 Nov 2026; default off; Pau's
 * sf-b5, the overnight scan of 4 Nov 2026). "The customer said she was giving
 * her an attitude when she brought up that the register was charging …" cited
 * no policy: the rude-to-a-guest reading (Standards of Conduct, page 12, as
 * Pau confirmed) needs "rude / attitude … to / at / with … a guest", and here
 * the customer comes first. On: a sentence in which a guest, customer or
 * client says the employee was giving / gave / had an attitude is that same
 * reading (`forms/specific-policy-topics.ts`). Off, as before.
 */
export function guestAttitudeConductEnabled(): boolean {
  return envFlag("GUEST_ATTITUDE_CONDUCT_ENABLED");
}

/**
 * DRAFT_WRITE_NEVER_SILENT_ENABLED (coding 6, 10 Nov 2026; default off; QA's
 * live finding, Sunny round 17). One Create in five saved only the Name and
 * Date: the drafting model ran (chat_traces: forms_draft succeeded), the
 * "left out <surname>" check saw filled Details, and the route answered 200 —
 * but nothing was saved. The one writer is all or nothing: a single refused
 * field drops every value. On: a draft write refused as a whole is retried
 * once without the refused fields; if that saves nothing either, the notice
 * says nothing was saved (and no "left out" line). Never a 200 with a silent
 * empty draft. See `forms/draft-write-never-silent.ts`. Off, as before.
 */
export function draftWriteNeverSilentEnabled(): boolean {
  return envFlag("DRAFT_WRITE_NEVER_SILENT_ENABLED");
}

/**
 * WHAT_HAPPENED_NO_CREATE_ENABLED (QA, live r19, 10 Nov 2026; coding 5; same flag in both apps; default off). With
 * COACHING_ASKS_WHAT_HAPPENED on, the reply asked "You haven't told me what happened yet…" while the card beside it
 * offered an active Create draft. On: while the reply asks what happened, the card shows but offers no Create
 * (`forms/what-happened-no-create.ts`). Off, as before.
 */
export function whatHappenedNoCreateEnabled(): boolean {
  return envFlag("WHAT_HAPPENED_NO_CREATE_ENABLED");
}

/**
 * WRITE_UP_LEAD_NOT_ACCOUNT_ENABLED (QA's October triage of #167, 10 Nov 2026; default off). "write up <employee> for
 * cell phone use" gave the Corrective Action card the Observation of Offense "write up <employee> for cell phone use",
 * the raw message: the request's verb and the employee's name stayed in. On: an Observation sentence that opens "write
 * up <employee> for …" keeps only the account after "for" ("Cell phone use") (`ai/write-up-observation.ts`). Off, as
 * before.
 */
export function writeUpLeadNotAccountEnabled(): boolean {
  return envFlag("WRITE_UP_LEAD_NOT_ACCOUNT_ENABLED");
}

/**
 * CA_PROCEDURE_BASIS_ENABLED (Pau via QA, 5 Nov 2026, sf-b6 in the sibling app; default
 * off; same flag in both apps). A Corrective Action for closing a register
 * early and turning away a customer came back with Standards of Conduct
 * ticked and quoted, after the chat said no source states a policy for it.
 * On, the drafting call may name the basis store_procedure, which moves an
 * unreasoned Standards of Conduct tick to Other like upkeep does
 * (`forms/ca-conduct-reason.ts`). Off, the tool and the tick are as before.
 */
export function caProcedureBasisEnabled(): boolean {
  return envFlag("CA_PROCEDURE_BASIS_ENABLED");
}

/**
 * REGISTER_ACCURACY_CONDUCT_ENABLED (coding 6, 10 Nov 2026; default off; QA's
 * CA sales batch, 4 Nov 2026, case (c), and Pau's ruling that a sale rung up
 * inaccurately is the Standards of Conduct). "create a corrective action for
 * <name> for ringing up the wrong items on a guest's sale" made a card that
 * cited no policy: nothing at card time reads a register mistake. On: a
 * NARROW word list in `forms/ca-policy.ts` (ringing / rang / rung up the
 * wrong or incorrect items, products or prices; a sale rung up wrong or
 * inaccurately; mis-rang) reads as the Standards of Conduct, said on the card
 * as "ringing up a sale inaccurately". No model call. Off, as before.
 */
export function registerAccuracyConductEnabled(): boolean {
  return envFlag("REGISTER_ACCURACY_CONDUCT_ENABLED");
}

/**
 * DETAILS_FROM_EARLIER_ANSWER_ENABLED (coding 6, 10 Nov 2026; default off; a
 * manager's production chat relayed by coding 3, 5 Nov 2026, both apps:
 * chat-edits (a)). The coaching details were in the app's own answer BEFORE
 * the card; then "can you upate the draft with these details of coaching?" →
 * "it didnt edit in the card" → "the details we just discussed!!!" left the
 * Details empty: "these details" and "the details we just discussed" were
 * read from the last reply only — the card, then the app's own "I haven't
 * changed …". On: they are read from the latest answer that is not the app's
 * own card or edit reply (`forms/form-content-turn.ts`). Off, as before.
 */
export function detailsFromEarlierAnswerEnabled(): boolean {
  return envFlag("DETAILS_FROM_EARLIER_ANSWER_ENABLED");
}

/**
 * ACCOUNT_BEFORE_REQUEST_ENABLED (coding 6, 10 Nov 2026; default off; a
 * manager's production chat relayed by coding 3, 5 Nov 2026, both apps).
 * "<name> marked a session as complete but the guest hadn't been sprayed
 * yet" → "Create a coaching form." → "yes": the card showed her account as
 * its Observation, but it cited only the request and "yes", and Create sends
 * the cited turns as the draft's notes, so the drafting model was never
 * handed the account. On: a manager turn before the card's first cited turn
 * whose words the card's Observation shows is cited too. See
 * `ai/account-turn-sources.ts`. Off, as before.
 */
export function accountBeforeRequestEnabled(): boolean {
  return envFlag("ACCOUNT_BEFORE_REQUEST_ENABLED");
}

/**
 * SAME_REQUEST_CARRIES_ACCOUNT_ENABLED (coding 6, 10 Nov 2026; default off;
 * QA's Sunny r19 live check). "create a corrective action for <A>, she was
 * late on 11/3/26" → "Can you do the same thing for <B> but make it a
 * written": <B>'s card came with no Observation of Offense live (in replay,
 * "she was late on 11/3/26 Written Warning."). On: <B>'s card from "the same
 * thing for <B>" shows <A>'s account with <B>'s name as its Observation ("<B>
 * was late on 11/3/26"), never the request lead, a pronoun for <B> or the
 * level line (`forms/same-request-other-person.ts`). Off, as before.
 */
export function sameRequestCarriesAccountEnabled(): boolean {
  return envFlag("SAME_REQUEST_CARRIES_ACCOUNT_ENABLED");
}

/**
 * SAME_REQUEST_KEEPS_EARLIER_CARD_ENABLED (coding 6, 10 Nov 2026; default
 * off; QA's Sunny r19 live check). After "Can you do the same thing for <B>
 * but make it a written", <A>'s card read "Superseded — nothing created", so
 * <A>'s form could no longer be created from this chat, though <B>'s card says
 * "The earlier card or form stays as it is." On: that card does not supersede
 * an earlier card for another person (the browser reads
 * NEXT_PUBLIC_SAME_REQUEST_KEEPS_EARLIER_CARD_ENABLED), and Create checks
 * <A>'s card against the conversation as it stood before "the same thing for
 * <B>" (`forms/same-request-other-person.ts`). Off, as before.
 */
export function sameRequestKeepsEarlierCardEnabled(): boolean {
  return envFlag("SAME_REQUEST_KEEPS_EARLIER_CARD_ENABLED");
}

/** The browser's reading of SAME_REQUEST_KEEPS_EARLIER_CARD_ENABLED (`lib/forms/proposal-continuation.ts`). */
export function sameRequestKeepsEarlierCardClientEnabled(): boolean {
  return flagOn(process.env.NEXT_PUBLIC_SAME_REQUEST_KEEPS_EARLIER_CARD_ENABLED);
}

/**
 * TEMPLATE_OUTLINE_FIELDS_ENABLED (coding 6, 10 Nov 2026; default off; Pau
 * via QA, sf-s21, 5 Nov 2026). With Wynne's Corrective Action created, the
 * manager pasted another employee's CA ("Observation of Offense: … Action
 * Plan: …") and asked "No this should be the same out line but with wynnes
 * info i told you in the first chat": the revision was scoped to the
 * Observation only, so the template's Action Plan was dropped (the CA's plan
 * is changed only when the request names it), and the next ask was answered
 * "I haven't changed the Corrective Action Form". On: a request for a pasted
 * template's outline ("the same outline", "in the format of / that …",
 * "look exactly the same as") is handed to the revision naming every field
 * the template heads, so it may write them all; and "Must See Behaviors and
 * not the standard of conduct" on a form citing Standards of Conduct is
 * answered with why it stays (the manual has no Must See Behaviors section;
 * QA's ruling). See `forms/template-outline.ts`. Off, as before.
 */
export function templateOutlineFieldsEnabled(): boolean {
  return envFlag("TEMPLATE_OUTLINE_FIELDS_ENABLED");
}

/**
 * PASTED_REVIEW_NOT_ACCOUNT_ENABLED (coding 6, 10 Nov 2026; default off; Pau via
 * QA, sf-s22, 5 Nov 2026). "Use this to make it: Please make the following
 * edits and resubmit: 1. **Kit Coaching Document:** … signed by <C> …" — a
 * reviewer's notes on another employee's form, pasted to show the format —
 * turned the Corrective Action card into a Coaching Form, put <C>'s notes in
 * the Observation and their signing date on the card. On: a pasted review
 * ("Please make the following edits …", or a numbered list of "**Heading:**"
 * items) is read only for the manager's own words before it, in this turn and
 * the earlier ones, and the draft's account leaves it out. The stored
 * messages keep it. See `ai/pasted-review.ts`. Off, as before.
 */
export function pastedReviewNotAccountEnabled(): boolean {
  return envFlag("PASTED_REVIEW_NOT_ACCOUNT_ENABLED");
}

/**
 * MAKE_THAT_UPDATE_ACCOUNT_ENABLED (coding 6, 10 Nov 2026; default off; a manager's production wording relayed 5 Nov
 * 2026, no fix flag until QA's audit of 10 Nov): on the open coaching draft, after her account, "i don't see the
 * details updated in the draft card. Do i need to copy and paste it? or should it be automatically updating?" and
 * then "make that update" wrote nothing: the reply before it printed nothing to add. On, that "make that update" is
 * read by every reader of the open draft (Step B's patch reading included) as "make that update: <her latest account
 * of the employee>" (`forms/form-content-turn.ts`). Off, as before.
 */
export function makeThatUpdateAccountEnabled(): boolean {
  return envFlag("MAKE_THAT_UPDATE_ACCOUNT_ENABLED");
}

/**
 * SAME_REQUEST_OFF_ROSTER_ENABLED (coding 6, 10 Nov 2026; default off; QA's Sunny round-23 live test,
 * conv_mwb1xng82tz2tyr): "Can you do the same thing for <B> but make it a written" after "create a corrective action
 * for <A>, she was late on 11/3/26", with <A> and <B> not on the directory, gave <B> a card with no Observation and
 * left <A>'s card "Superseded — nothing created": SAME_REQUEST_OTHER_PERSON read <A> and <B> from the roster only, so
 * SAME_REQUEST_CARRIES_ACCOUNT and SAME_REQUEST_KEEPS_EARLIER_CARD never ran. On, <A> is the latest card's employee
 * and <B> the one person typed after "for" when nobody on the roster is named. Off, as before.
 */
export function sameRequestOffRosterEnabled(): boolean {
  return envFlag("SAME_REQUEST_OFF_ROSTER_ENABLED");
}

/**
 * PASTED_OUTLINE_TO_OPEN_DRAFT_ENABLED (coding 6, 10 Nov 2026; default off; QA's Sunny round-23 live test of Pau's
 * sf-s21, conv_mwb21a4z2rxf5y1): with <A>'s Corrective Action draft open, a pasted Corrective Action of <B>
 * ("Observation of Offense: … Action Plan: …") was read as a new request for <B> ("Is this for <B>?"), so a new card
 * covered the draft and the outline was never saved on it (TEMPLATE_OUTLINE_FIELDS only reads the open draft). On, a
 * turn with two or more of the open draft's field labels as headings goes to that draft as its outline, with the
 * draft's own facts (`forms/open-draft-turn.ts`). Off, as before.
 */
export function pastedOutlineToOpenDraftEnabled(): boolean {
  return envFlag("PASTED_OUTLINE_TO_OPEN_DRAFT_ENABLED");
}

/**
 * PASTED_TEMPLATE_FIELDS_TO_OPEN_DRAFT_ENABLED (coding 6, 11 Nov 2026; default off; QA's Sunny round-25 live test of
 * sf-s21, dpl_E584Q17G): with <A>'s Corrective Action draft open, a pasted labelled template of <B>'s CA ("Observation
 * of Offense: … Action Plan: …") stayed on the draft (PASTED_OUTLINE_TO_OPEN_DRAFT) but nothing was saved ("Nothing on
 * the form has changed yet. I couldn't place that …"). On, when the revision writes nothing, each labelled section goes
 * into the draft's field of that label, with the template's person written as the draft's employee, never a person
 * switch (`forms/pasted-template-fields.ts`). Off, as before.
 */
export function pastedTemplateFieldsToOpenDraftEnabled(): boolean {
  return envFlag("PASTED_TEMPLATE_FIELDS_TO_OPEN_DRAFT_ENABLED");
}

/**
 * FAILURE_TO_OPEN_IS_LATE_OPENING_ENABLED (coding 6, 10 Nov 2026; default off;
 * Pau's P16, Sunny production 9 Nov). "Can you make a CA for <name> for
 * failure to open on time?" was answered "You haven't told me what happened
 * yet": no reader took "failure to open" as an account ("open" is also the
 * word for opening a form). On: "failure / failed to open", "did not open on
 * time", "didn't open the salon" are the manual's Late Opening, as "opened
 * late" is, and an account. "open the form / the drawer" is not. See
 * `forms/late-open.ts`. Off, as before.
 */
export function failureToOpenIsLateOpeningEnabled(): boolean {
  return envFlag("FAILURE_TO_OPEN_IS_LATE_OPENING_ENABLED");
}

/**
 * REQUEST_ISSUE_KEPT_ENABLED (ported from Ask Bubbles; QA's live round 17b, 10 Nov 2026, P16): "Can you make a CA for
 * <name> for failure to open on time?" carded with no Observation of Offense. The edit rules read the whole question
 * as an instruction to the app, so its account ("failure to open on time") was dropped. With the flag on, the
 * account is kept when the manager's turns hold no replace or add edit and it is no instruction itself
 * (`ai/form-full-remap.ts`). Off, as before. Same flag in both apps.
 */
export function requestIssueKeptEnabled(): boolean {
  return envFlag("REQUEST_ISSUE_KEPT_ENABLED");
}

/**
 * FORM_NAME_NOT_A_TITLE_ENABLED (QA's prod-env reading, 10 Nov 2026, D5; default off; same flag in both apps). "Create an
 * SDIT EPP for <name> at <salon>" put "Salon Director in Training" on the card as the employee's position: the form's own
 * name ("SDIT EPP", "TSD EPP") was read as a job title (`forms/proposal.ts` extractJobTitle). On: a title word straight
 * before "EPP" is the requested form's name, never the employee's title. Off, as before.
 */
export function formNameNotATitleEnabled(): boolean {
  return envFlag("FORM_NAME_NOT_A_TITLE_ENABLED");
}

/**
 * ADD_NOT_REPEATED_SENTENCES_ENABLED (ported from Ask Bubbles: QA's live r15b there, 10 Nov 2026; default off; same flag in
 * both apps). With ADD_NOT_REPEATED on, "add that she was also on her phone" on a sectioned CA Observation saved the late
 * sentence twice: the reader's add repeated the field's FIRST sentence and heading, not the whole field. With this flag on
 * too, an add's leading sentences the field already holds word for word are dropped as well (`forms/added-tail.ts`). Off,
 * as before.
 */
export function addNotRepeatedSentencesEnabled(): boolean {
  return envFlag("ADD_NOT_REPEATED_SENTENCES_ENABLED");
}

/**
 * TERMINATION_STATED_TICKS_ENABLED (coding 6, 10 Nov 2026; default off;
 * Pau's P15 ruling "A", via QA). "I need a term CA for <name>. …" — the card
 * said "You'll set the verbal/written warning level …" and the form's Type of
 * Warning was blank: chat never ticks Termination (`escalation-guard.ts`). On:
 * a termination the manager STATES for this form ("term CA", "termination",
 * "terminate her") is ticked at Create as their statement, the card says so
 * ("**Type of Warning:** Termination, as you said …") with one line, "Termination
 * needs your DM/HR approval before you finalize.", and the card's Action Plan
 * line ends with the termination sentence. A hedge ("she might be terminated if
 * this continues") states nothing. Suspension and demotion are unchanged; the
 * guard is unchanged when off. See `forms/termination-stated.ts`. Off, as before.
 */
export function terminationStatedTicksEnabled(): boolean {
  return envFlag("TERMINATION_STATED_TICKS_ENABLED");
}

/**
 * TERMINATION_STATED_TICKS_ENABLED where the Action Plan's required closing is read: on the server and in the browser
 * (the form on screen, `block-view.tsx`). The browser reads NEXT_PUBLIC_TERMINATION_STATED_TICKS_ENABLED, inlined at
 * build time: FLIP BOTH TOGETHER, or the screen re-adds the closing the saved plan replaced. Off, false.
 */
export function terminationClosingEnabled(): boolean {
  if (typeof window === "undefined") return envFlag("TERMINATION_STATED_TICKS_ENABLED");
  const inlined = process.env.NEXT_PUBLIC_TERMINATION_STATED_TICKS_ENABLED;
  return typeof inlined === "string" && ON.has(inlined.trim().toLowerCase());
}

/**
 * PAYROLL_BARE_SENTENCE_ENABLED (coding 6, 10 Nov 2026; default off; Pau's
 * P15, Sunny production 9 Nov). "I need a term CA for <name>. Didn't show up
 * for her opening shift. Payroll deduction." — the card still asked "Is
 * payroll deduct applicable?" and left the box blank. On, a sentence that is
 * only "Payroll deduction." is a Yes. Read in
 * `forms/payroll-deduct-answer.ts` (which imports nothing). Off, as before.
 */
export function payrollBareSentenceEnabled(): boolean {
  return envFlag("PAYROLL_BARE_SENTENCE_ENABLED");
}

/**
 * WORN_CLOTHING_IS_DRESS_CODE_ENABLED (ported from Ask Bubbles: QA's Bubbles 17i live test, 11 Nov 2026; same flag in
 * both apps; default off). "can you make a CA for <C> for wearing a hoodie to work?" made a Corrective Action card with
 * no Policy line, and its Action Plan said "review the applicable company policy" (reproduced here). On: an account
 * naming no policy that says the person wore clothes a dress code rules out is the Dress Code, read from the request
 * (`forms/ca-policy.ts`). Off, as before.
 */
export function wornClothingIsDressCodeEnabled(): boolean {
  return envFlag("WORN_CLOTHING_IS_DRESS_CODE_ENABLED");
}

/**
 * COPY_PASTE_POINTS_TO_CARD_ENABLED (ported from Ask Bubbles: QA's Bubbles 17i live test, 11 Nov 2026; same flag in both
 * apps; default off). With a Corrective Action card on screen, "Do i need to copy and paste it?" was answered as if there
 * were no card, with a form menu under it (reproduced here). On: the turn is about the card on screen; the reply is one
 * line pointing to its **Create draft** button, and the card stays attached (`ai/card-meta-turn.ts`). Off, as before.
 */
export function copyPastePointsToCardEnabled(): boolean {
  return envFlag("COPY_PASTE_POINTS_TO_CARD_ENABLED");
}

/**
 * ADVICE_ASK_NOT_ACCOUNT_ENABLED (coding 6, 10 Nov 2026; default off; Pau's
 * P14(b), Sunny production 9 Nov). The manager described an employee's
 * pushback, asked "how i do about her frusteration", then "tell me how what to
 * say back. send a messageto me"; the Coaching card's Observation pasted all of
 * it, the questions to the app included. On: a sentence that only asks the
 * app for advice or a message ("how do I …", "what should I say", "tell me
 * how / what …", "send me a message", "help me word …") is left out of the
 * card's Observation and the draft's account, with or without a "?". See
 * `ai/app-instructions.ts`. Off, as before.
 */
export function adviceAskNotAccountEnabled(): boolean {
  return envFlag("ADVICE_ASK_NOT_ACCOUNT_ENABLED");
}

/**
 * GENERAL_ADVICE (the owner, 28 Nov 2026, asked "Should the AI give clearly labelled general advice when company
 * documents don't cover something? Never for policy, pay or legal.": "yes"; default off): when the company documents
 * have nothing on a general management question ("how do I run a good team huddle?"), the agent loop and the chat may
 * give short general advice under "General advice (not from <brand> documents):". Never on company policy, pay, wages,
 * benefits, scheduling rules, discipline or Corrective Action levels, legal or HR-legal questions (those say it is not
 * in the documents and point to HR or their manager), never mixed into a cited answer, never on a form card
 * (`ai/general-advice.ts`). Off, as before: "not in the knowledge base".
 */
export function generalAdviceEnabled(): boolean {
  return envFlag("GENERAL_ADVICE_ENABLED");
}

/**
 * GROUP_WORDS_NOT_A_NAME_ENABLED (coding 6, 11 Nov 2026; default off; ported from the sibling app's Problem 19, its
 * production, 10 Nov 2026; reproduced here by the replay case): "I want the same form for multiple employees" put
 * "multiple employees" on the coaching card as the employee. On, a group of people ("multiple employees", "my
 * employees", "the team", "everyone") is never a person's name (`forms/not-a-name.ts` isGroupOfPeople, with
 * NOT_A_NAME_GUARD), and the bot asks which employees, with the form and its topic kept. Off, as before.
 */
export function groupWordsNotANameEnabled(): boolean {
  return envFlag("GROUP_WORDS_NOT_A_NAME_ENABLED");
}

/**
 * STEP_B_SECTION_SPACING_ENABLED (ported from Ask Bubbles; QA's live draft test, 8 Nov 2026; same flag in both apps;
 * default off). After an edit, the blank lines between Observed / Expectation / Going Forward became single newlines.
 * On: a write of a field that had them keeps one blank line before each section heading (`forms/outline-sections.ts`).
 * Off, as before.
 */
export function stepBSectionSpacingEnabled(): boolean {
  return envFlag("STEP_B_SECTION_SPACING_ENABLED");
}

/**
 * DRAFT_WROTE_NOTHING_NOTICE_ENABLED (coding 6, 10 Nov 2026; default off;
 * QA's r21 live check). A name-only Coaching card's Create saved only the
 * Name and Date and said nothing: no account, so the drafting model wrote no
 * Details — not a refused write, so DRAFT_WRITE_NEVER_SILENT's notice stayed
 * quiet. On: when the notes hold no account and no narrative field was
 * written, the draft's notice says the details are blank and why. Off, as
 * before.
 */
export function draftWroteNothingNoticeEnabled(): boolean {
  return envFlag("DRAFT_WROTE_NOTHING_NOTICE_ENABLED");
}

/**
 * FORMS_ON_FILE_ORDER_MATCH_POSSIBLE_ENABLED (ported from Ask Bubbles, 11 Nov 2026; QA's Bubbles 17h live test; same flag
 * in both apps; default off). The FORMS ON FILE block counts a row as naming the person when every word of its employee
 * name is in the question, in any order, so forms filed as "<last> <first>" were listed as the asked person's own. On: a
 * name whose words are all there but in another order is a POSSIBLE match, for the model to ask about
 * (`forms/chat-form-records.ts`). Off, as before.
 */
export function formsOnFileOrderMatchPossibleEnabled(): boolean {
  return envFlag("FORMS_ON_FILE_ORDER_MATCH_POSSIBLE_ENABLED");
}

/**
 * POLICY_CARRY_RETRIEVAL_ENABLED (Code 3, 26 Oct 2026; rebuilt on main by coding 6, 12 Nov 2026; default off; QA item 10,
 * reported in Ask Bubbles; same flag in both apps). A go-ahead turn ("just make it", "create it", "yes") is searched with
 * the policy the manager named earlier, not its own words: "Just make it" found unrelated pages, and the reply denied a
 * policy it had cited two turns before. Off, the turn is searched as before. The search reads it in `ai/server-ask.ts`.
 */
export function policyCarryRetrievalEnabled(): boolean {
  return envFlag("POLICY_CARRY_RETRIEVAL_ENABLED");
}

/**
 * NOT_FOLLOWING_IS_VIOLATION_ENABLED (QA's live report in the sibling app, 10 Nov 2026; default off; same flag in both apps). "make it about not
 * following the dress code" was read as no policy named, so no Dress Code reference was written. With the flag on, "not
 * following / not wearing / not meeting / failed to follow <policy topic>" names that policy as broken (`forms/ca-policy.ts`,
 * NOT_FOLLOWING_BEFORE). Off, as before.
 */
export function notFollowingIsViolationEnabled(): boolean {
  return envFlag("NOT_FOLLOWING_IS_VIOLATION_ENABLED");
}

/**
 * SPELLING_CLEANUP_ENABLED (ported from Ask Bubbles, coding 5, 13 Nov 2026; default off; Pau via QA; same flag in both
 * apps). "please make a ca for <name> for not doing th e10 minute sanitaion" put the typo on the form: only coaching
 * drafts clean up as they write. On: the Corrective Action draft and the chat's form edits (Step B) use the manager's
 * words and meaning with spelling, spacing and capitals fixed, never a name, date, number or quote changed; a code
 * check compares those before and after and falls back to the manager's own text when any differ
 * (`forms/spelling-cleanup.ts`). Off, as before.
 */
export function spellingCleanupEnabled(): boolean {
  return envFlag("SPELLING_CLEANUP_ENABLED");
}

/**
 * EDIT_SEES_SAVED_FORM_ENABLED (coding 6, 13 Nov 2026; default off; same flag in both apps; Pau's direction via QA). The
 * form edit read the turn once as a patch and the code guessed what was written: an "Updated" that did not match the
 * form, reasons that never landed. On: after the turn's writes on the patch path (`forms/form-patch-turn.ts`), the
 * stored form is read back and handed to the patch model with the manager's ask ("SAVED AFTER YOUR LAST PATCH"); it
 * confirms (an empty patch) or sends a correction, written by the same writer. At most 3 patches a turn. The reply is
 * always the stored form's diff. Off, as before.
 */
export function editSeesSavedFormEnabled(): boolean {
  return envFlag("EDIT_SEES_SAVED_FORM_ENABLED");
}

/**
 * CARD_CHECKED_AGAINST_WORDS_ENABLED (coding 6, 13 Nov 2026; default off; same flag in both apps; Pau's direction via
 * QA). Cards showed an Issue that was a hedge about the decision, a job title, a salon label or a name, and a person who
 * was a title. On: before a card is shown it is checked against the manager's own words
 * (`forms/card-checked-against-words.ts`): code checks on every card, a repair from the manager's clauses, and only then
 * one structured model call (at most two) whose corrections must quote the manager. Nothing is invented: an Issue
 * nothing repairs is blank and the card asks "What happened?". Off, as before.
 */
export function cardCheckedAgainstWordsEnabled(): boolean {
  return envFlag("CARD_CHECKED_AGAINST_WORDS_ENABLED");
}

/**
 * SAME_NAME_ASKS_WHICH_ENABLED (coding 6, 12 Nov 2026; default off; QA, high priority). With TYPED_NAME_PROCEEDS on
 * (live), two roster people with the same name were resolved to neither and never asked about: "verbal CA for <name>"
 * with two active <name>s at the salon gave a ready card with one of them's job title and no employee id. On: one close
 * roster match still stays a note (the name as typed); two or more roster matches ask "Which person did you mean…?" as
 * with TYPED_NAME_PROCEEDS off, and a numbered or salon reply selects that person (`ai/intent-slots.ts`). Off, as before.
 */
export function sameNameAsksWhichEnabled(): boolean {
  return envFlag("SAME_NAME_ASKS_WHICH_ENABLED");
}

/**
 * FORM_DATE_BUSINESS_TODAY (live bug, QA, 13 Nov 2026): a new form's date (and every other "today" used as a business
 * date) is the business date in BUSINESS_TIMEZONE, not the UTC date, which is already tomorrow on an evening form.
 * See `lib/business-today.ts`. Off, the UTC date, as before.
 */
export function formDateBusinessTodayEnabled(): boolean {
  return envFlag("FORM_DATE_BUSINESS_TODAY_ENABLED");
}

/**
 * CLOSE_SPELLING_MATCH (Pau, via QA, 13 Nov 2026; ported from the sibling app): the manager's words are matched against
 * the app's own lists by close spelling, not only exact spelling. A policy named "Care and Clening" cites the manual's
 * "Care and Cleaning" section; a salon typed one letter off is read as the roster salon. Two close matches, or one
 * that is not confident, are asked about ("Did you mean …?" / "which salon"), never taken. Names keep going through
 * the roster readers. See `forms/close-spelling.ts`. Off, only exact spellings match, as before.
 */
export function closeSpellingMatchEnabled(): boolean {
  return envFlag("CLOSE_SPELLING_MATCH_ENABLED");
}

/**
 * PLACE_STRIP_WHOLE_PHRASE_ONLY (QA, Gate-Sunny's #933 probes, 13 Nov 2026; default off): the account reader takes a
 * place out of the Observation only where the whole place phrase ends, so "she was at lincoln high" and "<A> at omaha
 * west" keep every word. See `ai/remap-incident.ts` withoutPlace. Off, as before.
 */
export function placeStripWholePhraseOnlyEnabled(): boolean {
  return envFlag("PLACE_STRIP_WHOLE_PHRASE_ONLY_ENABLED");
}

/**
 * CARD_ADDED_FACT_IN_OBSERVATION_ENABLED (coding 6; QA's Sunny 38f live test, 13 Nov 2026; default off). With
 * CARD_CHECKED_AGAINST_WORDS on, "she yelled at a guest and she maybe forgot" after a card was noted as "Added to the
 * Observation of Offense: she yelled at a guest" while the card's Observation held the whole turn, joined with a
 * space. On, the card's Observation line is the earlier account, then "; " and the added facts, the same as the note.
 * Off, as before.
 */
export function cardAddedFactInObservationEnabled(): boolean {
  return envFlag("CARD_ADDED_FACT_IN_OBSERVATION_ENABLED");
}

/**
 * SHARED_CITY_ASKS_SALON (QA's Sunny 38c live check, 13 Nov 2026; default off): a shared city typed a letter off ("at
 * omha") is read as that city, so any scope covering more than one of its salons is asked which; and a clause that is
 * only the employee's name and "at <place>" is never the Observation of Offense, read or not. See
 * `forms/salon-mention.ts` and `ai/remap-incident.ts`. Off, as before.
 */
export function sharedCityAsksSalonEnabled(): boolean {
  return envFlag("SHARED_CITY_ASKS_SALON_ENABLED");
}

/**
 * CARD_PLAN_MATCHES_CREATE_ENABLED (coding 6, 12 Nov 2026; default off; ported from the sibling app, QA's 17l, ruling B;
 * reproduced here). An Attendance Corrective Action's card showed the general plan while Create saved Pau's attendance
 * plan. On: the card shows the plan Create will save. Off, as before. See `forms/card-plan-matches-create.ts`.
 */
export function cardPlanMatchesCreateEnabled(): boolean {
  return envFlag("CARD_PLAN_MATCHES_CREATE_ENABLED");
}

/**
 * ON_FILE_LINE_NOT_THE_POLICY_ENABLED (Coding-2, 14 Nov 2026; default off; Pau's morning scan via QA). A dress-code
 * request sent again word for word was carded "Policy: Late Opening — read from this request": the intent reader took
 * the heading from the app's own "On file in Form Monitoring … (… Late Opening)" listing. On: a heading the manager's own
 * words never name, which an app "On file" listing does, is dropped, and the heading the request already had is kept
 * (`ai/on-file-heading.ts`). Off, as before.
 */
export function onFileLineNotThePolicyEnabled(): boolean {
  return envFlag("ON_FILE_LINE_NOT_THE_POLICY_ENABLED");
}

/**
 * OBSERVATION_NO_LEADING_NAME (QA's Sunny 38d live check, 13 Nov 2026; default off): an account clause that starts with
 * the employee's name and then "at"/"in" ("<A> at the front desk, she was rude to a guest") loses the name; the place
 * and the rest are kept as typed. See `ai/remap-incident.ts`. Off, as before.
 */
export function observationNoLeadingNameEnabled(): boolean {
  return envFlag("OBSERVATION_NO_LEADING_NAME_ENABLED");
}

/**
 * WORK_AREA_NOT_A_TITLE (QA's Sunny 38d live check, 13 Nov 2026; default off): a place in the salon where someone works
 * ("front desk", "back room", "register", "bed 4", "lobby") is never the card's job title, even when the model reads it
 * as one. See `ai/intent-slots.ts` groundTitle. Off, as before.
 */
export function workAreaNotATitleEnabled(): boolean {
  return envFlag("WORK_AREA_NOT_A_TITLE_ENABLED");
}

/**
 * REASON_PLACE_NOT_SALON (ported from the sibling app, Gate-Bubbles-3's #869 probes, 13 Nov 2026; default off): "she
 * was late because she was at grand island" — where she was is why she was late, not the salon the form is for. With
 * the flag, a place in a "because <she> was at/in …" clause is not read as a salon: the salon comes from Woven or is
 * asked. The account keeps the words. See `forms/salon-mention.ts` readSalonMentions. Off, as before.
 */
export function reasonPlaceNotSalonEnabled(): boolean {
  return envFlag("REASON_PLACE_NOT_SALON_ENABLED");
}

/**
 * AGENT_LOOP_ENABLED (QA, 14 Nov 2026): the HR chat answered by one model with tools — find_staff, find_past_forms,
 * read_form, propose_form, edit_form (and read_policy) — whose results go back to it, step by step, until it writes the
 * reply (`lib/ai/agent-loop/`). Only for the signed-in users listed in AGENT_LOOP_USERS; with that list unset or empty,
 * nobody (`agent-loop/switch.ts`). Off, the route never reaches the loop and every turn is answered exactly as before.
 */
export function agentLoopEnabled(): boolean {
  return envFlag("AGENT_LOOP_ENABLED");
}

/**
 * THINKING_HEADROOM_ENABLED (the owner, 29 Nov 2026, from the chat latency report; default off; same flag in both apps).
 * The agent loop thinks (adaptive) inside each step's output allowance: 2,048 tokens on a standard turn. A step that
 * spent all of it thinking ended "length" with nothing written and was asked again (about 25 s lost, most of the 50 s+
 * tail). On, every loop call (a step, a step asked again, a hand-back) asks for its answer allowance plus
 * LOOP_THINKING_HEADROOM_TOKENS, so thinking never uses up the room for the answer. How much the model may think is not
 * changed (no budget, the same effort); only the ceiling is raised. The trace records each step's thinking tokens.
 * Off, as before (the agent loop's `run.ts`).
 */
export function thinkingHeadroomEnabled(): boolean {
  return envFlag("THINKING_HEADROOM_ENABLED");
}

/**
 * OTHER_BESIDE_DESCRIBED_ENABLED (Coding-2, 14 Nov 2026; default off; QA's ruling (b) on the sibling app's gate probes,
 * checked here on production's flags). With OTHER_POLICY_AGREES on, "she was on her phone and did not do the 10 minute
 * sanitation" saved Other alone while Direct policy quoted the Cell Phone section, and "she was late on 11/3/26 and did
 * not do the sanitation" dropped Attendance. On (with OTHER_POLICY_AGREES): a cleaning duty beside a second offense the
 * account describes ticks both, and the card, Policy Violated, Direct policy and plan follow the described offense; a
 * cleaning duty that is the only offense stays Other alone (`forms/ca-policy.ts` withoutCleaningDuty). Off, as before.
 */
export function otherBesideDescribedEnabled(): boolean {
  return envFlag("OTHER_BESIDE_DESCRIBED_ENABLED");
}

/**
 * MODEL_WARNING_LEVEL_DISCARDED_ENABLED (coding 5, 14 Nov 2026; default off; QA, from the 38g live test; Ask Bubbles has
 * had this unflagged since 9 Oct 2026). "please make a ca for <B> for not doing the 10 minute sanitation on 11/12/26, she
 * was told twice": the card had no warning level ("I won't guess at them") and the saved draft had Type of Warning
 * Written, filled by the model. The draft showed the model the Type of Warning group and wrote its tick whenever the
 * manager had stated no level. On: the group is not shown to the draft model and any Verbal / Written / Final level it
 * ticks anyway is dropped (`forms/warning-level.ts`); a level the manager stated is ticked at creation from the card, as
 * before, and kept. Unstated stays empty. Off, as before.
 */
export function modelWarningLevelDiscardedEnabled(): boolean {
  return envFlag("MODEL_WARNING_LEVEL_DISCARDED_ENABLED");
}

/**
 * TERMINATION_REQUEST_IS_CA_ENABLED (QA, 15 Nov 2026; default off; same flag in both apps): "create a termination for
 * <A>, …" is a Corrective Action request (`forms/template-intent.ts` canonicalFormWording): a filing verb, "a
 * termination", "for <someone>". Off, as before (a policy answer, no card).
 */
export function terminationRequestIsCaEnabled(): boolean {
  return envFlag("TERMINATION_REQUEST_IS_CA_ENABLED");
}

/**
 * TERMINATION_TICK_NOTE_ENABLED (QA, 15 Nov 2026; default off; same flag in both apps): a Corrective Action card whose
 * manager mentioned termination, with no level ticked, adds "If this form is a termination, tick Termination on the form
 * yourself; it needs DM/HR approval before it's finalized." beside the verbal/written line, never replacing it
 * (`ai/termination-tick-note.ts`). Off, as built.
 */
export function terminationTickNoteEnabled(): boolean {
  return envFlag("TERMINATION_TICK_NOTE_ENABLED");
}

/**
 * TERMINATION_INTAKE_ENABLED (port of Ask Bubbles, QA's 17k live test, 12 Nov 2026; default off; same flag in both
 * apps). A pasted termination letter ("Dear <C>, Your employment with … is terminated effective 11/10/26.") is the
 * manager's record of a separation: it opens the Resignation/Exit Form with the letter's facts, never a refusal or the
 * general answer. On the chat route's path (`forms/template-intent.ts`) the letter's own sentence names the exit form,
 * and a leading "term / termination CA for <name>" asks for the Corrective Action Form; in the agent loop, propose_form
 * takes exit_evidence kind termination_letter (the letter's own sentence, never a question) and the rules book says so.
 * Off, as before.
 */
export function terminationIntakeEnabled(): boolean {
  return envFlag("TERMINATION_INTAKE_ENABLED");
}

/**
 * FORM_EDIT_TOUCHES_UPDATED_AT_ENABLED (coding 5, 15 Nov 2026; default off; QA's batch F8, from the first live test with
 * a form open). Three chat edits to a draft's Observation, Action Plan and Type of Warning (its events grew 4 → 7) left
 * form_instances.updated_at unchanged: the touch trigger fires on the instance row, and a value edit writes only
 * form_instance_values; only a form_date edit moved it. Form Monitoring and any "recently changed" sort missed them. On:
 * the one writer (`forms/form-write.ts` writeFormEdits) touches the instance's updated_at whenever it writes a value, a
 * checked group, a clear or the plan. Off, as before.
 */
export function formEditTouchesUpdatedAtEnabled(): boolean {
  return envFlag("FORM_EDIT_TOUCHES_UPDATED_AT_ENABLED");
}

/**
 * NEAR_MISS_NEVER_SEATED_ENABLED (batch K1, 15 Nov 2026; Pau 15 Nov: A, which replaces his 14 Nov "one strong close
 * match is used"; on in production, production-flags.json; QA's 266 shadow replay, c022/c119/c137/c134: an off-roster
 * person typed by the manager was carded as a different roster person who only spelled close). On, in the agent loop's
 * find_staff: a close spelling is never seated. It is asked with today's question (nameConfirmationQuestion, which
 * also offers keeping the name as typed), and the "person on this chat's card" shortcut is used only for a card person
 * the manager typed or confirmed, never over a fuller or different name the manager types now. Off, as before.
 */
export function nearMissNeverSeatedEnabled(): boolean {
  return envFlag("NEAR_MISS_NEVER_SEATED_ENABLED");
}

/**
 * FORMS_ON_FILE_DATE_RANGE_ENABLED (18 Nov 2026; the owner on the sibling app's Leadership Assistant: "who got a CA this
 * month?" answered from "the 20 most recent forms … older November forms may not appear", "why capped at 20"; same flag
 * in both apps; default off). A FORMS ON FILE question that names a span of dates ("this month", "last week", "in
 * October", "since 11/1") or a kind of form ("CAs", "coachings", "exit forms") reads every such form by form date and
 * name, up to 100, instead of the newest 20 of every kind, and says whether the list is every such form or stopped at
 * its cap (`forms/chat-form-records.ts`). The Leadership Assistant's and the agent loop's form tools narrow by their
 * own date and form inputs without this flag. Off, as before.
 */
export function formsOnFileDateRangeEnabled(): boolean {
  return envFlag("FORMS_ON_FILE_DATE_RANGE_ENABLED");
}

/**
 * STATED_PLAN_STEPS_ENABLED (Pau via QA, 20 Nov 2026, f062; default off; QA flips it after a live test). A Corrective
 * Action's Action Plan keeps old Sunny's standard plan exactly and adds each step the manager stated ("the opening
 * procedures reviewed with <P> this week"), in their words, before the closing. The steps come from a record: the loop
 * card's plan_steps (with evidence) or the intent reader's planSteps slot, each kept only when its words are the
 * manager's. Off, the tool schemas, the card and the plan are exactly as before. See `forms/stated-plan-steps.ts`.
 */
export function statedPlanStepsEnabled(): boolean {
  return envFlag("STATED_PLAN_STEPS_ENABLED");
}

/**
 * FORMS_ON_FILE_COUNTS_ENABLED (QA's f081 follow-up, 20 Nov 2026; default off). The chat's FORMS ON FILE block
 * (`forms/chat-form-records.ts`) lists rows and the model counted them: "11/18 — <A> (×2)" where there were 3, a
 * different person's form folded into <A>'s, totals that did not add up. With the flag, the block carries counts built
 * by code (per person as filed, per form, per date with statuses, and a total; `forms/forms-on-file-counts.ts`) for the
 * model to copy; a period is read up to 1000 rows and counted over all of them, with up to 100 listed; and there is
 * no archived form (Pau, 23 Nov 2026): every form counts under its own status, draft or finalized. The agent loop's find_past_forms does the same without this flag. Off,
 * as before.
 */
export function formsOnFileCountsEnabled(): boolean {
  return envFlag("FORMS_ON_FILE_COUNTS_ENABLED");
}

/**
 * CARD_PERSON_THIS_REQUEST_ENABLED (the outside audit's wrong-person risk, approved by Pau, 21 Nov 2026; default off). The
 * agent loop seated a card's or form's person when ANY manager turn in the chat held their name, or any earlier card was
 * theirs: a name from an unrelated turn four turns back could put a form on the wrong person (Ask Bubbles, 18 Nov 2026).
 * On: the person must be named by the manager in this request: the turn that asks for the form, or a manager turn after
 * the chat's last card, after the last turn that named a different roster person, or after a "who is this for?" (never a
 * name only in Sunny's reply or a tool note); an earlier card for them counts only while no different person was named
 * since. Otherwise Sunny asks who the form is for (`ai/agent-loop/person-in-request.ts`). Off, as before.
 */
export function cardPersonThisRequestEnabled(): boolean {
  return envFlag("CARD_PERSON_THIS_REQUEST_ENABLED");
}

/**
 * FORM_DATE_IS_TODAY (port from Ask Bubbles; Pau, 24 Nov 2026; default off; same flag in both apps): a form's Date is
 * the day it is written, never the incident's date, which stays in the account. A date the manager gives the form,
 * and the day a Coaching Form's coaching was held, still date it. See `forms/incident-dates.ts` decideFormDate and the
 * agent loop's propose_form (`ai/agent-loop/tools.ts`). Off, as before.
 */
export function formDateIsTodayEnabled(): boolean {
  return envFlag("FORM_DATE_IS_TODAY_ENABLED");
}

/**
 * LATEST_INCIDENT_DATE (owner, 29 Nov 2026; default off; same flag in both apps): two or more incident dates are never
 * a question. "coaching for <P> for closing duties on 11/24 and being late on 11/7 11/12" was asked "which one date?"
 * again and again. The card is dated with the latest of them ("today", "yesterday" and "last night" count), the reply
 * says so in one line, and every date stays in the account. The incident's date still dates the form (Pau's 24 Nov
 * "Keep date, list all"), so the same-incident and forms-with-HR checks are unchanged. With FORM_DATE_IS_TODAY on, that
 * rule wins. See `forms/incident-dates.ts` latestIncidentDate and propose_form (`ai/agent-loop/tools.ts`). Off, as before.
 */
export function latestIncidentDateEnabled(): boolean {
  return envFlag("LATEST_INCIDENT_DATE_ENABLED");
}

/**
 * OPEN_FORMS_IN_CHAT (owner, 29 Nov 2026: "When i opne a form, and open another one, shnny gets bugged and not respond
 * properly bec it sees the ither form is still open"; default off; same flag in both apps). Every form created or opened
 * in a chat stays on screen as its own live editor, but the loop was told only of the newest, and read_form / edit_form
 * of an earlier one went through the forms-on-file privacy gates as if the manager had never opened it. On, the chat
 * sends every form open in it (`openFormInstancesFor`); the loop is told of each (form, person, state), and reading or
 * editing one of them is working on a form on screen. Each is still re-checked against the caller's own access. Off, as
 * before. See the agent loop's `run.ts`, `prompt.ts` and `tools.ts`.
 */
export function openFormsInChatEnabled(): boolean {
  return envFlag("OPEN_FORMS_IN_CHAT_ENABLED");
}

/**
 * PRIOR_FORMS_UP_TO_TODAY (Pau, 24 Nov 2026; default off; same flag in both apps; port from Ask Bubbles): "it needs to
 * add all past forms". The forms on file listed for "List previously received coaching and/or corrective action with
 * date signed" (the draft) and offered by the agent loop are every finalized Coaching and Corrective Action up to today,
 * not only those dated before this form's date. The form keeps its Date (the incident's day), so the same-incident check
 * and "which date?" are unchanged. Off, as before.
 */
export function priorFormsUpToTodayEnabled(): boolean {
  return envFlag("PRIOR_FORMS_UP_TO_TODAY_ENABLED");
}

/**
 * TYPED_EMPLOYEE_EVERY_CARD (QA, 24 Nov 2026, live as an Admin; default off; same flag in both apps): "Draft a coaching
 * form for a performance concern for a made-up employee named Test Employee" drafted the Observation "… named the
 * employee Employee" and asked who the form was for, also after the answer "Test Employee"; "Draft a corrective action
 * form for a till shortage for Test Employee" put **Test** on the loop's card. The full name the manager typed as the
 * person ("<First> Employee", `forms/typed-employee-name.ts`) is the card's name on every card type, on both paths:
 * "named <First> Employee" is read as typed, the roster step keeps it as typed (never "the employee"), and the agent
 * loop's propose_form puts it on the card when the model passed only one of its words or none. Off, as before.
 */
export function typedEmployeeEveryCardEnabled(): boolean {
  return envFlag("TYPED_EMPLOYEE_EVERY_CARD_ENABLED");
}

/**
 * ADMIN_CARD_ASKS_SALON (QA, 24 Nov 2026, live as an Admin; default off; same flag in both apps): an admin's card never
 * asked which salon (it said the account covers every salon and left Salon "Not recorded"), and for a person Woven lists
 * at one salon it silently took that salon though her form on file in Form Monitoring is at another. With the flag on,
 * an admin's loop card with no salon asks once, as a global non-admin's does (the card stays ready); and a salon taken
 * from Woven while this person's forms on file are at another salon is not taken: the card asks which, naming both.
 * Salons named in the request still win; non-admins are unchanged. Off, as before.
 */
export function adminCardAsksSalonEnabled(): boolean {
  return envFlag("ADMIN_CARD_ASKS_SALON_ENABLED");
}

/**
 * LOOP_CARD_CITES_CONDUCT_LINE (QA's live test, 24 Nov 2026; default off; same flag in both apps): "Draft a corrective
 * action form for a till shortage for Test Employee" carded "Standards of Conduct …, JBA Policy Manual p.12", the
 * heading's page, while the saved draft cites the Register / Bank shortages line on its own page. On: a loop card citing
 * the Standards of Conduct for an incident the manual lists on its own line (a shortage, theft, insubordination,
 * disrespect, absence from the work area) reads "Standards of Conduct — <the line>, JBA Policy Manual p.<the line's
 * page>" (`forms/specific-policy-topics.ts` conductLineCitation). Off, as before.
 */
export function loopCardCitesConductLineEnabled(): boolean {
  return envFlag("LOOP_CARD_CITES_CONDUCT_LINE_ENABLED");
}

/**
 * SOURCES_ON_TOPIC (QA's live test, 24 Nov 2026; default off; same flag in both apps): "What are the top coaching
 * priorities in a Daily Stats report?" showed one source card, the Confidential Information Policy p.22, on an answer
 * written from the coaching framework. On, for a question the Daily Stats gate opens: a coaching-priorities question
 * shows the Daily Stats Interpretation Framework's card when the answer had it, and cards none of whose words is the
 * question's are dropped when they would be the only ones (`ai/on-topic-sources.ts`), on the chat path and the agent
 * loop alike. Off, as before.
 */
export function sourcesOnTopicEnabled(): boolean {
  return envFlag("SOURCES_ON_TOPIC_ENABLED");
}

/**
 * CREATE_FORM_BUTTON_PICKS_FORM (Pau, 25 Nov 2026; default off; same flag in both apps): on an employee's transfer, a
 * manager pressed "Create a form from this conversation" three times; the agent loop told them to press Create draft
 * themselves with no card under its reply, then said no new card was made because a draft was already open, and the
 * manager could not tell whether a card was there. On: the button's turn tells the loop it was pressed and what is on
 * screen, the model picks the form the conversation needs and makes its card, a card on screen is proposed again so it is
 * under the reply (handed back once when it is not), and an open draft is named (`agent-loop/create-form-button.ts`).
 * Off, as before.
 */
export function createFormButtonPicksFormEnabled(): boolean {
  return envFlag("CREATE_FORM_BUTTON_PICKS_FORM_ENABLED");
}

/**
 * ANSWER_MODE_ON_LOOP (the owner, 26 Nov 2026: "B" — one engine for every answer mode; default off): Quick and Detailed
 * turns are answered by the agent loop, like Standard, instead of the older chat path (`agent-loop/switch.ts` no longer
 * skips them). The chosen mode reaches the loop as one line about the answer's length (`agent-loop/prompt.ts`); Quick
 * never shortens a card, a question the card needs or a policy citation. Off, Quick and Detailed go to the older path as
 * before.
 */
export function answerModeOnLoopEnabled(): boolean {
  return envFlag("ANSWER_MODE_ON_LOOP_ENABLED");
}

/**
 * CLEANING_POLICY_IS_CARE_AND_CLEANING_ENABLED (coding 5, 14 Nov 2026; default off; QA, from Gate-Bubbles-5's side note;
 * same flag in both apps). "for violating the cleaning policy, she did not do the sanitation" ticked no box and the card
 * said the manual had no section for "cleaning": the named phrase set Pau's cleaning-is-Other rule aside, then matched no
 * heading. On (QA's ruling): "the cleaning policy", "cleaning duties", "cleaning procedures" name the manual's heading
 * with "cleaning" in it (Care and Cleaning of Equipment and Facilities, p.21), as "care and cleaning policy" does; "the
 * sanitation policy" (not the heading's word) keeps the Other line and asks "Did you mean … (page 21)?"
 * (`forms/named-policy-section.ts`). Off, as before.
 */
export function cleaningPolicyIsCareAndCleaningEnabled(): boolean {
  return envFlag("CLEANING_POLICY_IS_CARE_AND_CLEANING_ENABLED");
}

/**
 * ONE_CARD_PER_INCIDENT_ENABLED (QA's silent-failure scan, 29 Nov 2026; default off; same flag in both apps). "coaching for
 * <P> for closing duties on 11/24 and being late on 11/7 11/12", then "this is seperate": the loop called propose_form
 * twice in one turn, the closing-duties card and then the lateness card, for the same person and form. A reply carries
 * one card, so the second replaced the first and the closing-duties card was never shown, while the reply began "And
 * here's the Coaching Form … — lateness". On: a second card this turn for the same person and form whose account
 * names none of the first card's dates (another incident, read from the two accounts' dates, never a word list) is
 * refused; the first card stays, and the reply offers the other one next (`agent-loop/tools.ts`). A re-proposal of the
 * same card (a corrected account, the same dates) is unchanged. Off, as before.
 */
export function oneCardPerIncidentEnabled(): boolean {
  return envFlag("ONE_CARD_PER_INCIDENT_ENABLED");
}

/**
 * SAME_INCIDENT_CREATOR_READ_ENABLED (QA's silent-failure scan, 29 Nov 2026; default off; same flag in both apps). An
 * Assistant Salon Director asked for a Coaching Form for <P>'s closing duties on 11/24; she had made and finalized one
 * for that day the evening before. propose_form's same-incident check reads the forms on file as Form Monitoring does,
 * which her role may not open, so it found nothing and made the card; Create's own gate reads them as the form's
 * creator and refused the card with "<P> already has a Coaching for 11/24 (finalized 11/27). Do you want to open that
 * one, or is this a separate incident?", on the card, where nothing could answer it. Three presses, then "it wont let me
 * open it", and the chat, which knew nothing of the refusal, told her a draft was open and merged the two incidents.
 * On: the loop's check reads the forms on file as Create does (the form's create permission and the same visibility), so
 * the question is asked in the chat, where "separate incident" builds the card. A manager who may not open Form
 * Monitoring is asked only whether it is a separate incident, never offered to open a form she cannot open, here and at
 * Create (`forms/same-incident.ts`). Off, as before.
 */
export function sameIncidentCreatorReadEnabled(): boolean {
  return envFlag("SAME_INCIDENT_CREATOR_READ_ENABLED");
}

/**
 * FORM_NAME_CLOSE_SPELLING_ENABLED (QA's silent-failure scan, 29 Nov 2026; default off; same flag in both apps): "make me
 * a coching document for <P> being late to her shift" was answered "There's no \"coching document\" form in the library",
 * and the manager had to answer "create". A word of a library form's own name typed one slip away reads as that word
 * when the loop checks which form was asked for (`agent-loop/tools.ts` quoteNamesForm, the shared `forms/typo-match.ts`
 * reader: 5 letters or more, the same first letter, the only name word that close, never a tie). Off, as before.
 */
export function formNameCloseSpellingEnabled(): boolean {
  return envFlag("FORM_NAME_CLOSE_SPELLING_ENABLED");
}

/**
 * FORM_NAME_LAST_WORD_ENABLED (HR's own chats, audited 8 Dec 2026; default off; same flag in both apps): "create a
 * transfer form" and "create a transfer form for <P>" were answered "There's no transfer form in the forms library" — the
 * Position Transfer Form is in it. A form of two or more words answers to its name's last word ("Transfer") when no other
 * form in the library has that word (`agent-loop/tools.ts` quoteNamesForm, given the library). Off, as before.
 */
export function formNameLastWordEnabled(): boolean {
  return envFlag("FORM_NAME_LAST_WORD_ENABLED");
}

/**
 * ROLE_SLASH_SALON_ENABLED (HR's own chat, 7 Dec 2026, audited 8 Dec 2026; default off): "create offer letter for <P> for
 * asd / kearney at 16/hr" got an offer letter with no location and "Location" asked. A role abbreviation followed by "/"
 * reads as "<role> at" for the salon readers (`forms/place-from-cue.ts`), so the place after it is the salon. Off, as
 * before.
 */
export function roleSlashSalonEnabled(): boolean {
  return envFlag("ROLE_SLASH_SALON_ENABLED");
}

/**
 * OPEN_FORM_STATE_IN_LOOP_ENABLED (QA's silent-failure scan, 29 Nov 2026; default off; same flag in both apps): the
 * manager finalized <P>'s 11/28 Coaching Form, and the loop went on saying "The Coaching Form for <P> above (dated
 * 11/28) is still open — press Create", then "you already have an open Coaching Form draft … only one draft per
 * person/form can be open at a time", and she merged two incidents onto one form. The loop's line named the open form
 * only by its id. On: it says the saved form's form, person, date and state (finalized: nothing to create, a change goes
 * on a revising draft; a draft: already created), read from the form, and that there is no one-draft-per-person rule
 * (`agent-loop/prompt.ts` openFormStateLine). Off, as before.
 */
export function openFormStateInLoopEnabled(): boolean {
  return envFlag("OPEN_FORM_STATE_IN_LOOP_ENABLED");
}

/**
 * SEPARATED_CARD_KEEPS_DATE_ENABLED (QA's silent-failure scan, 29 Nov 2026; default off; same flag in both apps): "make a
 * seperate incident" rebuilt <P>'s closing-duties card, whose account says 11/24 and whose earlier card in this chat was
 * dated 11/24, with no date: the turn's own words give none, so it said "Dated today — tell me if it was another day."
 * On: an incident card the model left undated, whose account states exactly one date that the manager typed in this
 * chat and that this person's earlier card in this chat carried (the server's card record), keeps that date. A date the
 * manager gives now, or several dates, are unchanged; with FORM_DATE_IS_TODAY on the form is dated today by design.
 * Off, as before.
 */
export function separatedCardKeepsDateEnabled(): boolean {
  return envFlag("SEPARATED_CARD_KEEPS_DATE_ENABLED");
}

/**
 * SIGNED_DAY_NOT_FORM_DATE_ENABLED (silent-failure scan, 2 Dec 2026; default off): "… she has the JBA Poicy manual signed
 * 1/26/26 and Holiday grab and go kits coaching signed 11/24/26 on file for coaching" saved a Corrective Action dated
 * 1/26/2026, the day a policy manual was signed. A day written after "signed", "received", "given", "issued", "coached",
 * "previously" or "prior" is an earlier step's day (the incident-date reader already skips it); the form-date fallback
 * took it because the step was a document, not a coaching or a CA, so it was not among the prior actions' days.
 * On: a day the manager wrote that way is never the form's date, unless they also give it as an incident date. Off, as
 * before.
 */
export function signedDayNotFormDateEnabled(): boolean {
  return envFlag("SIGNED_DAY_NOT_FORM_DATE_ENABLED");
}

/**
 * EXIT_ADDRESS_BARE_LABEL_ENABLED (a district manager's report, owner Pau, 7 Dec 2026; default off; same flag in both
 * apps): "… last day 12/12/26, address 12 Elm St" left the exit form's Permanent Address blank: the reader took an
 * address only after "permanent / home / mailing / current address" or "address is / address:". On: "address" followed
 * straight by a house number, and "lives at <house number> …", are read too, only when the words after it read as a
 * street (a street word such as St, Ave, Rd, Ln, or a ZIP code). Off, as before.
 */
export function exitAddressBareLabelEnabled(): boolean {
  return envFlag("EXIT_ADDRESS_BARE_LABEL_ENABLED");
}

/**
 * EXIT_METHOD_VERBAL_TOLD_ENABLED (a district manager's report, owner Pau, 7 Dec 2026; default off; same flag in both
 * apps): "She told her salon manager <B> she quits" filled no How Employee Resigned: "Verbal" was read only from
 * "verbally" / "verbal notice", and only with RESIGN_METHOD_FOLLOWUP_ENABLED. On: "told <someone> (that) she / he / they
 * quit(s) / was quitting / is resigning" and "said she quits" are the person's spoken resignation, "Verbal" (unless a more
 * exact spoken channel, in person or phone call, is named). Off, as before.
 */
export function exitMethodVerbalToldEnabled(): boolean {
  return envFlag("EXIT_METHOD_VERBAL_TOLD_ENABLED");
}

/**
 * EXIT_REASON_FOR_PHRASE_ENABLED (a district manager's report, owner Pau, 7 Dec 2026; default off; same flag in both
 * apps): "quit for better pay" left Reason for Resignation blank: after "quit for" the reader took only "a / another / a
 * new / personal / family / health / medical …". On: "quit / resigned / leaving for better pay / more hours / higher pay /
 * school / college / childcare …" is read too; "for <Name>", "for her", "for today", "for 2 weeks" never are. Off, as
 * before.
 */
export function exitReasonForPhraseEnabled(): boolean {
  return envFlag("EXIT_REASON_FOR_PHRASE_ENABLED");
}

/**
 * EXIT_REQUEST_NAME_IS_SUBJECT_ENABLED (a district manager's report, owner Pau, 7 Dec 2026; default off; same flag in
 * both apps): "create exit for <A>. She told her salon manager <B> she quits …" could make <B>'s exit card: the person is
 * whatever the model passes, and <B> is named in the manager's words. On: on the exit form, when this message asks for it
 * for a named person ("create / make / start / need an exit (form) for <A>", "termination / term for <A>") and the
 * model passes someone else, no card: reason_code exit_subject_is_request_name tells it to propose for <A>. And a person
 * whose every mention follows a title ("salon manager <B>", "SM <B>", "DM <B>") is never the exit form's subject unless
 * the request names them. Off, as before.
 */
export function exitRequestNameIsSubjectEnabled(): boolean {
  return envFlag("EXIT_REQUEST_NAME_IS_SUBJECT_ENABLED");
}

/**
 * EXIT_TERM_SHORTHAND_ASKS_ENABLED (a district manager's report, owner Pau, 7 Dec 2026; default off; same flag in both
 * apps): "create exit for <A>, involuntary term", "immediate term for <A> exit form", "exit form for <A> - term" must be a
 * termination, or one plain question; never a resignation filed silently. On: an exit card the model makes as a
 * resignation (or with no type) while the manager's words for this request carry a termination word (TERMINATION_WORD:
 * "term", "involuntary", "terminate", "fired" …) and no resignation word (resign, quit, notice, two weeks, voluntary …)
 * is not made; the reply asks "Is this a termination or a resignation for <A>?". And a quote's "involuntary" never names
 * an option's "Voluntary" (in- / non- / un- is the opposite word, not a close spelling). Off, as before.
 */
export function exitTermShorthandAsksEnabled(): boolean {
  return envFlag("EXIT_TERM_SHORTHAND_ASKS_ENABLED");
}

/**
 * READ_VERB_NOT_CREATE_ENABLED (Pau, 7 Dec 2026; a district manager's report; default off; same flag in both apps): "look
 * for the exit form for <P>" and "recall <P>'s forms" started a new card: the rules book named only open / edit / put up /
 * pull up / show me as words that bring a form on file to the screen. On: a message that asks with a read verb for forms
 * (look for, look up, search, recall, dig up, find, pull up, bring up, show me, get me, where is, do we have, any … on
 * file) and with no word that asks to make one (`forms/read-not-create.ts`) never gets a card; propose_form refuses it
 * (read_requested) and the model lists what find_past_forms has on file, and the rules book names those verbs. Off, as
 * before.
 */
export function readVerbNotCreateEnabled(): boolean {
  return envFlag("READ_VERB_NOT_CREATE_ENABLED");
}

/**
 * NON_SALON_EMPLOYEE_NO_LOCATION_ENABLED (Pau, 7 Dec 2026; default off; same mechanism in both apps, the sibling's flag is
 * NON_STORE_EMPLOYEE_NO_LOCATION_ENABLED): "A policy review for a non-store employee (corporate office) must not ask for a
 * store." A card for someone who works at no salon was asked "Which salon is this about?" (an admin's and a global
 * non-admin's card ask once), though nothing on the form can name one. On: the staff list carries Woven's non-salon marker
 * (a primary location reviewed as `ignored`, such as Corporate, or one named Corporate / Home Office / Support Center;
 * `employee-roster.ts`), and a global login's card for that person, or for someone the manager says works at the corporate
 * or home office or at no salon (no_salon_evidence, or those words in the request), with no salon typed and none of theirs
 * in scope, is filed with no salon: ready, never asked which salon, and the reply says so once (no_salon). Off, as before.
 */
export function nonSalonEmployeeNoLocationEnabled(): boolean {
  return envFlag("NON_SALON_EMPLOYEE_NO_LOCATION_ENABLED");
}

/**
 * BLANK_TEMPLATE_PREVIEW_ENABLED (Pau, 7 Dec 2026; default off; same flag in both apps): "'Show a blank <form>' must show
 * the template without asking for an employee." "show me a blank policy review" was answered "Who is this Policy Review
 * for?": no loop tool showed a blank template, so the model called propose_form. On: read_forms_guide takes blank: true
 * and returns the one form's sections and field labels from its published template (and the template page's link for a
 * login that may open it); the rules book says a blank form or a "<form> template" uses it, never propose_form and never
 * a who-question; and propose_form refuses a blank/template request that names nobody (blank_template_asked) instead of
 * asking who it is for. Off, as before.
 */
export function blankTemplatePreviewEnabled(): boolean {
  return envFlag("BLANK_TEMPLATE_PREVIEW_ENABLED");
}

/**
 * FOLLOW_UP_DATE_REQUIRED_ENABLED (HR meeting, 9 Dec 2026; default off; same flag in both apps): HR (Colene): "the
 * manager submitting either the corrective action or the exit form they should always be the one to put in the
 * follow-up date." On: the agent loop sets no automatic follow-up date (today: the form date plus seven days) on any form
 * it creates (a date the manager stated still wins); a Corrective Action, exit form or offer letter card with no date
 * asks for one ("Follow-up date: not set — enter <first name>'s next scheduled shift."; an offer letter: "usually within 3
 * days"); Finalize and "Finalize and send for approval" refuse those forms without one; and the form's follow-up date
 * control says it is required. See `lib/forms/follow-up-required.ts`. Off, as before.
 */
export function followUpDateRequiredEnabled(): boolean {
  return envFlag("FOLLOW_UP_DATE_REQUIRED_ENABLED");
}

/**
 * FOLLOW_UP_ANSWER_KEEPS_CREATE_ENABLED (port from the sibling app; a manager's Corrective Action chat, 10–11 Dec 2026;
 * default off; QA flips it; same flag in both apps). The card asked "Follow-up date: not set — enter <first name>'s next
 * scheduled shift." and the manager answered with the person's next shift and its date: the date was not taken as the
 * follow-up date but read as an incident date, which reopened the form date, cleared it and hid the Create draft button,
 * while the replies kept saying "press Create"; "Create a form from this conversation" after two plain replies did not
 * recover the card. On:
 * - the follow-up date the manager gives is the card's (`follow-up-answer.ts`): the model's reading of the turn, checked
 *   against the manager's quoted words (follow_up_date with follow_up_evidence), or, from the context, a single day after
 *   today in the answer to the card's follow-up question (an incident is never after today); it is kept on later cards for
 *   the person, saved by Create, and never one of the incident's dates. No date is ever filled in that the manager did
 *   not give;
 * - a ready card with no Create button says what it waits for (create_not_offered), the card record keeps why, and a reply
 *   with no Create button on screen never sends the manager to it (`no-create-reply.ts`);
 * - "Create a form from this conversation" finds this chat's latest card not yet created, not only the last reply's.
 * Off, as before.
 */
export function followUpAnswerKeepsCreateEnabled(): boolean {
  return envFlag("FOLLOW_UP_ANSWER_KEEPS_CREATE_ENABLED");
}

/**
 * CONFIRMED_SPELLING_IS_THIS_PERSON_ENABLED (a Training Salon Director's exit-form chat, 16–17 Dec 2026; default off; QA
 * flips it; same flag in both apps). The manager's first message typed the person's surname one letter off, gave every
 * fact (last day, notice, rehire, "No payroll deducation.") and named herself, a roster person, as the one notice was
 * given to. The app asked "Did you mean <P>?", she said "Yes", and the card that followed had no payroll answer, no last
 * day and no rehire line: the first message was read as the other roster person's turn, because the confirmed spelling
 * was not taken as naming <P> there (the request's own turns, request_evidence and the payroll/level evidence checks).
 * Sunny then asked her to say "no payroll deduct" again. On: a spelling the manager confirmed as this roster person in this
 * chat's own Did-you-mean names this person in every one of those checks, as a recorded name correction already does
 * (`agent-loop/tools.ts`). Another roster person named in that turn is a party to it, not its owner. Off, as before.
 */
export function confirmedSpellingIsThisPersonEnabled(): boolean {
  return envFlag("CONFIRMED_SPELLING_IS_THIS_PERSON_ENABLED");
}

/**
 * POLICY_SECTION_WHOLE_ENABLED (a Salon Director's note to HR on a Corrective Action, 16 Dec 2026: "Policy was cut off by
 * ask sunny, I copy and pasted."; default off; QA flips it; same flag in both apps). Direct policy was read from the one
 * chunk that carries the section's heading, so the Standards of Conduct (four chunks in the pinned manual) was quoted as
 * its opening rule and one list item, or, on a loop card's Create, as one bullet with none of the rule. On: the section is
 * read through the chunks that continue it, quoted whole when it fits, and a long list as its opening rule, the items that
 * fit the account and its closing sentence, never ending inside the list (`forms/section-quote.ts`). Off, as before.
 */
export function policySectionWholeEnabled(): boolean {
  return envFlag("POLICY_SECTION_WHOLE_ENABLED");
}
