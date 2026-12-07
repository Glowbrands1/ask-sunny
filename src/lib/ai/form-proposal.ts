import "server-only";

import { randomUUID } from "node:crypto";

import {
  buildProposal,
  correctsTheEmployee,
  extractEmployeeNames,
  employeeState,
  managerContext,
  resolveEmployee,
  tidyTypedName,
  type ManagerContext,
} from "@/lib/forms/proposal";
import { askGlobalNonAdminForSalon } from "@/lib/forms/global-salon-ask";
import { keptFormHistory } from "./form-history";
import { MSB_CA_TEMPLATE_KEY } from "@/lib/forms/msb-ca";
import {
  detectTemplateIntent,
  eppTemplateForRole,
  offerTemplateForRole,
  isFormVocabulary,
  type TemplateIntent,
} from "@/lib/forms/template-intent";
import {
  eppIntakePlan,
  eppIntakeRequest,
  readEppIntake,
  type EppIntakePlan,
  type EppIntakeReading,
} from "@/lib/forms/epp-intake";
import {
  answeredWhatHappened,
  asksToBeGuided,
  describesIncident,
  correctiveActionBasis,
  correctiveActionIntakeRequest,
  describesMoreThanTheRequest,
  NO_INCIDENT_NOTE,
  readCorrectiveActionIntake,
  statedWarningLevel,
  WARNING_TYPE_KEY,
  warningLevelFromTurns,
  type IntakeReading,
} from "@/lib/forms/corrective-action-intake";
import {
  CA_POLICY_QUESTION,
  caPolicyProposalLine,
  unconfirmedManualLine,
  namesCaPolicy,
  groundMissedEvent,
  MISSED_EVENT_OFFENSE,
  missedEventPhrase,
  readCaPolicy,
  withoutCleaningDuty,
  besideReadsAttendance,
  OTHER_BESIDE_NOTE,
  type CaPolicyReading,
  type NamedPolicyReading,
} from "@/lib/forms/ca-policy";
import {
  describedManualChoices,
  describedManualSection,
  mayDescribeSection,
  namedManualSection,
  namedPolicies,
} from "@/lib/forms/named-policy-section";
import type { ManualChunk } from "@/lib/forms/official-policy-manual";
import { offeredInChooser } from "@/lib/forms/chooser";
import { exitDetailsSupplied, readExitDetails } from "@/lib/forms/exit-details";
import {
  PAYROLL_AMOUNT_LABEL,
  PAYROLL_AMOUNT_QUESTION,
  payrollAmountAlreadyAsked,
} from "@/lib/forms/payroll-amount-field";
import {
  PAYROLL_DEDUCT_KEY,
  PAYROLL_DEDUCT_LABEL,
  payrollAmountFromConversation,
  payrollDeductFromConversation,
  payrollYesAmount,
  payrollDeductUnclear,
  statedPayrollDeduct,
} from "@/lib/forms/payroll-deduct";
import { checkboxGroupsForVariant } from "@/lib/forms/document";
import { exitFactsSupplied, readExitFacts } from "@/lib/forms/exit-facts";
import {
  exitEmployeeQuestion,
  exitIntakeRequest,
  exitNothingSupplied,
  exitReady,
} from "@/lib/forms/exit-intake";
import {
  describeKnownFacts,
  employmentChangeKind,
  formDateFor,
  hasStatedFacts,
  isQuestion,
  joinList,
  missingDetails,
  readEmploymentChange,
  type EmploymentChangeFacts,
  type EmploymentChangeKind,
} from "@/lib/forms/employment-change";
import { businessToday, businessZone } from "@/lib/business-date";
import { PRODUCTION_SALONS, salonById } from "@/data/salons";
import { correctedDates, correctedFormDate, extractFormDate, priorSteps } from "@/lib/forms/form-date-answer";
import { answersDateQuestion, dateAnswerTurns, decideFormDate, incidentDates } from "@/lib/forms/incident-dates";
import { statedPriorActions } from "@/lib/forms/prior-actions";
import { endsIntake } from "@/lib/forms/proposal-continuation";
import { readSalonMentions } from "@/lib/forms/salon-mention";
import { answersSalon, latestSalonAnswer } from "@/lib/forms/salon-reply";
import {
  answersNameConfirmation,
  matchEmployeeName,
  nameConfirmationQuestion,
  rosterNameNamedIn,
  settledNameQuestions,
} from "@/lib/forms/employee-match";
import { loadScopedRoster } from "@/lib/forms/employee-roster";
import {
  nameQuestionOnlyEnabled,
  payrollAmountFieldEnabled,
  storedSlotsNotARequestEnabled,
  typedNameProceedsEnabled,
  sameNameAsksWhichEnabled,
  secondRequestOwnAccountEnabled,
} from "@/lib/config/chat-quality-flags";
import { currentFormRequestText } from "@/lib/forms/current-request";
import { hasSameNamePair } from "@/lib/forms/same-name";
import { managerWords } from "./edit-date-rules";
import { inlineCloseMatch } from "@/lib/forms/typed-name-proceeds";
import { allowsTeamSubject } from "@/lib/forms/team-subject";
import type { EmployeeResolution } from "@/lib/forms/proposal";
import {
  CLARIFIED_TEMPLATE_KEY,
  FORM_OR_GUIDANCE_QUESTION,
  answersFormClarification,
} from "@/lib/forms/form-clarification";
import { inlineDraftVariantKey, supportsInlineDraft } from "@/lib/forms/inline-draft";
import { buildFormInventory } from "@/lib/forms/inventory";
import {
  detectFormOpportunity,
  formOpportunityLead,
  suggestedTemplateKeys,
} from "@/lib/forms/form-opportunity";
import { type TemplateSummary } from "@/lib/forms/repository";
import { priorFormsUncheckedLine, type PriorFormOnFile, type PriorFormsReading } from "@/lib/forms/prior-forms-lines";
import { signedDate } from "@/lib/forms/prior-actions";
import { activePermissionMatrix, hasPermission } from "@/lib/permissions";
import type {
  AccessScope,
  ChatFormChoice,
  ChatFormProposal,
  ChatFormSelection,
  ChatMessage,
  Permission,
  Role,
} from "@/types";

import { answerCorrectiveAction } from "./form-answers";
import type { AskResponse } from "./types";

/*
 * WHICH TEMPLATES CAN BE CREATED WITHOUT LEAVING CHAT now lives in
 * `lib/forms/inline-draft.ts`, because the inventory that TELLS a manager
 * whether Sunny can build a form has to give the same answer as the card that
 * offers to. Two copies of that set is how a card comes to offer a form the
 * sentence beside it says is unavailable.
 */

/**
 * The form offered first when the manager has not named one.
 *
 * A PRESENTATION ORDER, NOT A DEFAULT, and the distinction is the whole rule
 * this module enforces. Nothing resolves to this key: an unnamed request still
 * produces a question, and this only decides which card the manager sees
 * without expanding the rest. It is honoured only if the published library and
 * this actor's permissions both allow it.
 */
const PRIMARY_TEMPLATE_KEY = "coaching";

/** The two coaching documents, whose questions never assume a problem. */
const COACHING_TEMPLATES: ReadonlySet<string> = new Set(["coaching", "follow-up-coaching"]);

/**
 * ============================================================================
 * THE PERMISSION IS WHAT IDENTIFIES THE CORRECTIVE ACTION FORM
 * ============================================================================
 *
 * Not the key, and deliberately not the key. `create_corrective_action` is
 * carried by exactly one template in the library — the Policy Review has
 * `create_policy_review`, the coaching forms `create_coaching_form`, the six
 * performance plans `create_epp` — and it is the property that says what the
 * document IS rather than what it was historically called.
 *
 * That matters here more than anywhere: the stored key is `dpoa`, kept for
 * every filed record that addresses it, and a module that recognised the form
 * by that key would spread the legacy name into the one place the rename is
 * supposed to be complete. A deployment that republishes this form under a new
 * key keeps working.
 *
 * THE MSB CA SHARES THE PERMISSION on purpose, so the same people can file it.
 * It is a different document. `isCorrectiveActionForm` is still true for it —
 * an open MSB CA keeps the corrective-action intake (payroll, warning level,
 * a correction to the card). The one place that PICKS the form for "create a
 * corrective action" skips it. See `regularCorrectiveActionForm`.
 */
function isCorrectiveActionForm(summary: TemplateSummary): boolean {
  return summary.requiredPermission === "create_corrective_action";
}

/** The Corrective Action Form a general "create a corrective action" means. The MSB CA is named on its own. */
function regularCorrectiveActionForm(available: readonly TemplateSummary[]): TemplateSummary | undefined {
  return available.find((summary) => isCorrectiveActionForm(summary) && summary.key !== MSB_CA_TEMPLATE_KEY);
}

/**
 * THE RESIGNATION/EXIT FORM, by the same token: `create_exit_form` is carried
 * by that one template, and says what the document is.
 */
function isExitForm(summary: TemplateSummary): boolean {
  return summary.requiredPermission === "create_exit_form";
}

/**
 * The warning levels the published Corrective Action Form offers that a
 * manager's statement may tick — verbal and written, read off the version
 * rather than assumed, so a version without the group is never told a level
 * will be ticked.
 */
function offeredWarningLevels(summary: TemplateSummary): string[] {
  const version = summary.currentVersion;
  if (!version?.document) return [];
  return (
    checkboxGroupsForVariant(version.document, inlineDraftVariantKey(version.variants ?? []))
      .find((group) => group.key === WARNING_TYPE_KEY)
      ?.options.map((option) => option.key)
      .filter((key) => key === "verbal" || key === "written") ?? []
  );
}

/**
 * Whether the PUBLISHED version asks "Is payroll deduct applicable?".
 *
 * Read off the version a created form would pin, not off the seed: a database
 * that has not published the revision carrying the question yet (an open
 * draft holds it back — see `publishSeedRevision`) must not be asked for an
 * answer its form has nowhere to put.
 */
function asksPayrollDeduct(summary: TemplateSummary): boolean {
  const version = summary.currentVersion;
  if (!version?.document) return false;
  return checkboxGroupsForVariant(version.document, inlineDraftVariantKey(version.variants ?? [])).some(
    (group) => group.key === PAYROLL_DEDUCT_KEY,
  );
}

/**
 * ============================================================================
 * A PERFORMANCE PLAN ASK SUNNY CAN ACTUALLY BUILD IN THIS CONVERSATION
 * ============================================================================
 *
 * TWO CONDITIONS, AND BOTH ARE LOAD-BEARING.
 *
 * `create_epp` says the document IS a performance plan. It is carried by six
 * templates, which is why it cannot be the whole test — the intake below ends
 * by promising to draft the form, and promising that for a document the chat
 * flow refuses to create would be a lie told in the first sentence.
 *
 * `supportsInlineDraft` says the workflow EXISTS for this one, read off the
 * published version. Today that intersection is the SDIT EPP; the day another
 * plan's workflow ships it is that one too, with no edit here.
 *
 * NOT KEYED ON A TEMPLATE KEY, deliberately, and for the reason
 * `isCorrectiveActionForm` gives above: a permission and a published version
 * say what a document IS and what this build can do with it. A key says what it
 * was historically called.
 */
function isPerformancePlan(summary: TemplateSummary): boolean {
  return (
    summary.requiredPermission === "create_epp" &&
    supportsInlineDraft(summary.key, summary.currentVersion?.variants ?? [])
  );
}

/**
 * ============================================================================
 * A FORM PROPOSAL, ASSEMBLED SERVER-SIDE
 * ============================================================================
 *
 * `proposal.ts` reads a conversation; this file decides whether the thing it
 * read corresponds to a form this person may actually create. Three checks, in
 * this order, and a failure at any of them produces a QUESTION rather than a
 * proposal:
 *
 *   1. IS IT A REAL TEMPLATE?      resolved against `form_templates`, not
 *                                  against a keyword map. A key the sentence
 *                                  suggested is an intent; a published, active
 *                                  template with a published current version is
 *                                  a fact.
 *
 *   2. MAY THIS PERSON CREATE IT?  the TEMPLATE's own `required_permission`,
 *                                  applied through the server's matrix. No role
 *                                  list is written here, and nothing is
 *                                  broadened: a Salon Director who cannot
 *                                  create a Corrective Action Form in Forms
 *                                  cannot obtain one by
 *                                  asking Sunny for it.
 *
 *   3. WHAT IS ACTUALLY KNOWN?     employee from the manager's own turns, salon
 *                                  from the authenticated scope. Whatever is
 *                                  missing is named as missing.
 *
 * ============================================================================
 * THE PROPOSAL IS NOT THE HR RECORD
 * ============================================================================
 *
 * Nothing in this file writes. There is no `form_instances` insert, no template
 * version pinned, no field value, no follow-up date, no PDF. A proposal is a
 * statement of what Sunny WOULD create and what it still needs — and it stays
 * that way until a manager confirms it, which is not built yet and is not
 * pretended to be.
 */

/**
 * The authenticated caller, as chat needs it.
 *
 * A SEPARATE ARGUMENT FROM `AskRequest`, DELIBERATELY. `AskRequest` is parsed
 * from the request body; anything on it is something the browser could send. A
 * role and a scope are exactly the two values a caller must never be able to
 * assert about itself, so they travel on their own parameter, filled by the
 * route from the authorized context.
 */
export interface ChatActor {
  role: Role | null;
  /** `null` when no identity provider vouched for a scope. Never enforced against. */
  scope: AccessScope | null;
  /**
   * The account id and whether a provider verified it. Optional because only
   * the Form Monitoring lookup needs them — forms visibility is decided per
   * account (designated all-salon access, the Woven home salon, the creator of
   * a form with no salon) — and it reads nothing without both.
   */
  subject?: string;
  verified?: boolean;
}

