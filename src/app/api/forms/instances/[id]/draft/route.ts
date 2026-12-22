import { NextResponse } from "next/server";
import { withoutTopicPrefix } from "@/lib/forms/coaching-topic-prefix";
import { keptPlanSteps, withPlanSteps } from "@/lib/forms/stated-plan-steps";
import { allFieldsRequiredEnabled, policySectionWholeEnabled, priorFormsUpToTodayEnabled, statedPlanStepsEnabled } from "@/lib/config/chat-quality-flags";
import { loopWriteUpSections } from "@/lib/forms/loop-write-up-sections";
import { withAccountFactsKept } from "@/lib/forms/account-facts-kept";
import { TERMINATION_OPTION, withTerminationPlan } from "@/lib/forms/termination-stated";
import { salesResultsOffenseLine, withCaChosenRule } from "@/lib/ai/ca-sales-prompt-lines";
import { isMsbCaDocument, monthYearOnObserved, withMonthYearOnObserved, withMsbObservedDraft } from "@/lib/forms/msb-ca";
import { firstMonthYear, monthYearFromManagerWords, msbMonthYearAskedEnabled } from "@/lib/forms/msb-month-year";
import { noteSpendUser } from "@/lib/ai/spend-meter";
import { withSpendMeter } from "@/lib/ai/spend-meter-run";

import { typoReadingText } from "@/lib/ai/typo-reading-copy";
import { cleanupChanges, SPELLING_CLEANUP_RULES, withOwnWords } from "@/lib/forms/spelling-cleanup";
import { protectedNameWords } from "@/lib/ai/typo-name-words";
import { accountOnlyRules, policyQueryNotes, withoutInventedDetail } from "@/lib/forms/account-only-policy-query";
import { getAnthropicClient } from "@/lib/ai/anthropic";
import { withAiTimeLimit } from "@/lib/ai/time-limit";
import { helperTimeoutMs } from "@/lib/config/ai-timeouts";
import { flaggedCitationWrite } from "@/lib/ai/policy-citation-fields";
import {
  actionPlanManagerOnlyEnabled,
  actionPlanSentencesEnabled,
  attendanceActionPlanEnabled,
  hideNoPolicyMatchNoticeEnabled,
  draftNoInventedPlanEnabled,
  attendancePolicyCitationEnabled,
  draftMergeEnabled,
  draftNeverBlankEnabled,
  payrollAmountFieldEnabled,
  policyCitationEnabled,
  policyPageRequiredEnabled,
  policySpecificTopicsEnabled,
  grammarAskNotAccountEnabled,
  sameFormCopyEnabled,
  sameFormCopyNewPersonEnabled,
  typoReadingRoutesEnabled,
  cardPolicyToDraftEnabled,
  formPatchReducerEnabled,
  draftWriteNeverSilentEnabled,
  draftWroteNothingNoticeEnabled,
  formEditSingleWriterEnabled,
  teamCardWordingEnabled,
  cardPolicyLabelEnabled,
  caProcedureBasisEnabled,
  caSalesPolicyEnabled,
  priorActionsNoSignedEnabled,
  secondRequestOwnAccountEnabled,
  proposalMakeItAboutEnabled,
  proposalPolicySetAsideEnabled,
  sameRequestOtherPersonEnabled,
  coachingObservedSavedEnabled,
  spellingCleanupEnabled,
  modelWarningLevelDiscardedEnabled,
} from "@/lib/config/chat-quality-flags";
import { notesMadeAbout } from "@/lib/ai/make-it-about";
import { withoutPolicyReferenceTurns } from "@/lib/ai/policy-reference-turn";
import { NOTHING_SET_ASIDE, policiesSetAside, setAsideAnything, valuesWithPolicySetAside, withoutPolicyTakeOff } from "@/lib/forms/policy-set-aside";
import { withoutAsksToTheApp } from "@/lib/ai/asks-to-the-app";
import { withoutAppInstructions } from "@/lib/ai/app-instructions";
import { AiError } from "@/lib/ai/errors";
import {
  assertLiveMode,
  assertNoConfigurationProblems,
  assertWithinRateLimit,
  errorResponse,
} from "@/lib/api/respond";
import { ACTIVE_BRAND } from "@/lib/brand";
import { CLAUDE_MAX_TOKENS, CLAUDE_MODEL } from "@/lib/config/models";
import { currentFormRequestText } from "@/lib/forms/current-request";
import { authorizeInstance, InstanceNotVisibleError } from "@/lib/forms/instance-scope";
import { readPriorFormsOnFile } from "@/lib/forms/prior-forms";
import {
  checkboxGroupsForVariant,
  parseFormDocument,
  parseFormVariants,
  interpolate,
  objectiveRowFields,
  type FormField,
} from "@/lib/forms/document";
import { applyAssistantDraft, applyStatedFacts } from "@/lib/forms/instances";
import { recordPriorFormsUnavailable } from "@/lib/forms/prior-forms-unavailable";
import {
  employmentChangeKind,
  readEmploymentChange,
  statedFactValues,
} from "@/lib/forms/employment-change";
import {
  PERFORMANCE_MANAGEMENT_DRAFT_RULES,
  SENSITIVE_ACTION_NOTICE,
  refuseSensitiveSelections,
} from "@/lib/forms/escalation-guard";
import {
  PM_DRAFT_UNAVAILABLE_NOTICE,
  performanceManagementGovernance,
} from "@/lib/forms/pm-governance";
import { PERFORMANCE_MANAGEMENT_FRAMEWORK } from "@/lib/knowledge/document-roles";
import {
  SupabaseKnowledgeProvider,
  type OfficialPolicyManualResult,
} from "@/lib/knowledge/providers/supabase";
import {
  draftableCheckboxGroups,
  draftableFields,
  draftableNumberedLists,
  enforceResponsibilities,
} from "@/lib/forms/responsibility";
import { stripPlaceholdersFromDraft } from "@/lib/forms/drafted-text";
import { splitAppCitationLine } from "@/lib/forms/app-citation-line";
import { withCardTimes } from "@/lib/forms/card-times";
import { withoutUnstatedDates } from "@/lib/forms/form-date-grounding";
import {
  FOLLOW_UP_TIMEFRAME_RULES,
  guardFollowUpTimeframe,
} from "@/lib/forms/follow-up-timeframe";
import {
  EXPECTATION_LABEL,
  GOING_FORWARD_LABEL,
  OBSERVED_EXPECTATION,
  OBSERVED_LABEL,
  PLAN_OF_ACTION,
  guardNarrativeDraft,
  managerTypedGoingForward, withoutGoingForward,
} from "@/lib/forms/narrative-draft";
import {
  dropUngroundedPolicy,
  groundPolicy,
  groundingNotice,
  provenanceFor,
  refuseOffenseLabelEchoes,
} from "@/lib/forms/policy-grounding";
import {
  POLICY_ATTRIBUTION_REMOVED_NOTICE,
  POLICY_CLAIM_REMOVED_NOTICE,
  POLICY_REQUIREMENT_REMOVED_NOTICE,
  POLICY_SEPARATION_RULES,
  genericCompliancePlan,
  stripUnsupportedPolicyAttributions,
  stripUnsupportedPolicyClaims,
  stripUnsupportedPolicyRequirements,
} from "@/lib/forms/policy-claim-guard";
import {
  DERIVED_POLICY_FIELD_KEYS,
  applyDerivedPolicyFields,
  formDerivedProvenance,
} from "@/lib/forms/policy-fields";
import {
  approvedManualConfirmed,
  boxSectionNames,
  headingKey as manualHeadingKey,
  OFFENSE_MANUAL_SECTIONS,
  sectionHeadingsFor,
  isApprovedPolicyManualTitle,
  manualSectionsFor,
  officialManualProvenance,
  type ManualSection,
  unconfirmedManualNotice,
  offenseKeyForManualHeading,
} from "@/lib/forms/official-policy-manual";
import { manualGroundedPolicies, policyFieldValue } from "@/lib/forms/policy-citation";
import { cardPolicyHeading, cardPolicyPhrase } from "@/lib/forms/card-policy";
import {
  EPP_POLICY_REFERENCE_KEY,
  EPP_POLICY_RULES,
  eppPolicyBlock,
  eppPolicyPassages,
  eppPolicyReference,
  eppPolicyTopics,
} from "@/lib/forms/epp-policy";
import {
  EXIT_DETAILS_TRIMMED_NOTICE,
  EXIT_DRAFT_RULES,
  applyExitDraft,
  isExitDocumentKeys,
  withoutDerivedKeys,
} from "@/lib/forms/exit-draft";
import { EXIT_DERIVED_KEYS, readExitFacts } from "@/lib/forms/exit-facts";
import { terminationDetails } from "@/lib/forms/exit-termination-details";
import { EXIT_DETAIL_FIELDS, EXIT_OPTION, EXIT_TYPE_GROUP } from "@/lib/forms/exit-library";
import { ABSENCE_CLAIM_REMOVED_NOTICE, guardAbsenceClaims } from "@/lib/forms/absence-claims";
import { describesIncident, describesMoreThanTheRequest } from "@/lib/forms/corrective-action-intake";
import {
  STANDARDS_OF_CONDUCT,
  caPolicyAmbiguousNotice,
  describedPolicyChoiceNotice,
  groundConductPolicy,
  groundMissedEvent,
  MISSED_EVENT_OFFENSE,
  missedEventPhrase,
  describedAttendanceKeys,
  readCaPolicy,
  statedOffenseKeys,
  withConductOffense,
  withStatedOffense,
  withoutCleaningDuty,
  besideAttendanceKeys,
} from "@/lib/forms/ca-policy";
import { CA_SALES_POLICY_RULE, withSalesOffense } from "@/lib/forms/ca-sales-policy";
import { ATTENDANCE_POLICY, CA_REVISION_8_OFFENSE_RULE, offeredOffenseKey, withOfferedOffense } from "@/lib/forms/offense-keys";
import { datesInText, priorStepDate } from "@/lib/forms/form-date-answer";
import {
  SPECIFIC_SECTION_BOXES,
  describedManualChoices,
  describedManualSection,
  manualSectionNamedBy,
  namedManualSection,
} from "@/lib/forms/named-policy-section";
import { OTHER_WRITE_IN_INSTRUCTION, specificTopic, withConductLinePage, withConductLineWording, withoutPrimedTopic } from "@/lib/forms/specific-policy-topics";
import {
  PAYROLL_AMOUNT_KEY,
  PAYROLL_AMOUNT_STATED_KEYS,
} from "@/lib/forms/payroll-amount-field";
import {
  PAYROLL_DEDUCT_KEY,
  isPayrollDeductAnswer,
  payrollAmountFromConversation,
  payrollDeductAmount,
} from "@/lib/forms/payroll-deduct";
import {
  actionPlanProvenance,
  correctiveActionPlan,
  fixedActionPlanKey,
  planPayrollAmount,
  type ActionPlanInput,
} from "@/lib/forms/ca-action-plan";
import { twoSentenceActionPlan } from "@/lib/forms/action-plan-sentences";
import { attendanceActionPlan, isAttendancePlan, missedMeetingNotLateness } from "@/lib/forms/attendance-action-plan";
import { absenceWriteUp } from "@/lib/forms/absence-write-up";
import { withPayrollSentence } from "@/lib/forms/plan-payroll-sentence";
import { managerTypedActionPlan } from "@/lib/forms/manager-action-plan";
import { firstNameNotPronouns, otherRosterPeopleIn } from "@/lib/forms/first-name-write-up";
import { withoutUnsaidPlace } from "@/lib/forms/unsaid-place";
import { appConfig } from "@/lib/ai/agent-loop/app-config";
import { accountPassage } from "@/lib/forms/account-passage";
import { cardSectionQuote } from "@/lib/forms/section-quote";
import { loopCoachingWriteUp } from "@/lib/forms/loop-coaching-write-up";
import { cardNotesPayrollAmount } from "@/lib/forms/card-payroll-amount";
import {
  citeAttendanceForTardiness,
  policyFieldsWithCitation,
  sectionsWithNameAndPage,
} from "@/lib/forms/required-policy-citation";
import { retainFilledFields } from "@/lib/forms/draft-merge";
import {
  DRAFT_RETRY_BACKOFF_MS,
  withinDraftBudget,
  callSaidAnything,
  emptyCallReason,
  holdsNarrative,
  managerWordsObservation,
  modelFailureReason,
  notesHoldAccount,
  pauseBeforeRetry,
  readDraftedCall,
  recordDraftOutcome,
  type DraftedCall,
} from "@/lib/forms/draft-never-blank";
import { WARNING_TYPE_KEY } from "@/lib/forms/corrective-action-intake";
import { WARNING_LEVEL_KEYS, WARNING_LEVEL_STATED_KEYS, warningLevelFromTurns, withoutModelWarningLevel } from "@/lib/forms/warning-level";
import {
  COACHING_CONTEXT_RULES,
  COACHING_TYPE_KEY,
  LANGUAGE_CLEANUP_RULES,
  guardCoachingFraming,
} from "@/lib/forms/coaching-framing";
import { offenseBasisProperty, readOffenseBasis, withoutUnreasonedConduct, type OffenseBasis } from "@/lib/forms/ca-conduct-reason";
import { guardOtherWriteIn } from "@/lib/forms/other-write-in";
import { withoutRequestInObservation } from "@/lib/forms/request-observation";
import {
  MANAGER_FOLLOW_UP_RULES,
  guardManagerFollowUp,
  hasManagerFollowUpKeys,
} from "@/lib/forms/follow-up-observation";
import { TEAM_SUBJECT_RULES, isTeamSubject } from "@/lib/forms/team-subject";
import { teamCardNotes } from "@/lib/forms/whole-team-coaching";
import { applyEmployeeName, employeeFirstName, employeeNameRules } from "@/lib/forms/employee-reference";
import {
  LEGACY_PREVIOUS_ACTION_DATE_KEY,
  NO_PRIOR_ACTION,
  NO_PRIOR_ACTIONS_FOUND,
  PRIOR_ACTIONS_KEY,
  groundPriorActions,
  isNoHistoryLine,
  withoutNoHistoryLines,
} from "@/lib/forms/prior-actions";

/**
 * The revision-4 Corrective Action Form's "Date of previous corrective action"
 * line. Still filled on drafts pinned to that version; revision 5 replaced it
 * with the prior-actions list (`prior-actions.ts`).
 */
const PREVIOUS_ACTION_DATE_KEY = LEGACY_PREVIOUS_ACTION_DATE_KEY;
import { EXIT_PERMANENT_ADDRESS_KEY, exitDetailValues, exitStatedKeys, readExitDetails } from "@/lib/forms/exit-details";
import { businessToday } from "@/lib/business-date";
import { updateChatTrace } from "@/lib/ai/chat-trace-store";
import { conductLineWithoutUnderPerformance, leaveOutOtherWriteInLine, leaveOutUnderPerformanceLine } from "@/lib/ai/stale-prompt-lines";
import {
  correctDraftedDates,
  draftBriefDates,
  formDateBrief,
  groundedSourceWithFormDate,
  resolveFormDate,
} from "@/lib/forms/form-date-grounding";
import { unreadDayBrief, unreadDayNotice, unreadIncidentDay } from "@/lib/forms/unread-day-date";
import { heldForHr } from "@/lib/forms/hr-approval-rules";

/**
 * POST /api/forms/instances/[id]/draft
 *
 * Ask Sunny drafts a form the manager has already started. It is the SAME
 * assistant as the rest of the app — same client, same model configuration —
 * doing a different job, not a second chatbot.
 *
 * WHAT THE MODEL IS AND IS NOT TRUSTED WITH:
 *
 *   The field list comes from the STORED TEMPLATE VERSION, not from the
 *   request. A client cannot widen what may be written by sending a longer
 *   list, which is exactly what the previous prototype allowed.
 *
 *   Only fields the template marks `ai` are described to it, and whatever comes
 *   back is filtered again by `applyAssistantDraft` before anything is stored.
 *   Signature fields have no key to address in the first place.
 *
 *   Policy-quoting fields are drafted only from retrieved approved policy. When
 *   retrieval finds nothing, those fields are withheld — the response says so
 *   and the manager writes them. An invented policy quotation on a disciplinary
 *   record is the single worst thing this feature could produce.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

interface DraftBody {
  /** What the manager described, in their own words. */
  notes?: string;
  topic?: string;
  /**
   * A REDRAFT FROM CHAT, of a form the manager may already have filled in by
   * hand. What they typed stays; their offense tick decides the citation;
   * only the policy lines are replaced, and only by a cited value. See
   * `lib/forms/chat-redraft.ts`.
   */
  keepManagerValues?: boolean;
  /**
   * NEXT_PUBLIC_CARD_POLICY_TO_DRAFT_ENABLED: the policy heading the card the
   * manager pressed Create on cited ("Late Opening"). Used only where the
   * pinned manual has that heading. See `lib/forms/card-policy.ts`.
   */
  cardPolicy?: string;
  /** Pau (17 Nov 2026): the card's whole policy line, written under a Coaching Form's Details (`cardPolicyLineFor`). */
  cardPolicyLine?: string;
  /** The coaching topic the agent loop's card carried (`coachingTopic`), for the form's Other topic (QA, 17 Nov 2026). */
  cardTopic?: string;
  /** STATED_PLAN_STEPS_ENABLED (f062): the plan steps the card carried, re-checked against the notes before use. */
  cardPlanSteps?: unknown;
  /** The agent loop card's attendance record ("absence" / "lateness" / "both"; QA's production audit, 20 Nov 2026, item 21). */
  cardAttendance?: string;
  /**
   * HOTFIX (QA, 17 Nov 2026; the tester's form 7545d162): the "Other — <topic>" the card cited ("10-minute
   * sanitization"). With NEXT_PUBLIC_CARD_POLICY_TO_DRAFT_ENABLED, a Corrective Action whose Type of Offense offers Other
   * ticks it, Policy Violated reads "Other — <topic>", and the drafter is told so. See `cardOtherTopic`.
   */
  cardOther?: string;
  /** HOTFIX (QA, 17 Nov 2026): the card came from the agent loop, so its policy is the form's (`loopCardHeading`). */
  cardFromLoop?: boolean;
  /** The prior actions the loop's card recorded ("" for none), sent with `cardFromLoop` (Pau via QA, 20 Nov 2026). */
  cardPriorActions?: string;
  /** The loop's card could not read the forms on file (audit, 28 Nov 2026): Prior actions is never written "N/A" for it. */
  cardPriorFormsUnread?: boolean;
  /**
   * The loop card's own account (`issue`), the record of what the manager said: the saved account keeps its times
   * (QA, 20 Nov 2026; c198, `withCardTimes`) and every fact on it (QA's live test of #1121, f061, `account-facts-kept.ts`).
   */
  cardAccount?: string;
  /** Field values the loop read from this template's own definition (MSB CA coachings, prior CAs, scores). */
  cardTemplateValues?: Record<string, string>;
  /** Checkbox groups read the same way. */
  cardTemplateChecked?: Record<string, string[]>;
  /**
   * SAME_FORM_COPY_NEW_PERSON_ENABLED: the form the card was asked to copy
   * ("the same draft that we did with <name>"). Re-checked: this account's
   * own form of this template, still visible to it. See
   * `lib/forms/same-form-copy.ts`.
   */
  copyFromInstanceId?: string;
}

function fieldBrief(field: FormField, variantLabel: string | null): string {
  const label = interpolate(field.label, null).replace(/\{\{\w+\}\}/g, variantLabel ?? "the employee");
  /*
   * A NARRATIVE FIELD'S SHAPE COMES FROM THE RULES, NOT FROM ITS HELP TEXT.
   *
   * `help` is manager-facing guidance stored on the version, and a published
   * version is immutable — so a form published before the section contract
   * changed still carries the older wording. Sending both would put two
   * different instructions in front of the model about the same field. The
   * rules below are the contract; the marker is what points at them.
   */
  const help = field.help && !field.narrative ? ` (${field.help})` : "";
  const grounded = field.policyGrounded ? " [quote approved policy only]" : "";
  const narrative = field.narrative ? ` [${field.narrative}]` : "";
  return `- ${field.key}: ${label}${help}${grounded}${narrative}`;
}

/**
 * The pinned manual's rows, or a reason there are none.
 *
 * WRAPPED SO A KNOWLEDGE-BASE OUTAGE CANNOT FAIL A DRAFT. Every other field on
 * the form is still draftable without a citation, and the manager gets the
 * blank policy line and the notice that goes with it — which is the same
 * outcome as a manual that is not in the corpus, and the right one.
 */
async function readOfficialPolicyManual(
  wanted: boolean,
): Promise<OfficialPolicyManualResult> {
  if (!wanted) return { ok: false, reason: "" };
  try {
    return await new SupabaseKnowledgeProvider().fetchOfficialPolicyManual(
      ACTIVE_BRAND.knowledgeScopeId,
    );
  } catch {
    return { ok: false, reason: "The official policy manual could not be read." };
  }
}

/** SPEND_GUARD_ALL_CALLS_ENABLED: this route's Claude calls are counted (`ai/spend-meter.ts`). Off, as before. */

/* QA f071 / c259: the headings filed under another box are `READERS_LINE_HEADINGS` (forms/readers-line-headings.ts); since Pau's 23 Nov 2026 ruling their saved Policy Violated is the card's line too, page included. */

/**
 * Port from the sibling app (its QA's live re-run, 23 Nov 2026, A1): the topic a loop card's policy line names after
 * "Other — " ("Other — Opening checklist"), the Coaching Form's Other write-in; null when the card cites "Other" alone or no Other.
 */
function cardOtherTopic(line: unknown): string | null {
  if (typeof line !== "string") return null;
  const topic = /(?:^|;\s*)other\s*[—–:-]\s*([^;]+)$/i.exec(line.trim())?.[1]?.trim() ?? "";
  return topic ? topic.slice(0, 120) : null;
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return withSpendMeter("forms_draft", () => postFormsDraft(request, context));
}

