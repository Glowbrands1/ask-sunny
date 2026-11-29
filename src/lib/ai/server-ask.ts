import "server-only";

import { withPlanStepsTurn, turnPlanSteps } from "./plan-steps-turn";
import { besideManualGrounding, besideManualRows, fullManualKeepsRetrieval, startBesideSearch } from "./full-manual-keeps-retrieval";
import {
  statedPlanStepsEnabled,
  chatDataToolsEnabled,
  chatParallelLoadsEnabled,
  chatParallelRewriteEnabled,
  chatMemoryEnabled,
  chatStyleRulesEnabled,
  deadEndSaysWhereEnabled,
  chatTraceEnabled,
  fieldAccuracyEnabled,
  fewShotExamplesEnabled,
  formToolsEnabled,
  hybridSearchEnabled,
  groundedEntitiesEnabled,
  intentExtractionEnabled,
  longContextEnabled,
  policyCitationEnabled,
  secondFormEnabled,
  priorCoachingOptionalEnabled,
  queryRewriteEnabled,
  followupNewTopicRetrievalEnabled,
  retrievalRecallEnabled,
  promptCacheEnabled,
  currentManualScopeEnabled,
  manualSectionDedupeEnabled,
  attendancePolicyCitationEnabled,
  policyPageRequiredEnabled,
  unifiedAuthorityOrderEnabled,
  selfCheckEnabled,
  slotRetentionEnabled,
  manualTopicPinEnabled,
  fullManualContextEnabled,
  frameworkGeneralSectionsEnabled,
  reformatKeepsSourcesEnabled,
  formFullRemapEnabled,
  crossChatReplyGuardEnabled,
  formsOnFileDateRangeEnabled,
  manualNegatedListNoteEnabled,
  remapIncidentFixEnabled,
  questionNotFormEnabled,
  googleReviewsInChatEnabled,
  typoReadingCopyEnabled,
  caSalesPolicyEnabled,
  cardPolicyOwnRequestEnabled,
  pastFormsBeforeLibraryEnabled,
  outOfDateIsTheProposalEnabled,
  generalAdviceEnabled,
} from "@/lib/config/chat-quality-flags";
import { CLAUDE_MAX_TOKENS, RETRIEVAL } from "@/lib/config/models";
import { approvedManualConfirmed, manualDisplayTitle } from "@/lib/forms/official-policy-manual";
import { MissingConfigurationError, liveReadiness } from "@/lib/config/server-env";
import { ACTIVE_BRAND } from "@/lib/brand";
import { activePermissionMatrix, hasPermission } from "@/lib/permissions";
import { markStage } from "./chat-stage-timings";
import { held, startedFor } from "./held-promise";
import { proposeFormForTurn, suggestFormsForTurn, type ChatActor } from "./form-proposal";
import { acceptedCaOffer, acceptedCaOfferTurn, caOfferLine, withCaOffer } from "./ca-offer";
import { remapFormTurn, remapShouldRun, type FormRemapSlots } from "./form-full-remap";
import { cardPolicyTurns } from "./card-policy-request";
import { priorShorthand, requestScopedHistory } from "./remap-incident";
import { historyForRemap } from "./form-remap-scope";
import { withRemapDraftSources } from "./remap-draft-sources";
import { loadScopedRoster } from "@/lib/forms/employee-roster";
import type { RosterEmployee } from "@/lib/forms/employee-match";
import { answersFormClarification } from "@/lib/forms/form-clarification";
import {
  answerInventoryQuestion,
  answerRegisterClarification,
  buildFormInventoryBlock,
} from "./form-answers";
import {
  detectInventoryQuestion,
  type InventoryQuestion,
} from "@/lib/forms/inventory-question";
import {
  isEllipticalRegisterReference,
  resolveRegisterAnchor,
} from "@/lib/forms/register-anchor";
import { detectTemplateIntent } from "@/lib/forms/template-intent";
import { buildFormInventory, publishedEntries } from "@/lib/forms/inventory";
import { listTemplateSummaries, type TemplateSummary } from "@/lib/forms/repository";
import { isFormListQuestion, isFormRangeQuestion, isFormRecordsQuestion, loadFormRecords } from "@/lib/forms/chat-form-records";
import { extractEmployeeNames } from "@/lib/forms/proposal";
import { asksHistoryFirstAdvice } from "@/lib/ai/coaching-how-to";
import { namesAPerson } from "@/lib/forms/names-a-person";
import { withRosterOnlyNames } from "@/lib/forms/roster-only-names";
import { priorFormsReadingForChat } from "@/lib/forms/prior-forms";
import { applyOptionalPriorCoaching } from "./prior-coaching-optional";
import { priorCoachingManagerText } from "./prior-coaching-denial";
import { withMappedPolicy } from "./violation-policy";
import { manualScopeFetchLimit, scopeToCurrentManual } from "@/lib/knowledge/current-manual-scope";
import {
  expandPolicyQuery,
  isCaOrPolicyQuestion,
  manualTopicSectionsForTurn,
  orderPolicyRetrieval,
  pinManualTopic,
  topicPinPolicyNote,
} from "@/lib/knowledge/policy-retrieval";
import { matchHybridKnowledge } from "@/lib/knowledge/hybrid-match";
import { readRowsForBrand } from "@/lib/knowledge/brand-rows";
import { matchRecallKnowledge } from "@/lib/knowledge/recall-match";
import { SupabaseKnowledgeProvider } from "@/lib/knowledge/providers/supabase";
import {
  DAILY_STATS_INTERPRETATION_FRAMEWORK,
  EMPLOYEE_PERFORMANCE_FRAMEWORK,
  PERFORMANCE_MANAGEMENT_FRAMEWORK,
} from "@/lib/knowledge/document-roles";
import {
  FRAMEWORK_UNAVAILABLE_MESSAGE,
  PERFORMANCE_MANAGEMENT_FRAMEWORK_UNAVAILABLE_MESSAGE,
  type RoleGroundingResult,
} from "@/lib/knowledge/role-grounding";
import { isFrameworkAvailable } from "@/lib/knowledge/framework-availability";
import { rowToCitation, type MatchedChunkRow } from "@/lib/knowledge/mappers";
import { shownCitations } from "@/lib/knowledge/empty-card-drop";
import { loadEmployeeFacts } from "@/lib/reporting/read/employee-facts";
import { recallPeople } from "@/lib/chat/person-memory-store";
import {
  asksAboutRecords,
  CROSS_CHAT_NEUTRAL_REPLY,
  refersBack,
  withoutCrossChatClaims,
  type CrossChatCheck,
} from "@/lib/chat/cross-chat-guard";
import { assembleGrounding } from "./grounding-assembly";
import { classifyEmployeePerformanceIntent } from "./employee-performance-gate";
import { isDailyStatsQuestion } from "./daily-stats-gate";
import { onTopicCards } from "./on-topic-sources";
import { classifyPerformanceManagementIntent } from "./performance-management-gate";
import {
  buildPolicyManualNote,
  namesOfficialPolicyManual,
  selectPolicyManualCoverage,
} from "./policy-manual-coverage";
import { loadReportBriefing } from "@/lib/reporting/read/report-briefing";
import { resolveScopeFor } from "@/lib/reporting/scope/server";
import { routeReportFamilies } from "@/lib/reporting/read/family-routing";
import type { ReportFamilyId } from "@/lib/reporting/read/report-families";
import type { SourceCitation } from "@/types";
import { callClaude } from "./call-claude";
import { loadChatDataBlock } from "./chat-data-tools";
import { loadGoogleReviewsChatBlock } from "./google-reviews-chat-read";
import { prepareLongContext } from "./long-context-claude";
import { formCommandBypassesSearch, routeUnderstoodFormTurn } from "./form-tool-route";
import { understandFormTurn } from "./form-tool-understand";
import { attachFormTurnSources, statedManualHeading } from "./form-card-slots";
import { prepareProposalQuestion } from "./proposal-question";
import { applyIntentExtraction } from "./intent-extraction";
import { isQuestionNotForm } from "./question-not-form";
import { promoteSeparateForm } from "./second-form";
import { fewShotBlock } from "./few-shot-examples";
import { manualHeadingQuery, rewriteToManualTerms } from "./query-rewrite-claude";
import { guardReply } from "./self-check-run";
import { finishChatTrace, openChatTrace, redactTraceText } from "./chat-trace";
import { groundingWithoutCachedManual } from "./prompt-cache";
import { withManualReadingNotes } from "./manual-reading-notes";
import {
  applyFullManualAnswer,
  FULL_MANUAL_GROUNDING_NOTE,
  isPolicyAnswerQuestion,
  type AssembledManual,
} from "./full-manual-context";
import { loadFullManualContext } from "./full-manual-load";
import { earlierAnsweredTurn, isReformatTurn, keepEarlierSources } from "./reformat-turn";
import { applyQuietQuality } from "./quiet-quality";
import { noteTraceOutcome } from "./trace-outcome";
import { chatTraceDraft, updateChatTrace } from "./chat-trace-store";
import { expandGlossaryQuery } from "./glossary";
import { glossaryBlock } from "./chat-glossary";
import { followUpOwnQuery } from "./query-rewrite";
import { augmentIntakeQuestion } from "./intake-augment";
import { factsVisibleInConversation, formatRecalledMemory, memoryCue } from "./chat-memory";
import { describedAttendanceKeys } from "@/lib/forms/ca-policy";
import { mayDescribeSection } from "@/lib/forms/named-policy-section";
import { pinnedManualBlock } from "./policy-citation-fields";
import { deliverFormProposal } from "./grounded-turn";
import { withJobTitleCase, withJobTitleFromWords, withJobTitleReadBackCase, withSpelledOutTitle } from "./job-title-from-words";
import { withTerseSlots } from "./terse-slots";
import { withCaWhatHappened, withCoachingWhatHappened } from "./ca-what-happened";
import { withCardPolicyPlanOnly } from "./card-policy-plan-only";
import { cardRequestTurn, listPolicyOnCard, withPolicyListedAtCreate } from "./list-policy-ask";
import { withoutNoAccountAppPolicy } from "./no-account-policy-line";
import { cardMetaTurn } from "./card-meta-turn";
import { withFirstNameAsk } from "./first-name-ask";
import { withStarterFollowUp } from "./starter-follow-up";
import { withUnknownNameAsk } from "./unknown-name-ask";
import { withExitOtherPersonNotOffered } from "./exit-other-person";
import { withoutLetterSigner } from "./letter-signer";
import { withCarriedPersonNotice } from "./carried-person-notice";
import { withFirstNameAnswerFor, withFirstNameSuggestFor } from "./first-name-suggest";
import { withAmountUnknownAck } from "./amount-unknown-ack";
import { withOutOfScopePlace } from "./out-of-scope-place";
import { withOwnPlace } from "./keeps-own-place";
import { withFormTypeSwitch, withSwitchNote, withSwitchSources } from "./form-type-switch";
import { withUnreadDateAsk } from "./unread-date-ask";
import { withStatedAmount } from "./amount-answer-saved";
import { withTerminationStated } from "./termination-stated";
import { withWarningLevelFromClause } from "./warning-level-clause";
import { recallMemory, rememberFact } from "./chat-memory-store";
import { normalizeForChat } from "./message-normalize-claude";
import { AiError } from "./errors";
import {
  buildGroundingBlock,
  buildSystemPrompt,
  extractUsedMarkers,
  stripMarkers,
  isCoachingFrameworkTitle,
  withGeneralAdviceRule,
  type GroundingChunk,
} from "./prompts";
import { ASKS_FOR_WRITING, generalAdviceVerdict, restrictedTopic, settledGeneralAdvice, settledGeneralPractice } from "./general-advice";
import { retrievalQueryFor } from "./retrieval-query";
import { slotOnlyRetrievalTopic } from "./slot-only-turn";
import { carriedPolicyTopic } from "./policy-carry-retrieval";
import { appPasswordHelpFor } from "./app-password-help";
import { redactSensitiveDefaults, withoutSensitiveDefaults } from "./sensitive-defaults";
import { withoutSharedSourceClaims } from "./sources-not-shared";
import { withNameBeforeTitle } from "./name-before-title";
import { withTypoReadingCopy } from "./typo-reading-copy";
import { protectedNameWords } from "./typo-name-words";
import type { AskRequest, AskResponse } from "./types";
import { keepManagerActionPlan } from "./manager-action-plan-reply";
import { withManagerNameGuard, withManagerNameRule } from "./manager-name-guard";
import { withoutReportTurnsForForm } from "./report-turns";
import { withReplyMatchesCard } from "./reply-matches-card";
import { acceptedNextFormOffer, withEachPersonsForm, withTwoFormsOwnPerson } from "./two-forms-own-person";
import { withTitleOfTheEmployee } from "./title-of-the-employee";
import { withoutSourceMarkers, withoutSourceNotes } from "@/lib/ai/source-note";
import { asksWhatOutOfDateMeans, cardTurn, outOfDateAnswer } from "@/lib/ai/out-of-date-is-the-proposal";
import { withUnderPerformanceExplained } from "./under-performance-explained";