export interface ProposalTurn {
  history: Pick<ChatMessage, "id" | "role" | "content" | "error">[];
  question: string;
  /**
   * Browser-local id of the manager's turn being answered. Provenance only —
   * see `ManagerContext`. Absent when the client did not send one.
   */
  questionMessageId?: string;
  actor: ChatActor;
  /**
   * The template of the proposal on the previous assistant turn, when one is
   * still open. Browser-supplied and revalidated like everything else — see
   * `lib/forms/proposal-continuation.ts`.
   */
  continueTemplateKey?: string;
  /**
   * The published library, read ONCE per turn by the caller.
   *
   * Passed in rather than fetched here so that the proposal, the inventory the
   * prompt is given, and any inventory answer all describe the SAME snapshot. A
   * second read could land either side of a publish, and then a card would
   * offer a form the block beside it did not list.
   */
  summaries: readonly TemplateSummary[];
  /**
   * Whether the Performance Management Framework is available for this turn.
   *
   * A THUNK, so the retrieval happens only on the one branch that needs it.
   * "Create a corrective action for Sarah" is the sole request whose answer
   * asserts the approved progression, and every other request through this
   * module would otherwise pay for a knowledge query it never reads.
   *
   * Absent means "not established", which is treated as unavailable: a caller
   * that cannot say the framework is healthy has not said it is.
   */
  progressionAvailable?: () => Promise<boolean>;
  /**
   * The pinned official policy manual's chunks, or null when it cannot be read.
   *
   * A THUNK, read only when a Corrective Action request names a policy that
   * `ca-policy.ts` does not know by name ("violating visitors at work
   * policy"), so the reply can say which section of the manual it is — or
   * that the manual has none by that name. Absent, the reply names the policy
   * in the manager's own words and the draft looks it up.
   */
  policyManual?: () => Promise<readonly ManualChunk[] | null>;
  /**
   * Which manual `policyManual` read, and whether an owner has confirmed it as
   * the approved one (the `official-policy-manual` tag) rather than it being
   * found by its name. Null when unknown; a section cited from an unconfirmed
   * manual is said to require owner confirmation.
   */
  policyManualIdentity?: () => Promise<{ readonly title: string; readonly confirmed: boolean } | null>;
  /**
   * The employee's signed Coaching and Corrective Action forms in Form
   * Monitoring, under this manager's visibility — read only for a Corrective
   * Action, so the history already on file is read back before the form is
   * created. Never rejects: an unreadable record is an empty list. See
   * `lib/forms/prior-forms.ts`. Given the proposal's salon, so what the chat
   * calls verified is exactly what the draft route will write (QA F-11).
   */
  priorFormsOnFile?: (employeeName: string, locationId: string | null) => Promise<PriorFormsReading>;
  /**
   * The server's business day (`YYYY-MM-DD`), which supplies the year for a
   * form date typed as month and day. See `lib/forms/form-date-answer.ts`.
   */
  today?: string;
}

/** A template a real person may actually start today. */
function isCreatable(summary: TemplateSummary): boolean {
  return summary.active && summary.currentVersion?.status === "published";
}

function permits(actor: ChatActor, summary: TemplateSummary): boolean {
  if (!actor.role) return false;
  return hasPermission(
    activePermissionMatrix(),
    actor.role,
    summary.requiredPermission as Permission,
  );
}

function bulletList(names: string[]): string {
  return names.map((name) => `- ${name}`).join("\n");
}

/** Every response from this module is a proposal turn, not a knowledge answer. */
function turn(
  content: string,
  formProposal?: ChatFormProposal,
  formSelection?: ChatFormSelection,
): AskResponse {
  return {
    content,
    // A proposal is not an answer drawn from the knowledge base, so it carries
    // no citations and coverage is not a meaningful question about it.
    // "The knowledge base does not cover this" would be a misleading thing to
    // show under a question Sunny answered correctly.
    citations: [],
    coverage: "not_applicable",
    recommendedVideoIds: [],
    formProposal,
    formSelection,
  };
}

/**
 * Reads a form request and returns either a proposal or the question that has
 * to be answered before one exists.
 *
 * @returns `null` when the turn is not a form request, so the caller falls
 *          through to the ordinary grounded-answer path.
 */
export async function proposeFormForTurn(input: ProposalTurn): Promise<AskResponse | null> {
  const intent = intentForTurn(input);
  if (intent.kind === "none") return null;

  const summaries = input.summaries;
  const available = summaries.filter(isCreatable).filter((summary) => permits(input.actor, summary));

  /*
   * ==========================================================================
   * WHAT MAY BE PUT IN FRONT OF SOMEBODY WHO HAS NOT NAMED A FORM
   * ==========================================================================
   *
   * `available` is the authorization answer — published, active, and permitted
   * for this actor — and it stays exactly that, because every check in this
   * module still runs against it. `offered` is the narrower SUGGESTION answer:
   * the forms Sunny volunteers when the manager has not chosen one. See
   * `lib/forms/chooser.ts` for which are withheld and why.
   *
   * THE ORDER MATTERS. Withholding is applied AFTER permission, never instead
   * of it, so a form nobody may create is still absent from both lists.
   *
   * NOTHING BELOW RESOLVES A NAMED FORM THROUGH THIS. A manager who names one
   * of the withheld templates is matched against `summaries` and checked
   * against `permits` as before — a suggestion list is not an allow-list.
   */
  const offered = available.filter((summary) => offeredInChooser(summary.key));

  /*
   * ==========================================================================
   * "CORRECTIVE ACTION" NAMES THE PROGRESSION, NOT A DOCUMENT
   * ==========================================================================
   *
   * The phrase used to be a matcher for the form itself, so a manager
   * who typed "I need to do a corrective action for Sarah" was handed a formal
   * warning selected for them by a keyword. §2 of the approved Performance
   * Management Framework is explicit that corrective action is the whole ladder
   * and the Corrective Action Form records its seventh rung.
   *
   * TWO DIFFERENT SENTENCES, TWO DIFFERENT ANSWERS. Asking for one to be
   * STARTED needs the document settled first, and that is a question — answered
   * with the ladder and the forms that record its rungs, all named from the
   * library. Asking what corrective action IS is a knowledge question, so it
   * returns null and goes to the grounded path, which pins the framework and
   * cites it. Neither branch proposes anything.
   */
  if (intent.kind === "corrective_action") {
    /*
     * ========================================================================
     * "WHAT IS CORRECTIVE ACTION?" IS STILL A KNOWLEDGE QUESTION
     * ========================================================================
     *
     * No creation verb, no document. It returns null and goes to the grounded
     * path, which pins the Performance Management Framework and cites it.
     */
    if (!intent.requestedCreation) return null;

    /*
     * ========================================================================
     * "CREATE A CORRECTIVE ACTION" IS A REQUEST FOR THE FORM — WITH ONE
     * EXCEPTION, AND THE EXCEPTION IS THE FRAMEWORK'S OWN
     * ========================================================================
     *
     * This branch used to answer every creation request with the ladder and a
     * question about which document. That was right while the seventh rung was
     * called something else: "corrective action" named the progression and
     * nothing else, so a manager typing it had not yet named a document.
     *
     * The rename settled it. The document a manager means when they ask to
     * create a corrective action is the Corrective Action Form, and answering
     * with a paragraph about the ladder — to somebody who has just named the
     * form — is the friction this work exists to remove. The intake is the
     * answer: ask for what the form needs, then build it.
     *
     * WHAT SURVIVES IS §7, WHICH IS A DIFFERENT RULE. Underperformance enters
     * the ladder at coaching. "Their Club Close is low, create a corrective
     * action" is a metric being used as grounds for formal accountability, and
     * the framework's answer to it is the progression rather than the form. So
     * the manager's stated BASIS is read — see `correctiveActionBasis`, which
     * diverts only when a metric is named, judged, and unaccompanied by
     * anything about anybody's behaviour — and everything else goes to the
     * form.
     */
    const correctiveActionForm = regularCorrectiveActionForm(available);
    const basis = correctiveActionBasis(
      managerContext(input.history, {
        id: input.questionMessageId,
        content: input.question,
      }).text,
    );

    if (correctiveActionForm && basis !== "metric_only") {
      return proposeTemplate(input, correctiveActionForm);
    }

    return answerCorrectiveAction({
      inventory: buildFormInventory(summaries, input.actor),
      role: input.actor.role,
      /*
       * THE LADDER IS SHOWN ONLY IF THE DOCUMENT THAT DEFINES IT ANSWERED.
       * `CORRECTIVE_ACTION_LADDER` maps §2's rungs onto template keys, and a
       * map in a source file cannot know §2 was re-issued. See the note on
       * `answerCorrectiveAction`.
       */
      progressionAvailable: (await input.progressionAvailable?.()) ?? false,
      /*
       * WHY THE LADDER IS BEING SHOWN, when the manager asked for a document.
       * A metric-only request gets the progression instead of the form, and an
       * answer that does not say so reads as Ask Sunny failing to understand a
       * plain sentence rather than as the rule it is.
       */
      metricOnly: basis === "metric_only",
    });
  }

  if (intent.kind === "ambiguous") {
    if (intent.family === "offer") {
      const roles = offered.filter(
        (summary) => summary.key === "asd-offer-letter" || summary.key === "sdit-offer-letter",
      );
      return turn(
        roles.length === 0
          ? "Offer letters are not available for your role, so I will not open one."
          : "Which role is this offer letter for?",
        undefined,
        formSelection(roles, "roles"),
      );
    }
    return turn(ambiguousContent(offered), undefined, formSelection(offered));
  }

  if (intent.kind === "clarify") {
    // Only a form this manager can actually start is offered as the other half.
    const clarified = available.find((summary) => summary.key === intent.templateKey);
    return clarified ? clarifyFormOrGuidance(input, clarified) : null;
  }

  const match = summaries.find((summary) => summary.key === intent.templateKey);

  /*
   * NAMED SOMETHING THE LIBRARY DOES NOT PUBLISH.
   *
   * Not an error and not a silent substitution. The prototype's answer to this
   * situation was the Coaching Form; the answer here is to say so and list what
   * this deployment actually has.
   */
  if (!match || !isCreatable(match)) {
    return turn(
      [
        "That form is not published in Ask Sunny yet, so I will not stand in for it with a different one.",
        "",
        offered.length > 0
          ? `Here is what you can start today:\n\n${bulletList(offered.map((summary) => summary.name))}`
          : "There are no published forms available to you right now — an administrator publishes them under Form Templates.",
      ].join("\n"),
    );
  }

  /*
   * THE TEMPLATE'S OWN PERMISSION, NOT A ROLE LIST WRITTEN IN CHAT.
   *
   * `required_permission` is data on the template row, which is why a Salon
   * Director may be offered a Coaching Form and refused a Corrective Action
   * Form without either rule appearing here.
   */
  if (!permits(input.actor, match)) {
    return turn(
      [
        `Your role cannot create a **${match.name}**, so I will not propose one.`,
        "",
        offered.length > 0
          ? `You can start these:\n\n${bulletList(offered.map((summary) => summary.name))}`
          : "Ask your district manager which forms your role should cover.",
      ].join("\n"),
    );
  }

  /*
   * ==========================================================================
   * §7 APPLIES TO THE NAMED FORM TOO
   * ==========================================================================
   *
   * A manager who names the Corrective Action Form and gives a low metric as
   * the reason is making the same request as one who says "create a corrective
   * action" — the framework's answer is the ladder either way, and a rule that
   * could be stepped over by naming the document is not a rule.
   *
   * It costs nothing in the ordinary case: `correctiveActionBasis` diverts only
   * when a metric is named, judged, and unaccompanied by anything about
   * anybody's behaviour. Say what happened and the form is proposed.
   */
  if (isCorrectiveActionForm(match)) {
    const basis = correctiveActionBasis(
      managerContext(input.history, {
        id: input.questionMessageId,
        content: input.question,
      }).text,
    );
    if (basis === "metric_only") {
      return answerCorrectiveAction({
        inventory: buildFormInventory(summaries, input.actor),
        role: input.actor.role,
        progressionAvailable: (await input.progressionAvailable?.()) ?? false,
        metricOnly: true,
      });
    }
  }

  return proposeTemplate(input, match);
}

/** The manager's turns without the ones that only answer the date question — for the name readers. */
function withoutDateAnswers(context: ManagerContext, input: ProposalTurn): ManagerContext {
  const answered = dateAnswerTurns([...input.history, { role: "user", content: input.question }]);
  if (answered.size === 0) return context;
  const messages = context.messages.filter((message) => !answered.has(message.content.trim()));
  if (messages.length === 0) return context;
  return {
    ...context,
    messages,
    ids: messages.map((message) => message.id).filter((id): id is string => typeof id === "string" && id.length > 0),
    text: messages.map((message) => message.content).join("\n\n"),
  };
}

/**
 * Builds the proposal for a template that has already passed both checks.
 *
 * SEPARATE SO THE CORRECTIVE-ACTION BRANCH CAN REACH IT. That branch resolves
 * its template from the library rather than from a matcher, and a second copy
 * of this assembly is how the two paths would come to pin different things.
 */