async function postFormsDraft(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    /* When this request began: DRAFT_NEVER_BLANK_ENABLED stops retrying past its budget. */
    const startedAt = Date.now();
    assertLiveMode();
    assertNoConfigurationProblems();
    const { id } = await context.params;
    /*
     * The TEMPLATE'S OWN permission, and the form's salon. This asked for
     * `create_coaching_form` on every template, so a role that may draft a
     * coaching form could have Ask Sunny write into a Disciplinary Plan of
     * Action — at any salon, on a guessed UUID.
     */
    const { actor, loaded } = await authorizeInstance(request, id, "edit");
    noteSpendUser(actor.id);
    assertWithinRateLimit(request, "chat");

    if (loaded.instance.status !== "draft") {
      return NextResponse.json(
        { error: "This form is finalized. Create a revision to change it." },
        { status: 409 },
      );
    }
    // HR APPROVAL: a waiting form is not redrafted by the assistant; its creator, a sender or HR edits it on the form (owner, 24 Nov 2026).
    if (heldForHr(loaded.instance.hrApprovalState)) {
      return NextResponse.json(
        { error: "This form is waiting for HR approval. Change it on the form itself; HR sees your changes.", code: "HELD_FOR_HR" },
        { status: 409 },
      );
    }

    const body = ((await request.json().catch(() => null)) ?? {}) as DraftBody;
    // GRAMMAR_ASK_NOT_ACCOUNT_ENABLED: "can you clean up my grammar …?" is no account (`ai/asks-to-the-app.ts`).
    // PASTED_REVIEW_NOT_ACCOUNT_ENABLED: a pasted reviewer's notes are no account (`ai/pasted-review.ts`).
    const sent = (await import("@/lib/ai/pasted-review")).readWithoutPastedReview(String(body.notes ?? "").trim().slice(0, 4000)).trim();
    // SAME_REQUEST_OTHER_PERSON_ENABLED: "the same thing for <B>" is drafted from the earlier request, read with <B>'s name.
    const typed = sameRequestOtherPersonEnabled()
      ? (await import("@/lib/forms/same-request-other-person")).notesForOtherPerson({
          notes: sent,
          employeeName: loaded.instance.employeeName,
          templateKey: loaded.instance.templateKey,
          roster: await (await import("@/lib/forms/employee-roster")).loadScopedRoster(actor.scope).catch(() => []),
        })
      : sent;
    // APP_INSTRUCTIONS_NOT_ACCOUNT_ENABLED: "Please word it in a professional way. I need the policy attached as well." is no account.
    const asked = withoutAppInstructions(grammarAskNotAccountEnabled() ? withoutAsksToTheApp(typed).trim() : typed).trim();
    // CREATE_COMMAND_POINTS_TO_CARD_ENABLED / CARD_COMPLAINT_NOT_ACCOUNT_ENABLED: "create it" or "this proposal is out of
    // date" is no account (`ai/card-meta-turn.ts`).
    const asTyped = (await import("@/lib/ai/card-meta-turn")).withoutCardMetaTurns(asked);
    // TYPO_READING_ROUTES_ENABLED: the readers below see "coahed", "notcie", "amont" as the words they can only be.
    const read = typoReadingRoutesEnabled() ? typoReadingText(asTyped, await protectedNameWords()) : asTyped;
    // PROPOSAL_MAKE_IT_ABOUT_ENABLED: "make it about showing up late …" makes "Showing up late." the account from that turn on (`ai/make-it-about.ts`).
    const about = proposalMakeItAboutEnabled() ? notesMadeAbout(read) : read;
    // PROPOSAL_POLICY_SET_ASIDE_ENABLED: a policy the manager took off stays off the draft, and the take-off sentence is no account (`forms/policy-set-aside.ts`).
    const setAside = proposalPolicySetAsideEnabled() ? policiesSetAside(about.split(/\n{2,}/)) : NOTHING_SET_ASIDE;
    const notes = setAsideAnything(setAside) ? withoutPolicyTakeOff(about.split(/\n{2,}/)).join("\n\n") : about;
    if (notes.length < 10) {
      throw new AiError(
        "bad_request",
        "Tell Ask Sunny what happened before asking for a draft.",
        400,
      );
    }

    /*
     * ========================================================================
     * THE FACTS OF A DEMOTION OR TRANSFER COME FROM THE MANAGER'S WORDS
     * ========================================================================
     *
     * Before the model runs, so the facts land even if drafting fails, and
     * never through the model: they are `manager` fields it cannot write. The
     * reading is deterministic over these same notes, and only empty fields
     * are filled — see `applyStatedFacts`. Keyed on the template because
     * reading "she's an SD" onto a coaching form's blank Job Title would be a
     * change to forms nobody asked about.
     */
    const changeKind = employmentChangeKind(loaded.instance.templateKey);
    /*
     * THE AMOUNT THE MANAGER STATED, onto the blank Payroll deduction amount
     * line. Only when that line is on, payroll is already Yes, and these notes
     * state a figure. A quoted policy amount is not written. An empty line
     * stays empty. See `payrollAmountFromConversation`.
     */
    if (payrollAmountFieldEnabled()) {
      const payrollAnswer =
        (loaded.values ?? [])
          .find((row) => row.fieldKey === PAYROLL_DEDUCT_KEY)
          ?.checked.find(isPayrollDeductAnswer) ?? null;
      // QA's code audit (20 Nov 2026, item 20): a loop card's amount is the card's own line in the notes.
      const amount =
        body.cardFromLoop === true
          ? payrollAnswer === "yes" ? cardNotesPayrollAmount(notes) : null
          : payrollAmountFromConversation([{ role: "user", content: notes }], {
              payrollAnswer,
            });
      // FORM_EDIT_SINGLE_WRITER_ENABLED: each stated-facts write through the one writer (`lib/forms/form-write.ts`).
      if (amount && formEditSingleWriterEnabled()) {
        await (await import("@/lib/forms/form-write")).statedWrite(
          id,
          { values: { [PAYROLL_AMOUNT_KEY]: amount }, checked: {} },
          actor.id,
          PAYROLL_AMOUNT_STATED_KEYS,
          { notes },
        );
      } else if (amount) {
        await applyStatedFacts(
          id,
          { values: { [PAYROLL_AMOUNT_KEY]: amount }, checked: {} },
          actor.id,
          PAYROLL_AMOUNT_STATED_KEYS,
        );
      }
    }
    const statedFacts = changeKind
      ? formEditSingleWriterEnabled()
        ? await (await import("@/lib/forms/form-write")).statedWrite(
            id,
            statedFactValues(readEmploymentChange([notes], businessToday())),
            actor.id,
            undefined,
            { notes },
          )
        : await applyStatedFacts(
            id,
            statedFactValues(readEmploymentChange([notes], businessToday())),
            actor.id,
          )
      : [];

    const document = loaded.version.document;
    const variantKey = loaded.instance.variantKey;
    const variant =
      parseFormVariants(loaded.version.variants).find((entry) => entry.key === variantKey) ?? null;

    const fields = draftableFields(document, variantKey);
    const groups = draftableCheckboxGroups(document, variantKey);
    const lists = draftableNumberedLists(document, variantKey);
    /*
     * The plan rows of an objective table, which are ordinary fields in
     * `fields` above — this is only how many there are and what they are
     * called, for the rule that keeps the unsupported ones blank.
     */
    const objectiveRows = objectiveRowFields(document, variantKey).filter((row) =>
      fields.some((field) => field.key === row.key),
    );
    if (fields.length === 0 && groups.length === 0 && lists.length === 0) {
      return NextResponse.json({ values: {}, checked: {}, withheld: [], notice: null, statedFacts });
    }

    /*
     * SAME_FORM_COPY_NEW_PERSON_ENABLED: the card names the form it copies
     * (asked for before this person was named), so the copy comes from that
     * form, never from re-reading the card's wording.
     */
    if (sameFormCopyEnabled() && sameFormCopyNewPersonEnabled() && typeof body.copyFromInstanceId === "string") {
      const copy = await import("@/lib/forms/same-form-copy");
      const source = await copy.ownCopySourceById({
        actor,
        instanceId: body.copyFromInstanceId,
        templateKey: loaded.instance.templateKey,
        targetInstanceId: id,
        targetEmployeeName: loaded.instance.employeeName,
      });
      if (source) {
        const copied = await copy.copyFormContent({ source, target: loaded, actorId: actor.id, notes });
        if (Object.keys(copied.values).length > 0 || Object.keys(copied.checked).length > 0) {
          return NextResponse.json({
            values: copied.values,
            checked: copied.checked,
            withheld: [],
            notice: copy.copiedNotice(source.instance),
            statedFacts,
          });
        }
      }
    }
    /*
     * "DO THE SAME COACHING FORM FOR <ANOTHER PERSON>" (SAME_FORM_COPY_ENABLED).
     * The content of the manager's own earlier form of this template, name
     * swapped, instead of a draft from a conversation that never held it. No
     * model call. See `lib/forms/same-form-copy.ts`.
     */
    if (sameFormCopyEnabled()) {
      const copy = await import("@/lib/forms/same-form-copy");
      /*
       * Only the card's own request asks for a copy — the last turn of the
       * notes (live check B2, 31 Oct 2026: "create a coaching form for remy
       * calder" after an earlier "Do the same coaching form for remy calder"
       * in the same chat was copied too).
       */
      if (copy.asksForSameForm(copy.requestTurn(notes))) {
        const source = await copy.findOwnCopySource({
          actor,
          templateKey: loaded.instance.templateKey,
          targetInstanceId: id,
          targetEmployeeName: loaded.instance.employeeName,
          text: notes,
        });
        if (source) {
          const copied = await copy.copyFormContent({ source, target: loaded, actorId: actor.id, notes });
          if (Object.keys(copied.values).length > 0 || Object.keys(copied.checked).length > 0) {
            return NextResponse.json({
              values: copied.values,
              checked: copied.checked,
              withheld: [],
              notice: copy.copiedNotice(source.instance),
              statedFacts,
            });
          }
        }
      }
    }

    /*
     * ========================================================================
     * THE RESIGNATION/EXIT FORM'S FACTS ARE NOT THE MODEL'S TO WRITE
     * ========================================================================
     *
     * Read off the stored version's KEYS, the way the derived policy fields
     * are, so no template key is special-cased here. The dates and the
     * Resignation Details ticks are taken out of what the model is shown and
     * computed from the manager's notes after it answers — see
     * `lib/forms/exit-draft.ts`. Every other template is untouched: none of
     * them carries these keys.
     */
    const isExitForm = isExitDocumentKeys([
      ...fields.map((field) => field.key),
      ...groups.map((group) => group.key),
    ]);
    /*
     * THE CORRECTIVE ACTION FORM'S ACTION PLAN IS NOT DRAFTED. District
     * Manager feedback, 21 Oct 2026: two sentences, the policy reviewed and
     * the closing (plus the deduction, where payroll deduct is Yes). Built by
     * code after the policy is cited — see `ca-action-plan.ts` — so the model
     * is not shown the field, and anything it returns for it is dropped.
     */
    const fixedPlan = fixedActionPlanKey(loaded.instance.templateKey, document, variantKey);
    const promptFields = fields.filter(
      (field) => !EXIT_DERIVED_KEYS.has(field.key) && field.key !== fixedPlan?.key,
    );
    /*
     * MODEL_WARNING_LEVEL_DISCARDED_ENABLED: THE TYPE OF WARNING IS THE MANAGER'S, NEVER THE MODEL'S (Ask Bubbles, 9 Oct
     * 2026; Sunny's 38g live test, 14 Nov 2026). The group is not shown to the model, and a level it ticks anyway is
     * dropped below. A level the manager stated was ticked at creation and is kept. Off, the model is shown every group.
     */
    const modelWarningGroup = modelWarningLevelDiscardedEnabled()
      ? (groups.find(
          (group) => group.key === WARNING_TYPE_KEY && group.options.some((option) => WARNING_LEVEL_KEYS.has(option.key)),
        ) ?? null)
      : null;
    const promptGroups = groups.filter((group) => !EXIT_DERIVED_KEYS.has(group.key)).filter((group) => group.key !== modelWarningGroup?.key);
    /*
     * MODEL_WARNING_LEVEL_DISCARDED_ENABLED, AND THE LEVEL THE MANAGER SAID IN THESE TURNS (as Ask Bubbles does): a level
     * stated in the turns the form is drafted from ("5. verbal warning") is the manager's statement, written before the
     * model runs and only into an empty box (a level ticked at creation stays). History is not a statement
     * (`statedWarningLevel`). Unstated stays empty.
     */
    if (modelWarningGroup) {
      const said = warningLevelFromTurns(notes.split(/\n+/));
      const offered = modelWarningGroup.options.map((option) => option.key);
      const statedLevel = said && offered.includes(said) ? { [modelWarningGroup.key]: [said] } : null;
      if (statedLevel) {
        if (formEditSingleWriterEnabled()) {
          await (await import("@/lib/forms/form-write")).statedWrite(id, { values: {}, checked: statedLevel }, actor.id, WARNING_LEVEL_STATED_KEYS, { notes });
        } else {
          await applyStatedFacts(id, { values: {}, checked: statedLevel }, actor.id, WARNING_LEVEL_STATED_KEYS);
        }
      }
    }

    /*
     * THE EXIT FORM'S DETAILS LINES, FROM THE MANAGER'S OWN WORDS — the
     * resignation date, how and why they left, and the yes/no answers they
     * gave (items and key returned, payroll deduction, minimum wage, bonus,
     * rehire). The same path as a demotion's facts above: `manager` fields
     * the model never sees, read deterministically from these notes by
     * `exit-details.ts`, written before the model runs and only into empty
     * lines. Anything the manager did not say stays blank.
     */
    /*
     * QA item 17 (20 Nov 2026; the production audit's exit form): the lines the manager STATED on this exit form (written
     * as their statement at Create: the agent loop's termination, reason and payroll answer) are never replaced by the
     * reader, the derived ticks or the model. A stated involuntary separation is not a resignation: the reader's
     * "resignation method" and its own type tick are not written for it (the termination story landed in the method).
     */
    const exitStatedRows = isExitForm
      ? (loaded.values ?? []).filter((row) => row.provenance?.source === "manager_statement" && ((row.value ?? "").trim() !== "" || row.checked.length > 0))
      : [];
    const exitStatedKeysNow = new Set(exitStatedRows.map((row) => row.fieldKey));
    const statedInvoluntary = exitStatedRows.some((row) => row.fieldKey === EXIT_TYPE_GROUP && row.checked.includes(EXIT_OPTION.immediateInvoluntary));
    const withoutStatedExit = (read: { values: Record<string, string>; checked: Record<string, string[]> }) => ({
      // QA's f077: a termination has no resignation date either (the reader read "notice given 11/17" as one).
      values: Object.fromEntries(Object.entries(read.values).filter(([key]) => !exitStatedKeysNow.has(key) && !(statedInvoluntary && (key === EXIT_DETAIL_FIELDS.resignationMethod || key === EXIT_DETAIL_FIELDS.resignationDate)))),
      checked: Object.fromEntries(Object.entries(read.checked).filter(([key]) => !exitStatedKeysNow.has(key) && !(statedInvoluntary && key === EXIT_TYPE_GROUP))),
    });
    /*
     * ONLY THE MANAGER'S OWN ADDRESS (Pau via QA, item 19): the Permanent Address is kept only when it is in the manager's
     * own lines of the notes. A loop card's lines ("What happened: …") are the agent loop's words, never the manager's.
     */
    const exitDetails = isExitForm ? readExitDetails(notes, businessToday()) : null;
    /*
     * Port from Ask Bubbles (#1021, U26; its QA's round 2, 22 Nov 2026): on a loop card's Create, How Employee Resigned is
     * read only from the sentences the exit form's own reader reads a resignation type from (`resignationStatementMethod`),
     * never from a voicemail someone else left in the account before it. The card's own method (the model's, checked) was
     * written at Create and is kept; with no stating sentence, the account is read as before.
     */
    if (exitDetails && body.cardFromLoop === true) {
      const { resignationStatementMethod } = await import("@/lib/forms/exit-details");
      const { notesWithoutCardLines } = await import("@/lib/forms/draft-notes");
      const stated = resignationStatementMethod(notesWithoutCardLines(notes), businessToday());
      if (stated !== undefined) exitDetails.resignationMethod = stated;
    }
    if (exitDetails?.permanentAddress) {
      const { addressTypedIn } = await import("@/lib/forms/exit-details");
      const managerLines = body.cardFromLoop === true ? (await import("@/lib/forms/draft-notes")).notesWithoutCardLines(notes) : notes;
      if (!addressTypedIn(exitDetails.permanentAddress, managerLines)) delete exitDetails.permanentAddress;
    }
    /*
     * Pau via QA (20 Nov 2026, item 15; Runner 2's c151): on a loop card's Create the Details lines name the employee by
     * first name, never "she"/"her" ("Reason for resignation: she said her new job pays more").
     */
    const exitDetailsRead = (details: NonNullable<typeof exitDetails>) => {
      const read = exitDetailValues(details);
      if (body.cardFromLoop !== true) return read;
      return { ...read, values: firstNameNotPronouns(read.values, loaded.instance.employeeName, new Set(Object.keys(read.values))).values };
    };
    const exitStatedFacts = isExitForm && exitDetails
      ? formEditSingleWriterEnabled()
        ? await (await import("@/lib/forms/form-write")).statedWrite(
            id,
            withoutStatedExit(exitDetailsRead(exitDetails)),
            actor.id,
            exitStatedKeys(),
            { notes },
          )
        : await applyStatedFacts(
            id,
            withoutStatedExit(exitDetailsRead(exitDetails)),
            actor.id,
            // EXIT_INTAKE_FIX_ENABLED adds the Permanent Address the manager typed.
            exitStatedKeys(),
          )
      : [];
    /*
     * THE PERMANENT ADDRESS FROM WOVEN (port from Ask Bubbles; Pau, 25 Nov 2026: "can we auto add the permanent address
     * in exit form? from woven?"). WOVEN_EXIT_ADDRESS_ENABLED: where the manager typed no address and the line is still
     * empty, the employee's home address is read live from Woven (`exit-woven-address.ts`: exactly one person by that
     * name at a salon this manager may see) and written into that one line, with Woven as its provenance and a notice
     * to confirm it. Nothing is stored anywhere else. Off, or with any doubt, the line stays blank as before.
     */
    const wovenAddressFilled: string[] = [];
    if (
      isExitForm &&
      !exitDetails?.permanentAddress &&
      !exitStatedFacts.includes(EXIT_PERMANENT_ADDRESS_KEY) &&
      !(loaded.values ?? []).some((row) => row.fieldKey === EXIT_PERMANENT_ADDRESS_KEY && (row.value ?? "").trim() !== "")
    ) {
      const { wovenExitAddress, wovenExitAddressEnabled } = await import("@/lib/forms/exit-woven-address");
      const address = wovenExitAddressEnabled()
        ? await wovenExitAddress({
            employeeName: loaded.instance.employeeName,
            scope: actor.scope,
            role: actor.role,
            locationId: loaded.instance.locationId,
          })
        : null;
      if (address) {
        const only = new Set([EXIT_PERMANENT_ADDRESS_KEY]);
        const stated = { values: { [EXIT_PERMANENT_ADDRESS_KEY]: address }, checked: {} };
        wovenAddressFilled.push(
          ...(formEditSingleWriterEnabled()
            ? await (await import("@/lib/forms/form-write")).statedWrite(id, stated, actor.id, only, { notes, statedSource: "woven" })
            : await applyStatedFacts(id, stated, actor.id, only, "woven")),
        );
      }
    }

    /*
     * ========================================================================
     * DOES THE PROGRESSION FRAMEWORK GOVERN THIS FORM?
     * ========================================================================
     *
     * DERIVED FROM THE STORED VERSION, never from the request. Drafting a
     * Follow-Up Coaching Form means choosing a Next Step from Continue,
     * Role-play, EPP, DPOA and Leadership Review; drafting a DPOA means choosing
     * a Type of Warning. Those are positions on the approved ladder, and until
     * now the document that defines that ladder governed the chat answer path
     * and not the one place Ask Sunny writes an escalation onto a record.
     *
     * See `pm-governance.ts` for the three signals and for why the plain
     * Coaching Form is deliberately NOT governed.
     */
    const governance = performanceManagementGovernance({
      layoutFamily: loaded.instance.layoutFamily,
      document,
      variantKey,
    });

    const readFramework = () =>
      new SupabaseKnowledgeProvider()
        .fetchRoleGrounding(
          PERFORMANCE_MANAGEMENT_FRAMEWORK,
          ACTIVE_BRAND.knowledgeScopeId,
        )
        .catch(() => null);
    let progression = governance.governed
      ? await readFramework()
      : null;
    /*
     * DRAFT_NEVER_BLANK_ENABLED: a framework read that failed (a timeout or a
     * dropped connection under load reads as `null` here) is tried again,
     * after 1 s and then 3 s, before the draft is withheld for want of it.
     */
    let frameworkReads = 1;
    while (
      draftNeverBlankEnabled() &&
      governance.governed &&
      (progression === null || !progression.ok) &&
      frameworkReads <= DRAFT_RETRY_BACKOFF_MS.length &&
      withinDraftBudget(startedAt)
    ) {
      await pauseBeforeRetry(DRAFT_RETRY_BACKOFF_MS[frameworkReads - 1]!);
      frameworkReads += 1;
      progression = await readFramework();
    }

    /*
     * FAILS CLOSED, AND THE FORM STAYS USABLE.
     *
     * No AI draft, a controlled response, and no general-HR fallback — a
     * progression described from general knowledge is the failure being
     * refused, not a lesser service. What the manager keeps is the blank form,
     * which is fully editable by hand, so nobody is blocked from filing today.
     *
     * `.catch(() => null)` above collapses a retrieval OUTAGE into the same
     * unavailable state rather than a 500, so this branch covers both.
     */
    if (governance.governed && (progression === null || !progression.ok)) {
      /* Not silent either (DRAFT_NEVER_BLANK_ENABLED): why nothing was drafted. */
      if (draftNeverBlankEnabled()) {
        await recordDraftOutcome(id, actor.id, {
          attempts: frameworkReads,
          reasons: [
            progression === null ? "framework_read_failed" : "framework_unavailable",
            ...(frameworkReads <= DRAFT_RETRY_BACKOFF_MS.length && !withinDraftBudget(startedAt)
              ? ["time_budget_exceeded"]
              : []),
          ],
        });
      }
      return NextResponse.json({
        values: {},
        checked: {},
        withheld: [],
        rejected: [],
        placeholders: { cleaned: [], emptied: [] },
        narrative: { adjusted: [], emptied: [] },
        notice: PM_DRAFT_UNAVAILABLE_NOTICE,
        /* Shown on the card even where completed-draft notices are not (silent-failure check, 15 Dec 2026): nothing was drafted. */
        warning: PM_DRAFT_UNAVAILABLE_NOTICE,
        sources: [],
      });
    }

    /*
     * The framework's own rows, with their provenance. Real chunks from the
     * indexed document — same document id, same locators the Knowledge Base
     * shows — so the model is reasoning from the approved text rather than from
     * a paraphrase of it that lives in this file.
     */
    const progressionBlock = progression?.ok
      ? `\nPERFORMANCE MANAGEMENT FRAMEWORK (the approved progression; reason from this, do not restate it):\n${progression.grounding.rows
          .map((row) => `[${row.document_title} — ${row.locator}]\n${row.content}`)
          .join("\n\n")}`
      : "";

    /*
     * Policy is retrieved from the MANAGER'S words, before the model runs — so
     * the quotation the model is allowed to use cannot be steered by anything
     * the model itself produced.
     */
    /*
     * ========================================================================
     * TWO DIFFERENT QUESTIONS ABOUT POLICY, AND THEY ARE ANSWERED DIFFERENTLY
     * ========================================================================
     *
     * "WHICH RULE WAS BROKEN, AND WHAT DOES IT SAY" is the corrective forms'
     * question. It is answered by a similarity search over every approved
     * category, gated at the match floor, and the retrieved passage is the only
     * text the model may quote. That is `needsPolicy` and it is unchanged.
     *
     * "WHAT DOES THE COMPANY EXPECT ABOUT THIS" is the EPP's question, and a
     * similarity search is the wrong instrument for it. A manager writing
     * "she's been late several times" is not writing in the manual's
     * vocabulary, and an EPP is not asserting that anybody broke anything. So
     * the manual is reached the way the corrective form reaches it for its
     * CITATION — pinned by identity — and the SECTION comes from the topic the
     * manager's own words raise. See `epp-policy.ts`.
     *
     * `policy_references` is therefore held out of `needsPolicy`: sending "quote
     * only from this" and "APPROVED POLICY: none found" to a performance plan
     * would turn a coaching document into a policy review, and the value is
     * derived by this route rather than written by the model either way.
     */
    /*
     * SECOND_REQUEST_OWN_ACCOUNT_ENABLED (QA's audit, 7 Nov 2026): the policy is read from the request this form is
     * for, never the whole chat. A second Corrective Action for the same person ("I need another corrective action
     * for <A>, his cash drawer was short") was drafted with the first request's policy (Late Opening) as its Policy
     * Violated. Only the policy reads below use it; payroll, exit and every other reader keep the notes as sent.
     */
    /*
     * HOTFIX (QA, 17 Nov 2026): an agent-loop card's policy is the saved form's. The loop checked it against the manual
     * and the manager's words before the card was shown, so its heading is read here as the manager naming that policy:
     * every policy reader below (grounding, the CA reading, the citation line) cites it, and the drafter only writes the
     * text around it. "Other" is no heading (its topic is `cardOther`). Old cards are read as before.
     */
    const loopCardHeading =
      body.cardFromLoop === true && cardPolicyToDraftEnabled() && typeof body.cardPolicy === "string" && body.cardPolicy.trim() && !/^other$/i.test(body.cardPolicy.trim())
        ? body.cardPolicy.trim().slice(0, 80)
        : null;
    /*
     * Pau's ruling (20 Nov 2026, via QA; c091): a loop Corrective Action may cite two headings ("Dress Code …; Standards of
     * Conduct …"). The second is the card line's second part that is not Other; it is grounded and ticked beside the first.
     */
    const loopCardSecondHeading = ((): string | null => {
      if (!loopCardHeading || typeof body.cardPolicyLine !== "string") return null;
      const second = body.cardPolicyLine.split(";").map((part) => part.trim()).filter((part) => part && !/^other\b/i.test(part))[1];
      const heading = second ? cardPolicyHeading(`**Policy:** ${second}`) : null;
      return heading && heading.toLowerCase() !== loopCardHeading.toLowerCase() ? heading.slice(0, 80) : null;
    })();
    const requestPolicyNotes = secondRequestOwnAccountEnabled() ? currentFormRequestText(notes) : notes;
    const policyNotes = loopCardHeading
      ? `${requestPolicyNotes}\nfor violating the ${cardPolicyPhrase(loopCardHeading)}${loopCardSecondHeading ? ` and the ${cardPolicyPhrase(loopCardSecondHeading)}` : ""}`
      : requestPolicyNotes;
    const wantsEppPolicy = fields.some((field) => field.key === EPP_POLICY_REFERENCE_KEY);
    const needsPolicy = fields.some(
      (field) => field.policyGrounded && field.key !== EPP_POLICY_REFERENCE_KEY,
    );
    const grounding = needsPolicy
      ? // ACCOUNT_ONLY_POLICY_QUERY_ENABLED: "yes payroll deduct" and "$25" do not choose the policy.
        await groundPolicy(`${body.topic ?? ""} ${policyQueryNotes(policyNotes)}`.trim())
      : { passages: [], sources: [], unverified: false, reason: null };

    /*
     * THE PINNED MANUAL, READ ONCE AND EARLY.
     *
     * It used to be read after the model call, because the only thing that
     * needed it was a citation built from a ticked box. The EPP needs the
     * manual's TEXT in front of the model, so the read moves up — one call,
     * both uses, and `manualSectionsFor` below still runs on what the manager
     * ticked because that is not known until the model has answered.
     */
    const manual = await readOfficialPolicyManual(
      wantsEppPolicy ||
        fields.some((field) => field.key === "policy_language") ||
        (policyCitationEnabled() &&
          (loaded.instance.templateKey === "coaching" || loaded.instance.templateKey === "follow-up-coaching")),
    );

    /*
     * THE STANDARDS OF CONDUCT, WHERE THE MANAGER'S ACCOUNT POINTS AT IT.
     *
     * HR feedback, 30 Sep 2026: a Corrective Action for a missed Woven deadline
     * came back ticked Under Performance with no policy, until the manager said
     * "the policy violated is the standards of conduct". The manager's words
     * are read deterministically — a missed deadline, assigned work or Woven
     * items not completed, a direction not followed, or the policy named
     * outright — and Standards of Conduct is ticked ONLY when the pinned
     * manual's section, as it reads now, lists that infraction. Otherwise the
     * model's box stands and the policy is left blank, as before. Keyed on a
     * version whose Type of Offense offers the box and that has the policy
     * field. See `ca-policy.ts`.
     */
    /* The version's own Type of Offense keys (revision 8 replaced several; see `offense-keys.ts`). */
    const offenseOffered = groups.find((group) => group.key === "offense_type")?.options.map((option) => option.key) ?? [];
    /* HOTFIX (QA, 17 Nov 2026): the card's "Other — <topic>", on a form whose Type of Offense offers Other. */
    const cardOther =
      cardPolicyToDraftEnabled() && offenseOffered.includes("other") && typeof body.cardOther === "string" && body.cardOther.trim() && body.cardOther.trim().length <= 120
        ? body.cardOther.trim()
        : null;
    const offersConductPolicy =
      fields.some((field) => field.key === "policy_language") &&
      groups.some(
        (group) =>
          group.key === "offense_type" && group.options.some((option) => option.key === STANDARDS_OF_CONDUCT),
      );
    /*
     * OTHER_BESIDE_DESCRIBED_ENABLED (QA's ruling (b) on the sibling app's gate probes, 14 Nov 2026): a cleaning duty left
     * undone beside a second offense the account describes ("she was on her phone and did not do the 10 minute
     * sanitation"; "she was late on 11/3/26 and did not do the sanitation"). The policy is read from the account without
     * the cleaning duty, so the described offense keeps its box, Policy Violated, Direct policy and plan, and Other is
     * ticked beside it (below). A cleaning duty that is the only offense stays Other alone (Pau's rule). Off, as before.
     */
    const besideOther = ((): string | null => {
      const rest = offersConductPolicy ? withoutCleaningDuty(policyNotes) : null;
      if (rest === null) return null;
      const described = besideAttendanceKeys(rest) !== null || (manual.ok && describedManualSection({ text: rest, chunks: manual.chunks }) !== null);
      return described ? rest : null;
    })();
    const policyText = besideOther ?? policyNotes;
    const caPolicy = offersConductPolicy ? readCaPolicy(policyText) : null;
    /*
     * A POLICY THE MANAGER NAMED BY THE MANUAL'S OWN HEADING — "violating
     * visitors at work policy" is the manual's Visitors in the Workplace
     * (District Manager feedback, 21 Oct 2026). Matched against the pinned
     * manual's sheet headings, and only where exactly one answers; ticked
     * under the box that section is cited under. Only when no policy
     * `ca-policy.ts` knows by name was stated. See `named-policy-section.ts`.
     */
    /*
     * THE POLICY THE CARD CITED (NEXT_PUBLIC_CARD_POLICY_TO_DRAFT_ENABLED, QA
     * live check, 3 Nov 2026): the card read "Late Opening p.15" and the draft
     * made from it "Attendance p.14". Where the pinned manual has the card's
     * heading, it is the policy named — over the account's own reading.
     */
    /*
     * Port from Ask Bubbles (fee69631; its QA's round 2, 22 Nov 2026, U06/U09/U15/U17): a loop card citing "Care and
     * Cleaning of Equipment and Facilities, p.21" saved no Direct policy. Its heading went through `namedPolicies`, which
     * reads "of" as a sentence about a policy, not its name. A loop card's heading is already a heading of the pinned
     * manual (the tool checked it): it is looked up as that heading (`manualSectionNamedBy`).
     */
    const loopHeadingSection = (() => {
      if (!loopCardHeading || !manual.ok) return null;
      const section = manualSectionNamedBy(loopCardHeading, manual.chunks);
      return section ? { phrase: loopCardHeading, section, offenseKey: offenseKeyForManualHeading(section.heading) } : null;
    })();
    const cardHeading =
      caPolicy && manual.ok && cardPolicyToDraftEnabled() && typeof body.cardPolicy === "string" && body.cardPolicy.trim()
        ? (loopHeadingSection ?? namedManualSection({ text: cardPolicyPhrase(body.cardPolicy), chunks: manual.chunks }))
        : null;
    // Only where it ticks the box the manager's own words tick, or they tick none: a card's generic
    // "Attendance" never turns a missed meeting (Absenteeism) into Tardiness.
    const ownKeys = cardHeading && caPolicy ? statedOffenseKeys(caPolicy, policyText) : null;
    const cardSection = cardHeading && (loopCardHeading !== null || !ownKeys || ownKeys.includes(cardHeading.offenseKey)) ? cardHeading : null;
    const namedSection =
      cardSection ??
      (caPolicy && caPolicy.stated === null && manual.ok
        ? namedManualSection({ text: policyText, chunks: manual.chunks })
        : null);
    /*
     * NO POLICY NAMED, BUT ONE DESCRIBED — "talking on her cell phone" is the
     * manual's Cell Phone/Smart Watch Policy (District Manager feedback, 21
     * Oct 2026). Matched against the same headings, by their distinctive
     * words, and only a section the manual titles a Policy; silent wherever a
     * policy was named or the account reads as attendance, dress code or a
     * conduct incident. Applied below only where the draft ticked no box with
     * its own specific section.
     */
    const describedSection =
      caPolicy && caPolicy.stated === null && !namedSection && manual.ok
        ? describedManualSection({ text: policyText, chunks: manual.chunks })
        : null;
    /*
     * A MEETING NOT ATTENDED, WHERE THE MANUAL SAYS WHAT THAT IS — its
     * Attendance section counts meetings as scheduled shifts (District
     * Manager feedback, 21 Oct 2026). Ticked Absenteeism and quoted, over
     * whatever box the model chose; a manual that says nothing leaves the
     * policy the question the proposal asked. See `groundMissedEvent`.
     */
    const missedEvent =
      caPolicy && (caPolicy.stated === null || caPolicy.stated === "attendance") && !namedSection && manual.ok
        ? groundMissedEvent({ reading: caPolicy, chunks: manual.chunks, jobTitle: loaded.instance.employeeRole })
        : null;
    const eventSection =
      missedEvent?.ok && caPolicy?.missedEvent
        ? { phrase: missedEventPhrase(caPolicy.missedEvent), section: missedEvent.section, offenseKey: MISSED_EVENT_OFFENSE }
        : null;
    /*
     * DESCRIBED AS MORE THAN ONE POLICY — "scrolling social media on her
     * phone" is the Cell Phone/Smart Watch Policy or the Social Media Policy.
     * Neither is chosen, and the draft's own catch-all guess is not kept
     * either (applied below): the policy is left for the manager, and they
     * are told which sections their account matched (QA follow-up, 22 Oct 2026).
     */
    const describedChoices =
      caPolicy && caPolicy.stated === null && !namedSection && !describedSection && !eventSection && manual.ok
        ? describedManualChoices({ text: policyText, chunks: manual.chunks })
        : null;

    /*
     * THE SECTIONS THE MANAGER'S OWN WORDS POINT AT — never the model's, so the
     * policy a plan is reasoned against cannot be steered by an earlier
     * hallucination. Empty when the observation raises no topic this manual
     * states a section for, and an empty list is a plan written as ordinary
     * coaching with no policy named.
     */
    const eppTopics = wantsEppPolicy ? eppPolicyTopics(`${body.topic ?? ""} ${notes}`) : [];
    const eppPassages =
      wantsEppPolicy && manual.ok
        ? eppPolicyPassages({ chunks: manual.chunks, topics: eppTopics })
        : [];

    /* HOTFIX (QA, 17 Nov 2026): the card cited Other — <topic>; the drafter is told so, never "none found". */
    const cardOtherLine = cardOther
      ? `\nTHE CARD ALSO CITES: Other — ${cardOther}. Tick "other" in Type of Offense; the Action Plan names ${cardOther}.`
      : "";
    const policyBlock = grounding.passages.length
      ? `\nAPPROVED POLICY (quote only from this, verbatim):\n${grounding.passages
          .map((passage) => `[${passage.source.documentTitle} ${passage.source.locator}]\n${passage.text}`)
          .join("\n\n")}${cardOtherLine}`
      : needsPolicy && cardOther
        ? `\nAPPROVED POLICY: the card cites Other — ${cardOther} (no section of the manual). Tick "other" in Type of Offense and leave Direct policy empty; the Action Plan names ${cardOther}.`
        : needsPolicy
          ? "\nAPPROVED POLICY: none found. Leave every policy field empty."
          : "";

    const hasTimeframeField = fields.some(
      (field) => field.semantics === "follow_up_timeframe",
    );

    /*
     * ========================================================================
     * THE FORM'S OWN DATE, RESOLVED ONCE AND TREATED AS A FACT
     * ========================================================================
     *
     * SCOPED TO THE `corrective` FAMILY — the Corrective Action Form and the
     * Policy Review. Both open with a narrative Observation of Offense whose
     * first sentence is the whole factual record, and both are the forms where
     * losing that sentence to a mis-formatted date costs the most. Every other
     * template drafts exactly as it did; this changes no behaviour outside the
     * two documents it names.
     *
     * `form_date` is set when the record is created and defaults to today — so
     * a manager answering the intake's third question with "today" has already
     * had it resolved, server-side, from the application's clock. Nothing here
     * calculates a date and nothing asks the model to. See
     * `form-date-grounding.ts`.
     */
    const resolvedFormDate =
      loaded.instance.layoutFamily === "corrective"
        ? resolveFormDate(loaded.instance.formDate)
        : null;
    /*
     * UNREAD_DAY_NOT_INCIDENT_DATE_ENABLED: "she was late last week", no date
     * read, the form left at today — today is not the incident's date, and is
     * not treated as one the manager gave. See `unread-day-date.ts`.
     */
    const unreadDay = resolvedFormDate
      ? unreadIncidentDay({
          notes,
          incidentDates: draftBriefDates(notes, businessToday()),
          formDate: loaded.instance.formDate,
          today: businessToday(),
        })
      : null;
    const narrativeFormDate = unreadDay ? null : resolvedFormDate;

    /*
     * The narrative fields, named once: the date correction runs on exactly
     * the set the narrative guard would otherwise gut.
     */
    const narrativeKeys = new Set(
      fields.filter((field) => field.narrative !== undefined).map((field) => field.key),
    );

    /*
     * WHAT THE GUARD TREATS AS SUPPLIED. The manager wrote "today"; the
     * application resolved it. They are the same fact, so the resolved
     * spellings travel with the notes — and a correctly-written date can no
     * longer cost the sentence around it.
     */
    const groundingSource = groundedSourceWithFormDate(notes, narrativeFormDate);

    /*
     * THE PLAN-OF-ACTION CONTRACT IS CONDITIONAL, and the condition is the
     * stored version rather than the template's name. Only the two corrective
     * forms declare the shape today; sending its rules to the Coaching Form
     * would put a second, differently-worded instruction about prose in front
     * of the model on a form that has no plan field to apply it to.
     */
    const hasPlanOfAction = promptFields.some((field) => field.narrative === PLAN_OF_ACTION);

    /*
     * THE PRIOR-ACTIONS LIST (Corrective Action Form, revision 5). Its history
     * is the manager's: the rules say so, and `groundPriorActions` holds it
     * after the model answers.
     */
    const hasPriorActions = fields.some((field) => field.key === PRIOR_ACTIONS_KEY);
    const PRIOR_ACTIONS_RULES = [
      /*
       * PRIOR_ACTIONS_NO_SIGNED_ENABLED (QA, a location manager's chat in the sibling app, 5 Nov 2026): the line
       * format asked for "signed", so the model wrote it for steps nobody signed. On, the format has the plain
       * date and "signed" is written only where the manager said so. Off, as before.
       */
      ...(priorActionsNoSignedEnabled()
        ? [
            `The field ${PRIOR_ACTIONS_KEY} lists every coaching or corrective action the employee PREVIOUSLY received, as the manager described it — one per line, each written as "<what it was> — <MM/DD/YYYY>".`,
            'Never write "signed" on this list unless the manager said that step was signed; then write "<what it was> — signed <MM/DD/YYYY>".',
          ]
        : [
            `The field ${PRIOR_ACTIONS_KEY} lists every coaching or corrective action the employee PREVIOUSLY received, as the manager described it — one per line, each written as "<what it was> — signed <MM/DD/YYYY>".`,
          ]),
      "List only steps and dates the manager actually gave. Never invent a prior step or a date; a step whose date the manager did not give is listed without one.",
      `If the manager said this is the first occurrence, write "${NO_PRIOR_ACTION}". If they said nothing about history, leave it empty.`,
      "A behaviour that happened again is not a prior coaching or corrective action.",
    ];

    const isCoachingFamily = loaded.instance.layoutFamily === "coaching";
    const hasFollowUpFindings = hasManagerFollowUpKeys([
      ...fields.map((field) => field.key),
      ...groups.map((group) => group.key),
    ]);
    const teamSubject = isTeamSubject(loaded.instance.employeeName);

    // SPELLING_CLEANUP_ENABLED (Pau via QA, 13 Nov 2026; ported from Ask Bubbles): coaching drafts already clean up as they write.
    const spellingCleanupOn = spellingCleanupEnabled() && !isCoachingFamily;
    const systemFor = (cleanup: boolean) => [
      `You prepare drafts of ${ACTIVE_BRAND.brandName} management forms for a manager to review.`,
      "You are drafting, not deciding. A manager edits everything you write and signs it.",
      /*
       * THE MANAGER SUPPLIES THE INCIDENT; ASK SUNNY SUPPLIES THE COACHING.
       *
       * The line between the two is FACTS versus GUIDANCE, and it is the whole
       * shape of this prompt. Facts about what happened come from the manager
       * and nowhere else. The professional standard, and what the employee
       * should do differently, are ordinary coaching and are this assistant's
       * job to write — a manager who has to type the expectation themselves is
       * doing the work the feature exists to remove.
       */
      "FACTS come only from what the manager described: what happened, to whom, when, how many, where.",
      "COACHING GUIDANCE is yours to write: the standard an employee is expected to meet, and what good looks like next time.",
      "Complete the form. Do not leave a field you can reasonably fill empty, and do not ask the manager for wording you can write yourself.",
      "Never invent dates, figures, policy names or policy wording.",
      /*
       * SAID EXPLICITLY BECAUSE THE MODEL DID IT. A bracketed placeholder is
       * how a language model writes "somebody fills this in later", and on a
       * form that is exactly the wrong instinct: the field IS the place it gets
       * filled in.
       */
      "Never write a placeholder such as [Follow-Up Date] or [Employee Name]. If you do not have a value, leave the field empty.",
      /*
       * CONDITIONAL, because §9.2 defines a Follow-Up Coaching field that asks
       * for exactly this. The blanket prohibition made that field come back
       * empty on every draft — see `follow-up-timeframe.ts` for the two
       * different things called "follow-up".
       */
      ...(hasTimeframeField
        ? FOLLOW_UP_TIMEFRAME_RULES
        : [
            "Do not mention follow-up dates or scheduling at all: the follow-up date is recorded separately by the manager, not in these fields.",
          ]),
      "If you cannot support a field from what you were given, return it empty.",
      "Return only the fields you were asked for.",
      /*
       * THE OBSERVED / EXPECTATION SHAPE, asked for only by the fields whose
       * stored version requests it. A record that names the event and not the
       * expectation cannot show that anything was communicated to the employee.
       */
      `A field marked [${OBSERVED_EXPECTATION}] is written as three labelled sections, each label on its own line, separated by blank lines:`,
      ...(isMsbCaDocument(document, variantKey)
        ? [
            ...(msbMonthYearAskedEnabled()
              ? [
                  // MSB_MONTH_YEAR_ASKED_ENABLED (HR, 9 Dec 2026): the month and year are the manager's; the server writes them.
                  `On the MSB CA, "${OBSERVED_LABEL}" is exactly this sentence and nothing else in that section: Observed: For the month of ___ and year ___, <the employee name already on this form> was below the company average on <metrics whose Final is below Co. Avg>.`,
                  `Write "___" for the month and the year, exactly. Never work them out from today's date or the form's date.`,
                ]
              : [
                  `On the MSB CA, "${OBSERVED_LABEL}" is exactly this sentence and nothing else in that section: Observed: For <Month YYYY>, <the employee name already on this form> was below the company average on <metrics whose Final is below Co. Avg>.`,
                  `The month is the calendar month before the form's date. A form dated in December uses November of that year. A form dated in January uses December of the previous year.`,
                ]),
            `Join those metrics with ", " and "and" before the last, in the form's order. Example: PPTA, LPSVA and Spa %.`,
            `Leave "${EXPECTATION_LABEL}" and "${GOING_FORWARD_LABEL}" as they are on the other corrective forms. The manager can edit the Observed line.`,
          ]
        : [`"${OBSERVED_LABEL}" then what happened, from the manager's account only.`]),
      `"${EXPECTATION_LABEL}" then the standard the employee is expected to meet, stated neutrally and in the present tense.`,
      `"${GOING_FORWARD_LABEL}" then what the employee should do differently, as practical behaviour.`,
      "WRITE THE EXPECTATION YOURSELF. Infer a reasonable, neutral, behavioural standard for the issue described — for lateness, that an employee is expected to arrive on time and be ready to work at the start of their scheduled shift; for an unfinished task, that assigned work is expected to be completed within the shift; for weak client engagement, that clients are engaged with relevant questions and recommendations.",
      "This is general workplace coaching, NOT a quotation of any written rule. Never write that company policy, a handbook or a manual requires something, and never cite a policy section or attendance points.",
      "Keep every specific the manager gave — twenty minutes late stays twenty minutes late — and add none of your own.",
      "Never add a corrective step, a warning level, a suspension, a termination, an amount, a count of prior incidents, or a date the manager did not give you.",
      `"${GOING_FORWARD_LABEL}" is about the employee's behaviour, never about arranging a meeting: no follow-up, no check-in, no review date.`,
      `Only if the incident is too vague to infer a safe expectation, write the "${OBSERVED_LABEL}" section alone.`,
      /*
       * THE OBSERVATION / CATEGORY / POLICY SEPARATION, on the forms that have
       * policy fields to separate FROM. See `policy-claim-guard.ts`: the guard
       * that runs on the output is what holds, and these are what stop the
       * text being written in the first place.
       */
      ...(needsPolicy ? POLICY_SEPARATION_RULES : []),
      // ACCOUNT_ONLY_POLICY_QUERY_ENABLED: no role, shift or opening the manager did not write.
      ...accountOnlyRules(),
      /*
       * THE CHEAPEST OF THE THREE DATE FIXES, and the only one that prevents
       * rather than repairs: a model told the date does not invent one.
       */
      /*
       * WITH THE DATES THE MANAGER GAVE, which are not always the form's: "on
       * 10-20-26 … by the 10-15-26 deadline" has a form date and a deadline,
       * and the model was told the form's date was the only one to write.
       */
      ...(resolvedFormDate
        ? [
            unreadDay
              ? unreadDayBrief(resolvedFormDate, unreadDay)
              : formDateBrief(resolvedFormDate, draftBriefDates(notes, businessToday()), notes),
          ]
        : []),
      /*
       * THE PLAN OF ACTION — three beats, in order, and nothing else.
       *
       * Written as the order of a paragraph rather than as a list of
       * prohibitions because the failure was not that the model broke a rule:
       * it was that a field labelled "Plan of Action" with no shape at all
       * invited a plan, and the only material the model had for one was
       * invention. Saying what the three sentences ARE leaves nothing for a
       * follow-up date and a policy quotation to fill.
       */
      ...(hasPlanOfAction
        ? [
            /*
             * ================================================================
             * THE WORDING THE BUSINESS ASKED FOR, IN THREE SENTENCES
             * ================================================================
             *
             * The previous shape opened by naming the document, and the example
             * that illustrated it named the WRONG document — a Corrective
             * Action Form came back announcing itself as a policy review,
             * because the model copied the illustration.
             *
             * This is the wording the business actually wants, which is also
             * the one their managers already recognise: what the employee is
             * expected to do, what that means going forward, and that
             * management will monitor it. No document is named, so none can be
             * named wrongly.
             *
             * IT IS STILL POLICY-NEUTRAL. "Adhere to the dress code" names the
             * rule; it does not state what the rule REQUIRES, which is the
             * distinction `policy-claim-guard.ts` enforces and the reason a
             * generic sentence is safe where "must wear pants" is not.
             */
            `A field marked [${PLAN_OF_ACTION}] is ONE PARAGRAPH — no labels, no bullets, no headings — of exactly three sentences, in this order:`,
            `FIRST: "<employee> is expected to adhere to the ${ACTIVE_BRAND.brandName} <topic> policy by <what meeting it looks like, in general terms>." Use the topic the manager described — dress code, attendance, standards of conduct — and never state what the policy specifically requires.`,
            /*
             * THE EMPLOYEE'S FIRST NAME, NOT "<he/she/they>". HR feedback, 3
             * Oct 2026: forms name the employee rather than using a pronoun.
             */
            "SECOND: \"Moving forward, <the employee's first name> should <the practical behaviour, as something done on a shift>.\"",
            "THIRD: \"Management will monitor compliance and provide coaching as needed.\"",
            "NOTHING ELSE BELONGS IN THIS PARAGRAPH. No date and no timeframe, no follow-up review, meeting or check-in, no disciplinary level, no consequence of a further occurrence, no quoted or paraphrased policy wording, no named manual, and no bracketed placeholder.",
            /*
             * THE CLOSING IS THE FORM'S, NOT THE MODEL'S. A field whose
             * version requires one gets it from code after every guard (see
             * `required-closing.ts`); a model paraphrase of it would print
             * next to the real one.
             */
            ...(promptFields.some((field) => field.narrative === PLAN_OF_ACTION && field.requiredClosing)
              ? [
                  "Do not write any sentence about future violations or their consequences: the form adds its own required closing sentence to this paragraph automatically.",
                ]
              : []),
          ]
        : []),
      /*
       * ======================================================================
       * A PLAN WRITTEN AS FIXED CATEGORIES: ONLY THE SUPPORTED ONES
       * ======================================================================
       *
       * The TSD Management Performance Plan's plan of action is EIGHT named
       * objectives — Bench, Management Bench, the three productivity ones,
       * Coaching and Development, District Outreach, Salon Standards — and
       * every one of them is a field the model can see. Eight empty boxes in
       * front of a model asked to write a plan is eight invitations to invent
       * a weakness: a manager who described lateness would get a bench plan,
       * a hiring plan and a district-outreach plan for somebody nobody said
       * anything about.
       *
       * OMISSION IS THE CORRECT ANSWER, and the tool already says so ("Omit a
       * field you cannot support"). This says it again where it is easiest to
       * get wrong, because a blank row on this form reads as "not part of
       * this plan" — which is true — while a fabricated one reads as a
       * finding about the manager's work.
       *
       * DERIVED FROM THE DOCUMENT, not from a template key: any plan
       * published with `objective_rows` gets the rule.
       */
      ...(objectiveRows.length > 0
        ? [
            `A field labelled "${objectiveRows[0]!.label.split(" — ")[0]} — <category>" is one of ${objectiveRows.length} FIXED objectives printed on this form.`,
            "Write a plan ONLY for the categories the manager's own description actually supports, and omit every other one — an omitted category stays blank on the form, which is what a category outside this plan is supposed to look like.",
            "Never write a plan for a category merely because the row exists. A punctuality concern supports none of the bench, hiring, outreach or expense categories, and inventing a weakness to fill a row puts a finding on somebody's record that nobody made.",
            "Each plan you do write is one or two sentences, tied to what the manager described and to the objective printed beside the category. No dates, no disciplinary step, no quoted policy wording.",
          ]
        : []),
      // CA_SALES_POLICY_ENABLED (Pau, 5 Nov 2026): one added rule after the lowest-rung rule. Off, the rules are as before.
      ...withCaChosenRule(governance.governed ? PERFORMANCE_MANAGEMENT_DRAFT_RULES : []),
      /*
       * THE EPP'S OWN RULES, on the versions that have the appendix field.
       * They say what a performance plan IS — coaching, not a warning — and
       * they draw the line between an observation, a policy, a printed
       * expectation, a coaching suggestion and a supplied figure. See
       * `epp-policy.ts`.
       */
      ...(wantsEppPolicy ? EPP_POLICY_RULES : []),
      ...(isExitForm ? EXIT_DRAFT_RULES : []),
      /*
       * THE COACHING DOCUMENTS' OWN RULES, by layout family: the register
       * (coaching is not always a concern), the language cleanup a manager
       * should not have to ask for, the follow-up findings that stay the
       * manager's, and a team-wide subject. See `coaching-framing.ts`,
       * `follow-up-observation.ts` and `team-subject.ts`. No other family
       * receives any of them.
       */
      ...(isCoachingFamily ? COACHING_CONTEXT_RULES : []),
      ...(isCoachingFamily ? LANGUAGE_CLEANUP_RULES : []),
      // SPELLING_CLEANUP_ENABLED: every other form cleans up spelling, spacing and capitals too, never a fact (`spelling-cleanup.ts`).
      ...(cleanup ? SPELLING_CLEANUP_RULES : []),
      ...(hasFollowUpFindings ? MANAGER_FOLLOW_UP_RULES : []),
      ...(teamSubject ? TEAM_SUBJECT_RULES : []),
      /*
       * THE EMPLOYEE BY NAME, ON EVERY FORM. Shared by every template rather
       * than bolted onto one: the feedback was about form language, not about
       * the Corrective Action Form. Empty on a team-wide form. The rewrite
       * after the model answers is the backstop — see `employee-reference.ts`.
       */
      ...(teamSubject ? [] : employeeNameRules(loaded.instance.employeeName)),
      ...(hasPriorActions ? PRIOR_ACTIONS_RULES : []),
    ].join(" ");
    const system = systemFor(spellingCleanupOn);
    // SPELLING_CLEANUP_ENABLED: the system a call is sent with; the copy-as-given one when a cleanup changed a fact.
    let activeSystem = system;

    const prompt = [
      `FORM: ${loaded.instance.templateName}`,
      variant ? `REVIEWER: ${variant.role}. SUBJECT: ${variant.roleAbbr}.` : "",
      teamSubject
        ? "SUBJECT: the whole team. This is team-wide coaching and is not about any one employee."
        : `EMPLOYEE: ${loaded.instance.employeeName}`,
      loaded.instance.locationName ? `LOCATION: ${loaded.instance.locationName}` : "",
      "",
      "WHAT THE MANAGER DESCRIBED:",
      // TEAM_CARD_WORDING_ENABLED: on a team card, "for the whole salon" is who it is for, not what happened (QA, 3 Nov 2026).
      // POLICY_REFERENCE_NOT_ACCOUNT_ENABLED: "you can reference the standards of conduct for a policy" is no account.
      withoutPolicyReferenceTurns(teamSubject && teamCardWordingEnabled() ? teamCardNotes(notes) : notes),
      progressionBlock,
      policyBlock,
      /*
       * THE APPLICABLE JBA SECTIONS, and only those. Targeted rather than the
       * whole manual: an EPP that was handed all 110 chunks would read as a
       * policy review of everything the company has ever written down.
       */
      manual.ok ? eppPolicyBlock(manual.documentTitle, eppPassages) : "",
      "",
      "FIELDS YOU MAY WRITE:",
      ...promptFields.map((field) => fieldBrief(field, variant?.roleAbbr ?? null)),
      ...lists.map(
        (list) =>
          `- ${list.key}: ${interpolate(list.label, variant)} (up to ${list.count} items, one per line)`,
      ),
      "",
      /*
       * "MAY TICK" LEFT THESE BLANK. Read alongside the never-invent rules, a
       * permission to tick is safest declined, so a clear tardiness case came
       * back with no type, no topic and no write-in — a form the manager still
       * had to finish by hand. Choosing the option that matches what the
       * manager described is classification, not invention.
       */
      promptGroups.length
        ? `CHECKBOXES TO TICK (use the option keys). Tick the options that match what the manager described; leave a group empty only when nothing in it fits:\n${promptGroups
            .map(
              (group) =>
                `- ${group.key}: ${group.options.map((option) => `${option.key} = ${option.label}`).join("; ")}`,
            )
            .join("\n")}`
        : "",
      /*
       * The "Other" pair. The option and its write-in field are two separate
       * things on the document, and ticking one without filling the other
       * prints a ticked box with no label beside it.
       */
      // STALE_PROMPT_LINES_OFF_ENABLED: left out when this version has no write-in beside Other (`stale-prompt-lines.ts`). Off, as before.
      promptGroups.some((group) => group.options.some((option) => option.key === "other")) && !leaveOutOtherWriteInLine(fields)
        ? policySpecificTopicsEnabled()
          ? OTHER_WRITE_IN_INSTRUCTION
          : 'When no listed option fits, tick "other" AND name the topic in the matching write-in field — for lateness that write-in is "Punctuality".'
        : "",
      // STALE_PROMPT_LINES_OFF_ENABLED: with no under_performance box, the line's first sentence alone. Off, as before.
      offersConductPolicy && leaveOutUnderPerformanceLine(offenseOffered)
        ? conductLineWithoutUnderPerformance(STANDARDS_OF_CONDUCT)
        : offersConductPolicy
        ? `Type of Offense: assigned work, a required deadline, or required Woven items or training not completed, and a manager's direction not followed, are ${STANDARDS_OF_CONDUCT}. under_performance is for results against a sales or performance target.`
        : "",
      // CA_SALES_POLICY_ENABLED: one added line after the one above, which stays as it is. Off, nothing is added.
      offersConductPolicy && caSalesPolicyEnabled() ? CA_SALES_POLICY_RULE : "",
      // Revision 8 (the line above is unchanged): this form has no under_performance, tardiness or absenteeism box.
      offersConductPolicy && offenseOffered.includes(ATTENDANCE_POLICY) && !offenseOffered.includes("under_performance")
        ? CA_REVISION_8_OFFENSE_RULE
        : "",
      // CA_SALES_POLICY_ENABLED (Pau, 5 Nov 2026): a form with no under_performance box reads sales results as standards_of_conduct. Off, nothing is added.
      offersConductPolicy ? salesResultsOffenseLine(offenseOffered) : "",
    ]
      .filter(Boolean)
      .join("\n");

    const client = getAnthropicClient();
    /* CA_SALES_POLICY_ENABLED: the tool's optional offense_basis, and what the last call said (`ca-conduct-reason.ts`). */
    // CA_PROCEDURE_BASIS_ENABLED (sf-b6): the basis is asked with that flag too.
    const basisAsked = (caSalesPolicyEnabled() || caProcedureBasisEnabled()) && offersConductPolicy && offenseOffered.includes("other");
    let offenseBasis: OffenseBasis | null = null;
    /*
     * AI TIME LIMITS (QA, 14 Nov 2026): each drafting call ends by the helper limit (30 s), the SDK's retries
     * included (`lib/ai/time-limit.ts`). A timeout is a short message to the manager and a server log line; with
     * DRAFT_NEVER_BLANK_ENABLED it is one more failed attempt, as any model error is.
     */
    const draftCall = () => withAiTimeLimit("draft", helperTimeoutMs(), (timed) => client.messages.create({
      model: CLAUDE_MODEL,
      max_tokens: CLAUDE_MAX_TOKENS.detailed,
      system: activeSystem,
      messages: [{ role: "user", content: prompt }],
      tools: [
        {
          name: "write_form_fields",
          description: "Write the drafted values for the fields you were given.",
          input_schema: {
            type: "object",
            properties: {
              values: {
                type: "object",
                additionalProperties: { type: "string" },
                description: "Field key to drafted text. Omit a field you cannot support.",
              },
              checked: {
                type: "object",
                additionalProperties: { type: "array", items: { type: "string" } },
                description: "Checkbox group key to the option keys that apply.",
              },
              // CA_SALES_POLICY_ENABLED only, on a form offering Other: added, optional (`ca-conduct-reason.ts`). Off, absent.
              ...(basisAsked ? { offense_basis: offenseBasisProperty() } : {}),
            },
            required: ["values"],
          },
        },
      ],
      tool_choice: { type: "tool", name: "write_form_fields" },
    }, timed));
    type DraftReply = Awaited<ReturnType<typeof draftCall>>;
    const toolCall = (reply: DraftReply) =>
      reply.content.find(
        (block): block is Extract<typeof block, { type: "tool_use" }> => block.type === "tool_use",
      );

    /*
     * DRAFT_NEVER_BLANK_ENABLED: the tool call read as the text and ticks it
     * carries, whatever shape they came back in, and a model error (429, 529,
     * overloaded) answered as a failed attempt rather than a failed draft —
     * see `draft-never-blank.ts`. Off, exactly what the call held, and an
     * error throws as before.
     */
    const neverBlank = draftNeverBlankEnabled();
    const readCall = (input: unknown): DraftedCall =>
      neverBlank
        ? readDraftedCall(input, { fields: promptFields, groups: promptGroups })
        : ((input ?? {}) as DraftedCall);
    /* Why each attempt that wrote nothing wrote nothing, for the drafted event. */
    const reasons: string[] = [];
    let lastError: unknown = null;
    /*
     * SPELLING_CLEANUP_ENABLED: what the drafting model was given (its whole message: the form, prior rows, the account;
     * and the form's values), and, once a cleanup has fallen back, the check every later call goes through.
     */
    const cleanupSource = spellingCleanupOn
      ? [prompt, notes, ...(loaded.values ?? []).map((row) => (typeof row.value === "string" ? row.value : ""))].join("\n")
      : "";
    // QA's bar (14 Nov 2026): every roster name is a name to the cleanup check, not only the employee's.
    const cleanupNames = [
      loaded.instance.employeeName ?? "",
      ...(spellingCleanupOn
        ? (await (await import("@/lib/forms/employee-roster")).loadScopedRoster(actor.scope).catch(() => [])).map((person) =>
            [person.firstName, person.preferredFirstName, person.lastName].filter(Boolean).join(" "),
          )
        : []),
    ];
    let cleanupFellBack = false;
    /*
     * QA's safety ruling (13 Nov 2026): every draft after the fallback (the fallback itself and any never-blank retry)
     * is checked again, field by field. A field that still changes a name or a quote keeps what the form held for it,
     * or is left out; never the chat turn (Gate-Sunny-3, 13 Nov 2026). A changed date or number is left to the date and
     * metric guards below, which remove just the sentence carrying it, as with the flag off.
     */
    const recheckFallback = (drafted: DraftedCall): DraftedCall => {
      if (!drafted.values) return drafted;
      const recheck = withOwnWords(drafted.values, {
        source: cleanupSource,
        today: businessToday(),
        names: cleanupNames,
        kinds: ["name", "quote"],
        own: (key) => {
          const held = (loaded.values ?? []).find((row) => row.fieldKey === key)?.value;
          return typeof held === "string" && held.trim() ? held : null;
        },
      });
      if (recheck.replaced.length === 0) return drafted;
      console.warn(`[spelling-cleanup] the fallback draft still changed ${recheck.replaced.join(", ")}; keeping the form's own words there`);
      return { ...drafted, values: recheck.values as Record<string, string> };
    };
    const ask = async (): Promise<{ drafted: DraftedCall; failed: boolean }> => {
      let reply: DraftReply;
      try {
        reply = await draftCall();
      } catch (error) {
        if (!neverBlank) throw error;
        lastError = error;
        reasons.push(modelFailureReason(error));
        return { drafted: {}, failed: true };
      }
      const call = toolCall(reply);
      const read = readCall(call?.input);
      if (basisAsked) offenseBasis = readOffenseBasis(call?.input);
      if (neverBlank) {
        const empty = emptyCallReason(call?.input, read, reply.stop_reason ?? null);
        if (empty) reasons.push(empty);
      }
      return { drafted: cleanupFellBack ? recheckFallback(read) : read, failed: false };
    };
    let first = await ask();
    /*
     * SPELLING_CLEANUP_ENABLED: a cleanup never changes a name, a date, a number or a quote. If what came back did,
     * the draft falls back to the manager's own text: asked again without the cleanup rule (`spelling-cleanup.ts`).
     */
    if (spellingCleanupOn && !first.failed && first.drafted.values) {
      const changes = cleanupChanges({
        source: cleanupSource,
        written: Object.values(first.drafted.values).join("\n"),
        today: businessToday(),
        names: cleanupNames,
      });
      if (changes.length > 0) {
        console.warn(`[spelling-cleanup] the cleaned draft changed ${changes.join("; ")}; drafting with the manager's own text`);
        activeSystem = systemFor(false);
        cleanupFellBack = true;
        const again = await ask();
        if (!again.failed && again.drafted.values) first = again;
        // A fallback that failed leaves the cleaned draft, which changed a fact: it is checked the same way.
        else first = { ...first, drafted: recheckFallback(first.drafted) };
      }
    }
    let drafted = first.drafted;

    /*
     * THE PROSE GUARDS, in order, over one tool call. A function only so a
     * retried call (DRAFT_NEVER_BLANK_ENABLED) runs through exactly the same
     * guards; the first call's path is unchanged. The body keeps its original
     * indentation, so the guards read (and diff) as they always have.
     */
    const guardDraft = (drafted: DraftedCall) => {

    /*
     * UNRESOLVED PLACEHOLDERS GO BEFORE ANYTHING IS STORED.
     *
     * Asked to draft Details, the model wrote "I will check in with Sarah on
     * [Follow-Up Date]" — and that string became a canonical field value, an
     * editor row and a line in the printed PDF. The prompt already forbids it;
     * this is the guard that runs on what came back, because a model
     * instruction is a request and not a boundary.
     *
     * See `lib/forms/drafted-text.ts` for why the whole sentence goes rather
     * than the bracket, and why follow-up belongs to instance metadata rather
     * than to a paragraph in Details.
     */
    // The Corrective Action Form's Action Plan is built below, never taken from the model.
    if (fixedPlan && drafted.values) delete drafted.values[fixedPlan.key];
    // FORM_EDIT_SINGLE_WRITER_ENABLED: the header's Employee Name is written only through the one writer, never by the drafting model.
    if (formEditSingleWriterEnabled() && drafted.values) delete drafted.values.employee_name;
    // ACCOUNT_ONLY_POLICY_QUERY_ENABLED: "scheduled to open" nobody wrote is the manager's words, dated.
    if (drafted.values) {
      drafted.values = withoutInventedDetail(drafted.values, narrativeKeys, {
        notes,
        managerWords: () => managerWordsObservation(notes, loaded.instance.employeeName),
        formDate: narrativeFormDate?.long ?? null,
        employeeName: loaded.instance.employeeName,
        datesIn: (text) => datesInText(text, businessToday()),
      });
    }
    const cleaned = stripPlaceholdersFromDraft(drafted.values ?? {});

    /*
     * THEN THE NARRATIVE GUARD, on the fields whose stored version asks for the
     * Observed/Expectation shape.
     *
     * Run against the MANAGER'S OWN NOTES, which is what makes it a grounding
     * check rather than a style check: a date, an amount, a count of prior
     * occurrences or a disciplinary consequence survives only if the manager
     * supplied it, and an Expectation section survives only if their words
     * carried an expectation at all. Scheduling talk goes unconditionally —
     * follow-up is instance metadata with its own control, and a sentence
     * narrating it here is the same failure as `[Follow-Up Date]` without the
     * brackets. See `lib/forms/narrative-draft`.
     */
    /*
     * THE DATE CORRECTION RUNS FIRST, so what the narrative guard sees is a
     * grounded date and a sentence it can keep. A date the manager actually
     * gave is left exactly as they wrote it; one they did not is replaced by
     * the form's own, so the invented value never reaches the record AND the
     * fact around it survives. See `form-date-grounding.ts` for why a date is
     * the one unsupported value worth replacing rather than removing.
     */
    const dated = correctDraftedDates(
      cleaned.values,
      narrativeKeys,
      notes,
      narrativeFormDate,
      businessToday(),
    );

    const narrated = guardNarrativeDraft(dated.values, fields, groundingSource);
    /*
     * MSB CA (HR, Colene Schildt, 4 Dec 2026): Observed names the month before
     * the form's date and the metrics whose Final is below Co. Avg. Written
     * after the narrative guard so that month is not stripped as an ungrounded
     * date. Expectation and Going Forward stay. The manager can still edit it.
     */
    if (narrated.values && isMsbCaDocument(document, variantKey)) {
      const stored = Object.fromEntries(
        (loaded.values ?? []).flatMap((row) => (typeof row.value === "string" ? [[row.fieldKey, row.value]] : [])),
      );
      narrated.values = withMsbObservedDraft(document, variantKey, narrated.values, {
        formDate: loaded.instance.formDate,
        employeeName: loaded.instance.employeeName,
        stored,
      });
    }
    /*
     * DRAFT_NO_INVENTED_PLAN_ENABLED: on the Corrective Action Form (the one
     * with a fixed Action Plan) the Observation keeps Observed and Expectation
     * only. What the employee does next is the manager's Action Plan, never a
     * "Going Forward" the model wrote. See `withoutGoingForward`.
     */
    if (draftNoInventedPlanEnabled() && fixedPlan !== null) {
      narrated.values = withoutGoingForward(narrated.values, fields);
    }
    /*
     * And on the Coaching and Follow-up Coaching forms (QA, 26 Oct 2026): their
     * "Going Forward" is the model's too, so it stays only when the manager
     * stated a plan themselves ("going forward …", "action plan: …"); a negated
     * "no going forward needed" is not one (`managerTypedGoingForward`).
     */
    const coachingForm =
      loaded.instance.templateKey === "coaching" || loaded.instance.templateKey === "follow-up-coaching";
    if (
      draftNoInventedPlanEnabled() &&
      coachingForm &&
      !managerTypedGoingForward(notes) &&
      managerTypedActionPlan(notes) === null
    ) {
      narrated.values = withoutGoingForward(narrated.values, fields);
    }

    /*
     * THEN THE TIMEFRAME GUARD. A drafted "Next Follow-Up" survives only if the
     * manager's own notes referred to a time at all — otherwise it is an
     * agreement between a manager and an employee that neither of them made.
     * Untouched on the thirteen templates that declare no timeframe field.
     */
    const timeframe = guardFollowUpTimeframe(narrated.values, fields, notes);

    /*
     * THEN THE FOLLOW-UP FINDINGS AND THE COACHING REGISTER.
     *
     * A Follow-Up Observation, Progress Level or Next Step survives only when
     * the manager's notes describe a follow-up that has actually happened —
     * see `follow-up-observation.ts`. And on the Coaching Form, notes with no
     * sign of a shortfall do not come back ticked "Underperformance" or
     * described as a concern — see `coaching-framing.ts`. Both are keyed on
     * fields only the coaching documents carry, so neither touches any other
     * template's draft.
     */
    const followUp = guardManagerFollowUp(
      { values: timeframe.values, checked: drafted.checked ?? {} },
      notes,
    );
    const framed = isCoachingFamily
      ? guardCoachingFraming({ values: followUp.values, checked: followUp.checked }, notes)
      : { values: followUp.values, checked: followUp.checked, adjusted: [] as string[], underperformanceRefused: false };
    // OTHER_WRITE_IN_GUARD_ENABLED: a ticked "Other" gets its write-in in the manager's words, or is unticked.
    const otherWritten = guardOtherWriteIn(framed, notes, new Set(fields.map((field) => field.key)), loaded.instance.employeeName, typeof body.cardTopic === "string" && body.cardTopic.trim() ? body.cardTopic.trim().slice(0, 120) : body.cardFromLoop === true ? cardOtherTopic(body.cardPolicyLine) : null, body.cardFromLoop === true);
    /*
     * Pau via QA (20 Nov 2026, item 14): a loop coaching card's Create saves Observed as what was seen, an Expectation
     * about the employee, and no Type of Coaching the manager did not name. See `loop-coaching-write-up.ts`.
     */
    const coachingDetailsKey = [...narrativeKeys].find((key) => fields.some((field) => field.key === key));
    const framing =
      isCoachingFamily && body.cardFromLoop === true
        ? loopCoachingWriteUp(otherWritten, {
            detailsKey: coachingDetailsKey,
            notes,
            employeeName: loaded.instance.employeeName,
            typeOptions: groups.find((group) => group.key === COACHING_TYPE_KEY)?.options ?? [],
            drafted: coachingDetailsKey ? dated.values[coachingDetailsKey] : undefined,
          })
        : otherWritten;

    /*
     * ========================================================================
     * THEN THE POLICY-FINDING GUARD, ON THE FIELDS THAT ARE NOT POLICY FIELDS
     * ========================================================================
     *
     * "…wearing a mini skirt at the Kearny salon, WHICH IS NOT IN COMPLIANCE
     * WITH THE SUN TAN CITY DRESS CODE POLICY." — written into Observation of
     * Offense on a form whose Policy Violated field was blank, because nothing
     * had been retrieved to put in it. The record asserted a breach and
     * declined to name the rule.
     *
     * The two guards above could not reach it: `policy-grounding` protects the
     * fields MARKED `policyGrounded`, and Observation is deliberately not one
     * of them; `guardNarrativeDraft` carries the right rule but runs only on
     * fields whose stored version asks for the Observed/Expectation shape,
     * which this one does not.
     *
     * SKIPS THE GROUNDED FIELDS, because `dropUngroundedPolicy` below refuses
     * them outright when the grounding is unverified — a stronger rule than
     * this one, and tidying a value that is about to be refused would only risk
     * making it look keepable.
     *
     * RUNS ONLY WHEN THE POLICY IS UNVERIFIED. With approved policy retrieved
     * the finding is supportable and the form is meant to make it.
     */
    /*
     * WHAT THE PROSE GUARDS LEAVE ALONE: the fields `policy-grounding.ts` owns,
     * AND the two the server derives. Running a finding or requirement check
     * over a value that is about to be overwritten by a tick or a retrieval
     * only puts misleading noise in the response — "Dress Code Violation" reads
     * as a breach claim to a guard that has no idea it is a category label.
     */
    const groundedKeys = new Set([
      ...fields.filter((field) => field.policyGrounded).map((field) => field.key),
      ...DERIVED_POLICY_FIELD_KEYS,
    ]);
    /*
     * ========================================================================
     * AN EPP NEVER ASSERTS A BREACH, WHATEVER WAS RETRIEVED
     * ========================================================================
     *
     * On a corrective form the condition is right: with approved policy
     * retrieved the finding is supportable and the document is MEANT to make
     * it — that is what Policy Violated and the quotation are for.
     *
     * A performance plan is the opposite document. It records where somebody
     * is and what they will work on, and "which is not in compliance with the
     * attendance policy" on a development plan converts coaching into a
     * finding nobody reviewed. Retrieving the Attendance section does not
     * license that sentence; it licenses saying what the company expects. So
     * the guard runs on every EPP draft, retrieved policy or not.
     */
    const claims =
      grounding.unverified || wantsEppPolicy
        ? stripUnsupportedPolicyClaims(framing.values, groundedKeys)
        : { values: framing.values, adjusted: [] as string[], emptied: [] as string[] };
    /*
     * A NO CALL / NO SHOW, OR "SHE DID NOT NOTIFY ANYONE", ONLY WHERE THE
     * MANAGER SAID SO — the fact a manual's attendance rule turns on (QA, 22
     * Oct 2026). See `absence-claims.ts`.
     */
    const absence = guardAbsenceClaims(claims.values, notes);

    /*
     * ========================================================================
     * THEN THE REQUIREMENT GUARD: A PLAN MAY SET AN EXPECTATION, NOT A RULE
     * ========================================================================
     *
     * "Sarah must wear pants instead of skirts" — written into the Action Plan
     * of a form whose policy fields were blank because nothing had been
     * retrieved. Nothing in the corpus says this company requires trousers.
     *
     * The claim guard above cannot see it: the sentence asserts no breach,
     * cites no manual and names no policy. It is a REQUIREMENT rather than a
     * finding, and it is the more dangerous of the two — it reads as the
     * manager's own instruction and is what the employee gets held to.
     *
     * UNLIKE THE CLAIM GUARD, THIS RUNS EVEN WHEN POLICY WAS RETRIEVED, because
     * a retrieved passage licenses only what it actually says: "skirts must
     * reach mid-thigh" is supportable once the manual says so, and "shoes must
     * be closed-toe" is not, on the same draft. The retrieved text is passed
     * in and the check is per requirement.
     *
     * WHAT REPLACES IT is the sentence that is always safe — the employee is
     * expected to meet the CURRENT requirement, and management will review it
     * with them — which is the step that makes the record defensible while the
     * manual is still to be read.
     */
    /*
     * THE SUPPORTING TEXT IS WHICHEVER RETRIEVAL THIS FORM ACTUALLY USED. A
     * requirement survives only where the text in front of the model states
     * it, and on an EPP that text is the pinned JBA sections rather than a
     * similarity search. "She should show more initiative" is the case this
     * catches: nothing in the manual makes initiative a requirement, so the
     * sentence is replaced by the generic one rather than becoming a rule the
     * employee is held to.
     */
    const requirements =
      needsPolicy || wantsEppPolicy
        ? stripUnsupportedPolicyRequirements(
            absence.values,
            groundedKeys,
            (wantsEppPolicy
              ? eppPassages.map((passage) => passage.text)
              : grounding.passages.map((passage) => passage.text)
            ).join(" "),
            genericCompliancePlan({
              employeeName: loaded.instance.employeeName,
              brandName: ACTIVE_BRAND.brandName,
              topic: null,
            }),
          )
        : { values: absence.values, adjusted: [] as string[], replaced: [] as string[] };

    /*
     * ========================================================================
     * AND THEN: DID THE MANUAL ACTUALLY SAY THAT?
     * ========================================================================
     *
     * "JBA policy requires employees to demonstrate initiative" asserts no
     * breach and names no policy artifact, so both guards above pass it
     * through — and it is the commonest way a manager's opinion becomes a
     * company rule on a development plan. It survives only where every
     * substantive word of what is being attributed is in the policy that was
     * really retrieved. See `stripUnsupportedPolicyAttributions`.
     *
     * SCOPED TO THE FORMS THAT REACH THE MANUAL BY TOPIC. The corrective forms
     * retrieve a passage in order to QUOTE it, under guards written for that
     * job, and adding a fourth pass over their output is a change to two
     * documents nobody asked about.
     */
    const attributions = wantsEppPolicy
      ? stripUnsupportedPolicyAttributions(
          requirements.values,
          groundedKeys,
          eppPassages.map((passage) => passage.text).join(" "),
        )
      : { values: requirements.values, adjusted: [] as string[], emptied: [] as string[] };

    return { cleaned, dated, narrated, timeframe, followUp, framing, groundedKeys, claims, absence, requirements, attributions };
    };

    let prose = guardDraft(drafted);

    /*
     * ========================================================================
     * A CORRECTIVE ACTION OR COACHING DRAFT IS NEVER FILED BLANK
     * ========================================================================
     *
     * DRAFT_NEVER_BLANK_ENABLED (found in the sibling app, 26 Oct 2026:
     * `drafted` with no fields and nothing rejected). A model call that threw,
     * answered without a tool call, or left no narrative although the notes
     * hold an account is tried again up to twice, after 1 s and 3 s; if it is
     * still empty, the narrative is the manager's own incident clause through
     * the same guards; every reason is recorded. See `draft-never-blank.ts`.
     * Off, nothing here runs.
     */
    const narrativeTargets = promptFields
      .filter((field) => field.narrative === OBSERVED_EXPECTATION)
      .map((field) => field.key);
    const blankable =
      (loaded.instance.layoutFamily === "corrective" || isCoachingFamily) &&
      narrativeTargets.length > 0 &&
      notesHoldAccount(notes, loaded.instance.employeeName);
    const blank = (current: typeof prose) => blankable && !holdsNarrative(current.attributions.values, narrativeTargets);
    if (blank(prose) && neverBlank && !first.failed) reasons.push("no_narrative_after_guards");
    let attempts = 1;
    let succeeded = !first.failed;
    let lastFailed = first.failed;
    while (
      neverBlank &&
      (lastFailed || blank(prose)) &&
      attempts <= DRAFT_RETRY_BACKOFF_MS.length &&
      withinDraftBudget(startedAt)
    ) {
      await pauseBeforeRetry(DRAFT_RETRY_BACKOFF_MS[attempts - 1]!);
      attempts += 1;
      const next = await ask();
      lastFailed = next.failed;
      if (next.failed) continue;
      succeeded = true;
      const nextProse = guardDraft(next.drafted);
      if (!blank(nextProse) || !callSaidAnything(drafted)) {
        drafted = next.drafted;
        prose = nextProse;
      }
      if (blank(prose)) reasons.push("no_narrative_after_guards");
    }
    /* Out of time with retries left: say so, and go straight to what is in hand. */
    if (neverBlank && (lastFailed || blank(prose)) && attempts <= DRAFT_RETRY_BACKOFF_MS.length && !withinDraftBudget(startedAt)) {
      reasons.push("time_budget_exceeded");
    }
    const retried = attempts > 1;
    let fallback: "manager_words" | null = null;
    if (neverBlank && blank(prose)) {
      const words = managerWordsObservation(notes, loaded.instance.employeeName);
      if (words) {
        const withWords: DraftedCall = { ...drafted, values: { ...(drafted.values ?? {}), [narrativeTargets[0]!]: words } };
        const wordsProse = guardDraft(withWords);
        if (holdsNarrative(wordsProse.attributions.values, narrativeTargets)) {
          drafted = withWords;
          prose = wordsProse;
          fallback = "manager_words";
        }
      }
    }
    /*
     * Every attempt failed and nothing could be written from the manager's
     * words: the draft fails as it always has, and the client says so.
     */
    if (neverBlank && !succeeded && !fallback) throw lastError;

    /*
     * FORM_EDIT_SINGLE_WRITER_ENABLED (step 2b, ported from Ask Bubbles): THE
     * DRAFT KEEPS THE FACTS THE MANAGER GAVE. The guarded account is read
     * against the header's name (as the notes name her) and every date and
     * amount the notes state — known form facts, no phrases
     * (`lib/forms/draft-consistency.ts`). On a miss the draft is saved and the
     * reply says what it left out: no model call, no retry. The trace gets
     * kinds only, never the values.
     */
    let leftOut: string | null = null;
    if (formEditSingleWriterEnabled() && narrativeTargets.length > 0) {
      const consistency = await import("@/lib/forms/draft-consistency");
      const facts = consistency.draftFacts({ employeeName: loaded.instance.employeeName, notes, today: businessToday() });
      const labels = narrativeTargets.map((key) => promptFields.find((field) => field.key === key)?.label ?? key);
      const missing = consistency.missingFacts(prose.attributions.values, narrativeTargets, facts);
      if (missing.length > 0) leftOut = consistency.leftOutLine(missing, labels);
      updateChatTrace({ draftCheck: { checked: true, missing_keys: [...new Set(missing.map((fact) => fact.kind))] } });
    }
    const { cleaned, dated, narrated, timeframe, followUp, framing, claims, absence, requirements, attributions } =
      prose;

    /*
     * ========================================================================
     * EVERY GUARD RUNS IN MEMORY. THE WRITE HAPPENS ONCE, AT THE END.
     * ========================================================================
     *
     * THE DEFECT THIS ORDERING REPLACES was not a style problem. The route used
     * to call `applyAssistantDraft` here — WRITING the model's output to
     * `form_instance_values` — and then run `dropUngroundedPolicy` on what came
     * back, blanking the ungrounded policy fields with a second write of empty
     * strings.
     *
     * That second write did nothing. `enforceResponsibilities` drops empty
     * strings rather than treating them as a clear, so the empty values never
     * reached the table and the row kept whatever the model had invented. An
     * unverified "Policy Violated" and a fabricated quotation under "Direct
     * policy from official manual" were persisted on a disciplinary record, and
     * the code that looked like it removed them removed nothing.
     *
     * So the order is now: validate the shape, then check the grounding, then
     * write what survived both. There is no window in which an unverified
     * policy quotation exists in the database, because it is never sent.
     *
     * `enforceResponsibilities` is called HERE rather than relied on inside the
     * write, so the policy check operates on the same values the write will —
     * a field the template does not allow must not be able to influence what
     * the policy filter sees. `applyAssistantDraft` enforces both again at the
     * write; see the guard there for why that redundancy is deliberate.
     */
    /*
     * ========================================================================
     * A TERMINATION IS NEVER AI-SELECTED
     * ========================================================================
     *
     * Runs on the model's OUTPUT and before validation, so a ticked Termination
     * has no path to `form_instance_values` and none to the printed PDF, which
     * renders from the stored values.
     *
     * The options stay on the template — they are legitimate parts of the
     * business form and a manager acting on a leadership decision ticks them by
     * hand. What is refused is the ASSISTANT selecting one. The prompt says so
     * too; this is the half that holds, because a prompt instruction is a
     * request and this is a box whose meaning is that somebody lost their job.
     */
    /*
     * THE EXIT FORM'S FACTS, PUT IN BY CODE — before the sensitive-selection
     * guard and the responsibility check, so both still run over what is about
     * to be stored. The model's own values for those keys never survive this.
     */
    /*
     * THE GUARD SEES THE MODEL'S TICKS, AND ONLY THOSE. On the exit form the
     * model's Resignation Details ticks are discarded before the guard runs —
     * they would be replaced anyway — so a code-derived "Immediate involuntary
     * separation", taken from a manager who said it already happened, is
     * never mistaken for the model deciding a termination. The model still
     * cannot select it: its output never reaches the box.
     */
    // MODEL_WARNING_LEVEL_DISCARDED_ENABLED: a warning level the model ticked anyway is dropped (see `modelWarningGroup`).
    const modelChecked = modelWarningGroup
      ? withoutModelWarningLevel(framing.checked, modelWarningGroup.key).checked
      : framing.checked;
    const sensitive = refuseSensitiveSelections({
      document,
      variantKey,
      checked: isExitForm ? withoutDerivedKeys(modelChecked) : modelChecked,
    });

    const exitDrafted = isExitForm
      ? applyExitDraft({
          values: attributions.values,
          checked: sensitive.checked,
          notes,
          today: businessToday(),
          header: {
            jobTitle: loaded.instance.employeeRole,
            locationName: loaded.instance.locationName,
          },
        })
      : null;
    /* QA item 17: the manager's stated exit lines stay as stated (see `withoutStatedExit` above). */
    const exitKept = exitDrafted ? { ...exitDrafted, ...withoutStatedExit(exitDrafted) } : null;
    /*
     * QA's f077 (20 Nov 2026; #1139 live, draft cd69d389): on a stated involuntary separation the AI-written Details said
     * "<P> gave notice on 11/17", which reads as a resignation. Reads the MODEL's Details, never the manager's words: a
     * sentence saying the employee gave notice, resigned or quit is taken out, and the notice date the manager gave is said
     * in the form's own terms ("Notice date recorded: 11/17").
     */
    const exit = exitKept && statedInvoluntary && typeof exitKept.values.details === "string"
      ? { ...exitKept, values: { ...exitKept.values, details: terminationDetails(exitKept.values.details, readExitFacts(notes, businessToday()).noticeGiven) } }
      : exitKept;

    /*
     * ========================================================================
     * "GOT VERBAL WARNING ON SEPTEMBER 21" IS THE PREVIOUS ACTION'S DATE
     * ========================================================================
     *
     * Production: the prior warning's date reached the Observation narrative
     * and the Date of previous corrective action line stayed blank, because
     * that line was left to the model. Where the manager's own notes state a
     * date for an earlier warning, write-up, coaching or corrective action,
     * that date fills the line — read by the same rule that keeps it off the
     * form's own date (`priorStepDate`). Nothing is filled when they gave no
     * such date, and a stated date replaces anything else the model put there.
     * Keyed on the field, so only a version that has the line is touched.
     */
    const priorDate = fields.some((field) => field.key === PREVIOUS_ACTION_DATE_KEY)
      ? priorStepDate(notes, businessToday())
      : null;
    /*
     * REVISION 5'S LIST, held to the manager's words the same way: a dated
     * step they described is listed even if the model left it out, and a date
     * they never gave does not survive. See `prior-actions.ts`.
     */
    /*
     * AND THE FORMS ALREADY ON FILE FOR THEM — their finalized Coaching
     * and Corrective Action forms, read from Form Monitoring under this
     * manager's own visibility. See `prior-forms.ts`.
     *
     * ONLY WHERE THE NAME IS ONE PERSON (QA F-11, 22 Oct 2026): a full
     * name, on file only at this form's own salon, dated on or before
     * this form. A same-name record elsewhere is never written here.
     */
    const priorOnFile = hasPriorActions
      ? await readPriorFormsOnFile({
          actor,
          employeeName: loaded.instance.employeeName ?? "",
          excludeInstanceId: loaded.instance.id,
          locationId: loaded.instance.locationId ?? null,
          // PRIOR_FORMS_UP_TO_TODAY_ENABLED (Pau, 24 Nov 2026: "it needs to add all past forms"): every form on file up to today.
          before: priorFormsUpToTodayEnabled() ? businessToday() : loaded.instance.formDate,
        })
      : null;
    /*
     * THE FORMS ON FILE COULD NOT BE READ (audit, 28 Nov 2026): nothing is known about this person's history, so Prior
     * actions never says there is none. "N/A", "None" and "first occurrence" are left off, and only the steps the
     * manager stated are written; the box is otherwise left blank for the manager to check, and Finalize does not fill
     * it in either (`recordPriorFormsUnavailable`, `fillNoPriorActionsFound`).
     */
    const priorFormsUnavailable = priorOnFile?.unavailable === true || body.cardPriorFormsUnread === true;
    const priorActionsGrounded = hasPriorActions
      ? groundPriorActions({
          drafted: (exit?.values ?? attributions.values)[PRIOR_ACTIONS_KEY] ?? "",
          notes,
          today: businessToday(),
          onFile: priorOnFile?.attach ?? [],
        })
      : null;
    const priorActions = priorActionsGrounded && priorFormsUnavailable
      ? { ...priorActionsGrounded, value: withoutNoHistoryLines(priorActionsGrounded.value) }
      : priorActionsGrounded;
    /*
     * "PAYROLL DEDUCT OF $3.25 IS APPLICABLE" IS IN THE ACTION PLAN. District
     * Manager feedback, 21 Oct 2026: the plan never said what would be
     * deducted. The form's own Yes / No (the manager's answer, stored at
     * creation) decides whether the built plan states the amount the manager
     * gave, exactly — or that a deduction applies, with no figure, when they
     * gave none. See `ca-action-plan.ts` and `payroll-deduct.ts`.
     */
    const payrollAnswer = fixedPlan
      ? ((loaded.values ?? []).find((row) => row.fieldKey === PAYROLL_DEDUCT_KEY)?.checked.find(isPayrollDeductAnswer) ??
        null)
      : null;
    // TERMINATION_STATED_TICKS_ENABLED: Termination, ticked at Create from the manager's statement, closes the plan.
    const terminationPlan = Boolean(fixedPlan) && ((loaded.values ?? []).find((row) => row.fieldKey === "warning_type")?.checked ?? []).includes(TERMINATION_OPTION);
    const draftedValues = (() => {
      const base = { ...(exit?.values ?? attributions.values) };
      if (priorActions) {
        if (priorActions.value.trim() !== "") base[PRIOR_ACTIONS_KEY] = priorActions.value;
        /*
         * NOTHING FOUND READS "N/A" FROM THE DRAFT ON (Pau, 26 Nov 2026, on a drafted Corrective Action with the box
         * empty: "still not say N/A here"). With ALL_FIELDS_REQUIRED_ENABLED, no step the manager stated and no form
         * on file (finalized, or with HR) writes "N/A" now, not only at send time. A step added later replaces it.
         */
        else if (allFieldsRequiredEnabled() && !priorFormsUnavailable) base[PRIOR_ACTIONS_KEY] = NO_PRIOR_ACTIONS_FOUND;
        else delete base[PRIOR_ACTIONS_KEY];
      }
      return base;
    })();

    /*
     * CA_SALES_POLICY_ENABLED (QA, live, 4 Nov 2026): an Observation the
     * model began with the manager's request ("CA for <name> due to …") begins
     * with the request's reason instead. Off, null. See `request-observation.ts`.
     */
    const observationNotRequest =
      (loaded.instance.layoutFamily === "corrective"
        ? withoutRequestInObservation(draftedValues, narrativeTargets[0], loaded.instance.employeeName ?? null)
        : null) ?? draftedValues;
    const enforced = enforceResponsibilities(document, variantKey, {
      values: withoutPrimedTopic(
        priorDate ? { ...observationNotRequest, [PREVIOUS_ACTION_DATE_KEY]: priorDate } : observationNotRequest,
        `${body.topic ?? ""} ${notes}`,
      ),
      /*
       * A REMOVED BOX THE MODEL STILL NAMES (revision 8, 4 Nov 2026): "tardiness"
       * on a form that offers Attendance Policy is ticked as Attendance Policy,
       * rather than dropped as an unknown key. A version that offers the old
       * box is untouched. See `offense-keys.ts`.
       */
      checked: withOfferedOffense(exit?.checked ?? sensitive.checked, offenseOffered),
    });

    /*
     * THE OFFENSE BOX, GROUNDED BEFORE THE POLICY IS DERIVED FROM IT. Under
     * Performance and Other give way to Standards of Conduct only when the
     * manual supports it; every other box the model ticked stays.
     */
    /*
     * A POLICY THE MANAGER NAMED is ticked as named, whatever the model chose.
     * Otherwise a conduct incident ticks Standards of Conduct where the manual
     * supports it.
     */
    /*
     * THE SECTION THE MANAGER NAMED, or the one their account describes —
     * which leads the model's catch-all Standards of Conduct, as Late Opening
     * leads Attendance, but never a box whose own section is specific.
     */
    const policySection =
      namedSection ??
      eventSection ??
      (describedSection && !(enforced.checked.offense_type ?? []).some((key) => SPECIFIC_SECTION_BOXES.has(key))
        ? describedSection
        : null);
    const ownStatedKeys = caPolicy
      ? ((cardSection ? [cardSection.offenseKey] : null) ??
        statedOffenseKeys(caPolicy, policyText) ??
        (policySection ? [policySection.offenseKey] : null))
      : null;
    // OTHER_BESIDE_DESCRIBED_ENABLED (QA's ruling (b)): the cleaning duty beside the described offense is ticked Other too.
    const besideKeys = besideOther !== null ? (ownStatedKeys ?? besideAttendanceKeys(besideOther)) : null;
    const statedKeys = besideKeys ? [...besideKeys.filter((key) => key !== "other"), "other"] : ownStatedKeys;
    const statedOffense = statedKeys
      ? withStatedOffense({
          checked: enforced.checked,
          values: enforced.values,
          keys: statedKeys,
          offered:
            groups.find((group) => group.key === "offense_type")?.options.map((option) => option.key) ?? [],
        })
      : null;
    const conduct =
      caPolicy && !statedOffense
        ? groundConductPolicy({
            reading: caPolicy,
            chunks: manual.ok ? manual.chunks : null,
            jobTitle: loaded.instance.employeeRole,
          })
        : null;
    const conductOffense = conduct?.ok
      ? withConductOffense({ checked: enforced.checked, values: enforced.values })
      : null;
    /*
     * CA_SALES_POLICY_ENABLED: an Under Performance tick is the Standards of
     * Conduct (client request, 4 Nov 2026), where nothing above settled the
     * box. Off, null. See `ca-sales-policy.ts`.
     */
    const salesOffense =
      caPolicy && !statedOffense && !conductOffense && caSalesPolicyEnabled()
        ? withSalesOffense({
            checked: enforced.checked,
            values: enforced.values,
            offered: groups.find((group) => group.key === "offense_type")?.options.map((option) => option.key) ?? [],
          })
        : null;
    const offenseChange = statedOffense ?? conductOffense ?? salesOffense;
    const offenseChosen = offenseChange
      ? { ...enforced, values: offenseChange.values, checked: offenseChange.checked }
      : enforced;
    /*
     * A POLICY NOBODY SETTLED IS LEFT FOR THE MANAGER (QA, 22 Oct 2026). Where
     * the manager was asked which policy applies and has not said, or has not
     * said what happened at all, the model's own Type of Offense is a guess on
     * a disciplinary record. It is not ticked, so Policy Violated, Direct
     * policy and the Action Plan's policy stay blank until the manager says —
     * in chat or on the form. A box they ticked themselves still stands below.
     */
    const unsettledPolicy =
      caPolicy !== null &&
      !offenseChange &&
      !policySection &&
      (caPolicy.ambiguous !== null ||
        (!describesIncident(notes) &&
          !describesMoreThanTheRequest(notes, {
            ignore: [loaded.instance.employeeName, loaded.instance.locationName ?? ""],
          })));
    const offenseSettled =
      unsettledPolicy && (offenseChosen.checked.offense_type ?? []).length > 0
        ? {
            ...offenseChosen,
            checked: { ...offenseChosen.checked, offense_type: [] },
            values: Object.fromEntries(Object.entries(offenseChosen.values).filter(([key]) => key !== "other_offense")),
          }
        : offenseChosen;
    const offenseStated = offenseSettled;
    /*
     * THE MODEL'S GUESS IS NOT KEPT where the account described more than one
     * policy: a catch-all box it ticked (Standards of Conduct, Violation of
     * Company Policies, Other) and its write-in go, so no policy is cited from
     * a guess. A box with its own specific section stays.
     */
    const guessed = describedChoices
      ? (offenseStated.checked.offense_type ?? []).filter((key) => !SPECIFIC_SECTION_BOXES.has(key))
      : [];
    const offenseApplied =
      describedChoices && !(offenseStated.checked.offense_type ?? []).some((key) => SPECIFIC_SECTION_BOXES.has(key))
        ? {
            ...offenseStated,
            values: Object.fromEntries(Object.entries(offenseStated.values).filter(([key]) => key !== "other_offense")),
            checked: {
              ...offenseStated.checked,
              offense_type: (offenseStated.checked.offense_type ?? []).filter((key) => !guessed.includes(key)),
            },
          }
        : offenseStated;
    /*
     * CA_SALES_POLICY_ENABLED (Pau, 4 Nov 2026): a Standards of Conduct tick
     * with no reason in the manager's words (a cleaning CA) moves to Other,
     * with their words beside it. Off, null. See `ca-conduct-reason.ts`.
     */
    const conductReasoned =
      withoutUnreasonedConduct({
        draft: offenseApplied,
        reading: caPolicy,
        stated: statedKeys !== null,
        offered: offenseOffered,
        notes,
        basis: offenseBasis,
        specific: specificTopic(notes) !== null,
        writeInOffered: fields.some((field) => field.key === "other_offense"),
      }) ?? offenseApplied;
    const policyLeftForManager =
      describedChoices !== null && !(offenseApplied.checked.offense_type ?? []).some((key) => SPECIFIC_SECTION_BOXES.has(key));

    /*
     * A REDRAFT KEEPS WHAT THE MANAGER TYPED. Their lines and ticks are left
     * exactly as they are, and a Type of Offense they ticked is the one the
     * manual's section is looked up for — the citation follows their
     * classification, not the model's.
     */
    const managerRows = body.keepManagerValues
      ? loaded.values.filter(
          (row) => row.filledBy === "manager" && ((row.value ?? "").trim() !== "" || row.checked.length > 0),
        )
      : [];
    const managerKeys = new Set(managerRows.map((row) => row.fieldKey));
    const managerOffense = managerRows.find((row) => row.fieldKey === "offense_type" && row.checked.length > 0);
    const validated = managerOffense
      ? { ...conductReasoned, checked: { ...conductReasoned.checked, offense_type: [...managerOffense.checked] } }
      : conductReasoned;

    /*
     * ========================================================================
     * A CATEGORY IS NOT A POLICY
     * ========================================================================
     *
     * Ticking "Dress Code Violation" under Type of Offense is a
     * classification. Writing those same three words into Policy Violated
     * invents a policy out of a category name, and QA caught the model doing
     * exactly that. It only happens when retrieval SUCCEEDED — with nothing
     * retrieved the field is withheld below and there is nothing to echo — so
     * it needs its own check, against the text that was actually retrieved
     * rather than against a list of forbidden words. A real policy title that
     * resembles an option label survives, because the passage that named it
     * contains it.
     */
    const echoes = refuseOffenseLabelEchoes(
      fields,
      validated.values,
      groups.flatMap((group) => group.options.map((option) => option.label)),
      grounding,
    );

    /*
     * ========================================================================
     * THE TWO POLICY FIELDS ARE DERIVED, NOT TAKEN FROM THE MODEL
     * ========================================================================
     *
     * The business settled what these mean on their form: Policy Violated is
     * the offense CATEGORY ticked above it, and Direct policy names the
     * approved manual the category was checked against, with its section and
     * page.
     *
     * Both are facts the server already holds — a ticked option key and a
     * retrieved document's title — and asking a model to restate a fact it was
     * handed is how the fact acquires variations. So they are computed here and
     * OVERRIDE whatever came back, which is precisely the case this exists for:
     * a plausible policy title that matched no manual, and a placeholder where
     * the reference belonged.
     *
     * RUNS AFTER `enforceResponsibilities`, so a field this version does not
     * have cannot be conjured onto it, and BEFORE `provenanceFor`, so the
     * derived reference carries the same verified provenance as anything else
     * sourced from retrieval. See `policy-fields.ts`.
     */
    /*
     * ========================================================================
     * THE MANUAL IS NAMED BY IDENTITY, NOT FOUND BY SIMILARITY
     * ========================================================================
     *
     * "For corrective action please refer always to this" — so the official
     * policy manual is pinned the way the Performance Management Framework is,
     * and the ticked offense box says which of its sections to cite. Both the
     * section heading and the page come from the sheet's own opening lines.
     *
     * THIS IS WHAT FILLED A FIELD THAT HAD BEEN BLANK. The reference used to be
     * built from a general semantic search over every approved category, gated
     * at the similarity floor the OPEN-ENDED CHAT path uses. A manager writing
     * "she was wearing slippers today" does not write in the manual's
     * vocabulary, so the one document the form needs did not clear a bar tuned
     * for a different job — and the form correctly, uselessly, reported that no
     * approved policy had matched.
     *
     * IT STILL FAILS CLOSED, per offense. Only the offense boxes whose section
     * this manual prints as a page heading resolve; everything else yields
     * nothing, the field stays empty, and the manager completes it. See
     * `official-policy-manual.ts`, which holds the whole decision and is pure.
     *
     * THE OBSERVATION IS NOT AFFECTED. What licenses a statement that a rule
     * was BROKEN is still `grounding` — retrieved passages the model may quote
     * — and that guard is untouched here. Naming the manual a category was
     * checked against is a different claim from asserting a breach of it.
     */
    /*
     * ONLY FOR A VERSION THAT HAS THE FIELD. The twelve templates that cite no
     * manual never reach the knowledge base for one.
     */
    /* The section the manager named or described, first, while the box it is cited under is still ticked. */
    const namedManual =
      policySection &&
      (validated.checked.offense_type ?? []).includes(offeredOffenseKey(policySection.offenseKey, offenseOffered) ?? policySection.offenseKey)
        ? policySection.section
        : null;
    const tickedSections = manual.ok
      ? manualSectionsFor({
          chunks: manual.chunks,
          offenseKeys: validated.checked.offense_type ?? [],
          /*
           * THE ROLE RECORDED ON THE INSTANCE, which is the only place it can
           * come from: Job Title is a SYSTEM field, so the model cannot write
           * it and `enforceResponsibilities` would drop it if it tried. Unknown
           * reads as front-line — see `isManagementTitle`.
           */
          jobTitle: loaded.instance.employeeRole,
          /*
           * THE MANAGER'S OWN WORDS, never the model's: a late opening under
           * the Tardiness box also cites the manual's Late Opening section.
           * See `DESCRIBED_SECTIONS`.
           */
          notes: `${body.topic ?? ""} ${notes}`,
        })
      : [];
    /*
     * A SECTION FILED UNDER THE BOX THAT REPLACED ITS OWN (revision 8): the
     * Cell Phone or Visitors section, once cited under Violation of Company
     * Policies (a box with no section of its own), is now ticked under the
     * Standards of Conduct — and is still cited ALONE, never with the
     * Standards of Conduct's own section beside it (District Manager feedback,
     * 21 Oct 2026). A form whose version offers the old box is untouched.
     * Only a box with no section of its own: Late Opening, once under
     * Tardiness (whose own section is Attendance), keeps Attendance beside it
     * under Attendance Policy, as before (Ask Sunny: the card's Late Opening).
     */
    const namedUnderReplacement =
      namedManual !== null &&
      policySection !== null &&
      !OFFENSE_MANUAL_SECTIONS[policySection.offenseKey] &&
      (offeredOffenseKey(policySection.offenseKey, offenseOffered) ?? policySection.offenseKey) !== policySection.offenseKey;
    const replacedBoxSections = namedUnderReplacement
      ? sectionHeadingsFor({ offenseKeys: [offeredOffenseKey(policySection!.offenseKey, offenseOffered)!] }).flat()
      : [];
    const tickedSectionsShown = tickedSections.filter(
      (section) => !replacedBoxSections.some((heading) => manualHeadingKey(heading) === manualHeadingKey(section.heading)),
    );
    /* POLICY_SPECIFIC_TOPICS_ENABLED: the further sections the same incident is cited under (Animals, then Visitors). */
    const alsoManual: readonly ManualSection[] = namedManual && policySection && "also" in policySection ? (policySection.also ?? []) : [];
    const manualSections = withConductLinePage(
      namedManual
        ? [
            namedManual,
            ...alsoManual.filter((section) => section.heading !== namedManual.heading),
            ...tickedSectionsShown.filter(
              (section) => section.heading !== namedManual.heading && !alsoManual.some((also) => also.heading === section.heading),
            ),
          ]
        : tickedSections,
      `${body.topic ?? ""} ${notes}`,
      manual.ok ? manual.chunks : [],
    );

    /*
     * QA's live check (20 Nov 2026, item 16): on a loop card's Create, each cited section is quoted at the passage of its
     * heading that fits the card's account, not the first thing under the heading. See `account-passage.ts`.
     */
    const cardAccount = body.cardFromLoop === true ? (/^What happened:\s*(.+)$/im.exec(notes)?.[1]?.trim() ?? "") : "";
    const cardGroundedPolicies = <P extends { sectionTitle: string | null; policyText: string }>(policies: P[]): P[] =>
      cardAccount === "" || !manual.ok
        ? policies
        : policies.map((policy) => {
            const section = manualSections.find((entry) => entry.heading === policy.sectionTitle);
            /* POLICY_SECTION_WHOLE_ENABLED: a plain heading is quoted across its chunks, never as one bullet (`section-quote.ts`). */
            const whole = section && policySectionWholeEnabled() ? cardSectionQuote(manual.chunks, section, cardAccount, loaded.instance.employeeName) : null;
            const passage = section ? (whole ?? accountPassage(manual.chunks, section, cardAccount, loaded.instance.employeeName)) : null;
            return passage ? { ...policy, policyText: passage } : policy;
          });
    const derivedPolicy = applyDerivedPolicyFields({
      document,
      variantKey,
      values: echoes.values,
      checked: validated.checked,
      grounding,
      fieldKeys: new Set(fields.map((field) => field.key)),
      /*
       * "Violation of Company Policies — Visitors in the Workplace",
       * "Tardiness/Leaving Early — Late Opening": the section Direct policy
       * cites under a box, where it is not the box's own.
       */
      sectionNames: boxSectionNames(
        manualSections.map((section) => section.heading),
        offenseOffered.includes(ATTENDANCE_POLICY) ? offenseOffered : undefined,
      ),
      /*
       * THE MANUAL'S OWN WORDING FOR EACH TICKED SECTION, THEN ITS SOURCE —
       * "Source: JBA Policy Manual — Dress Code for The Company, p. 15" — every
       * part copied from the pinned manual's rows. See `policy-citation.ts`.
       */
      manualReference:
        manual.ok && manualSections.length > 0
          ? policyFieldValue(
              withConductLineWording(cardGroundedPolicies(manualGroundedPolicies(manual, manualSections)), `${body.topic ?? ""} ${notes}`, manual.chunks),
            )
          : null,
      manualAmbiguous: !manual.ok && manual.problem === "ambiguous",
      /*
       * NARROWS THE RETRIEVAL FALLBACK to the manual itself. Without it, a form
       * ticked for an offense the manual states no section for could fall
       * through to a retrieval hit in another approved category — the live
       * corpus files twenty equipment troubleshooting guides under `safety` —
       * and name one of them as the policy violated.
       */
      officialManualDocumentId: manual.ok ? manual.documentId : null,
      /*
       * THE EPP APPENDIX LINE. Null when no topic resolved to a section this
       * manual states, which removes the field and reports it — a blank
       * "Relevant JBA Policy" is a manager's to fill, and a named policy
       * nobody checked is not.
       */
      wantsEppPolicyReference: wantsEppPolicy,
      eppPolicyReference: manual.ok
        ? eppPolicyReference(manual.documentTitle, eppPassages)
        : null,
    });

    /*
     * ========================================================================
     * THE RETRIEVAL GATE DOES NOT RUN OVER A VALUE TAKEN OFF THE FORM
     * ========================================================================
     *
     * `policy_violated` is the offense box the manager ticked. Both guards
     * below exist to stop an UNSOURCED CLAIM ABOUT A MANUAL reaching the
     * record, and a restatement of a tick box is not one — so it is held out of
     * the gate and carries its own provenance instead.
     *
     * THIS IS WHAT MADE THE FIELD COME BACK BLANK. An instance is pinned to the
     * published version it was created under, and on the version published
     * before the field was redefined `policy_violated` is still
     * `policyGrounded`. The gate therefore ran over it, found no verified
     * retrieval behind a value that never needed one, and withheld it — on
     * forms whose offense box was ticked in plain sight above the empty line.
     * Re-publishing cannot reach those instances, and should not: a pinned
     * version is immutable. So the exemption is keyed on the FIELD'S MEANING,
     * which does not change with the version. See `FORM_DERIVED_POLICY_KEYS`,
     * which is what `formDerivedProvenance` below is keyed on.
     *
     * `policy_language` is not exempt and must never be: it names an approved
     * manual, so it still fails closed, is still reported as withheld, and
     * still holds up finalization without an acknowledgement.
     */
    /*
     * The provenance a value carries because of WHERE IT CAME FROM rather than
     * because a retrieval scored well: the ticked box, and the pinned manual.
     * Both are evidence; neither is a similarity score.
     */
    const pinnedProvenance: Record<string, Record<string, unknown>> = {
      ...formDerivedProvenance(derivedPolicy.derived),
      ...(manual.ok &&
      manualSections.length > 0 &&
      derivedPolicy.derived.includes("policy_language")
        ? {
            policy_language: {
              ...officialManualProvenance({
                documentId: manual.documentId,
                documentTitle: manual.documentTitle,
                matchedBy: manual.matchedBy,
                ownerConfirmed: approvedManualConfirmed(manual),
                sections: manualSections,
              }),
              /* The structured citation the value was rendered from. */
              citation: cardGroundedPolicies(manualGroundedPolicies(manual, manualSections)),
            },
          }
        : {}),
      /*
       * THE SAME PROVENANCE SHAPE FOR THE EPP'S REFERENCE, because it rests on
       * the same evidence: a manual settled by identity, and sections found by
       * the headings that manual prints. `verified: true` is what the
       * write-time guard reads, and it is earned — the value exists only
       * because `eppPolicyPassages` resolved real sections in real rows.
       */
      ...(manual.ok &&
      eppPassages.length > 0 &&
      derivedPolicy.derived.includes(EPP_POLICY_REFERENCE_KEY)
        ? {
            [EPP_POLICY_REFERENCE_KEY]: officialManualProvenance({
              documentId: manual.documentId,
              documentTitle: manual.documentTitle,
              matchedBy: manual.matchedBy,
              ownerConfirmed: approvedManualConfirmed(manual),
              sections: eppPassages.map((passage) => passage.section),
            }),
          }
        : {}),
    };

    const gatedFields = fields.filter((field) => !(field.key in pinnedProvenance));

    const provenance = {
      ...provenanceFor(gatedFields, derivedPolicy.values, grounding),
      /*
       * MERGED RATHER THAN SUBSTITUTED, and it goes second so a pinned key
       * cannot be left with a retrieval's provenance. `applyAssistantDraft`
       * re-runs the write-time guard against the INSTANCE'S OWN fields, where
       * the key may still be grounded on an older pinned version, and absent
       * provenance is refusal there.
       */
      ...pinnedProvenance,
    };

    // The policy rule, on validated values, BEFORE anything is stored.
    const policyChecked = dropUngroundedPolicy(gatedFields, derivedPolicy.values, grounding);

    /*
     * ========================================================================
     * LAST: THE EMPLOYEE BY FIRST NAME, NOT BY PRONOUN
     * ========================================================================
     *
     * The prompt asks for the name; this replaces a pronoun that came back
     * anyway, where it can only mean the employee. Never in a policy field or
     * a value the server derived — those are the manual's words or the form's
     * own facts — never inside quotation marks, and never on a team-wide form.
     * Runs last so no guard after it can reintroduce one. See
     * `employee-reference.ts`.
     */
    const named = teamSubject
      ? { values: policyChecked.values, adjusted: [] as string[] }
      : applyEmployeeName({
          values: policyChecked.values,
          fields,
          employeeName: loaded.instance.employeeName,
          skipKeys: new Set<string>([
            ...DERIVED_POLICY_FIELD_KEYS,
            EPP_POLICY_REFERENCE_KEY,
            ...EXIT_DERIVED_KEYS,
            ...Object.keys(pinnedProvenance),
          ]),
          knownWords: [
            ACTIVE_BRAND.brandName,
            ...(loaded.instance.locationName ? [loaded.instance.locationName] : []),
          ],
        });

    /*
     * HOTFIX (QA, 17 Nov 2026; the tester's form 7545d162): the card cited "Other — <topic>", so Policy Violated says what
     * the Other is ("Other" alone becomes "Other — <topic>"; a line without it gets it added), and the plan built below
     * from that line names the topic (`policyNamesFromViolated` reads "<box> — <name>"). A line the manager typed is kept.
     */
    const cardOtherViolated = (line: string | undefined): string => {
      const otherLabel = `Other \u2014 ${cardOther}`;
      const labels = (line ?? "").split(/\s*,\s*/).map((label) => label.trim()).filter(Boolean);
      const withTopic = labels.some((label) => /^other$/i.test(label))
        ? labels.map((label) => (/^other$/i.test(label) ? otherLabel : label))
        : labels.some((label) => /^other\s*[\u2014\u2013-]/i.test(label))
          ? labels
          : [...labels, otherLabel];
      return withTopic.join(", ");
    };
    const fixedPolicy = fields.find((field) => field.key === "policy_violated" && field.fixedValue)?.fixedValue ?? null;
    const cardOtherOnViolated = Boolean(cardOther) && !fixedPolicy && fields.some((field) => field.key === "policy_violated") && !managerKeys.has("policy_violated");
    if (cardOtherOnViolated) named.values = { ...named.values, policy_violated: cardOtherViolated(named.values.policy_violated) };
    /*
     * The manager's own lines are not overwritten — except a policy line this
     * draft could CITE from the manual, which replaces wording typed without a
     * section or page.
     */
    const keeps = (key: string) =>
      managerKeys.has(key) && !(DERIVED_POLICY_FIELD_KEYS.has(key) && derivedPolicy.derived.includes(key));

    /*
     * ========================================================================
     * THE ACTION PLAN, BUILT FROM WHAT THE FORM NOW SAYS
     * ========================================================================
     *
     * Last, once Direct policy is settled: the plan names the sections that
     * line cites (`manualSections`, only where they are what is being written
     * with the manual's provenance), else what Policy Violated names, else
     * "the applicable company policy". The payroll sentence, on Yes, sits
     * between the two. A plan the manager typed is kept on a redraft, like
     * every line of theirs. See `ca-action-plan.ts`.
     */
    const planInput: ActionPlanInput | null = fixedPlan
      ? {
          citedPolicies: fixedPolicy ? [] : "policy_language" in pinnedProvenance ? manualSections.map((section) => section.heading) : [],
          policyViolated: fixedPolicy
            ?? (keeps("policy_violated")
              ? (managerRows.find((row) => row.fieldKey === "policy_violated")?.value ?? null)
              : (named.values.policy_violated ?? null)),
          employeeName: loaded.instance.employeeName,
          /*
           * The manager's amount; with none stated, the one the section
           * Direct policy quotes states for a payroll deduction ("$25.00"
           * under Late Opening) — only where that line is the manual's,
           * written with its verified provenance.
           */
          payroll: {
            answer: payrollAnswer,
            ...planPayrollAmount({
              answer: payrollAnswer,
              stated: payrollDeductAmount(notes),
              quotedPolicy: "policy_language" in pinnedProvenance ? (named.values.policy_language ?? null) : null,
            }),
          },
          closing: fixedPlan.closing,
          termination: terminationPlan,
        }
      : null;
    /*
     * A BLANK FORM STAYS BLANK. One created from a name alone, before the
     * manager has said what happened, is what the chat redraft looks for
     * (`chat-redraft.ts`), and a plan naming "the applicable company policy"
     * on it would say nothing anyone decided. So the plan is built when this
     * draft wrote something, or the form already holds a draft.
     */
    /*
     * The "N/A" written to an empty history box (ALL_FIELDS_REQUIRED_ENABLED; Pau, 26 Nov 2026: "yes i want it before") is
     * not something drafted: a form holding only that is still blank here.
     */
    const autoNoHistory = (key: string, value: string | null | undefined) => key === PRIOR_ACTIONS_KEY && isNoHistoryLine(value ?? "");
    const holdsDraft = (values: Record<string, string>, checked: Record<string, string[]>) =>
      Object.entries(values).some(([key, value]) => typeof value === "string" && value.trim() !== "" && !autoNoHistory(key, value)) ||
      Object.values(checked).some((options) => options.length > 0);
    const draftedAnything =
      holdsDraft(named.values, validated.checked) ||
      (loaded.values ?? []).some(
        (row) => row.filledBy === "ai" && !autoNoHistory(row.fieldKey, row.value) && ((row.value ?? "").trim() !== "" || row.checked.length > 0),
      );
    /*
     * THE MANAGER'S ACTION PLAN, OR NONE (ACTION_PLAN_MANAGER_ONLY_ENABLED; Pau,
     * 25 Oct 2026). No plan is built. A plan the manager typed in chat ("action
     * plan: …") goes on the blank line word for word, as their statement —
     * written like the other stated facts, so no sentence is added to it. With
     * none typed the line stays blank.
     */
    const managerOnlyPlan = fixedPlan !== null && actionPlanManagerOnlyEnabled();
    if (managerOnlyPlan && !keeps(fixedPlan.key)) {
      const typed = managerTypedActionPlan(notes);
      if (typed && formEditSingleWriterEnabled()) {
        await (await import("@/lib/forms/form-write")).statedWrite(id, { values: { [fixedPlan.key]: typed }, checked: {} }, actor.id, new Set([fixedPlan.key]), { notes });
      } else if (typed) {
        await applyStatedFacts(id, { values: { [fixedPlan.key]: typed }, checked: {} }, actor.id, new Set([fixedPlan.key]));
      }
    }
    /* f082: leaving early is not lateness either; it keeps the general plan as an absence does. */
    const loopCardNotLateness = body.cardFromLoop === true && (body.cardAttendance === "absence" || body.cardAttendance === "left_early") ? body.cardAttendance : null;
    const loopCardAbsence = loopCardNotLateness !== null;
    /*
     * STATED_PLAN_STEPS_ENABLED (Pau via QA, 20 Nov 2026, f062): the steps the manager stated are added before the plan's
     * closing; the plan itself is unchanged. A loop card's steps were checked against the manager's quoted words when the
     * card was made (its notes hold only the card's lines), so here they are only tidied and capped; the regular chat's
     * are checked again against the notes, which are the manager's own turns (`keptPlanSteps`).
     */
    const cardSteps = Array.isArray(body.cardPlanSteps) ? body.cardPlanSteps.filter((step): step is string => typeof step === "string") : [];
    const statedSteps = statedPlanStepsEnabled() ? keptPlanSteps(cardSteps, body.cardFromLoop === true ? cardSteps.join(" ") : notes) : [];
    const planText = (input: ActionPlanInput) => withPlanSteps(planTextStandard(input), statedSteps, loaded.instance.employeeName);
    const planTextStandard = (input: ActionPlanInput) =>
      // PLAN_PAYROLL_SENTENCE_ENABLED: the deduction the manager stated is said in the plan.
      // TERMINATION_STATED_TICKS_ENABLED: on a termination, the plan ends with the termination sentence.
      withTerminationPlan(withPayrollSentence(
        // MEETING_NOT_LATENESS_PLAN_ENABLED: a missed meeting keeps the general plan.
        // QA's production audit (20 Nov 2026, item 21): a loop card recording an absence keeps the general plan, as a missed shift does.
        !fixedPolicy && attendanceActionPlanEnabled() && isAttendancePlan(input) && !missedMeetingNotLateness(notes) && !loopCardAbsence
          ? attendanceActionPlan(input)
          : actionPlanSentencesEnabled()
            ? twoSentenceActionPlan(input)
            : correctiveActionPlan(input),
        { answer: input.payroll.answer, amount: payrollDeductAmount(notes), employeeName: loaded.instance.employeeName },
      ), terminationPlan);
    const planned =
      !managerOnlyPlan && fixedPlan && planInput && draftedAnything && !keeps(fixedPlan.key)
        ? {
            values: {
              ...named.values,
              [fixedPlan.key]: planText(planInput),
            },
            provenance: { ...provenance, [fixedPlan.key]: actionPlanProvenance(planInput) },
          }
        : { values: named.values, provenance };
    /*
     * THE TYPE OF WARNING THE MANAGER STATED IN CHAT — "create verbal CA for
     * …" — was ticked at creation as their statement, and the model's tick
     * never replaces it: a level is the manager's decision, and the framework
     * rules ask the model to reason towards a rung of its own. Where they
     * stated none, the model's tick is written as before.
     */
    const statedWarning = (loaded.values ?? []).some(
      (row) =>
        row.fieldKey === WARNING_TYPE_KEY &&
        row.checked.length > 0 &&
        row.provenance?.source === "manager_statement",
    );
    const cited = policyCitationEnabled()
      ? flaggedCitationWrite({
          enabled: true,
          templateKey: loaded.instance.templateKey,
          values: planned.values,
          notes,
          // CA_SALES_POLICY_ENABLED: the Direct policy fill follows the ticked Type of Offense.
          ticked: validated.checked.offense_type ?? [],
          chunks: manual.ok ? manual.chunks : [],
          manual: manual.ok
            ? {
                documentId: manual.documentId,
                documentTitle: manual.documentTitle,
                matchedBy: manual.matchedBy,
              }
            : null,
        })
      : { values: planned.values, provenance: {} as Record<string, Record<string, unknown>> };
    const attendanceOn = attendancePolicyCitationEnabled();
    const pageOn = policyPageRequiredEnabled();
    const citedValues =
      (attendanceOn || pageOn) && manual.ok
        ? policyFieldsWithCitation({
            attendance: attendanceOn,
            pageRequired: pageOn,
            values: cited.values,
            /*
             * CARD_POLICY_LABEL_ENABLED (QA live check, 3 Nov 2026): with the card's
             * section in force, Direct policy quoted Late Opening p.15 and this line
             * still read "Attendance Policy, JBA Policy Manual p.14". The line now
             * cites the sections the quote cites, the card's first.
             */
            sections: cardSection && cardPolicyLabelEnabled() && manualSections.some((section) => section.page > 0)
              ? manualSections
              : (() => {
              // SECOND_REQUEST_OWN_ACCOUNT_ENABLED: this line cites the request this form is for (policyNotes).
              const reading = readCaPolicy(policyNotes);
              const keys = statedOffenseKeys(reading, policyNotes) ?? describedAttendanceKeys(policyNotes) ?? [];
              const resolved = manualSectionsFor({ chunks: manual.chunks, offenseKeys: keys, notes: policyNotes });
              const withAttendance = citeAttendanceForTardiness({
                enabled: attendanceOn,
                notes: policyNotes,
                chunks: manual.chunks,
                sections: resolved,
              });
              if (!pageOn) return withAttendance;
              const required = sectionsWithNameAndPage({
                enabled: true,
                notes: policyNotes,
                chunks: manual.chunks,
                offenseKeys: keys,
              });
              return [
                ...withAttendance,
                ...required.filter(
                  (section) => !withAttendance.some((seen) => seen.heading.toLowerCase() === section.heading.toLowerCase()),
                ),
              ];
            })(),
          })
        : cited.values;
    const draftedPayload = {
      values: Object.fromEntries(Object.entries(citedValues).filter(([key]) => !keeps(key))),
      checked: Object.fromEntries(
        Object.entries(validated.checked).filter(
          ([key]) => !keeps(key) && !(statedWarning && key === WARNING_TYPE_KEY),
        ),
      ),
    };
    if (setAsideAnything(setAside)) draftedPayload.values = valuesWithPolicySetAside(draftedPayload.values, setAside);
    // COACHING_OBSERVED_SAVED_ENABLED: the saved coaching Details always have an "Observed:" with the account (`lib/forms/coaching-observed-saved.ts`).
    if (coachingObservedSavedEnabled()) {
      draftedPayload.values = (await import("@/lib/forms/coaching-observed-saved")).withCoachingObservedSaved({
        values: draftedPayload.values,
        narrativeKeys: narrativeTargets,
        coaching: isCoachingFamily,
        notes,
        employeeName: loaded.instance.employeeName,
        // R678 (port from the sibling app): only Details drafted this turn get the heading, never the form's saved (carried or kept) text.
        saved: Object.fromEntries((loaded.values ?? []).map((row) => [row.fieldKey, row.value ?? ""])),
      }) as typeof draftedPayload.values;
    }
    /* HOTFIX (QA, 17 Nov 2026): the card cited "Other — <topic>": the form's own Other box is ticked beside any other. */
    if (cardOther && !(draftedPayload.checked.offense_type ?? []).includes("other")) {
      draftedPayload.checked = { ...draftedPayload.checked, offense_type: [...(draftedPayload.checked.offense_type ?? []), "other"] };
    }
    /*
     * QA's item 9 (2) (22 Nov 2026; Ask Bubbles' R21): a Coaching Form whose card cited "Other — <topic>" was saved with no
     * Type of Coaching ticked and no Other topic. The form's own Other box is ticked and its topic is the card's, as the
     * Corrective Action's above; a topic the manager typed on the form is kept. Keyed on the version's own fields.
     */
    const coachingOther =
      isCoachingFamily &&
      cardPolicyToDraftEnabled() &&
      typeof body.cardOther === "string" &&
      body.cardOther.trim() !== "" &&
      body.cardOther.trim().length <= 120 &&
      (groups.find((group) => group.key === "coaching_topics")?.options.some((option) => option.key === "other") ?? false) &&
      fields.some((field) => field.key === "other_topic")
        ? body.cardOther.trim()
        : null;
    if (coachingOther) {
      if (!(draftedPayload.checked.coaching_topics ?? []).includes("other")) {
        draftedPayload.checked = { ...draftedPayload.checked, coaching_topics: [...(draftedPayload.checked.coaching_topics ?? []), "other"] };
      }
      if (!keeps("other_topic") && !(draftedPayload.values.other_topic ?? "").trim()) {
        draftedPayload.values = { ...draftedPayload.values, other_topic: coachingOther };
      }
    }
    /*
     * NO DATE THE MANAGER DID NOT STATE (Pau's ruling via QA, 17 Nov 2026; c094's "On October 22, 2026, …" with no date
     * typed): a drafted date in the Observation sections or the Action Plan whose day the manager never stated is taken out
     * and logged (`withoutUnstatedDates`). Their own dates stay; the form's Date field is not touched.
     */
    {
      const dateKeys = new Set([...narrativeKeys, ...(fixedPlan ? [fixedPlan.key] : [])].filter((key) => !keeps(key)));
      /*
       * The form's own date is a stated one when it is not the day the form was created: the manager set it (in chat, from
       * their words, or on the form). Left at the creation day, it was nobody's statement.
       */
      const createdDay = loaded.instance.createdAt ? businessToday(new Date(loaded.instance.createdAt)) : null;
      const formDateStated = Boolean(narrativeFormDate && createdDay && narrativeFormDate.iso !== createdDay);
      const undated = withoutUnstatedDates(
        draftedPayload.values,
        dateKeys,
        formDateStated ? `${notes}\n${narrativeFormDate!.iso}` : notes,
        businessToday(),
        narrativeFormDate?.iso ?? null,
      );
      if (undated.removed.length > 0) {
        draftedPayload.values = undated.values;
        console.info("[draft] removed dates the manager did not state", { instanceId: id, removed: undated.removed });
      }
    }
    /*
     * LIVE FIX (QA, 18 Nov 2026; Pau's test chat): a loop card citing "All Locations Dress Code Policy, JBA Policy Manual
     * p.15" saved Type of Offense "Standards of Conduct" and Policy Violated "Standards of Conduct — All Locations Dress
     * Code": the box came from the manual section's place, not the card. The box follows the card's heading, read
     * against this form's own Type of Offense labels ("Dress Code Violation" is the Dress Code; "Attendance Policy" the
     * Attendance), and Policy Violated is the card's own heading line with its page. A heading no label names (Late
     * Opening) keeps the box the readers above set.
     */
    if (loopCardHeading && !keeps("policy_violated")) {
      const generic = new Set(["policy", "policies", "violation", "violations", "of", "the", "for", "and"]);
      const options = groups.find((group) => group.key === "offense_type")?.options ?? [];
      const boxFor = (heading: string) => {
        const headingWords = new Set(heading.toLowerCase().match(/[a-z0-9]+/g) ?? []);
        return options
          .filter((option) => option.key !== "other")
          .map((option) => ({ key: option.key, core: (option.label.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((word) => !generic.has(word)) }))
          .filter((option) => option.core.length > 0 && option.core.every((word) => headingWords.has(word)))
          .sort((a, b) => b.core.length - a.core.length)[0];
      };
      const box = boxFor(loopCardHeading);
      /* Pau's ruling (20 Nov 2026; c091): the card's second heading ticks its own box, and Policy Violated names both. */
      const secondBox = loopCardSecondHeading ? boxFor(loopCardSecondHeading) : undefined;
      const headingLines = typeof body.cardPolicyLine === "string" ? body.cardPolicyLine.split(";").map((part) => part.trim()).filter((part) => part && !/^other\b/i.test(part)) : [];
      /*
       * QA's f094 (21 Nov 2026 live retest): a second heading with no box of its own (Time Records, filed under Standards of
       * Conduct) was dropped from Policy Violated. The saved line names both whenever the card has a second heading, joined
       * as the card joins them.
       */
      const cardLine = (loopCardSecondHeading ? headingLines.slice(0, 2).join("; ") : (headingLines[0] ?? "")).slice(0, 400);
      if (box) {
        const keepOther = (draftedPayload.checked.offense_type ?? []).includes("other") && cardOther !== null;
        const boxes = [box.key, ...(secondBox && secondBox.key !== box.key ? [secondBox.key] : [])];
        draftedPayload.checked = { ...draftedPayload.checked, offense_type: [...boxes, ...(keepOther ? ["other"] : [])] };
      }
      /*
       * QA f071 (20 Nov 2026, live item 15): a card citing "Late Opening Policy, JBA Policy Manual p.15" saved Policy
       * Violated "Attendance Policy — Late Opening", so the card and the form showed two labels. The card's line is the
       * saved Policy Violated whether or not a Type of Offense label names its heading; the box is left as set above.
       * Port from the sibling app (Pau's ruling, 23 Nov 2026, via QA: "add the page everywhere"): the headings in
       * `READERS_LINE_HEADINGS` (Time Records) kept the readers' "<box> — <section>" and dropped the card's ", JBA Policy
       * Manual p.<n>"; since c259 the card's line names the box itself, so it is saved for them too. Supersedes f071.
       */
      if (cardLine && fields.some((field) => field.key === "policy_violated")) {
        draftedPayload.values = { ...draftedPayload.values, policy_violated: cardLine };
      }
    }
    /*
     * Pau via QA (20 Nov 2026, item 13): Prior actions read "None \u2014 first occurrence" though the manager said nothing
     * about earlier steps. A loop card's Create saves the drafter's prior actions only when the card recorded some (the
     * loop's record of what the manager said, checked against their words); with none recorded the line stays blank.
     */
    // Not when the forms on file could not be read (audit, 28 Nov 2026): the box is then left to the manager, never "N/A".
    if (!priorFormsUnavailable && body.cardFromLoop === true && typeof body.cardPriorActions === "string" && body.cardPriorActions.trim() === "" && !keeps("prior_actions") && fields.some((field) => field.key === "prior_actions")) {
      /*
       * ALL_FIELDS_REQUIRED_ENABLED (Pau, 26 Nov 2026: "still not say N/A here" / "yes i want it before"): the card held
       * no step and no form on file, so the line reads "N/A" rather than staying blank. Off, blank as before.
       */
      const none = allFieldsRequiredEnabled() ? NO_PRIOR_ACTIONS_FOUND : "";
      if ((draftedPayload.values.prior_actions ?? "").trim() !== none) draftedPayload.values = { ...draftedPayload.values, prior_actions: none };
    }
    /*
     * QA's live test of #1121 (20 Nov 2026, f061): the card showed "Prior actions: Verbal (2), dates not given" and the form
     * saved "Verbal coaching \u2014 date not given", one of the two talks lost. When the loop card recorded prior actions,
     * the saved line is the card's own, count and all.
     */
    // The forms on file could not be read (audit, 28 Nov 2026): the card's "None" or "N/A" is not saved, only its steps.
    const cardPriorActions = typeof body.cardPriorActions === "string"
      ? (priorFormsUnavailable ? withoutNoHistoryLines(body.cardPriorActions) : body.cardPriorActions).trim()
      : null;
    if (body.cardFromLoop === true && cardPriorActions && !keeps("prior_actions") && fields.some((field) => field.key === "prior_actions")) {
      draftedPayload.values = { ...draftedPayload.values, prior_actions: cardPriorActions.slice(0, 600) };
    }
    if (body.cardFromLoop === true && body.cardTemplateValues) {
      const written: Record<string, string> = {};
      for (const [key, value] of Object.entries(body.cardTemplateValues)) {
        if (typeof value !== "string" || value.trim() === "" || keeps(key)) continue;
        if (!fields.some((field) => field.key === key)) continue;
        written[key] = value.slice(0, 2_000);
      }
      if (Object.keys(written).length > 0) draftedPayload.values = { ...draftedPayload.values, ...written };
    }
    if (body.cardFromLoop === true && body.cardTemplateChecked) {
      const groups = new Set(checkboxGroupsForVariant(parseFormDocument(loaded.version.document), loaded.instance.variantKey).map((group) => group.key));
      const ticks: Record<string, string[]> = {};
      for (const [key, value] of Object.entries(body.cardTemplateChecked)) {
        if (!Array.isArray(value) || !groups.has(key) || keeps(key)) continue;
        ticks[key] = value.filter((option) => typeof option === "string");
      }
      if (Object.keys(ticks).length > 0) draftedPayload.checked = { ...draftedPayload.checked, ...ticks };
    }
    // The citation line above is rebuilt from the cited sections; the card's Other goes back on it.
    if (cardOtherOnViolated && typeof draftedPayload.values.policy_violated === "string") {
      draftedPayload.values = { ...draftedPayload.values, policy_violated: cardOtherViolated(draftedPayload.values.policy_violated) };
    }
    /*
     * HOTFIX (QA, 17 Nov 2026): a loop card citing Other alone ("Other — Must See Behaviors") is the form's whole policy.
     * A section a reader of the manager's words chose beside it (the MSB reading's Standards of Conduct) is not the
     * card's: Type of Offense is Other, Policy Violated "Other — <topic>", Direct policy blank, and the Action Plan is
     * built again from that line, so it names the topic.
     */
    if (body.cardFromLoop === true && cardOther && loopCardHeading === null && cardOtherOnViolated) {
      const violated = `Other \u2014 ${cardOther}`;
      draftedPayload.checked = { ...draftedPayload.checked, offense_type: ["other"] };
      draftedPayload.values = { ...draftedPayload.values, policy_violated: violated };
      if (!keeps("policy_language") && "policy_language" in draftedPayload.values) draftedPayload.values = { ...draftedPayload.values, policy_language: "" };
      if (planInput && fixedPlan && fixedPlan.key in draftedPayload.values) {
        draftedPayload.values = { ...draftedPayload.values, [fixedPlan.key]: planText({ ...planInput, citedPolicies: [], policyViolated: violated }) };
      }
    }
    /*
     * COACHING FORMS ALWAYS HAVE THE POLICY AND PAGE (Pau's ruling, 17 Nov 2026, ~7:25 AM PHT). The Coaching Form has no
     * policy field; the app's citation line under the Details ("Policy reference: <Heading> Policy, JBA Policy Manual p.N",
     * `policy-citation-fields.ts`) was read from the manager's words only, so a card whose policy those words do not name
     * saved none. The card's own policy line is the form's: it is that last line, in the same house format, in place of
     * one read otherwise. A card with no policy (none cited, or the manager took it off) changes nothing.
     */
    const coachingPolicyLine =
      isCoachingFamily && cardPolicyToDraftEnabled() && typeof body.cardPolicyLine === "string" && body.cardPolicyLine.trim()
        ? body.cardPolicyLine.trim().slice(0, 200)
        : null;
    const detailsKey = narrativeTargets[0];
    if (coachingPolicyLine && detailsKey && !keeps(detailsKey)) {
      const details = draftedPayload.values[detailsKey] ?? "";
      if (details.trim() !== "") {
        const { body: account } = splitAppCitationLine(details);
        draftedPayload.values = { ...draftedPayload.values, [detailsKey]: `${account}\n\nPolicy reference: ${coachingPolicyLine}` };
      }
    }
    /*
     * QA (20 Nov 2026; Runner 2's c198): the loop card's account held 9:15PM, 9:01 and 8:11 PM, and the saved observation
     * kept only 8:11 PM. A clock time of the card's own account that the drafted account lost brings back the card's
     * sentence that holds it (`withCardTimes`), before the app's citation line. A field the manager typed is never touched.
     *
     * QA's live test of #1121 (20 Nov 2026, f061): a 351-word account saved without "this is the third time in two months"
     * and "a customer said she would not come back". Then every other fact on the card's account stays: one the drafter
     * dropped is added to the Observed part in the card's own words (`account-facts-kept.ts`), also before the citation line.
     */
    const accountKey = narrativeTargets[0];
    if (body.cardFromLoop === true && typeof body.cardAccount === "string" && accountKey && !keeps(accountKey)) {
      const drafted = draftedPayload.values[accountKey] ?? "";
      if (drafted.trim() !== "") {
        const { body: account, line: citation } = splitAppCitationLine(drafted);
        const timed = withCardTimes(account, body.cardAccount.slice(0, 2_000));
        const facts = withAccountFactsKept(timed, body.cardAccount.trim().slice(0, 6_000), loaded.instance.employeeName);
        if (facts.text !== account) draftedPayload.values = { ...draftedPayload.values, [accountKey]: citation ? `${facts.text}\n\n${citation}` : facts.text };
      }
    }
    /*
     * QA (20 Nov 2026; live on main b06e51be, draft 9f0b35c6): a loop card's Create saved "Test Testy was late to work on
     * November 18, 2026." in Observed, then "Test" in Expectation and Going Forward. Pau's rule is the first name: in the
     * drafted prose fields (never the manual's quoted policy fields, never one the manager typed), the employee's full
     * name becomes the first name (`short-name.ts`).
     */
    if (body.cardFromLoop === true && loaded.instance.employeeName) {
      const first = employeeFirstName(loaded.instance.employeeName);
      if (first) {
        const { withCorrectedSpelling, withShortName } = await import("@/lib/forms/short-name");
        /*
         * Port from the sibling app (its QA's live re-test, 21 Nov 2026): the name corrected mid-chat moved the form's
         * name, but this app drafts from the manager's own lines too, and they still held the first spelling ("My employee
         * <First> <Lastx> …"). A close spelling the roster reads as this person alone becomes the form's name first.
         */
        const roster = await (await import("@/lib/forms/employee-roster")).loadScopedRoster(actor.scope).catch(() => []);
        const { displayName, rosterSpellingOf } = await import("@/lib/forms/employee-match");
        const own = roster.filter((row) => displayName(row).toLowerCase() === loaded.instance.employeeName.trim().toLowerCase());
        const sameByRoster = own.length === 1 ? rosterSpellingOf(own[0]!.id, roster) : undefined;
        const prose = fields.filter((field) => !field.policyGrounded && !DERIVED_POLICY_FIELD_KEYS.has(field.key) && !keeps(field.key)).map((field) => field.key);
        for (const key of prose) {
          const value = draftedPayload.values[key];
          if (typeof value !== "string" || value.trim() === "") continue;
          const corrected = sameByRoster ? withCorrectedSpelling(value, loaded.instance.employeeName, [], sameByRoster) : { text: value, replaced: 0 };
          const named = withShortName(corrected.text, loaded.instance.employeeName, first);
          if (named.replaced > 0 || corrected.replaced > 0) draftedPayload.values = { ...draftedPayload.values, [key]: named.text };
        }
      }
    }
    /*
     * QA's production audit (20 Nov 2026, item 21): the loop card recorded an absence ("did not come into her scheduled
     * shift"), so no sentence of the drafted write-up calls it lateness (`absence-write-up.ts`). Read from the card's
     * record, never the manager's words.
     */
    if (loopCardAbsence) {
      const cardAccount = /^What happened:\s*(.+)$/im.exec(notes)?.[1]?.trim() ?? null;
      const absence = absenceWriteUp(draftedPayload.values, narrativeTargets.filter((key) => !keeps(key)), { employeeName: loaded.instance.employeeName, cardAccount, kind: loopCardNotLateness ?? "absence" });
      if (absence.changed) draftedPayload.values = absence.values;
    }
    /*
     * QA's live test of #1154 (20 Nov 2026, f075): a loop card citing two headings saved an empty Expectation, its sentence
     * under Going Forward, and the full name after the first. The loop card's write-up keeps the first name throughout and
     * a filled Expectation (`loop-write-up-sections.ts`); the app's own drafted text only.
     */
    const sectionsKey = narrativeTargets[0];
    if (body.cardFromLoop === true && sectionsKey && !keeps(sectionsKey) && typeof draftedPayload.values[sectionsKey] === "string") {
      const { body: account, line: citation } = splitAppCitationLine(draftedPayload.values[sectionsKey]!);
      const laid = loopWriteUpSections(account, loaded.instance.employeeName);
      if (laid.changed) draftedPayload.values = { ...draftedPayload.values, [sectionsKey]: citation ? `${laid.text}\n\n${citation}` : laid.text };
    }
    /*
     * QA's live check (20 Nov 2026, item 17): a loop card's saved write-up never adds "at the <salon>" the manager did
     * not say. The manual's quoted policy fields are left as they are. See `unsaid-place.ts`.
     */
    if (body.cardFromLoop === true) {
      const proseKeys = new Set(fields.filter((field) => !field.policyGrounded && !DERIVED_POLICY_FIELD_KEYS.has(field.key)).map((field) => field.key));
      const placed = withoutUnsaidPlace(draftedPayload.values, proseKeys, notes, appConfig().locationWord);
      if (placed.changed.length > 0) draftedPayload.values = placed.values;
    }
    /*
     * Pau via QA (20 Nov 2026, item 15): a loop card's saved write-up calls the employee by first name, never a pronoun.
     * The manual's quoted policy fields (and the two the server derives) are left exactly as the manual has them.
     */
    if (body.cardFromLoop === true) {
      const proseKeys = new Set(fields.filter((field) => !field.policyGrounded && !DERIVED_POLICY_FIELD_KEYS.has(field.key)).map((field) => field.key));
      /*
       * Port of Ask Bubbles #1053 (its QA, 22 Nov 2026): a coworker the notes name who is "she" too keeps her own "she",
       * and another person's "they" stays "they" (U23): Create reads pronouns from the manager's notes, as the card does.
       */
      const roster = await (await import("@/lib/forms/employee-roster")).loadScopedRoster(actor.scope).catch(() => []);
      const named = firstNameNotPronouns(draftedPayload.values, loaded.instance.employeeName, proseKeys, { others: otherRosterPeopleIn(notes, roster, loaded.instance.employeeName), managerWords: notes });
      if (named.changed.length > 0) draftedPayload.values = named.values;
      /*
       * QA's live test of #1144 (20 Nov 2026): a coaching card's Observed opened with its topic ("Greeting guests, she
       * didn't greet 3 guests"). It starts with what was seen: the card's own topic prefix is dropped (`coaching-topic-prefix.ts`).
       */
      const topicKey = narrativeTargets[0];
      const cardTopicWords = typeof body.cardTopic === "string" ? body.cardTopic.trim().slice(0, 120) : "";
      if (isCoachingFamily && cardTopicWords && topicKey && !keeps(topicKey) && typeof draftedPayload.values[topicKey] === "string") {
        const unprefixed = withoutTopicPrefix(draftedPayload.values[topicKey]!, cardTopicWords);
        if (unprefixed !== draftedPayload.values[topicKey]) draftedPayload.values = { ...draftedPayload.values, [topicKey]: unprefixed };
      }
    }
    /*
     * MSB_MONTH_YEAR_ASKED_ENABLED (HR, 9 Dec 2026): "for the month of blank and year blank". The saved Observed line opens
     * with the month and year the manager gave (on the stored form, on the card, or in their words), else "___". A month
     * the drafter wrote is never kept: it is the form's date, worked out, which is what HR asked to stop.
     */
    if (msbMonthYearAskedEnabled() && isMsbCaDocument(document, loaded.instance.variantKey) && !keeps("observation")) {
      const drafted = draftedPayload.values.observation;
      if (typeof drafted === "string" && drafted.trim() !== "") {
        const storedObservation = (loaded.values ?? []).find((row) => row.fieldKey === "observation")?.value;
        const given = firstMonthYear(
          monthYearOnObserved(typeof storedObservation === "string" ? storedObservation : null),
          monthYearOnObserved(body.cardTemplateValues?.observation),
          monthYearOnObserved(typeof body.cardAccount === "string" ? body.cardAccount : null),
          monthYearFromManagerWords(notes),
        );
        const opened = withMonthYearOnObserved(drafted, given);
        if (opened !== drafted) draftedPayload.values = { ...draftedPayload.values, observation: opened };
      }
    }
    const kept = draftMergeEnabled()
      ? retainFilledFields({
          question: notes,
          existing: loaded.values ?? [],
          values: draftedPayload.values,
          checked: draftedPayload.checked,
        })
      : draftedPayload;
    const writtenProvenance: Record<string, Record<string, unknown>> = { ...planned.provenance, ...cited.provenance };
    /*
     * FORM_PATCH_REDUCER_ENABLED: the same draft, merged by the reducer — only
     * what changes is written, a typed line is kept, Prior Actions are united.
     * See `lib/forms/form-reducer-draft.ts`.
     */
    // FORM_EDIT_SINGLE_WRITER_ENABLED reduces the same draft (the one writer's redraft preset).
    const reduced = formPatchReducerEnabled() || formEditSingleWriterEnabled()
      ? await (await import("@/lib/forms/form-reducer-draft")).reduceDraftWrite({
          id,
          values: kept.values,
          checked: kept.checked,
          typedExempt: new Set(derivedPolicy.derived.filter((key) => DERIVED_POLICY_FIELD_KEYS.has(key))),
          notes,
          actorId: actor.id,
        })
      : null;
    const draftProvenanceWritten = fallback
      ? {
          ...writtenProvenance,
          [narrativeTargets[0]!]: { ...(writtenProvenance[narrativeTargets[0]!] ?? {}), fallback },
        }
      : writtenProvenance;
    /*
     * FORM_EDIT_SINGLE_WRITER_ENABLED: the reduced draft through the one writer
     * (`lib/forms/form-write.ts`, path "redraft") — all or nothing, a whole-text
     * rewrite keeps the form's protected values.
     */
    const redraftContext = {
      path: "redraft" as const,
      notes,
      typedExempt: new Set(derivedPolicy.derived.filter((key) => DERIVED_POLICY_FIELD_KEYS.has(key))),
    };
    const singleWriter = formEditSingleWriterEnabled() && reduced ? await import("@/lib/forms/form-write") : null;
    let written = singleWriter && reduced ? await singleWriter.draftWrite(id, reduced.write, actor.id, draftProvenanceWritten, redraftContext) : null;
    /*
     * DRAFT_WRITE_NEVER_SILENT_ENABLED (QA's live finding, round 17): the one writer refuses a write as a whole when
     * one field is refused. Retried once without the refused fields; nothing saved is said, never a silent 200
     * (`lib/forms/draft-write-never-silent.ts`).
     */
    let draftNothingSaved = false;
    if (draftWriteNeverSilentEnabled() && singleWriter && reduced && written?.result.handoff === "refused") {
      const silent = await import("@/lib/forms/draft-write-never-silent");
      const rest = silent.withoutRefused(reduced.write, written.result.refused.map((refusal) => refusal.key));
      if (silent.fieldCount(rest) > 0) written = await singleWriter.draftWrite(id, rest, actor.id, draftProvenanceWritten, redraftContext);
      // Refused again, or nothing written; a retry that changed nothing (the form already says it) is not "nothing saved".
      draftNothingSaved = written.result.handoff === "refused" || (silent.fieldCount(written.accepted) === 0 && written.result.handoff !== "noop");
    }
    // The old writer only in the single writer's flag-off branch (form-write-one-writer.test.ts reads this shape).
    const guarded = formEditSingleWriterEnabled() && written ? written : await applyAssistantDraft(id, reduced ? reduced.write : kept, actor.id, draftProvenanceWritten);
    // The forms on file could not be read: recorded on the form, so Finalize does not write "N/A" into a blank box either.
    // A failed record of it is logged and never fails the draft, which is already saved.
    if (priorFormsUnavailable && hasPriorActions) {
      await recordPriorFormsUnavailable(id, actor.id).catch((error: unknown) =>
        console.warn(JSON.stringify({ event: "prior_forms.unavailable_mark_failed", error: error instanceof Error ? error.message : String(error) })),
      );
    }
    /*
     * DRAFT_WROTE_NOTHING_NOTICE_ENABLED (QA's r21 live check, 10 Nov 2026): a name-only Coaching card's Create saved
     * the Name and Date and no Details, and said nothing: there was no account to draft from, so the drafting model
     * wrote no narrative (no refusal, so DRAFT_WRITE_NEVER_SILENT's notice stays quiet). With the flag on, when the
     * notes hold no account and no narrative field was written, the reply says so (`draft-write-never-silent.ts`).
     */
    const draftWroteNothing =
      draftWroteNothingNoticeEnabled() &&
      !draftNothingSaved &&
      narrativeTargets.length > 0 &&
      !notesHoldAccount(notes, loaded.instance.employeeName) &&
      !narrativeTargets.some((key) => (guarded.accepted.values[key] ?? "").trim() !== "");
    /*
     * NEVER A SILENT BLANK (DRAFT_NEVER_BLANK_ENABLED). Whenever an attempt
     * failed or wrote nothing, or the write itself holds no field, the reason
     * goes on a drafted event of its own (the write's event is
     * `applyAssistantDraft`'s, and stays as it is).
     */
    if (
      neverBlank &&
      (retried || fallback || reasons.length > 0 || Object.keys(guarded.accepted.values).length === 0)
    ) {
      await recordDraftOutcome(id, actor.id, {
        ...(fallback && guarded.accepted.values[narrativeTargets[0]!] ? { fallback, field: narrativeTargets[0]! } : {}),
        attempts,
        reasons: reasons.length > 0 ? reasons : ["nothing_to_write"],
      });
    }

    /*
     * A redraft writes the assistant's fields and leaves every other key. The
     * amount is not one of those fields, and a blank write must not be how it
     * disappears. Put the manager's figure back when payroll is still Yes:
     * the one in these notes, or the one already on the form. Never the
     * policy's $25. chat_form_state carries the same figure onto the next card.
     */
    if (payrollAmountFieldEnabled() && payrollAnswer === "yes") {
      const held =
        (loaded.values ?? []).find((row) => row.fieldKey === PAYROLL_AMOUNT_KEY)?.value?.trim() || null;
      const statedNow =
        body.cardFromLoop === true
          ? cardNotesPayrollAmount(notes)
          : payrollAmountFromConversation([{ role: "user", content: notes }], {
              payrollAnswer: "yes",
            });
      const keep = statedNow ?? held;
      if (keep && formEditSingleWriterEnabled()) {
        await (await import("@/lib/forms/form-write")).statedWrite(
          id,
          { values: { [PAYROLL_AMOUNT_KEY]: keep }, checked: {} },
          actor.id,
          PAYROLL_AMOUNT_STATED_KEYS,
          { notes },
        );
      } else if (keep) {
        await applyStatedFacts(
          id,
          { values: { [PAYROLL_AMOUNT_KEY]: keep }, checked: {} },
          actor.id,
          PAYROLL_AMOUNT_STATED_KEYS,
        );
      }
    }

    // FORM_PATCH_REDUCER_ENABLED: the plan's payroll sentence (none while the plan is manager-only), then what the write really changed.
    const formDiff = reduced ? await reduced.settle() : null;
    /*
     * Pau (20 Nov 2026): an agent-loop form whose drafted Action Plan promises a follow-up gets a follow-up date (the
     * one the manager stated, or one week after the form date). A Corrective Action already has one from Create.
     */
    const loopFollowUp = body.cardFromLoop === true
      ? await (async () => {
          const now = await (await import("@/lib/forms/instances")).loadInstance(id);
          const { applyLoopFollowUpDefault, PLAN_FIELD_KEYS } = await import("@/lib/forms/follow-up-default-write");
          if (!now) return null;
          const actionPlan = now.values.filter((row) => PLAN_FIELD_KEYS.has(row.fieldKey)).map((row) => row.value ?? "").join("\n");
          return applyLoopFollowUpDefault({ instance: now.instance, managerWords: sent, actorId: actor.id, actionPlan });
        })().catch(async (error: unknown) => (await import("@/lib/forms/follow-up-default-write")).followUpDefaultFailed("draft", error))
      : null;
    return NextResponse.json({
      ...(reduced ? { formDiff } : {}),
      ...(loopFollowUp ? { followUpNotice: loopFollowUp.notice } : {}),
      values: guarded.accepted.values,
      checked: guarded.accepted.checked,
      /*
       * What the policy rule withheld, plus anything the write itself refused.
       * The second list should always be empty — the filter above already
       * removed them — and it is surfaced rather than dropped so that a
       * disagreement between the two is visible instead of silent.
       */
      /*
       * `derivedPolicy.unresolved` is here because a field that could not be
       * derived is a field the manager now has to fill: no approved policy
       * matched, or no offense box was ticked. Reporting it keeps `withheld`
       * meaning "wanted, and not written" whichever guard made that true.
       */
      withheld: [
        ...new Set([
          ...echoes.withheld,
          ...derivedPolicy.unresolved,
          ...policyChecked.withheld,
          ...guarded.policyRefused,
        ]),
        /*
         * A FIELD THAT WAS FILLED IS NOT A FIELD THAT WAS WITHHELD, whichever
         * earlier guard had an opinion about the model's version of it. On an
         * older pinned version the echo check runs over `policy_violated` and
         * refuses what the model wrote — correctly — and the derived value then
         * replaces it. Reporting both would tell the manager to go and fill in
         * a line that is already filled.
         */
      ].filter((key) => !derivedPolicy.derived.includes(key)),
      rejected: guarded.rejected,
      /** Fields the placeholder guard rewrote, and those it emptied entirely. */
      placeholders: { cleaned: cleaned.cleaned, emptied: cleaned.emptied },
      /** Same, for the ungrounded-narrative guard. */
      narrative: { adjusted: narrated.adjusted, emptied: narrated.emptied },
      /** Fields an unsupported policy finding was cut out of, or emptied by. */
      policyClaims: { adjusted: claims.adjusted, emptied: claims.emptied },
      /** Fields an unsourced policy REQUIREMENT was removed from. */
      policyRequirements: {
        adjusted: requirements.adjusted,
        replaced: requirements.replaced,
      },
      /** Fields a rule attributed to a manual that does not state it was cut from. */
      policyAttributions: {
        adjusted: attributions.adjusted,
        emptied: attributions.emptied,
      },
      /** Narrative fields whose date was corrected to the form's own. */
      datesCorrected: dated.corrected,
      /** Policy fields filled from the form and the retrieval, not the model. */
      policyDerived: derivedPolicy.derived,
      /** Timeframe fields emptied for want of anything to base one on. */
      timeframeEmptied: timeframe.emptied,
      /** Follow-up findings emptied because no follow-up has been described yet. */
      followUpEmptied: followUp.emptied,
      /** Coaching Form fields a concern label was removed from, for notes that described none. */
      framingAdjusted: framing.adjusted,
      /** Fields where a pronoun for the employee was replaced by their first name. */
      employeeNamed: named.adjusted,
      /** The prior-actions list: steps added from the manager's words, lines with an unstated date removed. */
      ...(priorActions
        ? { priorActions: { added: priorActions.added, removed: priorActions.removed } }
        : {}),
      /*
       * All three notices can apply at once — a Corrective Action Form whose
       * policy could not be verified, whose observation lost an unsupported
       * finding, AND whose Termination box was refused — so they are joined
       * rather than one winning. A refused sensitive action must never be
       * silent: an unticked box reads as "Ask Sunny judged this not to apply",
       * which is the opposite of what happened.
       */
      /*
       * THE NOTICES THAT MEAN THE FORM IS NOT AS DRAFTED (silent-failure check, 15 Dec 2026). Pau (23 Nov 2026) took the
       * notice box off a completed draft, and these went with it: a refused Termination box, nothing saved, nothing
       * written. They are sent again as `warning`, which the card shows; every other notice stays off the card, as asked.
       */
      ...(await (async () => {
        /* Failures only: a refused termination/demotion/suspension box is the guard working, said in `notice` as before, not a warning. */
        const warning = [
          draftNothingSaved ? (await import("@/lib/forms/draft-write-never-silent")).DRAFT_NOTHING_SAVED_NOTICE : null,
          draftWroteNothing ? (await import("@/lib/forms/draft-write-never-silent")).DRAFT_WROTE_NOTHING_NOTICE : null,
        ]
          .filter((line): line is string => Boolean(line))
          .join(" ");
        return warning ? { warning } : {};
      })()),
      notice: [
        // HIDE_NO_POLICY_MATCH_NOTICE_ENABLED (Pau, 26 Oct 2026): "Woven does not see a matching policy…" is not shown.
        hideNoPolicyMatchNoticeEnabled() && (grounding.reason === null || /^Woven does not see\b/.test(grounding.reason))
          ? null
          : groundingNotice(grounding),
        /*
         * SAID OUT LOUD. A silently shortened observation is a change to an HR
         * record nobody signed off, and the manager may well be right that a
         * policy was broken — what is missing is the approved source saying so,
         * which is something they can go and check.
         */
        claims.adjusted.length + claims.emptied.length > 0
          ? POLICY_CLAIM_REMOVED_NOTICE
          : null,
        absence.removed.length > 0 ? ABSENCE_CLAIM_REMOVED_NOTICE : null,
        /*
         * THE MANUAL'S STANDING, SAID (owner decision, 22 Oct 2026): quoted
         * from a manual found by its name, which no owner has confirmed as the
         * approved one (the `official-policy-manual` tag).
         */
        manual.ok &&
        manual.matchedBy === "fallback" &&
        !isApprovedPolicyManualTitle(manual.documentTitle) &&
        (manualSections.length > 0 || eppPassages.length > 0)
          ? unconfirmedManualNotice(manual.documentTitle)
          : null,
        requirements.adjusted.length > 0 ? POLICY_REQUIREMENT_REMOVED_NOTICE : null,
        attributions.adjusted.length + attributions.emptied.length > 0
          ? POLICY_ATTRIBUTION_REMOVED_NOTICE
          : null,
        sensitive.anyRefused ? SENSITIVE_ACTION_NOTICE : null,
        // UNREAD_DAY_NOT_INCIDENT_DATE_ENABLED: only when no date was read and the form kept today's.
        unreadDay ? unreadDayNotice(unreadDay) : null,
        exit && exit.detailsRemoved.length > 0 ? EXIT_DETAILS_TRIMMED_NOTICE : null,
        // WOVEN_EXIT_ADDRESS_ENABLED: the Permanent Address came from Woven, so the manager confirms it.
        wovenAddressFilled.length > 0 ? (await import("@/lib/forms/exit-woven-address")).WOVEN_EXIT_ADDRESS_NOTICE : null,
        caPolicy && !eventSection ? caPolicyAmbiguousNotice(caPolicy) : null,
        policyLeftForManager && !managerOffense
          ? describedPolicyChoiceNotice(describedChoices!.map((choice) => choice.section))
          : null,
        // FORM_EDIT_SINGLE_WRITER_ENABLED: what the draft left out of the account (detected, never retried).
        // DRAFT_WRITE_NEVER_SILENT_ENABLED: nothing saved is said instead — there is no account to have left anything out of.
        draftNothingSaved ? (await import("@/lib/forms/draft-write-never-silent")).DRAFT_NOTHING_SAVED_NOTICE : leftOut,
        // DRAFT_WROTE_NOTHING_NOTICE_ENABLED: no account, so no Details — said, never a silent blank.
        draftWroteNothing ? (await import("@/lib/forms/draft-write-never-silent")).DRAFT_WROTE_NOTHING_NOTICE : null,
      ]
        .filter((line): line is string => Boolean(line))
        .join(" ") || null,
      /** Group key -> option keys the leadership-authority guard refused. */
      sensitiveRefused: sensitive.refused,
      /**
       * Corrective Action only: whether Standards of Conduct was ticked from
       * the manager's words, the manual line it rests on, and why not when not.
       */
      ...(caPolicy
        ? {
            caPolicy: statedOffense
              ? {
                  applied: true,
                  source: !caPolicy.stated && !namedSection && policySection ? "described" : "stated",
                  stated: caPolicy.stated,
                  ...(policySection && !caPolicy.stated
                    ? {
                        [namedSection ? "named" : "described"]: policySection.phrase,
                        section: policySection.section.heading,
                        page: policySection.section.page,
                      }
                    : {}),
                  ticked: statedOffense.ticked,
                  replaced: statedOffense.replaced,
                }
              : conduct?.ok
              ? {
                  applied: true,
                  source: caPolicy.source,
                  section: conduct.section.heading,
                  page: conduct.section.page,
                  anchor: conduct.anchor,
                  replaced: conductOffense?.replaced ?? [],
                }
              : {
                  applied: false,
                  reason: conduct && !conduct.ok ? conduct.reason : "no_suggestion",
                  ambiguous: caPolicy.ambiguous,
                  ...(unsettledPolicy ? { leftForManager: true } : {}),
                },
          }
        : {}),
      /** Exit form only: the facts filled from the manager's words, and what Details lost. */
      ...(exit
        ? {
            exitDerived: exit.derived,
            exitDetailsRemoved: exit.detailsRemoved,
            exitHeaderRestated: exit.headerRestated,
          }
        : {}),
      /* DRAFT_NEVER_BLANK_ENABLED only: the model was asked again; the narrative is the manager's words. */
      ...(retried ? { retried: true } : {}),
      ...(fallback ? { fallback } : {}),
      sources: grounding.sources,
      /** Fields filled from the manager's own statements, not by the model. */
      statedFacts: [...statedFacts, ...exitStatedFacts],
      /** WOVEN_EXIT_ADDRESS_ENABLED: lines filled from Woven rather than the manager's words (the exit form's Permanent Address). */
      ...(wovenAddressFilled.length > 0 ? { wovenFilled: wovenAddressFilled } : {}),
    });
  } catch (error) {
    if (error instanceof InstanceNotVisibleError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    return errorResponse(error, "forms/instance/draft");
  }
}