/**
 * THE GROUNDED ANSWER PATH — server-side, and only server-side.
 *
 *   question
 *     -> embed the question            (SupabaseEmbeddingProvider)
 *     -> retrieve top-k chunks         (match_knowledge_chunks / pgvector)
 *     -> answer from the FORMS LIBRARY  (inventory / proposal gates, first)
 *     -> pin mandatory role sections   (fetchRoleGrounding, when relevant)
 *     -> route to report families      (routeReportFamilies)
 *     -> REFUSE if a required role is unhealthy      <- no model call at all
 *     -> merge into one ordered set    (assembleGrounding)
 *     -> build grounding context       (buildGroundingBlock)
 *     -> attach report figures         (loadReportBriefing, when relevant)
 *     -> attach employee figures       (loadEmployeeFacts, when relevant)
 *     -> Claude                        (Anthropic SDK, server-side)
 *     -> AskResponse + SourceCitation[]
 *
 * TWO KINDS OF GROUNDING ON ONE PIPELINE. Retrieved documents answer "what is
 * the policy"; the ingested Bed Usage and Spa reports answer "what happened
 * last month". They are different sources with different rules — a document is
 * cited by marker, a figure is cited by reporting period — so they arrive as
 * two blocks and the system prompt states the rules for each. There is
 * deliberately no second model call, no second retrieval step and no separate
 * "analytics assistant": one question, one answer, one place where the rules
 * about what Sunny may assert are written down.
 *
 * THE REPORT BLOCK IS ATTACHED ONLY WHEN THE QUESTION ASKS FOR IT, and it
 * carries only the FAMILIES the question needs — Sales Totals for a daily
 * question, the traffic report as well when somebody asks why Spa is weak. That
 * routing is a keyword gate rather than a classifier; `read/family-routing.ts`
 * says why, and which way it is biased.
 *
 * A FAMILY THAT WAS ASKED FOR AND HAS NO DELIVERY IS NAMED IN THE BLOCK, and
 * that is not a nicety: an answer assembled from the reports that did load,
 * silent about the one that did not, is the most confident wrong answer this
 * pipeline can produce.
 *
 * SOME DOCUMENTS ARE REASONING RATHER THAN EVIDENCE, and those are not left to
 * similarity. Three of them, and any combination can apply to one question:
 *
 *   EMPLOYEE PERFORMANCE FRAMEWORK   pinned for a question about an
 *                                    individual's performance. Carries the
 *                                    escalation limits. FAILS CLOSED.
 *
 *   PERFORMANCE MANAGEMENT FRAMEWORK pinned for a question about the
 *                                    corrective-action progression. Carries the
 *                                    ladder and the leadership escalation rule.
 *                                    FAILS CLOSED.
 *
 *   DAILY STATS INTERPRETATION       pinned for a daily operational or
 *   FRAMEWORK                        manager-performance question. Carries the
 *                                    prioritisation contract and the answer
 *                                    shape. DEGRADES, loudly.
 *
 * Both arrive in the SAME company knowledge block with real markers and real
 * citations — so Sunny can cite them and a manager can open them, while
 * inclusion no longer depends on whether one of a document's many chunks
 * happened to rank. "What should I coach today?" is two of those classes at
 * once and pins both; "Sarah has not improved after coaching, what now?" is the
 * employee framework and the progression together. The two failure policies are argued where the second read
 * happens, below. See `knowledge/document-roles.ts` for how a document is
 * identified and `grounding-assembly.ts` for the budgets.
 *
 * A MANDATORY SOURCE THAT CANNOT BE GUARANTEED STOPS THE TURN. If either
 * fail-closed framework is missing, ambiguous, unreadable or has lost one of its
 * required rule groups, this returns that framework's refusal and never calls
 * the model — because an employee-performance answer without the escalation
 * limits, or a corrective-action answer without the company's own sequence, is
 * exactly the answer nobody wants, and either would be indistinguishable from a
 * good one.
 *
 * Two properties this function is written to guarantee:
 *
 *   1. Citations are built from RETRIEVED ROWS, never from model output. The
 *      model chooses which of the numbered sources it used; the server decides
 *      what those numbers mean. A fabricated title or page number has no path
 *      into a SourceCitation.
 *
 *   2. Nothing here falls back to MockAIProvider. If configuration is missing
 *      or a service fails, this throws AiError and the route says so.
 *
 * @param actor The AUTHORIZED caller — role and scope, from the route's
 *   `authorizeRequest` context. A separate parameter from `request`, which is
 *   parsed from the request body: a caller must never be able to assert its own
 *   role or its own salon assignment.
 * @param memory Whose earlier conversations may be recalled — the validated
 *   session's subject, from the route. Omitted, nothing is recalled.
 */
export async function answerQuestion(
  asked: AskRequest,
  actor: ChatActor,
  memory: { memoryOwnerId?: string } = {},
): Promise<AskResponse> {
  // OUT_OF_DATE_IS_THE_PROPOSAL_ENABLED: "what does out of date mean" in a form chat is about the card (ai/out-of-date-is-the-proposal.ts).
  const outOfDateTurn = outOfDateIsTheProposalEnabled() && asksWhatOutOfDateMeans(asked) ? cardTurn(asked) : null;
  if (outOfDateTurn) return outOfDateAnswer(await answerQuestion(outOfDateTurn, actor, memory));
  // CREATE_COMMAND_POINTS_TO_CARD_ENABLED / CARD_COMPLAINT_NOT_ACCOUNT_ENABLED: "create it" or "this proposal is out of
  // date" with only a card open is about the card: kept as it was, answered in one line (`ai/card-meta-turn.ts`).
  const aboutTheCard = cardMetaTurn(asked);
  if (aboutTheCard) return aboutTheCard.card ?? aboutTheCard.answer(await answerQuestion({ ...asked, question: aboutTheCard.from }, actor, memory));
  // REPORT_NAME_NOT_A_PERSON_ENABLED: a form is never built from a question about a report. See `report-turns.ts`.
  // CA_SALES_POLICY_ENABLED: "yes" to the Corrective Action offer is the request it offered (`ca-offer.ts`). Off, unchanged.
  // TWO_FORMS_EACH_PERSON_ENABLED: "yes" to "Do you want a <form> for <B> next?" is that request (`ai/two-forms-own-person.ts`). Off, unchanged.
  const nextForm = acceptedNextFormOffer({ question: asked.question, history: asked.history });
  if (nextForm) asked = { ...asked, question: nextForm };
  const accepted = acceptedCaOffer({ question: asked.question, history: asked.history });
  /*
   * CA_OFFER_KEEPS_ACCOUNT_ENABLED: the accepted yes is first answered as the
   * turn the offer answered — her own words, asked for as a Corrective Action
   * Form — so the card's account is never the rewritten request sentence
   * (QA's MSB case M5). When her turn alone makes no card (the offer followed
   * words with no account), the yes is the employee the offer named, as the
   * answer to a Corrective Action Form: still no sentence of the app's, so
   * the card asks for what happened or shows only her words (and only if that
   * makes no card either, the request as before). Off, the request as before.
   */
  const kept = accepted ? acceptedCaOfferTurn({ question: asked.question, history: asked.history }) : null;
  const plain = withoutReportTurnsForForm(accepted ? { ...asked, question: accepted } : asked);
  let request = kept
    ? withoutReportTurnsForForm({
        ...asked,
        question: kept.account.content,
        questionMessageId: kept.account.id ?? asked.questionMessageId,
        history: kept.history,
        continueProposalTemplateKey: kept.templateKey,
      })
    : plain;
  /*
   * APP_PASSWORD_HELP_ENABLED: "I forgot my password" is answered about this
   * app's own sign-in, the "Forgot your password?" link (QA and Pau, 25 Oct
   * 2026). SENSITIVE_DEFAULTS_REDACT_ENABLED: no reply or cited excerpt ever
   * repeats a default password format or SSN digits (QA P0). Off, both are
   * the turn as before.
   */
  const passwordHelp = appPasswordHelpFor(request.question, request.history);
  if (passwordHelp) {
    return { content: passwordHelp, citations: [], coverage: "grounded", recommendedVideoIds: [] };
  }
  // TITLE_OF_THE_EMPLOYEE_ENABLED: a title the manager attached to another named person is never the card's (`ai/title-of-the-employee.ts`).
  // UNDER_PERFORMANCE_EXPLAINED_ENABLED: Under Performance asked for, the Standards of Conduct cited: the reply says why (`ai/under-performance-explained.ts`).
  // SOURCE_NOTE_GUARD_ENABLED: no bare source marker ("[S1]", "[S12, S14]") reaches the reply on any path (`ai/source-note.ts`).
  const answer = async (turn: AskRequest) => {
    const explained = withUnderPerformanceExplained(
      withTitleOfTheEmployee(withoutSensitiveDefaults(await answerQuestionChecked(turn, actor, memory), turn.question), turn),
      turn,
    );
    return { ...explained, content: withoutSourceMarkers(explained.content) };
  };
  const original = request;
  let answered = await answer(request);
  const fallbacks = kept ? [withoutReportTurnsForForm({ ...asked, question: kept.employee, continueProposalTemplateKey: kept.templateKey }), plain] : [];
  for (const next of fallbacks) {
    if (madeCard(answered)) break;
    request = next;
    answered = await answer(request);
  }
  // TWO_FORMS_OWN_PERSON_ENABLED: two forms asked for in one message never put the other form's person on this card (`ai/two-forms-own-person.ts`); read on the manager's own message.
  answered = withTwoFormsOwnPerson(answered, original);
  // TWO_FORMS_EACH_PERSON_ENABLED: the card is its own clause's person, answered again from that clause if need be, and each other request with its person is offered (`ai/two-forms-own-person.ts`).
  answered = await withEachPersonsForm(answered, original, answer);
  // CARRIED_PERSON_NOTICE_ENABLED: a card whose person the manager last named before their last six turns says so (`ai/carried-person-notice.ts`).
  answered = withCarriedPersonNotice(answered, original);
  /*
   * CA_SALES_POLICY_ENABLED: a reply about a policy and an employee the roster
   * recognises ends with ONE offer to start a Corrective Action citing that
   * policy, on whichever path answered; a menu offering the Corrective Action
   * Form is replaced by it. Nothing is made until the manager says yes (Pau,
   * 4 Nov 2026; QA's live traces). Off, nothing is read or added.
   */
  // FORM_NAME_FROM_ROSTER_ENABLED, last on every return: only roster people are the employee or a choice (`forms/roster-only-names.ts`).
  // REPLY_MATCHES_CARD_ENABLED, the very last step on both returns: the reply agrees with the finished card (`ai/reply-matches-card.ts`).
  // EXIT_OTHER_PERSON_NOT_SUBJECT_ENABLED: the letter's other person ("your Salon Director, <B>") is never offered as the exit form's subject (`ai/exit-other-person.ts`).
  answered = withExitOtherPersonNotOffered(answered, original);
  if (!caSalesPolicyEnabled()) return withReplyMatchesCard(withRosterOnlyNames(answered));
  let roster: Awaited<ReturnType<typeof loadScopedRoster>> = [];
  try {
    roster = await loadScopedRoster(actor.scope);
  } catch {
    roster = [];
  }
  const offer = caOfferLine({
    history: request.history,
    question: request.question,
    questionMessageId: request.questionMessageId,
    roster,
  });
  return withReplyMatchesCard(withRosterOnlyNames(withCaOffer(answered, offer)));
}

/** A reply that made, changed or opened a form: the accepted offer's card (CA_OFFER_KEEPS_ACCOUNT_ENABLED). */
function madeCard(response: AskResponse): boolean {
  return Boolean(response.formProposal || response.formUpdate || response.formOpened);
}

async function answerQuestionChecked(
  request: AskRequest,
  actor: ChatActor,
  memory: { memoryOwnerId?: string },
): Promise<AskResponse> {
  const produce = async () => {
    // TERSE_SLOT_READ_ENABLED: a terse "ca …" line is read as the long form.
    // NAME_BEFORE_TITLE_ENABLED: a two-word name right before a job title is the name.
    // TYPO_READING_COPY_ENABLED: "coahed", "amont", "Manger" are read as the words they can only be; names never.
    const names = typoReadingCopyEnabled() ? await protectedNameWords() : new Set<string>();
    // FORM_TYPE_SWITCH_ENABLED: "change to coaching" with the card open switches it to the other form.
    // FIRST_NAME_SUGGEST_ENABLED: "yes" to "Is this for **Quinn Marlowe**?" is read as that name.
    const turnRequest = withFormTypeSwitch(withTerseSlots(withNameBeforeTitle(withTypoReadingCopy(await withFirstNameAnswerFor(request, actor), names))));
    /*
     * STATED_PLAN_STEPS_ENABLED (Pau via QA, 20 Nov 2026, f062): the turn keeps the plan steps its intent reader kept, and a
     * Corrective Action card built this turn carries them (`planSteps`); Create adds them to the plan. Off, as before.
     */
    const response = statedPlanStepsEnabled()
      ? await withPlanStepsTurn(async () => {
          const answered = await answerQuestionUntraced(turnRequest, actor, memory);
          const steps = turnPlanSteps();
          return answered.formProposal?.templateKey === "dpoa" && steps.length > 0 ? { ...answered, formProposal: { ...answered.formProposal, planSteps: steps } } : answered;
        })
      : await answerQuestionUntraced(turnRequest, actor, memory);
    noteTraceOutcome(response);
    // Last on every path, after the reply check too: the Action Plan is the manager's or none.
    // CA_ASKS_WHAT_HAPPENED_ENABLED: a Corrective Action card with no account asks what happened.
    // NO_ACCOUNT_NO_APP_POLICY_ENABLED: that card cites no policy (no Policy line read from the request, no citation, no named plan).
    // COACHING_ASKS_WHAT_HAPPENED_ENABLED: a Coaching Form card with no account asks what happened, never "Everything I need is here" (sf-s27).
    // JOB_TITLE_FROM_WORDS_ENABLED: an empty Job Title takes the title the manager typed; JOB_TITLE_CASE_ENABLED: in title case.
    // WARNING_LEVEL_AND_CLAUSE_ENABLED: "this should be a written and note a verbal ca was given …" states written.
    // FIRST_NAME_ASK_ENABLED: "Is this for ivy? Tell me her full name.", never the same question twice.
    // UNREAD_DATE_ASK_ENABLED: "last tuesday" the reader could not read is asked about, never dated today in silence.
    // AMOUNT_ANSWER_SAVED_ENABLED: "$25" after the amount question is the amount.
    // AMOUNT_UNKNOWN_ACK_ENABLED: "i dont know the amount" is answered, not met with the card alone.
    // OUT_OF_SCOPE_PLACE_SAID_ENABLED: "Salon: KS Lawrence." from a manager not assigned there is told so.
    // FORM_TYPE_SWITCH_AFTER_CREATE_NOTE_ENABLED: the form already created is said to stay as it is.
    // FIRST_NAME_SUGGEST_ENABLED: a first name alone is asked about from the manager's own roster.
    // MANAGER_NAME_NOT_EMPLOYEE_ENABLED: last — the manager's own name is never the employee.
    // CARD_POLICY_PLAN_ONLY_ENABLED: the Action Plan and the sources name only the card's policy.
    // STARTER_FOLLOW_UP_EXAMPLE_ENABLED: outermost — a home starter's "who?" / "which issue?" carries one example answer.
    return withStarterFollowUp(withCardPolicyPlanOnly(withManagerNameGuard(keepManagerActionPlan(await withFirstNameSuggestFor(
      // OUT_OF_SCOPE_PLACE_KEEPS_OWN_ENABLED: the card goes back to the manager's own salon, or asks which.
      // FORM_TYPE_SWITCH: the switched card is drafted from the account, never from the switch turn.
      withSwitchSources(withSwitchNote(withOutOfScopePlace(withOwnPlace(withAmountUnknownAck(
        withUnreadDateAsk(
          withStatedAmount(
            // UNKNOWN_NAME_ASK_ENABLED: a typed name not on the directory is named back, never asked again in the same words.
            withUnknownNameAsk(
              withFirstNameAsk(
                // TERMINATION_STATED_TICKS_ENABLED: a termination the manager stated is the card's level, with the approval line.
                withTerminationStated(withWarningLevelFromClause(withSpelledOutTitle(withJobTitleReadBackCase(withJobTitleCase(withJobTitleFromWords(withCoachingWhatHappened(withoutNoAccountAppPolicy(withCaWhatHappened(await applyQuietQuality(response), request)), request), request)))), request), request),
                request,
              ),
              request,
            ),
            request,
          ),
          request,
        ),
        request,
      ), request, actor), request, actor), request, "Form Monitoring"), request),
      request,
      actor,
    ), request), request)), request);
  };
  // MANAGER_NAME_NOT_EMPLOYEE_ENABLED: last on every path — the manager's own name is never the employee.
  if (!chatTraceEnabled()) {
    if (!selfCheckEnabled()) return produce();
    return withManagerNameGuard(keepManagerActionPlan(await guardReply(await produce(), { request, actor }), request), request);
  }
  const draft = openChatTrace({
    conversationId: request.conversationId,
    messageId: request.questionMessageId,
    userId: actor.subject,
    originalQuery: request.question,
    formInProgress: Boolean(
      request.continueProposalTemplateKey || request.openForm || request.activeFormInstanceId,
    ),
  });
  // FORM_EDIT_TOOL_IN_STREAM_ENABLED: slots.form_edit, keys and reasons only.
  if (request.formEditTool) draft.formEdit = request.formEditTool.trace;
  const response = await finishChatTrace(draft, produce);
  if (!selfCheckEnabled()) return response;
  return withManagerNameGuard(keepManagerActionPlan(await guardReply(response, { request, actor }), request), request);
}