async function proposeTemplate(input: ProposalTurn, match: TemplateSummary): Promise<AskResponse> {
  const context = managerContext(input.history, {
    id: input.questionMessageId,
    content: input.question,
  });

  /*
   * THE TYPED NAME, CHECKED AGAINST THE PEOPLE THIS MANAGER MAY FILE ABOUT.
   * See `checkTypedEmployee`: an exact match takes the directory's spelling and
   * salon, a close one is asked about, and nothing is ever autocorrected.
   */
  // "most recent", answering "Which date goes on the form?", is not a name (see `dateAnswerTurns`).
  const named = withoutDateAnswers(context, input);
  const carried = NAME_CHECKED_TEMPLATES.has(match.key) ? employeeFromEarlierTurns(input, named) : null;
  const directory = await checkTypedEmployee(input, match, named, carried);
  const employee = directory.resolution ?? (await spelledForTheForm(input, match, carried ?? resolveEmployee(named)));

  const proposal = buildProposal({
    ...(employee ? { employee } : {}),
    employeeSalonIds: directory.salonIds ?? [],
    // "410" to "Which salon is this about?", or "sorry, it's omaha pacific" (QA F-12).
    answeredSalonIds: latestSalonAnswer(input.history, input.question),
    /*
     * SERVER-GENERATED, never taken from the request. A proposal id is how a
     * later confirmation step will name the thing being confirmed; a
     * caller-chosen one would let a caller name somebody else's.
     */
    proposalId: randomUUID(),
    templateKey: match.key,
    templateName: match.name,
    context,
    scope: input.actor.scope,
    /*
     * READ OFF THE PUBLISHED VERSION, not off the key alone. `supportsInlineDraft`
     * also refuses a template that declares variants: the chat flow sends no
     * variant, so an EPP created here would pin `null` and print "In what areas
     * is the the employee currently succeeding?" on a performance plan.
     */
    inlineDraftSupported: supportsInlineDraft(
      match.key,
      match.currentVersion?.variants ?? [],
    ),
    /*
     * THE READING TO PIN, taken off the published version rather than the seed
     * — the same source `supportsInlineDraft` reads, so the two can never
     * disagree about a template. Null where the document prints one way, which
     * is what the column has always held for those.
     */
    variantKey: inlineDraftVariantKey(match.currentVersion?.variants ?? []),
    today: input.today,
    /*
     * The exit form is dated the day it is completed. Its conversation is
     * made of other dates — the last day worked, the notice — and the first of
     * them is not the form's.
     */
    formDateFromConversation: !isExitForm(match),
  });

  /*
   * ==========================================================================
   * A DEMOTION'S JOB TITLE IS THE ONE THEY ARE MOVING FROM
   * ==========================================================================
   *
   * `extractJobTitle` reads the most specific title anywhere in the
   * conversation, which on "from salon director to tanning consultant" is the
   * NEW one — so the form's Job Title line would have printed the title the
   * employee is leaving for. On these forms Job Title is the current title,
   * and it is read with the direction the manager gave it; where they gave
   * only the new one, the line is left for them.
   *
   * The same holds for the date: "effective october 5" is when the change
   * takes effect, not the date the form is written.
   */
  const changeKind = employmentChangeKind(match.key);
  /*
   * ONLY THE TURNS ABOUT THIS FORM AND THIS PERSON. Found in hands-on QA: a
   * transfer for one employee, asked for right after a demotion for another in
   * the same conversation, picked up the other employee's new pay rate —
   * because the facts, and the notes the draft is written from, were read from
   * every recent manager turn. See `turnsAboutThisForm`.
   *
   * A CORRECTIVE ACTION TOO. District Manager feedback, 21 Oct 2026: "create
   * ca form for <employee> for a register shortage …", asked in the chat that
   * had just proposed one for her attendance, came back naming the Attendance
   * policy, and its draft was written from both accounts — every recent
   * manager turn was this form's. Its policy, warning level, payroll answer,
   * date and the notes the draft is written from are now read from this
   * form's turns only.
   */
  const correctiveAction = isCorrectiveActionForm(match);
  const scoped =
    changeKind || correctiveAction
      ? turnsAboutThisForm(context, match.key, proposal.employeeName, {
          correctiveActionForm: correctiveAction,
          answers: dateAnswerTurns([...input.history, { role: "user", content: input.question }]),
        })
      : context;

  if (correctiveAction) {
    proposal.sourceMessageIds = scoped.ids;
    proposal.formDate =
      correctedFormDate(
        scoped.messages.map((message) => message.content),
        input.today ?? businessToday(),
      ) ?? extractFormDate(scoped.text, input.today ?? businessToday());
  }

  /*
   * THE PAYROLL-DEDUCT ANSWER, FROM THIS FORM'S CONVERSATION. Read over both
   * sides because a bare "no" answers only the question Ask Sunny asked just
   * before it — the assistant turns say WHICH question, never the answer. It
   * starts at this form's first turn, so an answer given for an earlier
   * request in the same chat does not carry onto a new one, and a repeated
   * request that adds nothing keeps the answer already given.
   */
  if (correctiveAction && asksPayrollDeduct(match)) {
    const payrollTurns = [
      ...formHistory(input.history, scoped),
      { role: "user", content: input.question },
    ];
    proposal.payrollDeduct = payrollDeductFromConversation(payrollTurns, { fromThisForm: true });
    /*
     * THE FIGURE, ONLY WHEN THEY GAVE ONE AND PAYROLL IS YES. A policy
     * quotation is not a figure. Absent, the field stays blank.
     *
     * "payroll deduct yes $25" is that Yes. The Yes/No reader stops at "yes"
     * when a figure follows it; the amount line still takes both.
     */
    if (payrollAmountFieldEnabled()) {
      if (proposal.payrollDeduct == null) {
        const manager = payrollTurns
          .filter((turn) => turn.role === "user")
          .map((turn) => turn.content)
          .join("\n");
        if (payrollYesAmount(manager)) proposal.payrollDeduct = "yes";
      }
      const amount = payrollAmountFromConversation(payrollTurns, {
        payrollAnswer: proposal.payrollDeduct ?? null,
      });
      if (amount) proposal.payrollDeductAmount = amount;
    }
  }

  /*
   * THE TYPE OF WARNING, WHERE THE MANAGER STATED IT FOR THIS FORM — "create
   * verbal CA for …", "… on 10-20-26. verbal. …" (District Manager feedback,
   * 21 Oct 2026). Read turn by turn, the latest that states one winning, and
   * only where the published version offers that level. Sent at creation and
   * written as their statement; the draft does not overwrite it.
   */
  if (correctiveAction) {
    const level = warningLevelFromTurns(scoped.messages.map((message) => message.content));
    proposal.warningLevel = level && offeredWarningLevels(match).includes(level) ? level : null;
  }

  /*
   * NAMED, BUT NOT DESCRIBED. A Corrective Action Form is drafted from the
   * account, and the policy citation is resolved from the offense that account
   * supports — so a form created from "create ca for Wren Halvorsen" alone
   * comes back without one. It can still be created; the card says so, and
   * says that telling Sunny what happened redrafts it with the citation (see
   * `chat-redraft.ts`).
   */
  if (
    correctiveAction &&
    proposal.status !== "needs_employee" &&
    !describesIncident(scoped.text) &&
    !describesMoreThanTheRequest(scoped.text, {
      ignore: [proposal.employeeName ?? "", ...PRODUCTION_SALONS.map((salon) => salon.name)],
    }) &&
    !answeredWhatHappened([...input.history, { role: "user", content: input.question }])
  ) {
    proposal.awaitingIncident = true;
  }

  const facts = changeKind
    ? readEmploymentChange(
        scoped.messages.map((message) => message.content),
        input.today ?? businessToday(),
      )
    : null;
  if (changeKind && facts) {
    proposal.employeeRole = facts.current.title ?? null;
    proposal.formDate = formDateFor(scoped.text, input.today ?? businessToday());
    proposal.sourceMessageIds = scoped.ids;
  }

  /*
   * THE FORM'S DATE, BY WHAT EACH DATE MEANS (QA, 22 Oct 2026): a date given
   * to the form, the coaching a Coaching Form documents, or — with several
   * incident dates — the manager's answer to "which date?", asked once; until
   * then the form is dated the day it is created, never whichever incident was
   * typed first. As Ask Bubbles does; see `decideFormDate`.
   */
  let dateQuestion: string | undefined;
  if (!changeKind && proposal.employeeName !== null) {
    const decided = decideFormDate({
      text: (correctiveAction ? scoped : context).text,
      templateKey: match.key,
      history: input.history,
      conversation: [...input.history, { role: "user", content: input.question }],
      today: input.today ?? businessToday(),
      correctedTo: correctiveAction
        ? correctedFormDate(
            scoped.messages.map((message) => message.content),
            input.today ?? businessToday(),
          )
        : null,
    });
    if (decided.formDate !== undefined) proposal.formDate = decided.formDate;
    dateQuestion = decided.question;
  }

  if (directory.wovenCloseMatch) proposal.wovenCloseMatch = directory.wovenCloseMatch;

  if (directory.question) return turn(directory.question, proposal);

  const content =
    changeKind && facts
      ? employmentChangeContent(changeKind, facts, proposal, context)
      : proposalContent(proposal, correctiveAction ? scoped : context, match, input.today ?? businessToday(), {
          namedPolicy: correctiveAction ? await withManualIdentity(await namedPolicyFor(scoped.text, input), input) : null,
          priorOnFile:
            correctiveAction && proposal.employeeName && proposal.status !== "needs_employee"
              ? ((await input.priorFormsOnFile?.(proposal.employeeName, proposal.locationId)) ?? NO_PRIOR_FORMS)
              : NO_PRIOR_FORMS,
          payrollAmountAsked: payrollAmountAlreadyAsked(input.history),
        });
  const notes = [
    directory.note,
    carried?.kind === "resolved" && proposal.employeeName
      ? `I took **${proposal.employeeName}** from earlier in this conversation — if this form is for somebody else, tell me who.`
      : undefined,
    dateQuestion,
  ].filter((note): note is string => Boolean(note));
  const managerText = [
    ...input.history.filter((message) => message.role === "user").map((message) => message.content),
    input.question,
  ].join("\n");
  const priorAssistant = input.history
    .filter((message) => message.role === "assistant")
    .map((message) => message.content)
    .join("\n");
  return askGlobalNonAdminForSalon(
    turn([content, ...notes].join("\n\n"), proposal),
    input.actor,
    managerText,
    priorAssistant,
  );
}

/**
 * ============================================================================
 * THE PERSON THIS CONVERSATION HAS BEEN ABOUT
 * ============================================================================
 *
 * Production feedback, 20 Oct 2026: a conversation that opened with a
 * Corrective Action Form for Wren Halvorsen ran on about the Late Opening
 * policy, and "Create a Coaching Form from this conversation" then asked who
 * the form was for. Her name was in the conversation — just further back than
 * the six-turn window the facts are read from.
 *
 * So when the window names nobody, the whole conversation's manager turns are
 * read for the person — the person only, every other fact still comes from the
 * window. It is used only when the conversation settles on ONE person
 * (`employeeState`, with its corrections and "not her" rules), and the reply
 * says where the name came from, so the manager can change it before Create.
 */
function employeeFromEarlierTurns(input: ProposalTurn, context: ManagerContext): EmployeeResolution | null {
  if (resolveEmployee(context).kind !== "missing") return null;
  const turns = [
    ...input.history
      .filter((message) => message.role === "user" && !message.error)
      .filter((message) => typeof message.content === "string" && message.content.trim() !== "")
      .map((message) => ({ id: message.id, content: message.content.trim() })),
    { id: input.questionMessageId, content: input.question.trim() },
  ];
  if (turns.length <= context.messages.length) return null;
  const resolution = employeeState({
    messages: turns,
    ids: [],
    text: turns.map((turn) => turn.content).join("\n\n"),
    truncated: false,
  }).resolution;
  return resolution.kind === "resolved" ? resolution : null;
}

/**
 * ============================================================================
 * THE TYPED NAME AGAINST THE EMPLOYEE DIRECTORY
 * ============================================================================
 *
 * ONLY THE FORMS ABOUT SOMEBODY'S PERFORMANCE — the coaching documents, the
 * corrective forms and the two plans that can be created in chat. The exit
 * and employment-change forms keep their own name handling, which has rules
 * of its own about renaming and leaving employees.
 *
 * THE ROSTER IS ALREADY SCOPED (`loadScopedRoster`): only people at this
 * actor's own salons can be suggested, and an empty roster — no directory, a
 * read error, a district scope, preview mode — changes nothing at all.
 */
const NAME_CHECKED_TEMPLATES: ReadonlySet<string> = new Set([
  "coaching",
  "follow-up-coaching",
  "dpoa",
  "policy-review",
  "sdit-epp",
  "tsd-epp",
]);

/*
 * ============================================================================
 * THE NAME AS IT IS PRINTED, ON EVERY FORM
 * ============================================================================
 *
 * A name the directory did not settle — no roster, nobody by that name, a name
 * the manager chose to keep, or a form outside `NAME_CHECKED_TEMPLATES` — used
 * to go on the card exactly as typed, so "rosalyn calloway" was printed on a
 * Demotion Form in lower case. Now: on the forms that keep their own name
 * handling, an EXACT directory match still lends its spelling (nothing else —
 * not the salon, and never a close match); otherwise the typed name is
 * capitalised by `tidyTypedName`, which leaves "McDonald" alone.
 */
async function spelledForTheForm(
  input: ProposalTurn,
  match: TemplateSummary,
  typed: EmployeeResolution,
): Promise<EmployeeResolution> {
  if (typed.kind !== "resolved") return typed;
  if (!NAME_CHECKED_TEMPLATES.has(match.key)) {
    const found = matchEmployeeName(typed.employeeName, await loadScopedRoster(input.actor.scope));
    if (found.kind === "exact") return { kind: "resolved", employeeName: found.name };
  }
  return { kind: "resolved", employeeName: tidyTypedName(typed.employeeName) };
}

interface DirectoryCheck {
  /** Replaces the conversation's own reading of the employee. */
  resolution?: EmployeeResolution;
  /** The employee's salons, in scope — for `proposeLocation`. */
  salonIds?: readonly string[];
  /** Asked INSTEAD of the proposal text: the form is not offered yet. */
  question?: string;
  /** Said AFTER the proposal text. */
  note?: string;
  /** Shown under the card. Not part of the reply, and not a question. */
  wovenCloseMatch?: string;
}

async function checkTypedEmployee(
  input: ProposalTurn,
  match: TemplateSummary,
  context: ManagerContext,
  /** A name read from earlier in the conversation, when the window had none. */
  carried: EmployeeResolution | null = null,
): Promise<DirectoryCheck> {
  if (!NAME_CHECKED_TEMPLATES.has(match.key)) return {};
  let typed = carried ?? resolveEmployee(context);
  const roster = await loadScopedRoster(input.actor.scope);
  /*
   * NOBODY SETTLED BY THE WORDS ALONE — nobody read, or two candidates where
   * one is not a person. The roster may name exactly one person in full; see
   * `rosterNameNamedIn` (QA, 22 Oct 2026: "tess varga didn't finish her woven
   * items … create a verbal CA for her" named nobody).
   */
  if (typed.kind !== "resolved") {
    const turns = context.messages.map((message) => message.content);
    const named =
      rosterNameNamedIn(turns[turns.length - 1] ?? "", roster) ?? rosterNameNamedIn(turns.join("\n"), roster);
    const candidates = typed.kind === "ambiguous" ? typed.candidates : null;
    const fits =
      named !== null &&
      (candidates === null || candidates.some((candidate) => candidate.trim().toLowerCase() === named.toLowerCase()));
    if (!fits) return {};
    typed = { kind: "resolved", employeeName: named };
  }

  const result = matchEmployeeName(typed.employeeName, roster);
  if (result.kind === "unchecked") return {};
  if (result.kind === "exact") {
    return {
      resolution: { kind: "resolved", employeeName: result.name },
      salonIds: result.employee.salonIds,
    };
  }

  const settled = settledNameQuestions([...input.history, { role: "user", content: input.question }]);
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  if (settled.kept.some((name) => same(name, typed.employeeName))) return {};

  if (result.kind === "none") {
    if (typedNameProceedsEnabled()) return {};
    return {
      note: `I didn't find **${tidyTypedName(typed.employeeName)}** in the employee list for your salons, so the form will use the name exactly as you typed it. Check the spelling before you file it.`,
    };
  }

  /*
   * THE MANAGER ALREADY SAID WHICH. A name they accepted earlier in this
   * conversation is used only while it is still one of the candidates for
   * what they typed — re-checked here, because the history is the browser's.
   */
  const accepted = result.candidates.find((candidate) =>
    settled.accepted.some((name) => same(name, candidate.name)),
  );
  if (accepted) {
    return {
      resolution: { kind: "resolved", employeeName: accepted.name },
      salonIds: accepted.employee.salonIds,
    };
  }

  const names = result.candidates.map((candidate) => candidate.name);
  // SAME_NAME_ASKS_WHICH_ENABLED: a close match stays a note; two roster people with ONE name are still a question.
  if (typedNameProceedsEnabled() && !(sameNameAsksWhichEnabled() && hasSameNamePair(names))) {
    const kept = tidyTypedName(typed.employeeName);
    const different = names.filter((name) => name.trim().toLowerCase() !== kept.toLowerCase());
    const note = inlineCloseMatch(kept, different);
    return {
      resolution: { kind: "resolved", employeeName: kept },
      ...(note ? { wovenCloseMatch: note } : {}),
    };
  }
  return {
    resolution: { kind: "ambiguous", candidates: names },
    question: nameConfirmationQuestion(typed.employeeName, names),
  };
}

/* ----------------------------------------------------------- proactive -- */

export interface SuggestedForms {
  /** The sentence above the cards. */
  readonly lead: string;
  readonly selection: ChatFormSelection;
}

/**
 * ============================================================================
 * OFFERING THE FORM THE CONVERSATION IS ALREADY ABOUT
 * ============================================================================
 *
 * A manager who writes "Jessica is an SDIT at Lincoln South, great with
 * customers but late several times" has written a performance-plan brief.
 * Before this, they got a coaching answer and then had to find "Create a form
 * from this conversation", press it, and choose from a picker for a decision
 * their own sentence had already made.
 *
 * ============================================================================
 * IT OFFERS. IT DOES NOT DECIDE, AND IT DOES NOT CREATE.
 * ============================================================================
 *
 * What comes back is a `ChatFormSelection` — the SAME cards an ambiguous
 * request already produces. A card sends `formRequestPhrase(name)` through the
 * composer, so a suggested form and a typed form arrive at
 * `proposeFormForTurn` as one request, resolved against the published library
 * with the template's own permission applied. There is no second engine and no
 * card that skips a check.
 *
 * EVERY FILTER THE PICKER ALREADY HAS STILL APPLIES: published, active, and
 * permitted to this actor. A form this manager may not create is never named.
 *
 * RETURNS NULL FOR ANYTHING THIS TURN ALREADY ANSWERED. A turn that produced a
 * proposal or a picker of its own does not get a second set of cards under it;
 * `answerQuestion` only calls this on the plain grounded path.
 */
export function suggestFormsForTurn(input: ProposalTurn): SuggestedForms | null {
  const context = managerContext(input.history, {
    id: input.questionMessageId,
    content: input.question,
  });

  const employee = resolveEmployee(context);
  const opportunity = detectFormOpportunity({
    context,
    /*
     * AMBIGUOUS COUNTS AS KNOWN. Two names is two candidates for the PROPOSAL
     * to sort out; for deciding whether a form is worth offering, the manager
     * has plainly been talking about people.
     */
    employeeKnown: employee.kind !== "missing",
  });
  if (!opportunity) return null;

  const available = input.summaries
    .filter(isCreatable)
    .filter((summary) => permits(input.actor, summary))
    /*
     * THE SAME WITHHOLDING THE PICKER APPLIES, because this is the picker —
     * the cards are a `ChatFormSelection` like any other, and a rule about
     * what Sunny may put in front of somebody cannot hold at one producer of
     * them and not the other.
     *
     * IT CHANGES NOTHING TODAY, and that is the point of putting it here
     * rather than leaving it to `suggestedTemplateKeys`: that function asks
     * for `coaching`, `dpoa` and the role's plan, none of which is withheld,
     * so every form this feature suggests it still suggests. What the filter
     * buys is that the day a withheld key is added there, it is dropped here
     * instead of reappearing in a card.
     */
    .filter((summary) => offeredInChooser(summary.key));
  if (available.length === 0) return null;

  const wanted = suggestedTemplateKeys({
    opportunity,
    /*
     * The plan the manager's own words name, through the same reader the
     * explicit path uses — so "make an EPP" and a suggested card resolve the
     * same role to the same template.
     */
    rolePlanKey: eppTemplateForRole(context.text),
    /*
     * Read turn by turn through the same detector the explicit path uses, so
     * "not a CA, coaching" and "what is corrective action?" do not count.
     */
    correctiveActionRequested: context.messages.some((message) => {
      const intent = detectTemplateIntent(message.content);
      return (
        (intent.kind === "explicit" && intent.templateKey === "dpoa") ||
        (intent.kind === "corrective_action" && intent.requestedCreation)
      );
    }),
  });

  /*
   * ORDERED BY THE SUGGESTION, NOT BY `display_order`. The whole point is that
   * the role-specific plan leads; falling back to the library's order would
   * put the Coaching Form in front of it again.
   */
  const offered = wanted
    .map((key) => available.find((summary) => summary.key === key))
    .filter((summary): summary is TemplateSummary => summary !== undefined);
  if (offered.length === 0) return null;

  return {
    lead: formOpportunityLead(),
    selection: {
      primary: choice(offered[0]!),
      additional: offered.slice(1).map(choice),
    },
  };
}

/* --------------------------------------------------------- continuation -- */

/**
 * ============================================================================
 * WHAT THIS TURN IS ASKING FOR, INCLUDING "IT ANSWERS THE LAST QUESTION"
 * ============================================================================
 *
 * A turn naming a form is read as it always was. A turn naming none is a form
 * request only when BOTH hold:
 *
 *   1. the previous assistant turn left a proposal open, and
 *   2. this turn reads as an ANSWER to what that proposal was missing —
 *      concretely, it yields an employee name.
 *
 * THE SECOND CONDITION IS WHY THIS DOES NOT SWALLOW THE CONVERSATION. Without
 * it, every turn after a proposal would be routed into the form flow, so
 * "what is the tardiness policy?" asked while a proposal was open would come
 * back as a form card instead of an answer. `extractEmployeeNames` is
 * deliberately conservative — it refuses a capitalised leading word — so an
 * instruction or a question yields nothing and falls through to retrieval.
 *
 * The hint itself confers nothing: `proposeFormForTurn` revalidates the key
 * against the published library and applies the template's own permission,
 * exactly as it does for a typed request.
 */
function intentForTurn(input: ProposalTurn): TemplateIntent {
  const spoken = detectTemplateIntent(input.question);
  const continued = input.continueTemplateKey?.trim();

  /*
   * AN OPEN PROPOSAL ANSWERS "WHICH FORM?" ALREADY.
   *
   * A manager who is mid-proposal and asks for "a form" — by typing it, or by
   * pressing "Create a form from this conversation" in the rail — means the one
   * on screen. Asking them to choose again would be the assistant forgetting
   * what it just offered, one turn later.
   *
   * This is NOT the forbidden default. Nothing is guessed: the template comes
   * from a proposal this conversation already produced, and the key is
   * revalidated against the published library and the actor's permission like
   * any other. With no open proposal, an ambiguous request stays ambiguous and
   * the manager is asked.
   */
  if (spoken.kind === "ambiguous") {
    if (continued) return { kind: "explicit", templateKey: continued };

    /*
     * ======================================================================
     * "EMPLOYEE PERFORMANCE PLAN" PLUS A ROLE THEY ALREADY GAVE US
     * ======================================================================
     *
     * "Jessica is an SDIT at Lincoln South. She's great with clients but she's
     * been late several times." — then "make an EPP from this conversation".
     * The family is named in this turn and the role was named in an earlier
     * one, and between them they name a document as precisely as typing "SDIT
     * EPP" would.
     *
     * STILL NOT A DEFAULT, and the test is the same one this whole module
     * applies: is anything being GUESSED? No — the role is the manager's own
     * word, it maps to exactly one published plan, and a conversation naming
     * no role or two roles resolves to nothing and falls through to the
     * picker. The key is revalidated against the published library and this
     * actor's permission like every other.
     *
     * READ THROUGH `managerContext`, so an assistant turn can never be what
     * names the role and the look-back is the same bounded window the proposal
     * itself uses.
     */
    if (spoken.family === "epp" || spoken.family === "offer") {
      const context = managerContext(input.history, {
        id: input.questionMessageId,
        content: input.question,
      });
      const byRole = spoken.family === "epp" ? eppTemplateForRole(context.text) : offerTemplateForRole(context.text);
      if (byRole) return { kind: "explicit", templateKey: byRole };
    }

    /*
     * AND SO DOES HAVING ALREADY SAID IT.
     *
     * A manager who typed "Coaching Form for Sarah Test, she was late today"
     * and then pressed the rail button has named the form once already.
     * Answering with the full library is the assistant forgetting a sentence
     * the manager can still see on screen, and it is the redundancy that made
     * the rail button feel broken.
     *
     * STILL NOT A DEFAULT. Nothing is guessed and nothing is inferred from the
     * assistant's own words: this reads THE MANAGER'S OWN TURNS, through the
     * same bounded window everything else uses, and takes the most recent form
     * they named. Where they never named one, the request stays ambiguous and
     * they are asked. The key is revalidated against the published library and
     * their permission like any other.
     */
    const named = namedInManagerTurns(input);
    if (named.kind === "explicit") return named;
    return spoken;
  }

  /*
   * "COACH AVERY" WHILE A COACHING INTAKE IS OPEN names the person for the
   * form already on screen; with none open it is the question advice-or-form.
   */
  if (spoken.kind === "clarify") {
    return continued === spoken.templateKey ? { kind: "explicit", templateKey: continued } : spoken;
  }

  /*
   * A CORRECTION TO THE OPEN CORRECTIVE ACTION is part of its intake, even
   * where it names a step ("sorry, the verbal ca was on 9-2-26 not 9-1-26"
   * read as a request for another CA, and the correction never reached the
   * card — QA, 22 Oct 2026). It names nobody new and is not a question.
   */
  if (
    continued &&
    spoken.kind !== "none" &&
    !isQuestion(input.question) &&
    extractEmployeeNames(input.question).length === 0 &&
    correctsTheIntake(input.question, input.today ?? businessToday())
  ) {
    const open = input.summaries.find((summary) => summary.key === continued);
    if (open && isCorrectiveActionForm(open)) return { kind: "explicit", templateKey: continued };
  }

  /*
   * ==========================================================================
   * AN OPEN CORRECTIVE ACTION FORM IS ANSWERED BY ANY OF ITS OWN FACTS
   * ==========================================================================
   *
   * QA, 22 Oct 2026 (production did the same on 21 Oct): with the card open,
   * "prior coaching JBA Policy Manual 7-29-26" was answered as a question —
   * "no form has been created yet" — and the card never got the history.
   * Whatever the turn otherwise reads as, a statement of one of this form's
   * own facts — an earlier step and its date, "first time", the payroll
   * answer, the level, a policy, a date — continues the card, which re-reads
   * every fact from the manager's turns itself. A question, a request for
   * advice, a new request and a request for another form go where they went.
   */
  if (
    continued &&
    (spoken.kind === "none" || (spoken.kind === "corrective_action" && !spoken.requestedCreation)) &&
    statesOpenCorrectiveActionFact(input, continued)
  ) {
    return { kind: "explicit", templateKey: continued };
  }

  if (spoken.kind !== "none") return spoken;

  /* "The form", in reply to "coaching guidance, or a Coaching Form?". */
  if (answersFormClarification(input.history, input.question)) {
    return { kind: "explicit", templateKey: CLARIFIED_TEMPLATE_KEY };
  }

  if (!continued) return { kind: "none" };

  /*
   * AN OPEN EXIT FORM IS ALSO ANSWERED BY ITS FACTS. Sunny asks "what was
   * their last day worked?" and "how did they leave?" — and "her last day was
   * 9/15" or "she quit on the spot" names nobody, so the name test below would
   * send the answer to retrieval. The same deliberately narrow reader the
   * proposal uses decides: a turn that establishes a departure fact continues
   * the proposal; a question about the tardiness policy establishes none and
   * still goes to retrieval. The key is revalidated like any other.
   */
  const open = input.summaries.find((summary) => summary.key === continued);
  if (
    open &&
    isExitForm(open) &&
    // An answer, not a question: "how many no call no shows do we allow?"
    // mentions a departure fact and is still a question for retrieval.
    !/\?\s*$/.test(input.question) &&
    exitAnswers(input.question, input.today ?? businessToday())
  ) {
    return { kind: "explicit", templateKey: continued };
  }

  /*
   * AN OPEN CORRECTIVE ACTION FORM IS ALSO ANSWERED BY ITS PAYROLL QUESTION.
   * Sunny asks "Is payroll deduct applicable?" and "no" names nobody, so the
   * name test below would send it to retrieval. Read against the question it
   * replies to — the last assistant turn — and never when it is a question.
   */
  if (open && isCorrectiveActionForm(open) && asksPayrollDeduct(open) && !/\?\s*$/.test(input.question)) {
    const lastAssistant = [...input.history].reverse().find((message) => message.role === "assistant");
    const replied = payrollDeductFromConversation([
      ...(lastAssistant ? [lastAssistant] : []),
      { role: "user", content: input.question },
    ]);
    if (replied) return { kind: "explicit", templateKey: continued };
    /*
     * A STATEMENT ABOUT THE DEDUCTION THAT IS NOT A CLEAR YES OR NO —
     * "actually we're not doing the $25 payroll deduction" — still belongs to
     * this form: it withdraws the answer the card shows, and the card must ask
     * again. Sent to retrieval, it left the card's earlier Yes standing (QA,
     * 22 Oct 2026).
     */
    if (payrollDeductUnclear(input.question)) return { kind: "explicit", templateKey: continued };
  }

  /*
   * AND BY ITS POLICY QUESTION. "Which policy applies?" is answered "standards
   * of conduct" or "attendance", which names nobody either — and "use
   * attendance instead" corrects the suggested one. Read only after an open
   * Corrective Action proposal said something about the policy, and never
   * when the reply is itself a question ("what does the attendance policy
   * say?" is retrieval).
   */
  if (open && isCorrectiveActionForm(open) && !/\?\s*$/.test(input.question)) {
    const lastAssistant = [...input.history].reverse().find((message) => message.role === "assistant");
    const raisedPolicy =
      typeof lastAssistant?.content === "string" &&
      (lastAssistant.content.includes(CA_POLICY_QUESTION) || lastAssistant.content.includes("**Policy:**"));
    if (raisedPolicy && (namesCaPolicy(input.question) || namedPolicies(input.question).length > 0)) {
      return { kind: "explicit", templateKey: continued };
    }

    /*
     * AND BY ITS WARNING LEVEL. "verbal", "make it a written warning" — the
     * level for the open form, which names nobody either, and the card reads
     * back the level it has so the manager can change it.
     */
    if (statedWarningLevel(input.question) && !ASKS_FOR_ADVICE.test(input.question)) {
      return { kind: "explicit", templateKey: continued };
    }

    /*
     * AND BY ITS ACCOUNT OF WHAT HAPPENED, in whatever words: "Wren got to the
     * salon at 11:23 for a 9:30 shift" names nobody and no topic, and sending
     * it to retrieval would end the intake that just asked for it.
     */
    if (lastAssistant && answeredWhatHappened([lastAssistant, { role: "user", content: input.question }])) {
      return { kind: "explicit", templateKey: continued };
    }
  }

  /*
   * "YES" TO "DID YOU MEAN KAITLYN SMITH?" names nobody either. A bare yes or
   * no that answers that question continues the open proposal, which re-checks
   * the name against the directory itself. See `employee-match.ts`.
   */
  if (open && answersNameConfirmation(input.history, input.question)) {
    return { kind: "explicit", templateKey: continued };
  }

  // Does this turn read as part of the intake, or as a new subject?
  if (!continuesIntake(continued, input)) return { kind: "none" };

  return { kind: "explicit", templateKey: continued };
}