/**
 * The card is the form already open again (FORM_EDIT_TOOL_IN_STREAM_ENABLED):
 * its template, for the open form's employee or for nobody yet ("Who is this
 * form for?"). A card that names another person is a new request and stands.
 */
function reproposesOpenForm(answer: AskResponse, open: AskRequest["openForm"]): boolean {
  const card = answer.formProposal;
  if (!card || !open) return false;
  const fold = (value: string | null | undefined) => (value ?? "").trim().toLowerCase();
  return fold(card.templateName) === fold(open.templateName) && (fold(card.employeeName) === "" || fold(card.employeeName) === fold(open.employeeName));
}

/** A manager manual or another brand. Not a Sun Tan City policy source. */
const OTHER_MANUAL_TITLE =
  /\b(?:dm(?:\s+training)?\s+manuals?|salon director(?:'s)?\s+manuals?|buff city(?:\s+soap)?|crunch(?:\s+fitness)?)\b/i;

/**
 * Framework text that rode along with a policy answer.
 *
 * The policy citation is the printed page in the full manual. These notes
 * stay available for a coaching step, without an [S#] marker and without
 * being described as the only company document.
 */
function frameworkAside(chunks: readonly GroundingChunk[]): string {
  const kept = chunks.filter((chunk) => !OTHER_MANUAL_TITLE.test(chunk.documentTitle));
  if (kept.length === 0) return "";
  const rendered = kept.map((chunk) => `${chunk.documentTitle}\n${chunk.content}`).join("\n\n");
  return `COACHING FRAMEWORK\n\nThis is not the policy manual. Do not cite it with a page or an [S#] marker.\n\n${rendered}`;
}

async function answerQuestionUntraced(
  request: AskRequest,
  actor: ChatActor,
  memory: { memoryOwnerId?: string } = {},
): Promise<AskResponse> {
  markStage("trace_open");
  const readiness = liveReadiness();

  // Missing variables first: that is the ordinary "not set up yet" case, and it
  // is checked on `missing` rather than on `ready`, because `ready` is also
  // false when a value is present but wrong — which needs the other message.
  if (readiness.missing.length > 0) {
    throw new AiError(
      "not_configured",
      `Ask Sunny is running in live mode but is not fully configured. Missing: ${readiness.missing.join(", ")}.`,
      503,
      readiness.missing,
    );
  }

  // Then misconfigurations, which would otherwise let the app start and
  // misbehave: a privileged key in a NEXT_PUBLIC_ variable, a publishable key
  // where the secret key belongs, or an embedding width the column cannot hold.
  if (readiness.problems.length > 0) {
    throw new AiError("not_configured", readiness.problems.join(" "), 503);
  }

  /*
   * SLOTS, READ ONCE, BEFORE ANYTHING IS ASKED AGAIN.
   *
   * Off, this is skipped and the request below is the one the route parsed.
   * On, a slot is kept only when the roster, the salon list, or the manual
   * agrees, and a question goes out only for what is still missing.
   */
  const managerQuestion = request.question;
  /*
   * A QUESTION IS NEVER A FORM TURN (P0, live replay 25 Oct 2026). After an
   * answer that offered "a coaching form or a policy review", the slot reader
   * grounded those forms from the offer, and the next policy question came
   * back as "Which form did you mean?" or "Who is this Corrective Action Form
   * for?". A question skips the slot reader, the remap and the proposal and is
   * answered; an inventory question is still answered from the library, and
   * an open card is left as it was. A create or edit request, however it is
   * phrased, is not a question. See `question-not-form.ts`. Behind
   * QUESTION_NOT_FORM_ENABLED; off, every turn is routed as before.
   */
  // LIST_POLICY_IS_EDIT_ENABLED: "please list the policy" with only a card open is a card turn, never a question.
  const listPolicyCard = listPolicyOnCard(request);
  /* FORMS_ON_FILE_COUNTS_ENABLED (QA's f081): "list ca for the month" lists forms on file; it never starts a new form. */
  const listsForms = isFormListQuestion(request.question, request.context.todayIso);
  const askedQuestion = listsForms || (!listPolicyCard && questionNotFormEnabled() && isQuestionNotForm(request.question, request.history));
  let intentForm = false;
  /*
   * CHAT_PARALLEL_REWRITE_ENABLED (QA, 9 Nov 2026): the message normalizer (`normalizeForChat`, below) starts now, from
   * the turn as it is, alongside intent extraction instead of after it. Used only when extraction leaves the question and
   * the history as they were; otherwise it is called again from the extracted turn, as before.
   */
  const earlyHeard =
    chatParallelRewriteEnabled() && queryRewriteEnabled() && intentExtractionEnabled() && !askedQuestion
      ? startedFor(request, (turn) => normalizeForChat({ question: turn.question, history: turn.history }))
      : null;
  /*
   * CHAT_PARALLEL_REWRITE_ENABLED, second half (owner, 25 Nov 2026: Quick and Detailed took 12–20 s, about 1–2.7 s of it
   * the search rewrite's heading pick, run after the normalizer): the pick (`manualHeadingQuery`, a Haiku call that reads
   * only the question, the turns before it and the manual's headings) starts now, alongside intent extraction and the
   * normalizer. Used only for the same turn and salon scope (`sameTurn`); otherwise it runs again where it always ran.
   * Not started on a turn the rewrite skips (a slot-only answer, a carried policy topic). A turn that returns before the
   * rewrite (a form card) leaves the early pick unused: one Haiku call, like the normalizer's.
   */
  const earlyScope = request.scopeId;
  const earlyHeading =
    chatParallelRewriteEnabled() && queryRewriteEnabled() && !(slotOnlyRetrievalTopic(request.question, request.history) ?? carriedPolicyTopic(request.question, request.history))
      ? startedFor(request, (turn) => manualHeadingQuery({ question: turn.question, history: turn.history, scopeId: turn.scopeId }))
      : null;
  if (intentExtractionEnabled() && !askedQuestion) {
    markStage("intent_extraction");
    const prepared = await applyIntentExtraction({ request, actor });
    // A numbered choice (two people, two salons) still asks. The "I still
    // need …" list does not: it replaced the proposal card on every live
    // replay, including turns that had already given those slots.
    const clarificationText = prepared.clarification?.content ?? "";
    if (prepared.clarification && !clarificationText.startsWith("I still need")) {
      return prepared.clarification;
    }
    request = prepared.request;
    intentForm = prepared.formTurn || clarificationText.startsWith("I still need");
  }

  /* ------------------------------------------------------- form request -- */
  /*
   * WHICH FORM, WHO IT IS ABOUT AND WHICH SALON ARE NEVER CLAUDE'S TO DECIDE.
   *
   * This branch used to draft an employment document: it read half-filled
   * values back out of the previous assistant turn, defaulted the employee to
   * "Jane Kowalski" and the reason to repeated tardiness when the manager had
   * supplied neither, and handed the result to Create a Form pre-filled. Every
   * one of those defaults was a fact on somebody's record that nobody had
   * stated.
   *
   * It now PROPOSES: a validated template, whatever the manager actually said,
   * and a plain list of what is still missing. Nothing is written, and no value
   * is invented to fill a gap. See `lib/ai/form-proposal.ts`.
   */
  /*
   * ==========================================================================
   * THE LIBRARY IS THE AUTHORITY FOR ANYTHING ABOUT FORMS
   * ==========================================================================
   *
   * Two gates, and the ORDER of them is the fix for a real confusion: "Do we
   * have a coaching form?" used to reach `proposeFormForTurn`, which read the
   * template out of the sentence and offered to create a coaching record for an
   * employee nobody had named. A question about the library is answered from the
   * library; only a request for a form proposes one.
   *
   * BOTH DETECTORS ARE PURE AND CHEAP, and they run before anything is read, so
   * an ordinary policy question pays nothing for either. The library is only
   * fetched once one of them has something to say — or, further down, in
   * parallel with retrieval when neither has.
   */
  /*
   * CHAT_PARALLEL_LOADS_ENABLED (QA, 10 Nov 2026, live timings): the few-shot read needs only the question and the scope,
   * both final here, and was the one slow read left before the answer (1.1–2.8 s, alone: the reads it was started with
   * finish in 0–1 ms). It starts here, beside the normalizer and the query rewrite. A turn that returns before the answer
   * (a form proposal, a form understood) has made two database reads it does not use; no model call. Its rejection is
   * held until the await, as before.
   */
  const earlyFewShot =
    chatParallelLoadsEnabled() && fewShotExamplesEnabled() ? held(fewShotBlock({ question: request.question, scopeId: request.scopeId })) : null;
  // FULL_MANUAL_KEEPS_RETRIEVAL_ENABLED (QA, 10 Nov 2026): the search beside the manual overlaps the normalizer and the rewrite.
  const earlyBeside = startBesideSearch({
    question: request.question,
    history: request.history,
    openForm: request.openForm ?? null,
    scopeId: request.scopeId,
    formInProgress: Boolean(request.continueProposalTemplateKey || request.openForm || request.activeFormInstanceId),
    match: (query) => new SupabaseKnowledgeProvider().match(query),
  });
  markStage(earlyHeard?.reruns(request) ? "query_normalize_rerun" : "query_normalize");
  const heard = queryRewriteEnabled()
    ? await (earlyHeard?.take(request) ?? normalizeForChat({ question: request.question, history: request.history }))
    : null;
  const routingQuestion = heard?.routingText ?? request.question;
  updateChatTrace({
    originalQuery: request.question,
    rewrittenQuery: heard?.modelQuery ?? (heard ? heard.routingText : null),
    intent: heard?.intent ?? null,
    formInProgress: Boolean(
      request.continueProposalTemplateKey || request.openForm || request.activeFormInstanceId,
    ),
  });
  const libraryReading = detectInventoryQuestion(routingQuestion);
  const formReading = detectTemplateIntent(routingQuestion);
  /*
   * PAST_FORMS_BEFORE_LIBRARY_ENABLED (Pau, 5 Nov 2026, sf-s29): a message
   * the forms library would answer — a question about the library, or a form
   * named without asking to make one ("are there any coaching and ca's for
   * <name>" reads as the Corrective Action, not requested) — that names a
   * person or asks about forms already on file is answered from the forms on
   * file: the past-forms lookup below runs for it, and the library answer
   * steps aside. A request to make a form is never one of these.
   */
  const pastFormsFirst =
    pastFormsBeforeLibraryEnabled() &&
    (libraryReading.kind !== "none" || (formReading.kind === "corrective_action" && !formReading.requestedCreation)) &&
    // Only a message that names a person: a library question naming nobody keeps the library answer (`forms/names-a-person.ts`).
    namesAPerson(request.question);
  const detected: InventoryQuestion = pastFormsFirst ? { kind: "none" } : libraryReading;
  const spokenIntent: ReturnType<typeof detectTemplateIntent> = pastFormsFirst ? { kind: "none" } : formReading;

  /*
   * "I NEED TO FIND THOSE DOCUMENTS" IS ABOUT WHICHEVER REGISTER THE LAST TURN
   * NAMED.
   *
   * `detectInventoryQuestion` reads one sentence, and one sentence cannot say
   * whether "those documents" means the frameworks somebody was just shown or
   * the templates they were just listed. Both readings send the manager to a
   * different page.
   *
   * So an elliptical reference is resolved against the nearest turn that NAMED
   * a register, and the resolution can go three ways: keep the forms answer,
   * hand the turn to retrieval where the Knowledge Base lives, or - where the
   * antecedent named both - ask one short question instead of tossing a coin.
   *
   * See `register-anchor.ts` for why this is a bounded walk and not a
   * conversation-level memory of "we are talking about forms now".
   */
  const elliptical = isEllipticalRegisterReference(request.question);

  /*
   * ==========================================================================
   * ONE READ OF THE LIBRARY PER TURN — AND IT CANNOT TAKE THE ANSWER DOWN
   * ==========================================================================
   *
   * ONE READ, shared by every consumer below: the inventory answer, the
   * proposal, and the block the prompt is given. A second read could land the
   * other side of a publish, and then a card would offer a form the sentence
   * beside it said did not exist.
   *
   * SETTLED RATHER THAN AWAITED, because the two callers need opposite things
   * from a failure and the forms library is not a fail-closed source:
   *
   *   ON A FORMS TURN a failure is fatal. The question IS about the library, so
   *   answering it from anything else — a model's recollection of what forms a
   *   tanning company might have — is the whole failure being removed here. It
   *   raises, and the route reports it.
   *
   *   ON EVERY OTHER TURN a failure is survivable and must be survived. "What
   *   is the attendance policy?" has nothing to do with forms, and letting an
   *   outage in `form_templates` refuse every answer in the product would be a
   *   far worse regression than the one being fixed. The block is omitted and
   *   `hasFormsLibrary` goes false, so the prompt stops claiming to hold a
   *   complete list rather than holding a wrong one.
   *
   * The handler is attached AT CREATION so a rejection can never surface as an
   * unhandled rejection in the window before the block is assembled.
   */
  const summariesPromise = listTemplateSummaries().then(
    (rows) => ({ ok: true as const, rows }),
    (error: unknown) => ({ ok: false as const, error }),
  );

  /*
   * ==========================================================================
   * RESOLVING THE REFERENCE, AND WHY A LIBRARY OUTAGE DOES NOT BREAK IT
   * ==========================================================================
   *
   * The anchor walk needs the published template NAMES, because "the nearest
   * turn named a template" is not answerable from a list written in this file -
   * that list would go on resolving references to a form somebody retired last
   * month. So the library is read here, on a turn that might otherwise not have
   * needed it.
   *
   * A FAILED READ FALLS BACK TO THE UNRESOLVED BEHAVIOUR rather than raising.
   * "Where is this stored?" is not, on its face, a question about the forms
   * library, and letting an outage in `form_templates` refuse it would be the
   * regression this whole promise-settling arrangement exists to avoid.
   */
  /*
   * ONE PROVIDER FOR THE TURN. Constructed here rather than at the retrieval
   * step below because the forms branch can need a knowledge query of its own:
   * see `progressionAvailable`.
   */
  const knowledge = new SupabaseKnowledgeProvider();

  /** REMAP_INCIDENT_FIX_ENABLED: a later create request with its own incident starts a new form. */
  function formHistory(): AskRequest["history"] {
    return remapIncidentFixEnabled() ? requestScopedHistory(request.history, request.question) : request.history;
  }

  async function decorateFormAnswer(response: AskResponse): Promise<AskResponse> {
    const coachingOn = priorCoachingOptionalEnabled();
    const recallOn = retrievalRecallEnabled();
    // A form turn cites the manual section the account resolves. Policy
    // citation has its own flag. Intent extraction and grounded entities are
    // the flags that were on for the live replay, and a card from that path
    // still has to name the section and page.
    const citeOn =
      policyCitationEnabled() ||
      intentExtractionEnabled() ||
      groundedEntitiesEnabled() ||
      attendancePolicyCitationEnabled() ||
      policyPageRequiredEnabled();
    if (!coachingOn && !recallOn && !citeOn) return response;
    const turns = [
      ...formHistory().filter((turn) => turn.role === "user").map((turn) => turn.content),
      request.question,
    ];
    let content = response.content;
    let citations = response.citations;
    if (coachingOn) {
      content = applyOptionalPriorCoaching(content, {
        enabled: true,
        records: [],
        // PRIOR_COACHING_DENIAL_ENABLED: "There's no prior coaching on file." is not read as a note; off, as before.
        managerText: priorCoachingManagerText(turns, request.context.todayIso),
      });
    }
    if (recallOn || (citeOn && response.formProposal)) {
      try {
        const manual = await knowledge.fetchOfficialPolicyManual(ACTIVE_BRAND.knowledgeScopeId);
        if (manual.ok && recallOn) content = withMappedPolicy(content, turns, manual.chunks, true);
        if (manual.ok && citeOn && response.formProposal) {
          // CARD_POLICY_OWN_REQUEST_ENABLED: a card for <B> is not cited from <A>'s earlier request.
          const notes = (cardPolicyOwnRequestEnabled() ? cardPolicyTurns(turns, response.formProposal.employeeName) : turns).join("\n");
          const attached = attachFormTurnSources({
            content,
            citations,
            notes,
            turns,
            chunks: manual.chunks,
            documentId: manual.documentId,
            documentTitle: manual.documentTitle,
            documentCategory: manual.documentCategory,
            modelHeading: statedManualHeading(notes),
            attendanceCitation: attendancePolicyCitationEnabled(),
            pageRequired: policyPageRequiredEnabled(),
          });
          content = attached.content;
          citations = attached.citations;
        }
      } catch {
        // A manual read that fails leaves the proposal as the forms path wrote it.
      }
    }
    return content === response.content && citations === response.citations ? response : { ...response, content, citations };
  }

  let inventoryQuestion: InventoryQuestion = detected;
  if (elliptical) {
    const settled = await summariesPromise;
    if (settled.ok) {
      const anchor = resolveRegisterAnchor({
        history: request.history,
        /*
         * Published names only, and taken through `buildFormInventory` so the
         * definition of "published" is the one the rest of the product uses
         * rather than a second predicate written here. Role is not filtered:
         * a reference to a template this role cannot CREATE is still a
         * reference to a template.
         */
        templateNames: publishedEntries(buildFormInventory(settled.rows, actor)).map(
          (entry) => entry.name,
        ),
      });

      if (anchor.ambiguous) {
        return answerRegisterClarification({ named: anchor.named, role: actor.role });
      }
      if (anchor.register === "knowledge") {
        /*
         * THE ANTECEDENT WAS GUIDANCE, so this turn is not about the library at
         * all. Standing the forms answer down hands it to retrieval, which
         * answers where a knowledge document lives and cites it - the source
         * cards being the actual answer to "where are those documents".
         */
        inventoryQuestion = { kind: "none" };
      } else if (anchor.register === "forms" && inventoryQuestion.kind === "none") {
        /*
         * THE ANTECEDENT WAS TEMPLATES. "Is this under Operations?" carries no
         * library noun, so the one-sentence reader stood down; the anchor says
         * it is asking where the forms are, and that has a definite answer.
         */
        inventoryQuestion = { kind: "location" };
      }
    }
  }

  const separateLead = secondFormEnabled() ? promoteSeparateForm(managerQuestion) : null;
  const formsTurn =
    inventoryQuestion.kind !== "none" ||
    spokenIntent.kind !== "none" ||
    intentForm ||
    Boolean(separateLead) ||
    Boolean(request.continueProposalTemplateKey) ||
    // "The form", answering "coaching guidance, or a Coaching Form?".
    answersFormClarification(request.history, request.question);

  if (!heard) updateChatTrace({ intent: formsTurn ? "form" : "search" });

  if (formsTurn) {
    const settled = await summariesPromise;
    if (!settled.ok) {
      throw new AiError(
        "retrieval_failed",
        "The form library could not be read, so nothing was said about which forms exist. Nothing was answered from memory.",
        502,
      );
    }
    const summaries = settled.rows;

    const inventoryAnswer = answerInventoryQuestion({
      question: inventoryQuestion,
      inventory: buildFormInventory(summaries, actor),
      role: actor.role,
      /*
       * The template the sentence named, checked against the library by the
       * answer builder before it is used. A key a keyword suggested is not
       * proof that a published template answers to it — which is exactly the
       * case "do we have a role-play evaluation?" has to get right.
       */
      namedTemplateKey:
        spokenIntent.kind === "explicit" ? spokenIntent.templateKey : null,
    });
    if (inventoryAnswer) return inventoryAnswer;

    if (
      !askedQuestion &&
      formFullRemapEnabled() &&
      remapShouldRun({
        question: request.question,
        history: request.history,
        formsTurn,
        continueTemplateKey: request.continueProposalTemplateKey ?? null,
      })
    ) {
      let history: { id?: string; role: string; content: string }[] = request.history;
      let saved: Partial<FormRemapSlots> | null = null;
      if (actor.subject && request.conversationId) {
        try {
          const scoped = await historyForRemap({
            userId: actor.subject,
            conversationId: request.conversationId,
            history: request.history,
          });
          history = scoped.history;
          saved = scoped.saved;
        } catch {
          // A store miss keeps this request's own history. It does not read another chat.
          history = request.history;
        }
      }
      let people: RosterEmployee[] = [];
      try {
        people = await loadScopedRoster(actor.scope);
      } catch {
        people = [];
      }
      const remapped = await remapFormTurn({
        question: request.question,
        history,
        today: request.context.todayIso,
        continueTemplateKey: request.continueProposalTemplateKey ?? null,
        people,
        saved,
        // Read only with REMAP_INCIDENT_FIX_ENABLED on, so the card cites the section and page.
        policyManual: async () => {
          const manual = await knowledge.fetchOfficialPolicyManual(ACTIVE_BRAND.knowledgeScopeId);
          return manual.ok
            ? {
                documentId: manual.documentId,
                documentTitle: manual.documentTitle,
                documentCategory: manual.documentCategory ?? null,
                chunks: manual.chunks,
              }
            : null;
        },
      });
      // REMAP_DRAFT_SOURCES_ENABLED: the card names the turns its draft is written from.
      if (remapped) return withRemapDraftSources(remapped, request);
    }

    let manualRead: ReturnType<typeof knowledge.fetchOfficialPolicyManual> | null = null;
    const readManual = () => (manualRead ??= knowledge.fetchOfficialPolicyManual(ACTIVE_BRAND.knowledgeScopeId));
    markStage("form_proposal");
    const proposal = askedQuestion ? null : await deliverFormProposal({
      request: remapIncidentFixEnabled() ? { ...request, history: formHistory() } : request,
      actor,
      question: withPriorShorthand(
        prepareProposalQuestion(
          questionForProposal(
            // LIST_POLICY_IS_EDIT_ENABLED: the card is proposed again from the manager's last turn.
            proposalQuestion(separateLead, listPolicyCard ? cardRequestTurn(request) : heard ? routingQuestion : request.question, managerQuestion),
            remapIncidentFixEnabled() ? { ...request, history: formHistory() } : request,
          ),
        ),
      ),
      // LIST_POLICY_IS_EDIT_ENABLED: the card shows its policy line, or says the policy is listed on the draft at Create.
      decorate: listPolicyCard ? async (response) => withPolicyListedAtCreate(await decorateFormAnswer(response)) : decorateFormAnswer,
      propose: (question) => proposeFormForTurn({
      history: withPriorShorthandTurns(formHistory()),
      question,
      questionMessageId: request.questionMessageId,
      actor,
      continueTemplateKey: request.continueProposalTemplateKey,
      summaries,
      today: request.context.todayIso,
      /*
       * ==================================================================
       * THE FORMS ARE OURS TO STATE. THE PROGRESSION IS THE FRAMEWORK'S.
       * ==================================================================
       *
       * "Create a corrective action for Sarah" is answered with the approved
       * ladder and the form that records each rung. The forms half is read from
       * `form_templates` and is authoritative; the LADDER half is a map in a
       * source file, written from §2 of the Performance Management Framework —
       * and a map cannot know that §2 was re-issued.
       *
       * So the framework is resolved and the ladder is shown only if it
       * answered. A LAMBDA, not a value: this is the only request in the
       * product whose answer asserts the progression, and every other turn
       * through the proposal path would otherwise pay for a query it discards.
       *
       * A FAILURE IS UNAVAILABLE, not an error. The manager still gets the
       * forms list, which is the half that answers "which one do I need?". The
       * swallow that makes that true lives in `framework-availability.ts`, not
       * here: this file must stay free of error-swallowing around grounding,
       * and there is a structural test that says so.
       */
      progressionAvailable: () =>
        isFrameworkAvailable(
          knowledge,
          PERFORMANCE_MANAGEMENT_FRAMEWORK,
          ACTIVE_BRAND.knowledgeScopeId,
        ),
      /*
       * THE PINNED POLICY MANUAL, read only when a Corrective Action request
       * names a policy by a name the forms do not know ("violating visitors at
       * work policy"), or describes one where nothing else decides it
       * ("talking on her cell phone"), so the reply can name the manual's own
       * section. A
       * failure reads as no manual, and the proposal says so — that handling
       * is the proposal's (`namedPolicyFor`), not this file's.
       */
      policyManual: async () => {
        const manual = await readManual();
        return manual.ok ? manual.chunks : null;
      },
      /*
       * The JBA Policy Manual is the approved source whether it was tagged or
       * found by its name (Pau, 23 Oct 2026). The citation is still the
       * section and the printed page. One read serves both.
       */
      policyManualIdentity: async () => {
        const manual = await readManual();
        return manual.ok
          ? {
              title: manualDisplayTitle(manual.documentTitle),
              confirmed: approvedManualConfirmed(manual),
            }
          : null;
      },
      /*
       * THE EMPLOYEE'S FORMS ALREADY ON FILE, read only for a Corrective
       * Action so its history is read back before the form is created. See
       * `prior-forms.ts`.
       */
      priorFormsOnFile: (employeeName, locationId) => priorFormsReadingForChat(actor, employeeName, locationId),
    }),
    });
    // if (proposal) return proposal;
    /*
     * FORM_EDIT_TOOL_IN_STREAM_ENABLED (this app's half of Step 3): with
     * `edit_form` offered, a card for the form that is already open — the same
     * template, for the same employee or for nobody yet — is not this turn's
     * answer. The turn is
     * an edit of that draft (the chat route decided: a draft open, not a
     * question, a correction or a policy change), so it goes on to the main
     * call, which carries the tool. Without the offer, unchanged.
     */
    if (proposal && !(request.formEditTool?.offer && reproposesOpenForm(proposal, request.openForm))) return proposal;
  }

  /*
   * FORM COMMANDS THE PHRASE LIST MISSED. Off unless FORM_TOOLS_ENABLED.
   * A turn the existing detectors already claimed is left on that path.
   * A tool failure returns null and this falls through to retrieval.
   */
  if (formToolsEnabled() && !formsTurn) {
    // A question is answered, never read as a form command (`question-not-form.ts`).
    markStage("form_understand");
    const understood = askedQuestion ? null : await understandFormTurn({
      question: request.question,
      history: request.history,
      today: request.context.todayIso,
      openTemplateKey: request.continueProposalTemplateKey ?? null,
    });
    if (understood && formCommandBypassesSearch(understood)) {
      const settled = await summariesPromise;
      if (!settled.ok) {
        throw new AiError(
          "retrieval_failed",
          "The form library could not be read, so nothing was said about which forms exist. Nothing was answered from memory.",
          502,
        );
      }
      const summaries = settled.rows;
      let manualRead: ReturnType<typeof knowledge.fetchOfficialPolicyManual> | null = null;
      const readManual = () => (manualRead ??= knowledge.fetchOfficialPolicyManual(ACTIVE_BRAND.knowledgeScopeId));
      const routed = await routeUnderstoodFormTurn({
        reading: understood,
        question: request.question,
        history: request.history,
        today: request.context.todayIso,
        openTemplateKey: request.continueProposalTemplateKey ?? null,
        propose: (adjusted) =>
          deliverFormProposal({
            request,
            actor,
            question: prepareProposalQuestion(questionForProposal(adjusted.question, request)),
            decorate: decorateFormAnswer,
            propose: (question) => proposeFormForTurn({
            history: request.history,
            question,
            questionMessageId: request.questionMessageId,
            actor,
            continueTemplateKey: adjusted.continueTemplateKey,
            summaries,
            today: request.context.todayIso,
            progressionAvailable: () =>
              isFrameworkAvailable(
                knowledge,
                PERFORMANCE_MANAGEMENT_FRAMEWORK,
                ACTIVE_BRAND.knowledgeScopeId,
              ),
            policyManual: async () => {
              const manual = await readManual();
              return manual.ok ? manual.chunks : null;
            },
            policyManualIdentity: async () => {
              const manual = await readManual();
              return manual.ok
                ? {
                    title: manualDisplayTitle(manual.documentTitle),
                    confirmed: approvedManualConfirmed(manual),
                  }
                : null;
            },
            priorFormsOnFile: (employeeName, locationId) =>
              priorFormsReadingForChat(actor, employeeName, locationId),
          }),
          }),
      });
      // if (routed) return routed.response;
      if (routed) return routed.response;
    }
  }

  /* ------------------------------------------------------------ retrieve -- */

  /*
   * WHAT THIS MANAGER TOLD SUNNY BEFORE about the people this conversation
   * names — their own earlier conversations and the forms they filed, nobody
   * else's. Started here, after every forms branch has had its chance to
   * return, so a proposal never pays for it; it runs alongside retrieval and
   * never rejects. See `chat/person-memory-store.ts`.
   */
  /*
   * CROSS_CHAT_REPLY_GUARD_ENABLED: another chat is quoted only when the
   * manager refers back to one, and a name typed as a whole turn on its own
   * must be on this caller's roster. See `chat/cross-chat-guard.ts`.
   */
  const crossChatGuard = crossChatReplyGuardEnabled();
  const memoryPromise = memory.memoryOwnerId
    ? recallPeople({
        userId: memory.memoryOwnerId,
        question: request.question,
        history: request.history,
        conversationId: request.conversationId,
        userName: request.context.userName,
        todayIso: request.context.todayIso,
        ...(crossChatGuard
          ? { crossChatGuard: true, roster: () => loadScopedRoster(actor.scope) }
          : {}),
      })
    : Promise.resolve(null);

  /*
   * THE RETRIEVALS RUN TOGETHER. None depends on another and the briefing is
   * several queries of its own, so serialising them would add every one's
   * latency to the others for no benefit.
   *
   * WHICH REPORTS THIS QUESTION NEEDS. The question's own words route to
   * families — Sales Totals for a daily question, and the traffic report as
   * well when somebody asks why Spa is weak. A report context, set when the
   * manager pressed "Ask Sunny about this report" and carried forward on every
   * follow-up in that conversation, ALWAYS adds its own family: that is what
   * makes "why is #1 the biggest problem?" work, because the follow-up names no
   * report and the routing reads the question only.
   *
   * THE COMPANY IS NOT A PARAMETER HERE. `loadReportBriefing` defaults to the
   * authorized company and takes nothing from `request` but pointers at rows,
   * so no question, history entry, scope id or report context can widen which
   * company's figures are read. That is the same posture the dashboards have,
   * one layer up.
   */
  const routedFamilies = routeReportFamilies(request.question);
  const contextFamily = request.reportContext?.family ?? null;
  const families: ReportFamilyId[] = contextFamily
    ? [...new Set<ReportFamilyId>([contextFamily, ...routedFamilies])]
    : routedFamilies;

  const briefingPromise =
    families.length > 0
      ? loadReportBriefing({
          families,
          context: request.reportContext ?? null,
          /*
           * THE QUESTION, so "last month" and "year to date" resolve against
           * the periods this deployment actually holds rather than being
           * answered from the newest one silently.
           */
          question: request.question,
          /*
           * THE DAY BEING ASKED ABOUT, from `AskContext` — which the route
           * fills from the SERVER clock. It used to arrive from the browser as
           * a frozen prototype date, and a freshness comparison against that
           * would have reported every report as current forever.
           */
          today: request.context.todayIso,
          /*
           * ==================================================================
           * THE ACTOR'S SALONS, NOT THE REQUEST'S
           * ==================================================================
           *
           * From `actor`, which the route filled from `authorizeRequest` — a
           * validated session and `app_users`. Never from `request`, which is
           * parsed from the body: a caller must not be able to assert which
           * salons it may read, for the same reason it cannot assert its role.
           *
           * The 14 September review found the assistant returning all fifteen
           * salons to an account assigned to one, and named the fix: enforce
           * server-side on what may be RETRIEVED rather than on how the answer
           * is worded. This is that enforcement — the briefing's queries are
           * narrowed, so the unauthorized rows are never read.
           */
          scope: await resolveScopeFor(actor.scope),
        })
      : Promise.resolve(null);

  /*
   * MANDATORY GROUNDING, DECIDED BEFORE RETRIEVAL RUNS.
   *
   * An employee-performance question must be answered with the Employee
   * Performance Framework present, whether or not similarity would have chosen
   * it — measured against the live corpus, a coaching question phrased in the
   * Salon Coaching Guide's vocabulary retrieves ZERO framework chunks in its
   * top 14. See `knowledge/document-roles.ts`.
   *
   * Runs alongside retrieval and the briefing: three independent reads, so
   * serialising them would add each one's latency to the others for no reason.
   *
   * IT FAILS CLOSED, AND THAT IS THE POINT. This used to end in
   * `.catch(() => null)`, which made "the framework could not be read"
   * indistinguishable from "no framework was wanted" — so a coaching question
   * whose framework was missing, ambiguous or unreadable carried on to Claude
   * as an ORDINARY question, with the escalation guard absent and nothing
   * saying so. `fetchRoleGrounding` now returns a reason for every outcome and
   * there is no catch here to swallow it.
   */
  const intent = classifyEmployeePerformanceIntent({
    question: request.question,
    history: request.history,
  });
  const rolePromise: Promise<RoleGroundingResult | null> = intent.active
    ? knowledge.fetchRoleGrounding(EMPLOYEE_PERFORMANCE_FRAMEWORK, request.scopeId)
    : Promise.resolve(null);

  /*
   * ==========================================================================
   * THE DAILY STATS INTERPRETATION FRAMEWORK, ON THE SAME MACHINERY AND A
   * DIFFERENT FAILURE POLICY
   * ==========================================================================
   *
   * Same read, same rule-group completeness check, same discriminated result.
   * What differs is what happens when it is unhealthy, and the difference is
   * deliberate rather than an oversight:
   *
   *   THE EMPLOYEE PERFORMANCE FRAMEWORK FAILS CLOSED because its absence is
   *   DANGEROUS. It carries the guard against recommending discipline, an EPP
   *   or a DPOA on a metric alone. An answer produced without it can put a
   *   consequence on somebody's record that no observation supports, and it
   *   looks exactly like a good answer.
   *
   *   THE DAILY STATS FRAMEWORK DEGRADES because its absence is UNHELPFUL. It
   *   carries the prioritisation contract and the answer shape; without it
   *   Sunny gives a worse reading of the day, not an unsafe one — the
   *   consequence guards live in the other framework, which still fails closed
   *   on any turn that could reach one. Refusing here would mean a corpus that
   *   simply has not had this document uploaded — a fresh environment, a second
   *   brand — could not answer "what should I focus on today?" at all, which is
   *   the most common question in the product.
   *
   * IT IS NOT SILENT, THOUGH, AND THAT IS WHAT THE OLD `.catch(() => null)`
   * GOT WRONG. The failure is caught here so the answer can continue, and the
   * PROMPT IS TOLD which of the two frameworks actually arrived — see
   * `dailyStatsIncluded` below, which is read from the pinned document ids
   * rather than from this gate. A prompt that claimed "one of the numbered
   * sources is the Daily Stats Interpretation Framework" when none was pinned
   * would have the model pick the nearest thing and follow rules for a source
   * that is not there.
   */
  const wantsDailyStats = isDailyStatsQuestion(request.question);
  const dailyStatsPromise: Promise<RoleGroundingResult | null> = wantsDailyStats
    ? knowledge.fetchRoleGrounding(
        DAILY_STATS_INTERPRETATION_FRAMEWORK,
        request.scopeId,
      )
    : Promise.resolve(null);

  /*
   * ==========================================================================
   * THE PERFORMANCE MANAGEMENT FRAMEWORK — THE THIRD ROLE, FAILING CLOSED
   * ==========================================================================
   *
   * The document that defines the corrective-action progression: what the rungs
   * are, in what order, and which document records each. Until it had a role it
   * was an ordinary document — pinned by nothing — so "what is our corrective
   * action process?" was answered from whichever of its two thousand lines
   * happened to rank, or from none of them.
   *
   * IT FAILS CLOSED WITH THE EMPLOYEE FRAMEWORK RATHER THAN DEGRADING WITH THE
   * DAILY STATS ONE, and the test is the one applied to those two: is the
   * absence DANGEROUS or merely UNHELPFUL. Without this document Sunny will
   * still describe a progression — progressions are the kind of thing a language
   * model is fluent in — and it will be a general-HR one rather than Sun Tan
   * City's. A manager who skips a rung because the sequence they were given
   * omitted it has taken a step the company's process does not support, and the
   * answer that told them so looked exactly like a good one.
   *
   * THE GATE IS WHAT KEEPS THIS FROM BLOCKING ORDINARY WORK, not any softness
   * here. It fires on the framework's own subject — "corrective action",
   * "performance management", "progressive discipline" — or on a rung named
   * alongside a question about which rung applies; and it stands down for
   * documentary lookups, which is the class fail-closed grounding punishes
   * hardest. A request to CREATE a corrective action never reaches this at all:
   * the Forms gates above answer it before retrieval runs.
   */
  /*
   * ==========================================================================
   * AN EMPLOYEE-PERFORMANCE TURN NEEDS THE PROGRESSION TOO
   * ==========================================================================
   *
   * The two gates were independent, and that was not enough. "Who should I
   * coach from this employee report?" is BOTH questions at once, and it was
   * answered with only the first framework:
   *
   *   EMPLOYEE PERFORMANCE   metrics -> behaviour -> which coaching priority.
   *   PERFORMANCE MANAGEMENT what the management response IS — coach, role-play,
   *                          follow up, plan, escalate — and in what order.
   *
   * An answer with the first and not the second identifies the right person and
   * then recommends a response with nothing governing which rung it may reach.
   * That is the same class of failure as recommending discipline on a metric
   * alone, one step further along, so the requirement is the union:
   *
   *   needsPerformanceManagement = employeePerformanceIntent
   *                              OR performanceManagementIntent
   *
   * The reverse does NOT hold. "What is our corrective action process?" is a
   * question about the system with nobody in it, and requiring the employee
   * framework for it would refuse a process question because a metrics document
   * was missing.
   *
   * The continuation walk is what carries "all of it" after "corrective
   * action"; see `classifyPerformanceManagementIntent`.
   */
  const performanceManagementIntent = classifyPerformanceManagementIntent({
    question: request.question,
    history: request.history,
  });
  const wantsPerformanceManagement = intent.active || performanceManagementIntent.active;

  const performanceManagementPromise: Promise<RoleGroundingResult | null> =
    wantsPerformanceManagement
      ? knowledge.fetchRoleGrounding(PERFORMANCE_MANAGEMENT_FRAMEWORK, request.scopeId)
      : Promise.resolve(null);

  /*
   * ==========================================================================
   * THE JBA POLICY MANUAL, READ BY IDENTITY WHEN THE QUESTION NAMES IT
   * ==========================================================================
   *
   * Fourteen similarity slots cannot cover a 110-chunk manual. "What policies
   * are in the JBA Policy Manual?" got one of the fifteen chunks its table of
   * contents spans, and naming the manual pulled "what does the attendance
   * policy say" toward its title page instead of its Attendance section.
   *
   * So a question that NAMES the manual reads it the way a Corrective Action
   * Form does — by identity, never by similarity — and pins the part the
   * question needs: the whole table of contents, or the sections whose headings
   * match. See `policy-manual-coverage.ts`.
   *
   * IT DEGRADES RATHER THAN REFUSING. The manual is evidence, not a reasoning
   * contract, so a lookup that fails leaves the ordinary retrieval standing and
   * adds no note — the prompt never claims a table of contents it was not given. `fetchOfficialPolicyManual` returns a
   * reason rather than throwing, so there is nothing here to catch.
   */
  /*
   * TIME OFF, SICK DAYS, W-2, DIRECT DEPOSIT. The hybrid shortlist is the
   * top 20 vector neighbours, and those JBA sections rank past it. When the
   * flag is on, the same identity read a form uses pins the headings. Off,
   * this promise is still only the question that names the manual.
   */
  const topicSections = manualTopicPinEnabled()
    ? manualTopicSectionsForTurn({
        question: request.question,
        /*
         * A form or a write-up cites the manual on the form path. "Paycheck"
         * in a corrective action is not a request for Pay Periods.
         */
        formOrCorrectiveAction:
          formsTurn || Boolean(request.openForm) || Boolean(request.activeFormInstanceId),
      })
    : [];
  const policyManualPromise =
    namesOfficialPolicyManual(request.question) || topicSections.length > 0
      ? knowledge.fetchOfficialPolicyManual(request.scopeId)
      : Promise.resolve(null);

  /*
   * The employee-level facts the framework is meant to reason OVER. Today no
   * such dataset exists — the reporting layer is salon-level — so this reports
   * "no ingested dataset", which is NOT the same as "no facts": the manager may
   * have stated figures in the question itself. See `employee-facts.ts`.
   */
  const employeeFactsPromise = intent.active
    ? loadEmployeeFacts()
    : Promise.resolve(null);

  /*
   * FORMS ALREADY ON FILE. "Does Wren have previous coachings?" used to be
   * answered with "I can't look that up — check Form Monitoring", when Form
   * Monitoring is this app's own table. A question about existing forms now
   * reads it, under exactly the visibility that screen applies — see
   * `chat-form-records.ts`. Never rejects: a failed read becomes a block that
   * says so.
   */
  /*
   * CROSS_CHAT_REPLY_GUARD_ENABLED: the register is read for a QUESTION about
   * records ("does she have previous coachings?") or a refer-back, not for a
   * form request that mentions history ("do verbal for team member … previous
   * coaching jba manual 11-1-26"), and each row says who created it.
   */
  const readsFormRecords =
    listsForms ||
    pastFormsFirst ||
    /*
     * The owner, 28 Nov 2026: coaching or corrective-action advice that names an employee starts from their forms on
     * file (`coaching-how-to.ts`, HISTORY_FIRST_LINE), so it reads them as a question about them does.
     */
    (asksHistoryFirstAdvice(request.question, request.history) && extractEmployeeNames(request.question).length > 0) ||
    ((isFormRecordsQuestion(request.question) ||
      (formsOnFileDateRangeEnabled() && isFormRangeQuestion(request.question, request.context.todayIso))) &&
      (!crossChatGuard || asksAboutRecords(request.question) || refersBack(request.question, request.history)));
  const formRecordsPromise = readsFormRecords
    ? loadFormRecords({
        actor,
        question: request.question,
        previousQuestion: previousManagerTurn(request),
        today: request.context.todayIso,
        ...(crossChatGuard ? { markCreator: true } : {}),
        ...(formsOnFileDateRangeEnabled() || listsForms ? { narrowFromQuestion: true } : {}),
      })
    : Promise.resolve(null);

  const policyAnswer =
    fullManualContextEnabled() && isPolicyAnswerQuestion(request.question, heard?.intent ?? null);
  const fullManualPromise = policyAnswer
    ? loadFullManualContext({ scopeId: request.scopeId, question: request.question })
    : null;
  if (policyAnswer) updateChatTrace({ intent: "policy" });

  let rows: MatchedChunkRow[];
  let fullManualBlock: string | null = null;
  let fullManuals: readonly AssembledManual[] = [];
  // POLICY_CARRY_RETRIEVAL_ENABLED: "just make it" is searched with the policy named earlier (QA item 10).
  const carriedTopic = carriedPolicyTopic(request.question, request.history);
  const followedUp =
    carriedTopic ??
    retrievalQueryFor({
      question: request.question,
      history: request.history,
      openForm: request.openForm ?? null,
    });
  const glossed = queryRewriteEnabled()
    ? expandGlossaryQuery(heard?.modelQuery ?? followedUp)
    : followedUp;
  /*
   * A slot-only turn is already searched with the conversation's topic (see
   * `slot-only-turn.ts`); the rewrite would read the turn's own words again.
   */
  const slotTopic = slotOnlyRetrievalTopic(request.question, request.history) ?? carriedTopic;
  const earlyPick = earlyHeading && earlyScope === request.scopeId ? earlyHeading : null;
  markStage(earlyHeading && (!earlyPick || earlyPick.reruns(request)) ? "query_rewrite_rerun" : "query_rewrite");
  const rewritten = queryRewriteEnabled() && !slotTopic
    ? earlyPick
      ? ((await earlyPick.take(request)) ?? glossed)
      : await rewriteToManualTerms({
          question: request.question,
          history: request.history,
          fallback: glossed,
          scopeId: request.scopeId,
        })
    : followedUp;
  /*
   * FOLLOWUP_NEW_TOPIC_RETRIEVAL_ENABLED: a follow-up that names documents of
   * its own is searched on them when the rewrite kept only the earlier
   * subject (QA Round 17, conv_mvo0ayai2x20aiy). See `followUpOwnQuery`.
   */
  const query =
    followupNewTopicRetrievalEnabled() && !slotTopic
      ? followUpOwnQuery({
          question: request.question,
          history: request.history,
          rewritten,
          ownWords: queryRewriteEnabled() ? expandGlossaryQuery(followedUp) : followedUp,
        })
      : rewritten;
  const searched = expandPolicyQuery(query);
  updateChatTrace({
    rewrittenQuery: searched === request.question ? null : searched,
    retrievalCount: null,
  });
  const matchLimit =
    intent.active || wantsDailyStats || wantsPerformanceManagement
      ? RETRIEVAL.roleAugmentedTopK
      : RETRIEVAL.topK;
  /*
   * CURRENT MANUAL. Duplicate indexed editions all clear 0.78, and the SQL
   * clamp is 50, so the wider fetch only happens when the scope flag is on.
   * Off, `matchLimit` is the limit the match already used.
   */
  const scopeManual = currentManualScopeEnabled() || manualSectionDedupeEnabled();
  const fetchLimit = manualScopeFetchLimit(matchLimit, scopeManual);
  if (fullManualPromise) {
    markStage("full_manual");
    const loadedManual = await fullManualPromise;
    if (loadedManual.ok) {
      fullManualBlock = loadedManual.block;
      fullManuals = loadedManual.manuals;
    }
  }
  // FULL_MANUAL_KEEPS_RETRIEVAL_ENABLED: the other documents are still searched (`full-manual-keeps-retrieval.ts`).
  const keepsRetrieval = fullManualKeepsRetrieval(fullManualBlock);
  if (fullManualBlock && !keepsRetrieval) {
    /*
     * The whole manual is in the prompt. Retrieved excerpts are not the
     * policy source. A missing or oversized manual leaves fullManualBlock
     * empty and falls through to the search below.
     */
    rows = [];
  } else {
    try {
      /* K1 (owner's review, 28 Nov 2026): the shared manual's rows reach the answer as this company reads them (`brand-rows.ts`). */
      const search = async (searchedQuery: string) => readRowsForBrand(
        retrievalRecallEnabled()
        ? await matchRecallKnowledge({
            query: searchedQuery,
            scopeId: request.scopeId,
            limit: fetchLimit,
            question: request.question,
          })
        : hybridSearchEnabled()
          ? await matchHybridKnowledge({
              query: searchedQuery,
              scopeId: request.scopeId,
              limit: fetchLimit,
            })
          : await knowledge.match({
            /*
             * A FOLLOW-UP THAT ONLY POINTS BACK ("the policy is correct") is searched
             * with what it points at — see `retrieval-query.ts`. Every other turn is
             * searched on its own words, exactly as before. Hybrid search and the
             * Haiku rewrite run only when their flags are on.
             */
            query: searchedQuery,
            scopeId: request.scopeId,
            /*
             * A DEEPER FETCH WHEN A ROLE IS IN PLAY. The framework out-competes every
             * manual in the corpus on its own topics, and `assembleGrounding` drops
             * it from the retrieved half once it is pinned; at the ordinary `topK`
             * that would leave no evidence at all for policy to outrank it with.
             */
            limit: fetchLimit,
          }));
      markStage("retrieval");
      // FULL_MANUAL_KEEPS_RETRIEVAL_ENABLED: the search started with the normalizer, when it did.
      rows = keepsRetrieval && earlyBeside ? await readRowsForBrand(await earlyBeside) : await search(searched);
      /*
       * A REFORMAT TURN KEEPS THE SOURCES OF THE ANSWER IT REFORMATS
       * (REFORMAT_KEEPS_SOURCES_ENABLED). "Make this a downloadable document"
       * is searched again with the question that answer was written for, and
       * those rows go first, so the model is not left "correcting" claims whose
       * sources it can no longer see (conv_mufp73ez8pl7992). See
       * `reformat-turn.ts`.
       */
      const earlier =
        reformatKeepsSourcesEnabled() && isReformatTurn(request.question, request.history)
          ? earlierAnsweredTurn(request.history)
          : null;
      if (earlier) {
        const earlierQuery = expandPolicyQuery(
          retrievalQueryFor({ question: earlier.question, history: earlier.history }),
        );
        rows = keepEarlierSources(await search(earlierQuery), rows, fetchLimit);
      }
    } catch (error) {
      /*
       * FULL_MANUAL_KEEPS_RETRIEVAL_ENABLED (QA, 11 Nov 2026; Gate-Sunny-2 on 1b6cd415): the whole manual is already in the
       * prompt, so a failed search beside it (recall RPC, embedding, timeout) leaves the manual alone, never a 502.
       * Before the flag this turn searched nothing and could not fail here.
       */
      if (keepsRetrieval) {
        markStage("retrieval_beside_manual_failed");
        console.warn(`[full-manual-keeps-retrieval] the search beside the manual failed; answering from the manual alone: ${error instanceof Error ? error.message : String(error)}`);
        rows = [];
      } else {
        if (error instanceof MissingConfigurationError) {
          throw new AiError("not_configured", error.message, 503, error.missing);
        }
        throw new AiError(
          "retrieval_failed",
          "The company knowledge base could not be searched, so no answer was produced. Nothing was answered from memory.",
          502,
        );
      }
    }
    if (scopeManual) {
      rows = scopeToCurrentManual(rows, { limit: matchLimit, dedupeBySection: manualSectionDedupeEnabled() });
    }
    rows = orderPolicyRetrieval(
      rows,
      request.question,
      isCaOrPolicyQuestion(request.question) ? matchLimit : rows.length,
    );
    if (keepsRetrieval) rows = besideManualRows(rows);
    updateChatTrace({
      retrievalCount: rows.length,
      retrieved: rows.slice(0, 20).map((row) => ({
        id: row.chunk_id,
        title: row.document_title,
        section: row.section,
        score: row.similarity,
      })),
    });
  }

  markStage("parallel_reads");
  const roleResult = await rolePromise;
  const dailyStatsResult = await dailyStatsPromise;
  const performanceManagementResult = await performanceManagementPromise;
  const employeeFacts = await employeeFactsPromise;
  const policyManual = await policyManualPromise;
  const formRecords = await formRecordsPromise;

  /*
   * THE REFUSAL. An employee-performance turn whose mandatory framework is not
   * healthy does not reach the model at all.
   *
   * Returned as an answer rather than thrown as an error, deliberately: this is
   * not a fault the manager caused or can retry past, and a red error toast
   * would say less than a sentence explaining what is missing and what Sunny is
   * declining to do. `coverage: "insufficient"` keeps the UI honest about the
   * knowledge base not having covered the question.
   *
   * The failure's `detail` — which names documents and rule groups — is for the
   * operator, and stays out of the response.
   */
  if (roleResult && !roleResult.ok) {
    return {
      content: FRAMEWORK_UNAVAILABLE_MESSAGE,
      citations: [],
      coverage: "insufficient",
      recommendedVideoIds: [],
    };
  }

  /*
   * The same refusal for the Performance Management Framework, with its own
   * wording: a manager needs to know WHICH document to chase, and what is being
   * declined here is stating the progression rather than ranking anybody.
   *
   * Checked after the employee framework so that a turn needing both reports the
   * escalation-limits failure first — that is the more serious of the two, and
   * reporting the more specific true thing is the rule the role machinery is
   * built on.
   */
  if (performanceManagementResult && !performanceManagementResult.ok) {
    return {
      content: PERFORMANCE_MANAGEMENT_FRAMEWORK_UNAVAILABLE_MESSAGE,
      citations: [],
      coverage: "insufficient",
      recommendedVideoIds: [],
    };
  }

  /*
   * CHAT_PARALLEL_LOADS_ENABLED (QA, 9 Nov 2026): the reads below that need nothing more of the turn start here, after
   * its last early return (the framework refusals above), so every read started is awaited on this turn and a turn
   * that returns earlier makes none it would not have made. They run alongside the briefing, the summaries and the
   * system prompt instead of one after another before the answer. Each is awaited where it was, with the same inputs,
   * so the prompt is the same. The two that write (recalled memory, the long-context summary) start just before the
   * system prompt is built (`turnWrites`).
   */
  const reads = chatParallelLoadsEnabled()
    ? turnReads({ request, actor, knowledge, families, fullManual: fullManualBlock !== null, fewShot: earlyFewShot })
    : null;
  const role = roleResult?.ok ? roleResult.grounding : null;

  /*
   * The Daily Stats framework, or null with its reason left behind in the
   * result. Null on any of the six failures — not found, ambiguous, either
   * query failed, no heading matched, a rule group missing — and the prompt is
   * told it does not have one rather than told it does.
   */
  const dailyStats = dailyStatsResult?.ok ? dailyStatsResult.grounding : null;

  /*
   * Non-null only when the gate fired AND the document was healthy — an
   * unhealthy one has already returned the refusal above, so there is no third
   * state to handle here.
   */
  const performanceManagement = performanceManagementResult?.ok
    ? performanceManagementResult.grounding
    : null;

  /* The manual's rows this question needs, or null when it named no manual. */
  const manualCoverage =
    policyManual?.ok && namesOfficialPolicyManual(request.question)
      ? selectPolicyManualCoverage({
          question: request.question,
          documentId: policyManual.documentId,
          documentTitle: policyManual.documentTitle,
          documentCategory: policyManual.documentCategory,
          chunks: policyManual.chunks,
        })
      : null;
  const topicPin =
    topicSections.length > 0 && policyManual?.ok
      ? pinManualTopic({
          question: request.question,
          documentId: policyManual.documentId,
          documentTitle: policyManual.documentTitle,
          documentCategory: policyManual.documentCategory,
          chunks: policyManual.chunks,
        })
      : { rows: [], sections: [] };
  const topicRows = topicPin.rows;

  /*
   * One ordered set of rows: the mandatory sections first, then the evidence.
   * Markers and citations both derive from it, so a pinned chunk is cited
   * exactly like a retrieved one — same document id, same title, same locator,
   * and a source card that opens the real Knowledge Base document.
   */
  const assembled = assembleGrounding({
    /*
     * DAILY STATS FIRST WHEN BOTH APPLY. It is the outer reasoning model — how
     * to read the day and choose the top three — and the Employee Performance
     * Framework's escalation limits apply once a person is named inside that.
     * Reading the frame before the constraint is the order a manager would be
     * briefed in.
     */
    /*
     * THE PROGRESSION BEFORE THE LIMITS ON IT. Where both the Performance
     * Management Framework and the Employee Performance Framework apply — "Sarah
     * has not improved after coaching, what now?" is both at once — the ladder
     * is the frame and the escalation limits are the constraint inside it, which
     * is the order a manager would be briefed in and the order their authors
     * wrote them.
     */
    mandatory: [
      ...(dailyStats?.rows ?? []),
      ...(performanceManagement?.rows ?? []),
      ...(role?.rows ?? []),
      /*
       * THE MANUAL AFTER THE FRAMEWORKS, and NOT a role document: its retrieved
       * rows are left alone, because they can only add sections to the ones
       * pinned here. A topic pin is the same kind of row. It is not added to
       * roleDocumentIds, so the rest of the manual can still be retrieved.
       *
       * The full manual is already the policy source. Pinning the same
       * sections again would put them back as [S#] chunks, including a
       * manager manual when retrieval is what filled the window.
       */
      ...(fullManualBlock ? [] : topicRows),
      ...(fullManualBlock ? [] : (manualCoverage?.rows ?? [])),
    ],
    retrieved: rows,
    roleDocumentIds: [
      dailyStats?.documentId,
      performanceManagement?.documentId,
      role?.documentId,
    ].filter((id): id is string => typeof id === "string"),
    evidenceBudget: RETRIEVAL.contextChunks,
  });

  const used = assembled.rows;

  /*
   * Where the pinned manual rows actually landed, so the note that tells the
   * model how much of the manual it holds names real markers and nothing else.
   */
  const manualChunkIds = new Set((manualCoverage?.rows ?? []).map((row) => row.chunk_id));
  /*
   * W-2 clears retrieval (it is the nearest neighbour) and, with the flag
   * on, is pinned here. The answer was still "I don't have that": the
   * prompt says to refuse when the sources do not cover the question, and
   * the note that counters that refusal was built only when the question
   * named the manual. A pinned topic gets that same note. A question that
   * already named the manual keeps the coverage note. Flag off, topicPin
   * is empty and this is null, as before.
   */
  const policyManualNote = manualCoverage
    ? buildPolicyManualNote(
        manualCoverage,
        used.flatMap((row, index) => (manualChunkIds.has(row.chunk_id) ? [index + 1] : [])),
      )
    : topicPinPolicyNote({
        documentTitle: policyManual?.ok ? policyManual.documentTitle : "",
        pin: topicPin,
        used,
      });

  const grounding: GroundingChunk[] = used.map((row, index) => ({
    marker: index + 1,
    documentTitle: row.document_title,
    locator: row.locator,
    content: row.content,
  }));

  /* --------------------------------------------------------------- model -- */
  /*
   * Null whenever routing wanted no report at all. NOT null merely because
   * nothing was ingested: a block NAMING the absent families is exactly what
   * should reach the prompt then, because an answer assembled from the reports
   * that did load, silent about the one that did not, is the most confident
   * wrong answer this pipeline can produce. `loadReportBriefing` never rejects,
   * so this cannot fail the answer.
   */
  markStage("briefing");
  const briefing = await briefingPromise;
  /*
   * GOOGLE_REVIEWS_IN_CHAT_ENABLED: the Google Reviews page's month to date,
   * goal and pace for the caller's salons, read only on a Google review
   * question and only with View Google reviews. Null otherwise.
   */
  markStage("google_reviews");
  const reviewBlock = googleReviewsInChatEnabled()
    ? await (reads?.reviews ?? loadGoogleReviewsChatBlock({ question: request.question, role: actor.role, scope: actor.scope }))
    : null;

  /*
   * WHICH FRAMEWORK ACTUALLY CONTRIBUTED, decided from the assembled rows
   * rather than from the gate.
   *
   * The gate says the question wants a framework; only this says one arrived.
   * With two roles in play, one flag for both would tell the model "one of the
   * numbered sources is the Employee Performance Framework" on a turn that
   * pinned only the Daily Stats one — and a model given rules for an absent
   * source picks the nearest thing and follows them.
   */
  const pinned = new Set(assembled.pinnedDocumentIds);
  const dailyStatsIncluded = Boolean(dailyStats && pinned.has(dailyStats.documentId));
  const employeeFrameworkIncluded = Boolean(role && pinned.has(role.documentId));

  /*
   * ==========================================================================
   * THE FORMS LIBRARY TRAVELS WITH EVERY ANSWER
   * ==========================================================================
   *
   * Not only with the turns the gates above claimed. A conversation about
   * corrective action wanders into forms without ever phrasing a question the
   * detectors would recognise — "where is this information stored", "is this
   * under operations" — and a model asked about forms with no list of forms
   * names plausible ones. That is precisely how the reference platform came to
   * describe a Role-Play Evaluation and a Follow-Up Coaching Note as documents
   * the business had.
   *
   * So the real list is always in the prompt, and `buildSystemPrompt` states
   * the rule that it is the only one. Awaited HERE rather than earlier: on a
   * non-forms turn this query has been running alongside retrieval, the
   * framework reads and the report briefing, so it costs no serial time.
   */
  markStage("summaries_memory");
  const settledSummaries = await summariesPromise;
  const personMemory = await memoryPromise;
  const formInventoryBlock = settledSummaries.ok
    ? buildFormInventoryBlock(buildFormInventory(settledSummaries.rows, actor))
    : null;

  /*
   * CHAT_PARALLEL_LOADS_ENABLED: the two loads that write start here, where nothing between their start and their
   * awaits can throw, and after everything that reads the conversation's memory (`memoryPromise`, above).
   */
  const writes = reads ? turnWrites({ request, actor }) : null;
  markStage("recalled_memory");
  const recalledMemory = await (writes?.recalled ?? recalledMemoryBlock(request, actor));
  markStage("few_shot");
  const fewShot = fewShotExamplesEnabled()
    ? await (reads?.fewShot ?? fewShotBlock({ question: request.question, scopeId: request.scopeId }))
    : null;
  markStage("system_prompt");
  const builtSystem = buildSystemPrompt({
    assistantName: ACTIVE_BRAND.assistantName,
    brandName: ACTIVE_BRAND.brandName,
    salonNoun: ACTIVE_BRAND.vocabulary.salonNoun,
    context: request.context,
    mode: request.mode,
    hasContext: grounding.length > 0 || fullManualBlock !== null,
    hasReportData: (briefing?.present.length ?? 0) > 0 || reviewBlock?.figures === true,
    hasFrameworkGrounding: employeeFrameworkIncluded,
    unifiedAuthority: unifiedAuthorityOrderEnabled(),
    hasEmployeeFactsBlock: Boolean(employeeFacts?.block),
    hasDailyStatsFramework: dailyStatsIncluded,
    /*
     * The reasoning rules travel even when the DOCUMENT could not be pinned,
     * as long as the question was an interpretation question and there are
     * figures to read. Without this a corpus missing the framework would give
     * a metric dump — the exact failure the framework exists to prevent — and
     * the guidance that stops it (weigh impact not lowness, name the
     * behaviour, recognition is half the job) needs no document to be true.
     * The prompt keeps the two apart: it never claims a source it does not
     * have.
     */
    wantsDailyStatsReasoning: wantsDailyStats,
    hasMissingReports: (briefing?.missing.length ?? 0) > 0,
    /*
     * READ FROM WHETHER THE BLOCK EXISTS, never asserted. The flag selects the
     * rules that say the forms library is exhaustive, and stating those on a
     * turn that carries no such section would have the model treat the nearest
     * thing as the list — which is the failure the section exists to remove.
     */
    hasFormsLibrary: formInventoryBlock !== null,
    hasFormRecords: formRecords !== null,
    /* Read from whether the block exists, like the forms library above. */
    hasPersonMemory: personMemory !== null,
    ...(crossChatGuard ? { crossChatGuard: true } : {}),
    policyManualNote: fullManualBlock ? null : policyManualNote,
    citeManualPages: fullManualBlock !== null,
    /*
     * FRAMEWORK_GENERAL_SECTIONS_ENABLED, and only where the framework is a
     * marked source: an issue it does not name is still covered by its
     * general sections. See `FRAMEWORK_GENERAL_SECTIONS_RULE`.
     */
    ...(frameworkGeneralSectionsEnabled() &&
    fullManualBlock === null &&
    grounding.some((chunk) => isCoachingFrameworkTitle(chunk.documentTitle))
      ? { frameworkGeneralSections: true }
      : {}),
    /* Read from the instance by the route, never from the body. */
    openForm: request.openForm ?? null,
    /*
     * From the AUTHORIZED actor, the same matrix the report pages' guard
     * reads, so Sunny only sends somebody to Reports & Analytics when the
     * sidebar would show it to them and the page would let them in.
     */
    canViewReports:
      actor.role !== null &&
      hasPermission(activePermissionMatrix(), actor.role, "view_reports"),
    /* DEAD_END_SAYS_WHERE_ENABLED (QA item 25): where to send this person, by their real permissions. */
    ...(deadEndSaysWhereEnabled()
      ? {
          whereToGo: {
            canViewDailyStats: actor.role !== null && hasPermission(activePermissionMatrix(), actor.role, "view_daily_stats"),
            canViewL10: actor.role !== null && hasPermission(activePermissionMatrix(), actor.role, "view_l10_meetings"),
          },
        }
      : {}),
    styleRules: chatStyleRulesEnabled(),
    priorCoachingOptional: priorCoachingOptionalEnabled(),
    recalledMemory,
    ...(fewShot !== null ? { fewShot } : {}),
  });
  // MANAGER_NAME_NOT_EMPLOYEE_ENABLED: the manager's name is only for addressing them. See `manager-name-guard.ts`.
  const managerNamed = withManagerNameRule(builtSystem);
  /*
   * GENERAL_ADVICE_ENABLED (the owner, 28 Nov 2026): labelled general advice when the documents have nothing, never on a
   * restricted topic (read from the manager's words this turn and the message before). Off, the prompt is unchanged.
   */
  const generalAdvice = generalAdviceEnabled();
  const adviceWords = [[...request.history].reverse().find((turn) => turn.role === "user")?.content ?? "", request.question].map((part) => String(part)).join("\n");
  const system = generalAdvice ? withGeneralAdviceRule(managerNamed, ACTIVE_BRAND.brandName, restrictedTopic(adviceWords, ACTIVE_BRAND.brandName)) : managerNamed;

  markStage("long_context");
  const longContext = longContextEnabled()
    ? await (writes?.longContext ??
        prepareLongContext({
          history: request.history,
          userId: actor.subject ?? null,
          conversationId: request.conversationId ?? null,
        }))
    : null;
  markStage("chat_data");
  const dataAddition = await (reads?.data ??
    loadChatDataBlock({
      enabled: chatDataToolsEnabled(),
      question: request.question,
      role: actor.role,
      scope: actor.scope,
      briefedFamilies: families,
      reviewsHandled: reviewBlock !== null,
    }));
  markStage("cited_grounding");
  const pinnedPolicy = fullManualBlock ? null : await (reads?.cited ?? citedManualGrounding(request, knowledge));
  /*
   * Retrieved rows are [S#] sources. With the manual loaded, those markers
   * are not the policy citation, and a manager manual that retrieval pinned
   * must not be described as the only company document.
   */
  const knowledgeGrounding = keepsRetrieval
    ? besideManualGrounding({
        aside: frameworkAside(grounding.slice(0, assembled.mandatoryCount)),
        // SENSITIVE_DEFAULTS_REDACT_ENABLED, as below.
        beside: grounding.slice(assembled.mandatoryCount).map((chunk) => ({ ...chunk, content: redactSensitiveDefaults(chunk.content) })),
      })
    : fullManualBlock
    ? [FULL_MANUAL_GROUNDING_NOTE, frameworkAside(grounding)].filter((part) => part.length > 0).join("\n\n")
    : // SENSITIVE_DEFAULTS_REDACT_ENABLED: a default password format or SSN digits are never shown to the model.
      buildGroundingBlock(grounding.map((chunk) => ({ ...chunk, content: redactSensitiveDefaults(chunk.content) })));
  const joinedGrounding = [knowledgeGrounding, pinnedPolicy].filter((part) => part && part.length > 0).join("\n\n");
  const manualBlock = promptCacheEnabled() ? pinnedPolicy : null;
  const uncachedGrounding = groundingWithoutCachedManual(joinedGrounding, manualBlock);
  /*
   * A reading note beside a manual sentence a reply read backwards (p.19's
   * list of places a phone may not be). It goes in this per-turn block, not
   * in the cached manual, so the system prompt and its cache key stay the same.
   */
  const groundingText = manualNegatedListNoteEnabled()
    ? withManualReadingNotes(uncachedGrounding, fullManualBlock ?? manualBlock)
    : uncachedGrounding;
  const reportText = briefing?.text ?? null;
  updateChatTrace({ prompt: redactTraceText(system) });
  /*
   * FORM_EDIT_TOOL_IN_STREAM_ENABLED (Step 3): with a draft open, this call is
   * offered `edit_form` and the open form as JSON. A tool call is applied
   * through the one writer and the turn ends here — no second call, and the
   * model's text is not shown; the chat route answers from the saved diff or
   * hands the turn to the old chain. Absent, the call is as before.
   */
  const formEdit = request.formEditTool?.offer ? request.formEditTool : null;
  let toolInput: { readonly input: unknown } | null = null;
  /*
   * FORM_EDIT_TOOL_IN_STREAM_ENABLED: a failed main call is recorded on the
   * trace (the chat route hands the turn to the old chain) and rethrown —
   * never fail-open.
   */
  let written: string;
  try {
    markStage("answer_model");
    // The files attached to this question (the composer's attach button), read for the model: `lib/chat/attachments.server.ts`.
    const attachedFiles = request.attachments && request.attachments.length > 0 ? await import("@/lib/chat/attachments.server") : null;
    const attachedRead = attachedFiles ? await attachedFiles.readAttachments(request.attachments) : [];
    written = await callClaude({
      system,
      ...(attachedFiles && attachedRead.length > 0
        ? { attachments: [...attachedFiles.attachmentAnthropicBlocks(attachedRead), { type: "text" as const, text: attachedFiles.attachmentsLead(attachedRead) }] }
        : {}),
      grounding: dataAddition.help ? `${groundingText}\n\n${dataAddition.help}` : groundingText,
      reportData: reviewBlock
        ? [reportText, reviewBlock.text, dataAddition.data].filter((part) => part && part.length > 0).join("\n\n")
        : dataAddition.data
          ? [reportText, dataAddition.data].filter((part) => part && part.length > 0).join("\n\n")
          : reportText,
      /*
       * THE EMPLOYEE FACTS BLOCK, WIRED THROUGH RATHER THAN COUNTED.
       *
       * `employeeFacts.available` used to be read as a boolean and the block
       * itself was never passed anywhere — so the day a real dataset landed, its
       * figures would have flipped a prompt flag and then been dropped on the
       * floor. The block travels to the model as its own section now.
       */
      employeeData: employeeFacts?.block ?? null,
      formsLibrary: formInventoryBlock,
      formRecords: formRecords?.block ?? null,
      personMemory,
      history: request.history,
      ...(longContext
        ? { historyPolicy: "budget" as const, priorSummary: longContext.summary }
        : {}),
      question: request.question,
      maxTokens: CLAUDE_MAX_TOKENS[request.mode],
      manualBlock,
      fullManualBlock,
      // CHAT_GLOSSARY_ENABLED: the abbreviation table as one more context block. Off, no key at all.
      ...(glossaryBlock() ? { glossary: glossaryBlock() } : {}),
      ...(formEdit && formEdit.offer
        ? {
            formEditTool: {
              tool: formEdit.offer.tool,
              data: formEdit.offer.data,
              onToolUse: (input: unknown) => {
                toolInput ??= { input };
              },
            },
          }
        : {}),
    });
  } catch (error) {
    formEdit?.failed();
    throw error;
  }
  markStage("after_answer");
  if (formEdit) {
    formEdit.sent();
    const called = toolInput as { readonly input: unknown } | null;
    if (called) {
      await formEdit.apply(called.input);
      return { content: "", citations: [], coverage: "not_applicable", recommendedVideoIds: [] };
    }
  }
  /*
   * THE BACKSTOP to the labelled block above: with the guard on and no refer-back
   * in this conversation, a sentence saying the manager raised or sent
   * something in another chat or on another date is taken out. Only that
   * sentence; every other word the model wrote is kept.
   */
  const crossChatCheck =
    crossChatGuard && !refersBack(request.question, request.history)
      ? withoutCrossChatClaims(written, {
          question: request.question,
          history: request.history,
          todayIso: request.context.todayIso,
        })
      : null;
  if (crossChatCheck) noteCrossChatRemoval(crossChatCheck);
  const answer = crossChatCheck?.content ?? written;

  /* ----------------------------------------------------------- citations -- */
  // Only the markers the model actually used become source cards, and each one
  // resolves to the row at that position — retrieved data, not model output.
  const checked =
    policyAnswer && fullManuals.length > 0
      ? applyFullManualAnswer({
          content: answer,
          manuals: fullManuals,
          sourceCount: keepsRetrieval ? grounding.length : 0,
          // FULL_MANUAL_KEEPS_RETRIEVAL_ENABLED: only the markers the prompt lists (the excerpts beside the manual).
          ...(keepsRetrieval ? { keptMarkers: grounding.slice(assembled.mandatoryCount).map((chunk) => chunk.marker) } : {}),
        })
      : null;
  const checkedSpoken = checked?.content ?? answer;
  /*
   * GENERAL_ADVICE_ENABLED: the answer's general advice settled by code, as the agent loop's after its hand-back
   * (`general-advice.ts`): a label on a restricted topic or beside a citation is cut (a restricted topic says "not in the
   * documents" and HR or their manager), and uncited general advice on a turn with no other data gets the label.
   */
  const adviceVerdict = generalAdvice
    ? generalAdviceVerdict({
        reply: checkedSpoken,
        words: adviceWords,
        brand: ACTIVE_BRAND.brandName,
        formTurn: Boolean(request.openForm),
        sourceTitles: [...grounding.map((chunk) => chunk.documentTitle), ...(checked?.citations ?? []).map((citation) => citation.documentTitle)],
        searchedOnly: (briefing?.present.length ?? 0) === 0 && formRecords === null && !employeeFacts?.block && reviewBlock?.figures !== true && !dataAddition.data && !(request.attachments?.length),
        drafting: ASKS_FOR_WRITING.test(request.question),
      })
    : null;
  const advised = adviceVerdict ? settledGeneralAdvice(checkedSpoken, adviceVerdict, ACTIVE_BRAND.brandName) : checkedSpoken;
  /*
   * GENERAL_ADVICE_ENABLED (the owner, 28 Nov 2026: "ok good" to the same rule for the older chat's unlabelled "as a
   * general approach…" lines): unlabelled general practice is cut from a cited answer, a restricted topic or a form turn
   * (the cited text and the closing form offer stay), and labelled in an answer that cites nothing (`general-advice.ts`).
   */
  const spoken = generalAdvice
    ? settledGeneralPractice({
        reply: advised,
        words: adviceWords,
        brand: ACTIVE_BRAND.brandName,
        formTurn: Boolean(request.openForm),
        sourceTitles: [...grounding.map((chunk) => chunk.documentTitle), ...(checked?.citations ?? []).map((citation) => citation.documentTitle)],
        drafting: ASKS_FOR_WRITING.test(request.question),
      })
    : advised;
  const markers = extractUsedMarkers(spoken, grounding.map((chunk) => chunk.marker));
  // EXCERPT_EMPTY_CARD_DROP_ENABLED: no empty card, none labelled with the sibling company (`empty-card-drop.ts`).
  /*
   * SOURCES_ON_TOPIC_ENABLED (QA, 24 Nov 2026: "What are the top coaching priorities in a Daily Stats report?" showed only
   * the Confidential Information Policy p.22): a Daily Stats question's cards are on its topic, and a coaching-priorities
   * one shows the framework it was answered with (`on-topic-sources.ts`). Off, the marked rows as before.
   */
  const frameworkRow = dailyStats ? (dailyStats.rows.find((row) => /priorit/i.test(row.content)) ?? dailyStats.rows[0]) : undefined;
  const retrievedCitations: SourceCitation[] = shownCitations(
    markers
      .map((marker) => used[marker - 1])
      .filter((row): row is MatchedChunkRow => Boolean(row))
      .map(rowToCitation),
  );
  /* Every card the answer shows: the full manual's page cards (a policy-shaped turn) and the marked excerpts alike. */
  const answerCitations = onTopicCards({
    question: request.question,
    cards: checked ? [...checked.citations, ...(keepsRetrieval ? retrievedCitations : [])] : retrievedCitations,
    framework: frameworkRow && dailyStatsIncluded ? [rowToCitation(frameworkRow)] : [],
    frameworkIds: new Set([dailyStats?.documentId, performanceManagement?.documentId, role?.documentId].filter((id): id is string => typeof id === "string")),
  });

  /*
   * ==========================================================================
   * THE FORM THE CONVERSATION IS ALREADY ABOUT, OFFERED WITHOUT BEING ASKED
   * ==========================================================================
   *
   * ON THE PLAIN GROUNDED PATH ONLY. Every branch above that had something to
   * say about forms has already returned — an inventory answer, a proposal, a
   * picker — so nothing here can put a second set of cards under one of those.
   *
   * IT CHANGES NO ANSWER. The prose the model produced is returned exactly as
   * it is; the cards ride alongside it, and a turn that raises no form
   * opportunity carries none. See `suggestFormsForTurn`, which offers and
   * never decides.
   *
   * THE LIBRARY IS ONLY READ IF IT WAS ALREADY BEING READ. `summariesPromise`
   * is started once per turn further up; a failure to read it is not allowed
   * to cost the manager their answer, so it degrades to no cards.
   */
  const suggested = await suggestedFormsFor({
    summariesPromise,
    request,
    actor,
  });

  /*
   * THE BACKSTOP to the retrieved-sources rule: a reply that still calls the
   * retrieved excerpts "the sources you shared" has that clause rewritten,
   * unless the manager pasted something. See `sources-not-shared.ts`.
   */
  const prose = withoutSharedSourceClaims(stripMarkers(spoken, { tidy: reformatKeepsSourcesEnabled() }), {
    question: request.question,
    history: request.history,
    attachedDocumentIds: request.attachedDocumentIds,
    attachments: request.attachments,
  }).content;

  // SOURCE_NOTE_GUARD_ENABLED: a bracketed note about a source ("[S1 doesn't actually cover …]") is removed (`source-note.ts`). Off, as before.
  const content = withoutSourceNotes(suggested ? `${prose}\n\n${suggested.lead}` : prose);
  // CA_SALES_POLICY_ENABLED: the Corrective Action offer is added at the turn's one exit (`answerQuestion`, `withCaOffer`).
  return {
    content,
    formSelection: suggested?.selection,
    citations: answerCitations,
    /*
     * Coverage is decided by what retrieval returned, not by reading the
     * answer: the server knows whether any chunk cleared the relevance
     * threshold, and that is the only trustworthy source for this signal.
     *
     * A REPORT BRIEFING COUNTS AS COVERAGE. "Which salons have the lowest spa
     * conversion?" is fully answered from the reports and matches no policy
     * document, and reporting that as `insufficient` would put a "the
     * knowledge base does not cover this" banner over a correct, grounded
     * answer. It carries no citations because report figures have no document
     * to cite — which is why coverage is a field of its own rather than
     * inferred from the citation list.
     */
    coverage:
      /*
       * "No family had data" rather than "no block", because a block that
       * names an absent report carries no figures — reporting that as
       * `grounded` would put a confident banner over an answer whose whole
       * content is "I do not have that delivery".
       */
      grounding.length === 0 &&
      !fullManualBlock &&
      (briefing?.present.length ?? 0) === 0 &&
      formRecords === null &&
      reviewBlock?.figures !== true
        ? "insufficient"
        : "grounded",
    // Video matching is a separate concern and still runs on the client's
    // seeded catalogue; it is not part of the grounded answer path.
    recommendedVideoIds: [],
  };
}

/**
 * The proactive cards, or none, without ever failing the turn.
 *
 * SWALLOWS ITS OWN FAILURE DELIBERATELY, and this is the one place in this
 * file where that is right: the manager's answer is already written, and a
 * library read that times out must cost them a convenience rather than the
 * reply. Everything else in here that swallows an error is a grounding
 * failure, which must not be swallowed — see the note on `progressionAvailable`.
 */
async function suggestedFormsFor(input: {
  summariesPromise: Promise<
    { ok: true; rows: TemplateSummary[] } | { ok: false; error: unknown }
  >;
  request: AskRequest;
  actor: ChatActor;
}): Promise<ReturnType<typeof suggestFormsForTurn>> {
  try {
    const settled = await input.summariesPromise;
    if (!settled.ok) return null;
    return suggestFormsForTurn({
      history: input.request.history,
      question: input.request.question,
      questionMessageId: input.request.questionMessageId,
      actor: input.actor,
      summaries: settled.rows,
    });
  } catch {
    return null;
  }
}

/**
 * Salon, name, title, date and payroll amount, copied onto this turn only
 * when their flags are on. Off, the question string is unchanged.
 */
async function recalledMemoryBlock(request: AskRequest, actor: ChatActor): Promise<string | null> {
  if (!chatMemoryEnabled() || !actor.subject) return null;
  try {
    const cue = memoryCue(request.question);
    if (cue) {
      await rememberFact({
        userId: actor.subject,
        ...cue,
        sourceConversationId: request.conversationId ?? null,
      });
    }
    return formatRecalledMemory(
      factsVisibleInConversation(await recallMemory(actor.subject), request.conversationId ?? null),
    );
  } catch {
    return null;
  }
}

/**
 * CHAT_PARALLEL_LOADS_ENABLED: the turn's reads that need nothing more of the turn, started together. The same calls,
 * with the same inputs, as where they are awaited (`answerQuestionUntraced`); a rejection is held until that await.
 */
function turnReads(input: {
  readonly request: AskRequest;
  readonly actor: ChatActor;
  readonly knowledge: Parameters<typeof citedManualGrounding>[1];
  readonly families: readonly ReportFamilyId[];
  readonly fullManual: boolean;
  /** Started before the query rewrite (`earlyFewShot`): non-null exactly when loads and few-shot are both on. */
  readonly fewShot: ReturnType<typeof fewShotBlock> | null;
}) {
  const { request, actor } = input;
  const reviews = googleReviewsInChatEnabled()
    ? held(loadGoogleReviewsChatBlock({ question: request.question, role: actor.role, scope: actor.scope }))
    : Promise.resolve(null);
  return {
    reviews,
    fewShot: input.fewShot,
    data: held(
      reviews.then((reviewBlock) =>
        loadChatDataBlock({
          enabled: chatDataToolsEnabled(),
          question: request.question,
          role: actor.role,
          scope: actor.scope,
          briefedFamilies: input.families,
          reviewsHandled: reviewBlock !== null,
        }),
      ),
    ),
    cited: input.fullManual ? null : held(citedManualGrounding(request, input.knowledge)),
  };
}

/** CHAT_PARALLEL_LOADS_ENABLED: the two loads that write (recalled memory, the long-context summary), started just before the system prompt. */
function turnWrites(input: { readonly request: AskRequest; readonly actor: ChatActor }) {
  const { request, actor } = input;
  return {
    recalled: held(recalledMemoryBlock(request, actor)),
    longContext: longContextEnabled()
      ? held(
          prepareLongContext({
            history: request.history,
            userId: actor.subject ?? null,
            conversationId: request.conversationId ?? null,
          }),
        )
      : null,
  };
}

async function citedManualGrounding(
  request: AskRequest,
  knowledge: { fetchOfficialPolicyManual(scopeId: string): Promise<{ ok: true; chunks: readonly import("@/lib/forms/official-policy-manual").ManualChunk[] } | { ok: false }> },
): Promise<string | null> {
  if (!policyCitationEnabled()) return null;
  const notes = [
    request.question,
    ...request.history.filter((turn) => turn.role === "user").slice(-3).map((turn) => turn.content),
  ].join("\n");
  if (describedAttendanceKeys(notes) === null && !mayDescribeSection(notes)) return null;
  try {
    const manual = await knowledge.fetchOfficialPolicyManual(request.scopeId);
    if (!manual.ok) return null;
    return pinnedManualBlock(notes, manual.chunks);
  } catch {
    return null;
  }
}

function proposalQuestion(lead: string | null, question: string, original: string): string {
  if (!lead) return question;
  if (question === original) return lead;
  const split = lead.indexOf(". ");
  const prefix = split > 0 ? lead.slice(0, split) : "";
  return prefix ? `${prefix}. ${question}` : lead;
}

/** REMAP_INCIDENT_FIX_ENABLED: "prior = manual ack 9/01" reads as a prior action, not the form's date. */
function withPriorShorthand(question: string): string {
  return remapIncidentFixEnabled() ? priorShorthand(question) : question;
}

function withPriorShorthandTurns<T extends { role: string; content: string }>(history: readonly T[]): T[] {
  if (!remapIncidentFixEnabled()) return history as T[];
  return history.map((turn) => (turn.role === "user" ? { ...turn, content: priorShorthand(turn.content) } : turn));
}

function questionForProposal(question: string, request: AskRequest): string {
  return augmentIntakeQuestion({
    slots: slotRetentionEnabled(),
    fields: fieldAccuracyEnabled(),
    // EXIT_LETTER_SIGNER_NOT_SUBJECT_ENABLED: a letter's "<C>, District Manager" sign-off is not proposed as the form's person (`ai/letter-signer.ts`).
    question: withoutLetterSigner({ question }),
    history: request.history,
    today: request.context.todayIso,
  });
}

/** The manager's turn before this one, for a question that names nobody. */
function previousManagerTurn(request: AskRequest): string | null {
  for (let index = request.history.length - 1; index >= 0; index -= 1) {
    const message = request.history[index]!;
    if (message.role === "user" && message.content.trim() !== request.question.trim()) {
      return message.content;
    }
  }
  return null;
}

/**
 * A reply the cross-chat backstop changed is logged and tagged on the trace's
 * intent column ("cross_chat_removed", or "cross_chat_neutral" when nothing
 * but the neutral line was left), so a read of chat_traces finds every one.
 * The count only: the removed sentences carry the manager's own words.
 */
function noteCrossChatRemoval(check: CrossChatCheck): void {
  if (check.removed.length === 0) return;
  const neutral = check.content === CROSS_CHAT_NEUTRAL_REPLY;
  console.info(
    JSON.stringify({ event: "reply.cross_chat.removed", sentences: check.removed.length, neutral }),
  );
  const tag = neutral ? "cross_chat_neutral" : "cross_chat_removed";
  updateChatTrace({ intent: [chatTraceDraft()?.intent, tag].filter(Boolean).join("|") });
}