/** "Sorry, … not 9-1-26", "actually it was 10-19": the turn corrects what the intake already holds. */
function correctsTheIntake(question: string, today: string): boolean {
  return (
    /^\s*(?:sorry|oops|actually|correction|wait|my\s+(?:mistake|bad)|typo)\b/i.test(question) ||
    correctedDates(question, today).size > 0 ||
    statesHistoryOnly(question, today)
  );
}

/*
 * "PRIOR COACHING: JBA POLICY MANUAL 1-1-26" — the employee's history, typed
 * as its own turn while the Corrective Action is open (QA, 22 Oct 2026). It
 * names coaching, so it read as a request for a Coaching Form and the card
 * never heard it. A turn that dates an earlier step and asks for nothing is
 * this form's history.
 */
function statesHistoryOnly(question: string, today: string): boolean {
  return (
    priorSteps(question, today).length > 0 &&
    !/\b(?:create|make\s+(?:a|an|it)|start|draft|new|another|need\s+(?:a|an)|open|pull\s+up|write\s+up)\b/i.test(question)
  );
}

/**
 * ============================================================================
 * WHAT COUNTS AS THE NEXT TURN OF AN INTAKE
 * ============================================================================
 *
 * This used to be "the turn yields an employee name", and nothing else. VERIFIED
 * IN PRODUCTION QA, 30 September 2026: with a Coaching intake open,
 *
 *     "she missed the opening checklist today"
 *
 * names nobody, so it went to retrieval, came back as coaching advice, and the
 * intake was over — the manager had to start again and restate the form and
 * the employee. Each of employee, topic, date and facts is part of the same
 * intake and arrives in its own turn, so each continues it:
 *
 *   a name              "employee: avery testperson", "I already said Avery"
 *   what happened       "she missed the opening checklist" (`describesIncident`,
 *                       or a sentence about her, him or them)
 *   when                "today", "9/28"
 *   what it is about    "topic is store tours", "the reason is attendance"
 *   carrying on         "keep this as coaching", "same form", "go ahead"
 *   a change's details  the employment change forms' own reader
 *
 * WHAT STILL LEAVES IT, so the conversation is not swallowed: a question, a
 * request for advice ("how should I…", "coach me…", "tips"), and the manager
 * ending the intake ("never mind", "no form"). Those go to retrieval exactly
 * as before, and a later intake turn can still pick the form back up — see
 * `continuationFor`.
 */
/** "first time", "no prior coaching", "nothing on file" — a stated absence of history. */
const NO_HISTORY =
  /\b(?:first\s+(?:time|offen[cs]e|occurrence|one)|no\s+(?:prior|previous|past|earlier)\b|no\s+(?:coaching|warnings?|write[- ]?ups?|corrective\s+actions?)\b|nothing\s+(?:on\s+file|prior|before))/i;

/** One of an open Corrective Action Form's own facts, stated (never asked). See `intentForTurn`. */
function statesOpenCorrectiveActionFact(input: ProposalTurn, continued: string): boolean {
  const open = input.summaries.find((summary) => summary.key === continued);
  if (!open || !isCorrectiveActionForm(open)) return false;
  const question = input.question.trim();
  if (/\?\s*$/.test(question) || ASKS_FOR_ADVICE.test(question) || endsIntake(question)) return false;
  const today = input.today ?? businessToday();
  return (
    statedPriorActions(question, today).length > 0 ||
    NO_HISTORY.test(question) ||
    statedPayrollDeduct(question) !== null ||
    statedWarningLevel(question) !== null ||
    namesCaPolicy(question) ||
    extractFormDate(question, today) !== null
  );
}

const ASKS_FOR_ADVICE =
  /^(?:so\s+|and\s+|ok\s+|okay\s+)?(?:what|what's|whats|how|why|when|where|which|who)\b|\b(?:coach\s+(?:me|us)|how\s+(?:do|should|can|could|would)\s+(?:i|we)|what\s+should\s+(?:i|we)|tips?|advice|guidance)\b/i;

const TOPIC_STATEMENT =
  /\b(?:topic|subject|reason|issue|concern|details?|behaviou?r|observed|observation)\s*(?:is|was|are|were|:|-|=)/i;

const CARRIES_ON =
  /\b(?:keep\s+(?:this|it)\s+as|still\s+(?:a\s+)?coaching|same\s+form|this\s+form|continue|go\s+ahead|that'?s\s+(?:it|all|everything|right)|yes|yep|yeah|correct)\b/i;

const ALREADY_SAID =
  /\b(?:i|we)\s+(?:already|just)\s+(?:told|said|gave|mentioned|provided|wrote|typed|sent)\b|\balready\s+(?:told|gave)\s+(?:you|sunny)\b/i;

const ABOUT_THE_EMPLOYEE = /^(?:and\s+|also\s+|then\s+)?(?:she|he|they)(?:['’](?:s|d|ve|re|ll))?\b/i;

/*
 * A DAY ON ITS OWN. QA, 22 Oct 2026: with a ready Coaching card open, "i
 * already told you" and then "today" ended the intake — `extractFormDate`
 * reads calendar dates ("10/20") and not the day words managers type, so the
 * turn went to retrieval and the card had to be asked for again. Only a reply
 * that is nothing but the day counts; a sentence that mentions today still
 * has to read as part of the intake on its own.
 */
const ONLY_A_DAY =
  /^(?:(?:it\s+)?(?:was|happened)\s+)?(?:on\s+)?(?:today|yesterday|this\s+morning|last\s+night|tonight|(?:last\s+)?(?:mon|tues|wednes|thurs|fri|satur|sun)day)[\s.!]*$/i;

function continuesIntake(continued: string, input: ProposalTurn): boolean {
  const question = input.question.trim();
  if (endsIntake(question) || ASKS_FOR_ADVICE.test(question)) return false;
  if (extractEmployeeNames(question).length > 0) return true;
  if (answersEmploymentChange(continued, input)) return true;
  /*
   * A SALON, OR "I ALREADY TOLD YOU", IS AN ANSWER TO THE INTAKE TOO. Ask
   * Bubbles admin feedback, 16 Oct 2026 (ported from 8e3e81e): with a
   * Corrective Action intake open, "I already told you the employee name. She
   * is at Dodge" named nobody, so the turn left the intake for free-form chat,
   * which told the manager to retype their request — and the form was never
   * built. Naming where she works, or objecting to being asked again, carries
   * the open form forward; a question still does not.
   */
  if (!isQuestion(question) && readSalonMentions(question).length > 0) return true;
  // "410" or "omaha pacific" to "Which salon is this about?"; "sorry, it's omaha pacific" (QA F-12).
  if (answersSalon(input.history, question)) return true;
  // "most recent", "the 15th", "today": the answer to "Which date goes on the form?" (see `incident-dates.ts`).
  const today = input.today ?? businessToday();
  if (answersDateQuestion(input.history, question, incidentDates(managerContext(input.history, { content: question }).text, today), today)) return true;
  if (ALREADY_SAID.test(question)) return true;
  if (isQuestion(question)) return false;
  return (
    describesIncident(question) ||
    extractFormDate(question, input.today ?? businessToday()) !== null ||
    ONLY_A_DAY.test(question) ||
    TOPIC_STATEMENT.test(question) ||
    CARRIES_ON.test(question) ||
    ABOUT_THE_EMPLOYEE.test(question)
  );
}

/* ------------------------------------------------------ clarification -- */

/**
 * ============================================================================
 * "COACH AVERY": ADVICE, OR THE FORM? ASKED, NOT GUESSED
 * ============================================================================
 *
 * Production QA, 30 September 2026: "coach Avery Testperson", "I need to
 * coach Avery" and "Avery Testperson needs coaching" all came back as advice
 * ending "ask me to create a coaching form for Avery Testperson" — an exact
 * command the manager was expected to retype. The verb means the conversation
 * as often as the record, so neither is chosen for them: one short question,
 * and two chips that are each an ordinary turn through the ordinary path.
 */
function clarifyFormOrGuidance(input: ProposalTurn, match: TemplateSummary): AskResponse {
  const employee = resolveEmployee(
    managerContext(input.history, { id: input.questionMessageId, content: input.question }),
  );
  const who = employee.kind === "resolved" ? employee.employeeName : null;
  return {
    ...turn(`${FORM_OR_GUIDANCE_QUESTION} ${match.name}${who ? ` for **${who}**` : ""}?`),
    followUpSuggestions: who
      ? [`Start a ${match.name} for ${who}`, `Give me coaching guidance for ${who}`]
      : [`Start a ${match.name}`, "Give me coaching guidance"],
  };
}

/**
 * Whether a turn answers something on the open exit form: a date or how they
 * left (`exit-facts.ts`), or one of HR's Details lines (`exit-details.ts`) —
 * "she texted me", "returned her key", "not eligible for rehire".
 */
function exitAnswers(question: string, today: string): boolean {
  const facts = readExitFacts(question, today);
  return exitFactsSupplied(facts) || exitDetailsSupplied(readExitDetails(question, today, facts));
}

/**
 * The most recent form the MANAGER named, in their own turns.
 *
 * Read through `managerContext` rather than over raw history, so the look-back
 * is the same bounded window the proposal itself reads — and so an assistant
 * turn can never be the thing that names a form.
 */
function namedInManagerTurns(input: ProposalTurn): TemplateIntent {
  const context = managerContext(input.history, {
    id: input.questionMessageId,
    content: input.question,
  });

  for (const message of [...context.messages].reverse()) {
    const intent = detectTemplateIntent(message.content);
    if (intent.kind === "explicit") return intent;
  }

  return { kind: "none" };
}

/**
 * The manager's turns that belong to THIS form: everything after the last turn
 * that asked for a different form or named somebody other than this employee.
 * Earlier turns about the same person stay in ("Jane is a PT TC." then "she's
 * transferring to salon 18"); a demotion for somebody else earlier in the
 * conversation does not.
 */
function turnsAboutThisForm(
  context: ManagerContext,
  templateKey: string,
  employeeName: string | null,
  options: {
    readonly correctiveActionForm?: boolean;
    /** Turns that only answer the date question ("most recent"): they name nobody. See `dateAnswerTurns`. */
    readonly answers?: ReadonlySet<string>;
  } = {},
): ManagerContext {
  const same = (name: string) => {
    if (!employeeName) return true;
    const a = name.toLowerCase().split(/\s+/);
    const b = employeeName.toLowerCase().split(/\s+/);
    /*
     * "Beta Test" is Transfer Beta Test: a bare "Transfer Beta Test." reads
     * "Transfer" as the verb, and `resolveEmployee` completes it to the full
     * name. Found in QA: this check did not, so the turn that named her in
     * full was dropped and the draft lost every fact in it.
     */
    const trimmedLead =
      a.length < b.length &&
      b.slice(b.length - a.length).join(" ") === a.join(" ") &&
      b.slice(0, b.length - a.length).every((word) => isFormVocabulary(word));
    return a.join(" ") === b.join(" ") || a[0] === b[0] || trimmedLead;
  };
  let start = 0;
  /* The latest request for this form, for this employee, inside the turns kept so far. */
  let requestAt = -1;
  /* Whether the turns kept so far start just after a turn about somebody else. */
  let afterAnotherPerson = false;
  context.messages.forEach((message, index) => {
    // STORED_SLOTS_NOT_A_REQUEST_ENABLED: the app's reminder lines are not the manager's request.
    const said = storedSlotsNotARequestEnabled() ? managerWords(message.content) : message.content;
    const intent = detectTemplateIntent(said);
    /*
     * "CREATE VERBAL CA FOR …" IS A REQUEST FOR THIS FORM when this form is
     * the Corrective Action Form: a corrective action to be started is what
     * the proposal answers with it. Anywhere else it is another form.
     */
    const thisForm =
      (intent.kind === "explicit" && intent.templateKey === templateKey) ||
      (options.correctiveActionForm === true && intent.kind === "corrective_action" && intent.requestedCreation);
    /*
     * A CORRECTIVE ACTION MENTIONED, NOT ASKED FOR, inside this one's intake
     * is about this one: "sorry, the verbal ca was on 9-2-26 not 9-1-26"
     * corrects its history (QA, 22 Oct 2026 — counted as another form, it
     * dropped the account, the policy and the prior actions given before it).
     */
    const aboutThisForm =
      options.correctiveActionForm === true &&
      ((intent.kind === "corrective_action" && !intent.requestedCreation) ||
        statesHistoryOnly(said, businessToday()));
    const otherForm =
      (intent.kind === "explicit" && intent.templateKey !== templateKey && !aboutThisForm) ||
      (intent.kind === "corrective_action" && !thisForm && !aboutThisForm);
    const names = options.answers?.has(message.content.trim()) ? [] : extractEmployeeNames(said);
    const otherPerson = names.length > 0 && !names.some(same);
    if (otherForm || otherPerson) {
      start = index + 1;
      afterAnotherPerson = otherPerson;
    }
    if (requestAt < start) requestAt = -1;
    const forThisEmployee = thisForm && employeeName !== null && names.length > 0 && !otherPerson;
    /*
     * THE ANSWERS GIVEN FOR SOMEBODY ELSE STAY THEIRS. Production, 21 Oct
     * 2026 (ported from Ask Bubbles b1047ab): a Corrective Action for one
     * employee, then "no payroll deduct", then "create a verbal corrective
     * action form for <another employee> …" — the new form was read back with
     * the first employee's payroll answer, because the short reply names nobody
     * and so was kept. The first request for this employee after turns about
     * another person starts this form's turns. A correction of the person
     * ("actually it's for …") is not a new request, and keeps the account.
     */
    if (forThisEmployee && requestAt < 0 && afterAnotherPerson && start < index && !correctsTheEmployee(said)) {
      start = index;
    }
    /*
     * A NEW REQUEST IS A NEW FORM. District Manager feedback, 21 Oct 2026: a
     * second Corrective Action request for the same employee that says what
     * happened ("create ca form for <employee> for a register shortage …")
     * starts over from itself — the earlier request's policy, level, account
     * and payroll answer are not this one's. One that only repeats the request
     * ("create ca form for <employee>") keeps the account already given.
     */
    if (
      options.correctiveActionForm === true &&
      forThisEmployee &&
      requestAt >= 0 &&
      (describesIncident(said) ||
        describesMoreThanTheRequest(said, { ignore: [employeeName ?? ""] }))
    ) {
      start = index;
    }
    if (forThisEmployee) requestAt = index;
  });
  // The current turn is always the last one, so there is always at least it.
  const messages = context.messages.slice(Math.min(start, context.messages.length - 1));
  return {
    ...context,
    messages,
    ids: messages.map((message) => message.id).filter((id): id is string => Boolean(id)),
    text: messages.map((message) => message.content).join("\n\n"),
  };
}

/**
 * Both sides of the conversation from this form's first turn — what a bare
 * "no" to Ask Sunny's own payroll question is read against. Where this form's
 * only turn is the current one, the question just before it is all there is;
 * where the first turn cannot be found, the whole conversation, as before.
 */
function formHistory(history: ProposalTurn["history"], scoped: ManagerContext): ProposalTurn["history"] {
  return keptFormHistory(history, scoped.messages[0]?.id, scoped.messages.length);
}

/**
 * ============================================================================
 * "CURRENT TITLE SD, NEW PAY $12, EFFECTIVE 10/5" ANSWERS THE OPEN FORM
 * ============================================================================
 *
 * The employment change forms ask for their details in one grouped question,
 * and the reply names no employee — it is the details. Read by the employee
 * rule alone it would be a new subject and go to retrieval, dropping the form
 * the manager is halfway through. So for these forms a turn that STATES a
 * detail of the change is an answer too.
 *
 * The same guard as the name rule: a question is never an answer, and a turn
 * the reader finds nothing in is a new subject.
 */
function answersEmploymentChange(templateKey: string, input: ProposalTurn): boolean {
  if (!employmentChangeKind(templateKey)) return false;
  if (isQuestion(input.question)) return false;
  return hasStatedFacts(readEmploymentChange([input.question], input.today ?? businessToday()));
}

const CHANGE_NOUN: Record<EmploymentChangeKind, string> = {
  demotion: "demotion",
  transfer: "transfer",
};

const CHANGE_INTAKE: Record<EmploymentChangeKind, { items: string[]; example: string }> = {
  demotion: {
    items: [
      "The employee's name",
      "Their current title, status (FT/PT) and pay rate",
      "The new title, status and pay rate — and the new location, if it changes",
      "The effective date, and whether it's voluntary or involuntary",
      "A short reason",
    ],
    example:
      "Jane Doe, Salon Director FT at $18/hr → Tanning Consultant PT at $12/hr, effective 10/5, voluntary — she asked to step down.",
  },
  transfer: {
    items: [
      "The employee's name",
      "Their current title, status (FT/PT) and pay rate",
      "The new location — and the new title, status and pay if they change",
      "Whether it's voluntary or involuntary",
      "A short reason",
    ],
    example:
      "Jane Doe is a PT TC at $12/hr, transferring from salon 12 to salon 18, same title and pay, voluntary — she moved closer to home.",
  },
};

function possessive(name: string): string {
  return /s$/i.test(name) ? `${name}'` : `${name}'s`;
}

/**
 * ============================================================================
 * THE PROSE BESIDE A DEMOTION OR TRANSFER PROPOSAL
 * ============================================================================
 *
 * Three situations, and each gets ONE message:
 *
 *   NOTHING SAID YET — the card was clicked or the form named bare. The
 *   details go in one numbered list with an example, because asking them one
 *   at a time is the questionnaire nobody wants.
 *
 *   NO EMPLOYEE — the one fact that blocks the form. Asked once, naming the
 *   candidates when there were two, and saying what was already understood so
 *   the manager can see nothing is being asked twice.
 *
 *   READY — says back what was read ("FT Salon Director → PT Tanning
 *   Consultant, effective October 5, 2026") and names what is still open in
 *   one sentence. The form is offered anyway: nothing here is blocking, every
 *   open item is a control on the form, and the answers can come in chat too.
 */
function employmentChangeContent(
  kind: EmploymentChangeKind,
  facts: EmploymentChangeFacts,
  proposal: ChatFormProposal,
  context: ManagerContext,
): string {
  const known = describeKnownFacts(facts);

  if ((proposal.employeeName === null && !hasStatedFacts(facts)) || asksToBeGuided(context.text)) {
    const intake = CHANGE_INTAKE[kind];
    return [
      `Let's fill out the **${proposal.templateName}**. Send me what you have in one message and I'll put each detail in the right place:`,
      "",
      ...intake.items.map((item, index) => `${index + 1}. ${item}`),
      "",
      `For example: *${intake.example}*`,
    ].join("\n");
  }

  if (proposal.status === "needs_employee") {
    const employee = resolveEmployee(context);
    const lead = known ? `I have the ${CHANGE_NOUN[kind]} details so far (${known}). ` : "";
    if (employee.kind === "ambiguous") {
      const names = employee.candidates.map((name) => `**${name}**`);
      return `${lead}Which of them is this **${proposal.templateName}** for — ${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}?`;
    }
    return `${lead}Who is this **${proposal.templateName}** for?`;
  }

  const lines = [
    `I have **${possessive(proposal.employeeName ?? "the employee")}** ${CHANGE_NOUN[kind]} started${known ? ` — ${known}` : ""}.`,
  ];

  if (proposal.status === "needs_location") {
    lines.push("", locationQuestion(proposal));
    return lines.join("\n");
  }

  const missing = missingDetails(kind, facts, {
    currentTitleKnown: proposal.employeeRole !== null,
  });
  lines.push(
    "",
    missing.length > 0
      ? `To finish it I still need ${joinList(missing.map((item) => item.phrase))}. Send them here in one message, or fill them in on the form — I won't guess at any of them.`
      : "That covers every detail the form asks for.",
  );

  lines.push("");
  lines.push(
    proposal.supportsInlineDraft
      ? proposal.locationResolution === "not_applicable"
        ? "Your account covers every salon, so the form won't name one unless you did. Create the draft here when you're ready and edit it below — nothing is saved to anyone's file until you do."
        : "Create the draft here when you're ready, and edit it below — nothing is saved to anyone's file until you do."
      : "**Nothing has been created.** This is a proposal, not a form. To file one today, use Create a Form.",
  );
  return lines.join("\n");
}

/* -------------------------------------------------------------- wording -- */

function ambiguousContent(offered: TemplateSummary[]): string {
  if (offered.length === 0) {
    return "I can't tell which form you need, and there are no published forms available to you right now. An administrator publishes them under Form Templates.";
  }
  /*
   * THE FORMS ARE NO LONGER IN THE PROSE.
   *
   * This wrote every permitted template and its description into the message as
   * a bullet list — thirteen of them in a full library, which is a wall of text
   * where a question should be. They travel as `formSelection` now and render as
   * cards, one visible and the rest behind a disclosure.
   *
   * The first sentence is unchanged, and it is the one that matters: the reason
   * Sunny is asking rather than choosing.
   */
  return "Which form do you need?";
}

/**
 * ============================================================================
 * THE CHOICES, FROM THE ONLY LIST THERE IS
 * ============================================================================
 *
 * `offered` has already been through all three filters — published-and-active,
 * this actor's permission for the TEMPLATE'S OWN `required_permission`, and the
 * chooser withholding in `lib/forms/chooser.ts` — so this function narrows
 * nothing further and widens nothing at all. It orders and splits, and the
 * order is the library's `display_order`.
 *
 * WHY THE COACHING FORM IS FIRST. It is the form most conversations end in, and
 * putting it in front of a manager saves the click that nine requests in ten
 * would make. It is FIRST, not CHOSEN: `primary` renders as a card that has to
 * be clicked, and until it is, no template is decided. Where it is not
 * available — a role without `create_coaching_form`, or a deployment that has
 * not published it — the first form this person CAN create leads instead. A
 * form they cannot create is never named, not even collapsed.
 */
function formSelection(
  offered: TemplateSummary[],
  layout?: "roles",
): ChatFormSelection | undefined {
  if (offered.length === 0) return undefined;

  const primary =
    layout === "roles"
      ? offered[0]!
      : offered.find((summary) => summary.key === PRIMARY_TEMPLATE_KEY) ?? offered[0]!;

  return {
    primary: choice(primary),
    additional: offered
      .filter((summary) => summary.key !== primary.key)
      .map(choice),
    ...(layout ? { layout } : {}),
  };
}

function choice(summary: TemplateSummary): ChatFormChoice {
  return {
    templateKey: summary.key,
    templateName: summary.name,
    description: summary.description,
  };
}

/**
 * The prose beside the proposal card.
 *
 * NO DRAFTED CONTENT, and no invitation to a control that does not exist. It
 * states which form, what is established, what is missing, and that nothing has
 * been created — because at this phase nothing has.
 */
/**
 * The policy a Corrective Action request named by a name `ca-policy.ts` does
 * not know, looked up among the pinned manual's own headings — or null when it
 * named none. Never throws: a manual that cannot be read leaves the lookup to
 * the draft, as before.
 */
/** The Type of Offense keys that are attendance (OTHER_BESIDE_DESCRIBED_ENABLED: beside a cleaning duty only with a lateness or absence word). */
const ATTENDANCE_OFFENSE_KEYS = /^(?:attendance_policy|tardiness|absenteeism|late_opening|attendance)$/;

async function namedPolicyFor(text: string, input: ProposalTurn): Promise<NamedPolicyReading | null> {
  /*
   * OTHER_BESIDE_DESCRIBED_ENABLED (QA's ruling (b), 14 Nov 2026): a cleaning duty left undone beside a second offense the
   * account describes. The second offense is read from the account without the cleaning duty and leads the card, with
   * Other said beside it (`caPolicyProposalLine`). Alone, Other as before.
   */
  const rest = withoutCleaningDuty(secondRequestOwnAccountEnabled() ? currentFormRequestText(text) : text);
  if (rest !== null) {
    const beside = await namedPolicyFor(rest, input);
    // Attendance beside a cleaning duty needs a lateness or absence word ("opening duties" are not one).
    const attendance = beside?.lookup === "described" && ATTENDANCE_OFFENSE_KEYS.test(beside.offenseKey);
    if (beside && beside.lookup === "described" && (!attendance || besideReadsAttendance(rest))) return { ...beside, besideOther: true };
  }
  const policyReading = readCaPolicy(secondRequestOwnAccountEnabled() ? currentFormRequestText(text) : text);
  // A missed meeting reads as Attendance; the manual still says where (see `groundMissedEvent` below).
  if (policyReading.stated !== null && !(policyReading.stated === "attendance" && policyReading.missedEvent)) return null;
  const named = namedPolicies(secondRequestOwnAccountEnabled() ? currentFormRequestText(text) : text);
  const chunksOf = async (): Promise<readonly ManualChunk[] | null> => {
    try {
      return (await input.policyManual?.()) ?? null;
    } catch {
      return null;
    }
  };
  /*
   * NO POLICY NAMED: the section the account describes, if exactly one
   * heading of the manual answers it and the manual titles it a Policy —
   * "talking on her cell phone" is the Cell Phone/Smart Watch Policy
   * (District Manager feedback, 21 Oct 2026). Said only where found;
   * otherwise nothing, as before.
   */
  if (named.length === 0) {
    /*
     * A MEETING NOT ATTENDED: the section the manual puts it under, with the
     * sentence that says so (District Manager feedback, 21 Oct 2026). Where
     * the manual says nothing it is still Attendance, as the reading says.
     */
    const reading = policyReading;
    if (reading.missedEvent) {
      const grounded = groundMissedEvent({ reading, chunks: await chunksOf() });
      return grounded.ok
        ? {
            phrase: missedEventPhrase(reading.missedEvent),
            lookup: "described",
            heading: grounded.section.heading,
            page: grounded.section.page,
            offenseKey: MISSED_EVENT_OFFENSE,
            ...(grounded.anchor ? { anchor: grounded.anchor } : {}),
            ...(grounded.anchorSection
              ? { anchorHeading: grounded.anchorSection.heading, anchorPage: grounded.anchorSection.page }
              : {}),
          }
        : null;
    }
    if (!mayDescribeSection(text)) return null;
    const chunks = await chunksOf();
    const described = describedManualSection({ text, chunks });
    if (described) {
      return {
        phrase: described.phrase,
        lookup: "described",
        heading: described.section.heading,
        page: described.section.page,
        offenseKey: described.offenseKey,
      };
    }
    /* Described as more than one Policy section: the manager is asked which. */
    const choices = describedManualChoices({ text, chunks });
    return choices
      ? {
          phrase: choices[0]!.phrase,
          lookup: "choose",
          choices: choices.map((choice) => ({ heading: choice.section.heading, page: choice.section.page })),
        }
      : null;
  }
  const phrase = named[named.length - 1]!.phrase;
  const chunks = await chunksOf();
  if (!chunks || chunks.length === 0) return { phrase, lookup: "unknown" };
  const found = namedManualSection({ text, chunks });
  return found
    ? { phrase: found.phrase, lookup: "found", heading: found.section.heading, page: found.section.page, offenseKey: found.offenseKey }
    : { phrase, lookup: "missing" };
}

/** The cited section, marked where its manual is not confirmed as the approved one. */
async function withManualIdentity(named: NamedPolicyReading | null, input: ProposalTurn): Promise<NamedPolicyReading | null> {
  if (!named || (named.lookup !== "found" && named.lookup !== "described")) return named;
  let identity: { readonly title: string; readonly confirmed: boolean } | null = null;
  try {
    identity = (await input.policyManualIdentity?.()) ?? null;
  } catch {
    identity = null;
  }
  return identity && !identity.confirmed ? { ...named, unconfirmedManual: identity.title } : named;
}

function proposalContent(
  proposal: ChatFormProposal,
  context: ManagerContext,
  match: TemplateSummary,
  today: string,
  extra: {
    readonly namedPolicy?: NamedPolicyReading | null;
    readonly priorOnFile?: PriorFormsReading;
    readonly payrollAmountAsked?: boolean;
  } = {},
): string {
  /*
   * ==========================================================================
   * THE RESIGNATION/EXIT FORM — WHAT WAS FILLED, WHAT WAS LEFT, WHAT IS ASKED
   * ==========================================================================
   *
   * The same three openings the other intakes have, read with the exit form's
   * own reader. The facts are the ones the drafting route will derive from the
   * same manager turns, so the list a manager reads here is the list the form
   * comes back with. See `lib/forms/exit-intake.ts`.
   */
  if (isExitForm(match)) {
    const facts = readExitFacts(context.text, today);
    const details = readExitDetails(context.text, today, facts);
    if (proposal.status === "needs_employee") {
      if (
        asksToBeGuided(context.text) ||
        exitNothingSupplied({
          facts,
          details,
          employeeKnown: false,
          jobTitleKnown: proposal.employeeRole !== null,
        })
      ) {
        return exitIntakeRequest(proposal.templateName);
      }
      const employee = resolveEmployee(context);
      return exitEmployeeQuestion(
        proposal.templateName,
        employee.kind === "ambiguous" ? employee.candidates : [],
      );
    }
    const ready = exitReady({ proposal, facts, details });
    return proposal.status === "needs_location"
      ? `${locationQuestion(proposal)}\n\n${ready}`
      : ready;
  }

  /*
   * ==========================================================================
   * WHICH OPENING A MANAGER GETS DEPENDS ON WHETHER THEY HAVE SAID ANYTHING
   * ==========================================================================
   *
   * There are two ways to arrive here and they want opposite answers.
   *
   * THEY DESCRIBED SOMETHING. "Create a corrective action for Sarah. She wore
   * a mini skirt today." has already given who, what and when, and answering
   * that with a numbered list of seven is slower than the paperwork this
   * feature replaced. It also asks for things the FORM collects better than a
   * chat does: the warning level is a pair of tick boxes, the prior action is a
   * field, the job title is not on the document at all. So: draft it, name what
   * is still open, ask for none of it.
   *
   * THEY CLICKED THE CARD. The picker sends `formRequestPhrase(name)` — "Create
   * a Corrective Action Form from this conversation." — and that is a manager
   * who has said nothing at all. Drafting from nothing is not possible and
   * asking one question at a time is the interrogation nobody wants, so this is
   * where the intake belongs: the seven details, in the order the business
   * already asks them, and then the form.
   *
   * `nothingSupplied` IS THE TEST, and it is deliberately about what the
   * MANAGER SAID rather than about what is known: the salon comes from the
   * authenticated account, so counting it would mean the intake never appeared
   * for the people who actually use this product.
   */
  /*
   * ==========================================================================
   * THE EPP INTAKE — THE SAME TWO OPENINGS, FOR A DIFFERENT DOCUMENT
   * ==========================================================================
   *
   * Identical shape to the corrective-action branch below, because the two
   * situations are identical: a manager who has DESCRIBED something wants it
   * drafted, and a manager who has clicked the card has said nothing and needs
   * the questions. What differs is which questions, and that lives in
   * `epp-intake.ts`.
   *
   * WHAT IS NOT ASKED FOR IS THE POINT. The reading runs over the manager's own
   * turns, so "Jessica is an SDIT at Lincoln South, great with clients, late
   * several times this month" arrives having answered five of the eleven — and
   * only the rest are chased.
   */
  if (isPerformancePlan(match)) {
    /*
     * WHICH PLAN'S QUESTIONS, off the key the library already resolved. The
     * TSD Management Performance Plan asks eight and names five metrics; the
     * SDIT plan asks eleven and names three. Neither list is chosen here —
     * this passes the template's own key and `epp-intake.ts` answers.
     */
    const plan = eppIntakePlan(match.key);
    const intake = readEppIntake({
      text: context.text,
      employeeKnown: proposal.employeeName !== null,
      salonSettled:
        proposal.locationResolution === "resolved" ||
        proposal.locationResolution === "not_applicable",
      plan,
    });

    if (intake.nothingSupplied || asksToBeGuided(context.text)) {
      return eppIntakeRequest({
        formName: proposal.templateName,
        /*
         * ONLY WHAT IS STILL OPEN. The salon the account settles, and anything
         * the manager's words already answer, are not asked again.
         */
        items: intake.missing,
        opening: true,
        today: todayInWords(),
        plan,
      });
    }

    if (proposal.status === "needs_employee") {
      return eppEmployeeQuestion(proposal.templateName, context);
    }

    if (proposal.status !== "needs_location") {
      return eppReady(proposal, intake, plan);
    }
  }

  if (isCorrectiveActionForm(match)) {
    const intake = readCorrectiveActionIntake({
      text: context.text,
      employeeKnown: proposal.employeeName !== null,
      salonSettled:
        proposal.locationResolution === "resolved" ||
        proposal.locationResolution === "not_applicable",
      payrollDeduct: proposal.payrollDeduct ?? null,
      asksPayrollDeduct: asksPayrollDeduct(match),
    });

    /*
     * THE SEVEN. A manager who has told us nothing beyond naming the form, and
     * a manager who explicitly asked to be walked through it, get the same
     * opening — there is nothing to draft from in the first case and nothing
     * they want drafted in the second.
     */
    if (intake.nothingSupplied || asksToBeGuided(context.text)) {
      return correctiveActionIntakeRequest({
        formName: proposal.templateName,
        /*
         * ONLY WHAT IS STILL OPEN, in the business's order and wording. The
         * salon is not asked for when the account or a salon the manager named
         * inside their assignment already settles it — see `proposeLocation`.
         */
        items: intake.missing,
        opening: true,
        today: todayInWords(),
      });
    }

    /*
     * THE ONE GENUINELY BLOCKING FACT. Everything else on this form can be
     * left unresolved for the manager to set; the employee cannot, because
     * the wrong name on somebody's file is the failure nothing downstream can
     * undo. `resolveEmployee` is re-read rather than carried on the proposal
     * so the CANDIDATES survive: where the manager named two people, naming
     * them back is one short question, and "tell me their name" to somebody
     * who just gave two names is the assistant not listening.
     */
    if (proposal.status === "needs_employee") {
      return correctiveActionEmployeeQuestion(proposal.templateName, context);
    }

    /*
     * OTHERWISE, DRAFT IT. What is still unknown is NAMED, never asked for:
     * the manager should see that the warning level is theirs to tick without
     * being stopped for it.
     */
    if (proposal.status !== "needs_location") {
      const cardText = secondRequestOwnAccountEnabled() ? currentFormRequestText(context.text) : context.text;
      /*
       * OTHER_BESIDE_DESCRIBED_ENABLED (QA's ruling (b), 14 Nov 2026): lateness beside a cleaning duty ("she was late on
       * 11/3/26 and did not do the sanitation") is read from the account without the duty, so the card says Attendance
       * as it would alone, with Other said beside it. A section the manual describes is handled by `namedPolicyFor`.
       */
      const rest = extra.namedPolicy?.lookup === "described" && extra.namedPolicy.besideOther ? null : withoutCleaningDuty(cardText);
      const restReading = rest !== null ? readCaPolicy(rest) : null;
      const restAttendance = restReading && (restReading.stated === "attendance" || restReading.readFromApp === "attendance");
      const beside =
        restReading && (restReading.stated !== null || restReading.readFromApp) && (!restAttendance || besideReadsAttendance(rest!)) ? restReading : null;
      return correctiveActionReady(
        proposal,
        intake,
        asksPayrollDeduct(match),
        beside ?? readCaPolicy(cardText),
        statedPriorActions(context.text, today),
        extra.namedPolicy ?? null,
        extra.priorOnFile ?? NO_PRIOR_FORMS,
        extra.payrollAmountAsked === true,
        beside !== null,
      );
    }
  }

  /*
   * SHORT AND OPERATIONAL. The card below is the artifact; a long prose preamble
   * above it competes with the thing the manager is meant to read, and the
   * version that wrote out a whole pseudo-form is what this phase removed.
   */
  const lines: string[] = [`Here is what I would put on a **${proposal.templateName}**.`, ""];

  if (proposal.status === "needs_employee") {
    lines.push(openingQuestions(proposal, context));
  } else if (proposal.status === "needs_location") {
    lines.push(locationQuestion(proposal));
    if (proposal.awaitingIncident) lines.push("", NO_INCIDENT_NOTE);
    // No salon yet, so nothing on file is verified: say what is there and the rule (QA F-11).
    const possibleNote = isCorrectiveActionForm(match)
      ? possibleOnFileNote(proposal, extra.priorOnFile ?? NO_PRIOR_FORMS, statedPriorActions(context.text, today))
      : null;
    if (possibleNote) lines.push("", possibleNote);
  } else {
    lines.push(
      `Everything I need is here, drawn from ${context.messages.length === 1 ? "your message" : "your messages"} above.`,
    );
  }

  /*
   * ==========================================================================
   * THE ESCAPE COPY IS GONE FOR THE PATH THAT NO LONGER NEEDS IT
   * ==========================================================================
   *
   * Phase 2 ended every proposal with "To file a form today, use Create a
   * Form." That was honest then, because nothing in chat could create one.
   *
   * It is the opposite of the requirement now. Marissa's whole ask is that the
   * manager never leaves the conversation: sending them to the standalone
   * builder from the one card that can create the form inline would be the
   * feature arguing against itself.
   *
   * IT STAYS EVERYWHERE ELSE, because everywhere else it is still true. A
   * proposal that is missing the employee, cannot verify a salon, or names a
   * template the inline editor does not support yet has no create action — and
   * a manager who needs that form today still needs somewhere to go.
   */
  if (proposal.status !== "needs_employee") {
    lines.push("");
    if (proposal.supportsInlineDraft) {
      /*
       * ACCURATE ABOUT THE SALON, because for a global actor there is not one and
       * saying "I have the salon" would be a small lie on the one card a manager
       * checks before filing an HR record.
       */
      /*
       * A TEAM-WIDE FORM HAS NO EMPLOYEE, and saying "I have the employee"
       * on it would be the card misdescribing itself.
       */
      const who = proposal.subject === "team" ? "This one is for the whole team" : "I have the employee";
      lines.push(
        proposal.locationResolution === "not_applicable"
          ? `${who}. Your account covers every salon, so this form won't name one. Create the draft here when you're ready and edit it below — nothing is saved to anyone's file until you do.`
          : `${who}${proposal.subject === "team" ? ", and I have the salon" : " and the salon"}. Create the draft here when you're ready, and edit it below — nothing is saved to anyone's file until you do.`,
      );
    } else if (
      proposal.status === "needs_location" &&
      proposal.locationResolution === "needs_selection" &&
      supportsInlineDraft(match.key, match.currentVersion?.variants ?? [])
    ) {
      /*
       * ONLY THE SALON IS MISSING, AND THE FORM CAN BE CREATED HERE ONCE IT IS
       * SET. "I can't create this one in chat yet" was printed here too, beside
       * the salon picker that does exactly that — a district manager read it as
       * Sunny no longer knowing what a Coaching Form was.
       */
      lines.push(
        proposal.authorizedLocationIds.length > 0
          ? "**Nothing has been created yet.** Choose the salon below, or tell me which one, and you can create the draft here."
          : "**Nothing has been created yet.** Tell me which salon, and you can create the draft here.",
      );
    } else {
      /*
       * THE SENTENCE THAT SAYS NO HR RECORD EXISTS YET.
       *
       * This branch briefly carried a second copy of the needs_employee
       * question. The effect on a Disciplinary Plan of Action — a template
       * refused inline because it has variants — was that the card said
       * "Everything I need is here", then immediately asked for the five
       * details it had just established, and never once said that nothing had
       * been filed. Both halves were wrong, and the missing half was the one
       * that matters: a manager reading a confident DPOA summary with no
       * disclaimer can reasonably conclude the form now exists on somebody's
       * record. It does not, and this is the only sentence that says so.
       */
      lines.push(
        "**Nothing has been created.** This is a proposal, not a form — I can't create this one in chat yet.",
      );
    }
  }

  return lines.join("\n");
}

/**
 * Today, as a manager reads a date.
 *
 * ONE FORMATTER FOR BOTH INTAKES, because the two numbered lists sit one
 * template apart and a manager who sees them on consecutive turns should not be
 * shown the same day written two ways.
 */
function todayInWords(): string {
  // Today in Central, never the server's clock (UTC, already tomorrow from about 6 PM Central). Audit, 28 Nov 2026.
  return new Date().toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: businessZone(),
  });
}

/**
 * The one question worth stopping for, and it is one question.
 *
 * NAMES THE CANDIDATES WHERE THERE ARE SOME. A manager who wrote two names has
 * given the assistant everything except which of them; answering "tell me
 * their name" is the assistant not having read the sentence. Where they named
 * nobody, it asks once and says nothing else.
 *
 * There is no employee directory in this product — `resolveEmployee` reads the
 * manager's OWN turns — so "three employees called Sarah" cannot arise here.
 * What can, and does, is two people named in one message.
 */
function correctiveActionEmployeeQuestion(
  templateName: string,
  context: ManagerContext,
): string {
  const employee = resolveEmployee(context);

  if (employee.kind === "ambiguous") {
    const names = employee.candidates.map((name) => `**${name}**`);
    return `Which of them is this **${templateName}** for — ${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}? Tell me and I'll draft it from what you've already described.`;
  }

  return `Who is this **${templateName}** for? Give me their name and I'll draft it from what you've told me — you can set the warning level and anything else on the form itself.`;
}

const NO_PRIOR_FORMS: PriorFormsReading = { attach: [], possible: [], identity: "none" };

/**
 * Same-name forms on file whose identity is not established (QA F-11): shown,
 * each with its salon from this app's own roster, and never added. The draft
 * route classifies with the same salon, so nothing listed here is written.
 */
function possibleOnFileNote(
  proposal: ChatFormProposal,
  reading: PriorFormsReading,
  priorActions: readonly string[],
): string | null {
  /*
   * THE FORMS ON FILE COULD NOT BE READ (audit, 28 Nov 2026): said plainly, never as "nothing on file", and the manager
   * is asked to check Prior actions (`priorFormsUncheckedLine`; the agent loop's propose_form says the same).
   */
  if (reading.unavailable) return priorFormsUncheckedLine(`**${proposal.employeeName}**`);
  const possible = reading.possible.filter(
    (form) => !priorActions.some((line) => line.includes(signedDate(form.formDate))),
  );
  if (possible.length === 0) return null;
  const where = (form: PriorFormOnFile) =>
    form.locationName ?? (form.locationId ? salonById(form.locationId)?.name : null) ?? "no salon";
  const one = possible.length === 1;
  return `**Possibly on file — not added:** ${possible.map((form) => `${form.line} (${where(form)})`).join("; ")}. ${POSSIBLE_REASON[reading.identity] ?? "I can't confirm these are this employee's"}, so I won't put ${one ? "it" : "them"} on the form. If ${one ? "it is" : "any are"} ${proposal.employeeName}'s, add ${one ? "it" : "them"} under prior coaching and corrective action yourself.`;
}

/** Why a same-name form on file is only a possible match (`classifyPriorForms`). */
const POSSIBLE_REASON: Partial<Record<PriorFormsReading["identity"], string>> = {
  other_locations: "The same name is on file at more than one salon, so I can't confirm these are this employee's",
  no_form_location: "This form has no salon yet, and they're added only when they're at the form's own salon",
  single_word_name: "Only a first name was given, so I can't confirm these are this employee's",
  incomplete: "The record is too long to read in full, so I can't confirm these are this employee's",
};

/**
 * The prose beside a Corrective Action Form that is ready to be created.
 *
 * IT NAMES WHAT IS UNRESOLVED AND ASKS FOR NONE OF IT. That distinction is the
 * whole change: a manager who has not said whether this is verbal or written
 * should see that the tick boxes are theirs, not be stopped and asked. The
 * form has controls for every one of these; the chat does not.
 *
 * The job title is never mentioned, because the document has no field for it.
 */
function correctiveActionReady(
  proposal: ChatFormProposal,
  intake: IntakeReading,
  asksPayroll: boolean,
  policy: CaPolicyReading,
  priorActions: readonly string[] = [],
  namedPolicy: NamedPolicyReading | null = null,
  priorOnFile: PriorFormsReading = NO_PRIOR_FORMS,
  payrollAmountAsked = false,
  besideOther = false,
): string {
  // A step the manager already dated is theirs; the record adds only the rest.
  const notStated = (form: PriorFormOnFile) => !priorActions.some((line) => line.includes(signedDate(form.formDate)));
  const onFile = priorOnFile.attach.filter(notStated);

  const outstanding = intake.missingRequired
    .filter(
      (item) =>
        (item.key === "warning_level" && !proposal.warningLevel) ||
        (item.key === "previous_action" && priorActions.length === 0 && onFile.length === 0),
    )
    .map((item) =>
      item.key === "warning_level" ? "the verbal/written warning level" : "any prior coaching or corrective action",
    );

  const lines = proposal.awaitingIncident
    ? [`I can create a **${proposal.templateName}** for **${proposal.employeeName}**.`, "", NO_INCIDENT_NOTE]
    : [
        `I'll draft a **${proposal.templateName}** for **${proposal.employeeName}** from what you've described, and check the applicable company policy before anything policy-related goes on it.`,
      ];

  /*
   * THE POLICY, SUGGESTED OR ASKED — never left silently to the drafting
   * model's offense box. A missed deadline, unfinished assigned work, Woven
   * items not completed or a direction not followed reads as the Standards of
   * Conduct, and is named here for the manager to change; the draft applies
   * it only where the current manual's section supports it. An account that
   * also reads as attendance or a target is a question. See `ca-policy.ts`.
   */
  const ownPolicyLine = caPolicyProposalLine(policy, namedPolicy);
  // OTHER_BESIDE_DESCRIBED_ENABLED: the offense read beside a cleaning duty, with Other said beside it.
  const policyLine = ownPolicyLine && besideOther ? `${ownPolicyLine} ${OTHER_BESIDE_NOTE}` : ownPolicyLine;
  if (policyLine) lines.push("", policyLine);
  const sourceLine = policyLine ? unconfirmedManualLine(namedPolicy) : null;
  if (sourceLine) lines.push("", sourceLine);

  /*
   * THE LEVEL THE MANAGER STATED, READ BACK. It is ticked on the form as their
   * statement, so they see it here first and can change it (District Manager
   * feedback, 21 Oct 2026: "create verbal CA for …" was answered "I won't
   * guess at it").
   */
  if (proposal.warningLevel) {
    lines.push(
      "",
      `**Type of Warning:** ${proposal.warningLevel === "verbal" ? "Verbal Warning" : "Written Warning"}, as you said — I'll tick it on the form. Tell me if that should change.`,
    );
  }

  /*
   * THE HISTORY THE MANAGER GAVE, READ BACK as it will be listed on the form —
   * "previous coaching was jba policy manual 1-1-26" is the prior-actions
   * line, and the form's date is not that coaching's (District Manager
   * feedback, 21 Oct 2026). See `statedPriorActions`.
   */
  if (priorActions.length > 0) {
    lines.push(
      "",
      `**Prior actions:** ${priorActions.join("; ")}, as you said. I'll list ${priorActions.length === 1 ? "it" : "them"} on the form — tell me if that should change.`,
    );
  }

  /*
   * THE HISTORY ALREADY ON FILE, READ BACK BEFORE IT GOES ON THE FORM. District
   * Manager feedback, 21 Oct 2026: the employee's earlier Coaching Form and
   * Verbal CA were in Form Monitoring, and the manager had to type them again.
   * They are listed by the draft (`prior-forms.ts`); naming them here is the
   * manager's chance to say one should not count.
   */
  if (onFile.length > 0) {
    lines.push(
      "",
      `**On file in Form Monitoring for ${proposal.employeeName}:** ${onFile.map((form) => form.line).join("; ")}. I'll list ${onFile.length === 1 ? "it" : "them"} under prior coaching and corrective action on the form — remove any that shouldn't count.`,
    );
  }
  const possibleNote = possibleOnFileNote(proposal, priorOnFile, priorActions);
  if (possibleNote) lines.push("", possibleNote);

  if (outstanding.length > 0) {
    lines.push(
      "",
      `You'll set ${outstanding.join(" and ")} on the form — I won't guess at ${outstanding.length === 1 ? "it" : "them"}.`,
    );
  }

  /*
   * ==========================================================================
   * "IS PAYROLL DEDUCT APPLICABLE?" IS ASKED, NOT NAMED
   * ==========================================================================
   *
   * Unlike the warning level, this one is put to the manager as a question,
   * because Operations asked for it to be collected with the form's details.
   * It still holds nothing up — the card can be created and the boxes ticked
   * on the form — and it is never answered for them. Once answered it is
   * read back, so a wrong answer is caught here rather than on the PDF.
   */
  // A published version that predates the question has nothing to ask or read back.
  if (asksPayroll && (proposal.payrollDeduct === "yes" || proposal.payrollDeduct === "no")) {
    lines.push(
      "",
      `${PAYROLL_DEDUCT_LABEL} **${proposal.payrollDeduct === "yes" ? "Yes" : "No"}** — tell me if that should change.`,
    );
  } else if (asksPayroll) {
    lines.push(
      "",
      `One more question: **${PAYROLL_DEDUCT_LABEL}** Yes or No? Tell me here, or tick it on the form — I won't answer it for you.`,
    );
  }

  /*
   * THE AMOUNT, ASKED ONCE, AND ONLY AFTER A YES. It does not hold the card.
   * A figure they already gave is read back. A policy quotation is not one.
   * Asked once: a later turn that still has no figure does not ask again.
   */
  if (payrollAmountFieldEnabled() && asksPayroll && proposal.payrollDeduct === "yes") {
    if (proposal.payrollDeductAmount) {
      lines.push(
        "",
        `**${PAYROLL_AMOUNT_LABEL}** **${proposal.payrollDeductAmount}** — tell me if that should change.`,
      );
    } else if (!payrollAmountAsked) {
      lines.push("", PAYROLL_AMOUNT_QUESTION);
    }
  }

  lines.push("");
  lines.push(
    proposal.supportsInlineDraft
      ? proposal.locationResolution === "not_applicable"
        ? "Your account covers every salon, so this form won't name one. Create the draft here when you're ready and edit it below — nothing is saved to anyone's file until you do."
        : "Create the draft here when you're ready, and edit it below — nothing is saved to anyone's file until you do."
      : "**Nothing has been created.** This is a proposal, not a form — I can't create this one in chat yet.",
  );

  return lines.join("\n");
}

/**
 * Who the plan is for — one question, and it names the candidates if there are
 * some. Same rule as the corrective-action question above: a manager who wrote
 * two names has told us everything except which of them.
 */
function eppEmployeeQuestion(templateName: string, context: ManagerContext): string {
  const employee = resolveEmployee(context);

  if (employee.kind === "ambiguous") {
    const names = employee.candidates.map((name) => `**${name}**`);
    return `Which of them is this **${templateName}** for — ${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}? Tell me and I'll draft it from what you've already described.`;
  }

  return `Who is this **${templateName}** for? Give me their name and I'll draft it from what you've told me.`;
}

/**
 * The prose beside a performance plan that is ready to be created.
 *
 * IT NAMES WHAT IS STILL OPEN AND ASKS FOR NONE OF IT — the same rule the
 * corrective-action card follows, and it matters more here. The productivity
 * figures and the seven expectation marks are things a manager may not have to
 * hand, and stopping the EPP for them is exactly the friction this workflow
 * exists to remove: they are controls ON THE FORM, blank until somebody fills
 * them, and the review conversation is when that happens.
 */
function eppReady(
  proposal: ChatFormProposal,
  intake: EppIntakeReading,
  plan: EppIntakePlan,
): string {
  const outstanding = intake.missing
    .filter((item) =>
      ["employee_productivity", "salon_productivity", "expectations_success", "expectations_improvement"].includes(
        item.key,
      ),
    )
    .map((item) =>
      item.key === "employee_productivity"
        ? /*
           * WHOSE NUMBERS. "The employee's" on the SDIT plan and "the
           * manager's" on the TSD one, because the TSD plan's own pages call
           * its subject the manager and a card that called them the employee
           * would be the role drift this work was told to keep out.
           */
          `the ${plan.subject}'s productivity numbers`
        : item.key === "salon_productivity"
          ? "the salon's productivity numbers"
          : "the seven expectation marks",
    );
  const named = [...new Set(outstanding)];

  const lines = [
    `I'll draft a **${proposal.templateName}** for **${proposal.employeeName}** from what you've described, and check the applicable JB & Associates policy before anything policy-related goes on it.`,
  ];

  if (named.length > 0) {
    lines.push(
      "",
      `You'll set ${named.join(" and ")} on the form — I won't guess at ${named.length === 1 ? "it" : "them"}, and they don't hold the plan up.`,
    );
  }

  lines.push("");
  lines.push(
    proposal.supportsInlineDraft
      ? proposal.locationResolution === "not_applicable"
        ? "Your account covers every salon, so this form won't name one. Create the draft here when you're ready and edit it below — nothing is saved to anyone's file until you do."
        : "Create the draft here when you're ready, and edit it below — nothing is saved to anyone's file until you do."
      : "**Nothing has been created.** This is a proposal, not a form — I can't create this one in chat yet.",
  );

  return lines.join("\n");
}

/**
 * The opening ask for the forms without an intake of their own, listing only
 * what is actually missing.
 *
 * The employee is always on it — this is reached only when nobody has been
 * named. The salon is on it only while the manager has a real choice to make;
 * a salon the account settles, or one they cannot file against at all, is not
 * a question they can usefully answer. The date, the account of what happened
 * and the job title drop off as soon as their words supply them.
 */
function openingQuestions(proposal: ChatFormProposal, context: ManagerContext): string {
  /*
   * TWO PEOPLE NAMED IS ONE SHORT QUESTION. Found in production QA:
   * "coaching form for Avery Testperson and Jordan Testperson" got the generic
   * "the employee's full name" list, to a manager who had just given two.
   */
  const employee = resolveEmployee(context);
  if (employee.kind === "ambiguous") {
    const names = employee.candidates.map((name) => `**${name}**`);
    return `Which of them is this **${proposal.templateName}** for — ${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}?`;
  }
  // NAME_QUESTION_ONLY_ENABLED (Pau, 26 Oct 2026): one plain question for the name, never a list.
  if (nameQuestionOnlyEnabled()) return "Who is this form for? Tell me the employee's full name.";
  const coaching = COACHING_TEMPLATES.has(proposal.templateKey);
  /*
   * A COACHING FORM MAY BE FOR THE WHOLE TEAM, and the question says so, so a
   * manager setting a salon-wide expectation is not made to pick one person.
   */
  const asks = [
    allowsTeamSubject(proposal.templateKey)
      ? "The employee's full name — or tell me it's for the whole team."
      : "The employee's full name.",
  ];
  if (proposal.locationResolution === "needs_selection") {
    asks.push("Which of your salons this is about.");
  }
  if (!proposal.formDate) {
    asks.push(`The date for the form (if you say "today," I'll use ${todayInWords()}).`);
  }
  if (!describesIncident(context.text)) {
    /*
     * COACHING IS NOT ALWAYS A CONCERN. Training, expectation-setting and
     * recognition are coaching too, and asking for "the performance concern"
     * tells the manager every coaching form is a problem being written up.
     */
    asks.push(
      coaching
        ? "What the coaching covers — what you observed, or the training, expectation or feedback you're giving."
        : "A description of the performance concern or observed behavior.",
    );
  }
  if (!proposal.employeeRole) {
    asks.push("The employee's job title (optional but helpful).");
  }

  if (asks.length === 1) return "Who is this form for? Tell me the employee's full name.";
  const numbered = asks.map((ask, index) => `${index + 1}. ${ask}`).join("\n");
  return `To draft a form, I'll need a few details first:\n\n${numbered}\n\nCould you please provide these?`;
}

function locationQuestion(proposal: ChatFormProposal): string {
  if (proposal.locationResolution === "needs_selection" && proposal.namedLocationOutOfScope) {
    /*
     * THEY NAMED A SALON THAT IS NOT THEIRS. Neither it nor their own salon is
     * filled in: one would file outside their assignment, the other would
     * quietly overrule what they said.
     */
    return `**${proposal.namedLocationOutOfScope}** isn't a salon on your assignment, so I can't file a form against it. Which of your salons is this about?`;
  }
  if (proposal.locationResolution === "needs_selection") {
    // Deliberately says nothing about HOW MANY salons the actor covers: this
    // branch is reached both by a manager assigned to several and by a global
    // actor whose salons cannot be enumerated at all.
    return "I won't choose which salon this belongs to. Which salon is this about?";
  }
  return "I can't confirm which salon this would be filed against, so the proposal has none. A form can only name a salon Ask Sunny can verify you're assigned to.";
}
