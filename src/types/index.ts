/**
 * Ask Sunny — domain types.
 *
 * These describe the product's real domain, not the prototype's shortcuts.
 * Mock providers and seeded demo data both conform to these shapes, so
 * swapping a mock for a live service (Claude, Supabase, SharePoint, Power BI,
 * Google Business Profile) is an implementation change, not a type change.
 */

import type { SavedFeedback } from "@/lib/feedback/types";

/* ---------------------------------------------------------------- People --- */

/**
 * WHO SOMEBODY IS IN ASK SUNNY.
 *
 * `employee` is the frontline role — Ask Sunny, Knowledge Base, Videos, and
 * nothing else. It is listed FIRST because it is the least privileged and the
 * default for a new invitation: reading this list top to bottom is reading it
 * in order of access.
 *
 * `admin` is the CLIENT administrator, and is deliberately not `developer`.
 * They carry the same permissions today, and they are still different jobs:
 * one is the customer's own administrator, the other is internal build and
 * support. Labelling the developer role "Developer / Admin" left no way to name
 * the customer's administrator at all, which is what this splits apart.
 *
 * Mirrored by `public.app_user_role` in the database, and asserted against it.
 */
export type Role =
  | "employee"
  | "assistant_salon_director"
  | "salon_director"
  | "district_manager"
  | "regional_manager"
  | "admin"
  | "owner"
  | "developer";

export type ScopeLevel = "global" | "region" | "district" | "salon";

export interface AccessScope {
  /** Breadth of the assignment. */
  level: ScopeLevel;
  /** Primary area id — a location id, district id, or region id. */
  primaryAreaId: string | null;
  /**
   * "Also covers" — RMs and DMs frequently cover extra districts or regions
   * on top of their primary assignment.
   */
  alsoCoversAreaIds: string[];
}

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
  scope: AccessScope;
  /** Salon-level accounts sign in under the salon email. */
  isSalonAccount: boolean;
  active: boolean;
  avatarInitials: string;
  title: string;
  lastActiveAt: string;
  createdAt: string;
}

export interface Location {
  id: string;
  name: string;
  city: string;
  state: string;
  districtId: string;
  districtName: string;
  regionId: string;
  regionName: string;
}

/* ----------------------------------------------------------- Permissions --- */

export type Permission =
  | "ask_questions"
  | "create_coaching"
  | "view_daily_stats"
  | "create_coaching_form"
  | "create_corrective_action"
  | "create_epp"
  | "create_policy_review"
  /**
   * CREATE HIRING & INTERVIEW FORMS.
   *
   * Its own permission rather than a reuse of `create_coaching_form`, because
   * the two gate different records about different people: coaching documents
   * an employee, an interview form documents a CANDIDATE, and who may open one
   * is not automatically who may open the other. Splitting it now means the
   * client can answer that question without a migration later.
   */
  | "create_hiring_form"
  /**
   * CREATE THE RESIGNATION/EXIT FORM.
   *
   * Its own permission for the reason `create_hiring_form` is one: it gates a
   * different record — the paperwork for somebody leaving, with payroll and
   * rehire questions on it — and who may file that is a question the client
   * should be able to answer without a migration. Granted to exactly the roles
   * that can file a Corrective Action Form, so nobody's access widens.
   */
  | "create_exit_form"
  /**
   * CREATE DEMOTION AND POSITION TRANSFER FORMS.
   *
   * Its own permission for the same reason hiring and exit have one: these
   * record a change to somebody's employment rather than coaching them, and
   * who may open one is a decision the client may want to make separately. It also
   * keeps `create_corrective_action` carried by exactly one template, which is
   * how chat recognises the Corrective Action Form.
   */
  | "create_employment_change_form"
  | "view_form_monitoring"
  | "manage_form_templates"
  | "manage_form_records"
  /**
   * VIEW THE OVERVIEW DASHBOARD.
   *
   * New, and the reason it is new: `/` had no permission at all, so every role
   * including the frontline one could open the salon's performance summary. An
   * Employee has no business on it, and "hide the sidebar item" is not a
   * boundary — so the page needs a permission to check.
   */
  | "view_overview"
  /**
   * READ the knowledge base. Separate from `manage_knowledge`, which uploads,
   * deletes and reindexes: an Employee needs the first and must never have the
   * second, and one permission cannot express both.
   */
  | "view_knowledge"
  /** Open Manager Resources. Not for the frontline role. */
  | "view_manager_resources"
  /**
   * OPEN THE L10 MEETING LINK.
   *
   * Its own permission rather than a slice of `view_manager_resources`, because
   * the two answer different questions: Manager Resources is the page of
   * external tools every manager needs, and L10 is the leadership meeting app
   * the client asked to keep to administrators "for now". Folding it into the
   * page permission would mean taking the whole page away from Salon Directors
   * to restrict one tile on it.
   *
   * It is admin-only by ABSENCE from every manager grant, which is how the rest
   * of this matrix fails closed — see `ADMIN_ONLY_PERMISSIONS`.
   */
  | "view_l10_meetings"
  /**
   * REACH THE FORMS WORKSPACE AT ALL.
   *
   * This was the gate on `/forms/create`, which has since been removed: forms
   * are only created by chatting with Ask Sunny. It still decides whether Sunny
   * tells a role that it can create forms here; WHICH forms somebody may create
   * is still decided by the per-template permissions, which is where that
   * decision belongs.
   */
  | "view_forms_workspace"
  | "view_videos"
  | "manage_videos"
  /**
   * OPEN AI TRAINING — the JBA AI Training program's lessons, policy and best
   * practices, and submitting a response to a lesson. Every role holds it;
   * EDITING the program is the admin console roles' (`ADMIN_CONSOLE_ROLES`).
   */
  | "view_ai_training"
  | "view_reports"
  | "view_google_reviews"
  | "manage_knowledge"
  | "view_ai_usage"
  /**
   * VIEW ADOPTION ANALYTICS.
   *
   * Its own permission rather than a reuse of `view_ai_usage`, because the two
   * answer different questions about different subjects. AI Usage is spend — a
   * vendor bill. Analytics names every individual leader and how little they
   * have used the product, which is management information about PEOPLE. A role
   * that may see the invoice is not automatically a role that may see who is
   * bottom of the adoption table.
   */
  | "view_analytics"
  | "manage_users"
  | "manage_integrations";

export type PermissionMatrix = Record<Role, Permission[]>;

/* ------------------------------------------------------------- Knowledge --- */

export type KnowledgeCategory =
  | "policies_compliance"
  | "operations"
  | "training"
  | "leadership_coaching"
  | "sales_client_experience"
  | "reports_analytics"
  | "bonuses_compensation"
  | "safety"
  | "equipment_procedures"
  | "other";

export type DocumentStatus = "ready" | "processing" | "needs_review" | "failed" | "superseded";

/**
 * Where a document came from. Only `upload` is live in this phase — the other
 * three are the seams for SharePoint sync, Woven export, and system-seeded
 * demo content respectively.
 */
export type DocumentSource = "upload" | "sharepoint" | "woven" | "system";

export type DocumentFileType =
  | "pdf"
  | "docx"
  | "xlsx"
  | "txt"
  | "md"
  | "pptx"
  | "image"
  | "other";

export interface DocumentVersion {
  version: number;
  uploadedAt: string;
  uploadedBy: string;
  sizeBytes: number;
  note?: string;
}

export interface KnowledgeDocument {
  id: string;
  title: string;
  description: string;
  category: KnowledgeCategory;
  fileName: string;
  fileType: DocumentFileType;
  sizeBytes: number;
  /** Approximate extracted character count, shown in the library listing. */
  characterCount: number;
  status: DocumentStatus;
  source: DocumentSource;
  version: number;
  previousVersions: DocumentVersion[];
  uploadedBy: string;
  uploadedAt: string;
  updatedAt: string;
  /** True once the ingestion pipeline has chunked + embedded it. */
  indexed: boolean;
  /**
   * Why the last processing run failed, in words a manager can act on.
   * Present only when status is "failed". Never contains document text.
   */
  failureReason?: string;
  tags: string[];
  /** Present only for prototype uploads persisted to IndexedDB. */
  blobKey?: string;
}

/**
 * A retrieval unit. Not produced in this phase — the future ingestion pipeline
 * (extract -> chunk -> embed -> store) emits these and the retriever returns
 * them. Defined now so citation plumbing does not have to be rewritten.
 */
export interface KnowledgeChunk {
  id: string;
  documentId: string;
  content: string;
  /** Page or section label surfaced in the citation, e.g. "Page 14". */
  locator: string;
  embedding?: number[];
}

export interface SourceCitation {
  documentId: string;
  documentTitle: string;
  /** e.g. "Page 14" or "Coaching Standards". */
  locator: string;
  category: KnowledgeCategory;
  excerpt: string;
  /** 0–1. In this phase a mock keyword score. */
  relevance: number;
}

export interface SearchResult {
  chunkId: string;
  documentId: string;
  documentTitle: string;
  locator: string;
  content: string;
  score: number;
}

/* ---------------------------------------------------------------- Videos --- */

export type VideoCategory =
  | "sales"
  | "leadership"
  | "equipment"
  | "cleaning"
  | "troubleshooting"
  | "operations"
  | "training";

export type TranscriptStatus = "not_started" | "queued" | "ready" | "failed";

export interface VideoResource {
  id: string;
  title: string;
  description: string;
  category: VideoCategory;
  /** Seconds. */
  durationSeconds: number;
  uploadedBy: string;
  uploadedAt: string;
  /** Drives chat recommendations, exactly as in the reference platform. */
  equipment: string[];
  keywords: string[];
  tags: string[];
  /** Future capability — videos will be transcribed for retrieval. */
  transcriptStatus: TranscriptStatus;
  /**
   * Whether a playable file exists in the private `training-videos` bucket.
   *
   * OPTIONAL, AND ABSENT MEANS NO. Prototype-era records were created before
   * cloud video storage existed: their bytes went into the uploader's own
   * IndexedDB, which no other browser and no other device can read. Treating a
   * missing flag as "playable" would give every one of those records a player
   * that spins and fails, so the UI checks for `=== true`.
   */
  hasCloudAsset?: boolean;
  /** Transcript text. Present only when `transcriptStatus` is `ready`. */
  transcriptText?: string | null;
  /** Application-written failure wording. Never a provider's raw message. */
  transcriptErrorSafe?: string | null;
  /** Deterministic swatch pair for the placeholder thumbnail. */
  thumbnailTone: "sage" | "tan" | "blush" | "slate" | "gold";
  viewCount: number;
}

export type VideoActivityAction = "added" | "updated" | "deleted";

export interface VideoActivityEntry {
  id: string;
  action: VideoActivityAction;
  videoTitle: string;
  actor: string;
  at: string;
}

/* ------------------------------------------------------------------ Chat --- */

export type AnswerMode = "quick" | "standard" | "detailed";

export type ChatRole = "user" | "assistant";

export interface ChatMessage {
  id: string;
  role: ChatRole;
  content: string;
  createdAt: string;
  /**
   * FILES THE MANAGER ATTACHED TO THIS QUESTION, BY NAME. User messages only.
   *
   * Names and types, never the bytes: the file goes to the model with the turn that carried it and is not stored, here
   * or on the server (the DM L10 panel keeps none either). A later turn, or the chat reopened from history, tells the
   * model the file was attached and is no longer available (`features/chat/attachments.ts`).
   */
  attachments?: ChatAttachmentName[];
  /**
   * THE SERVER'S NAME FOR THE TURN THIS ASSISTANT MESSAGE ANSWERED.
   *
   * `id` above is the browser's — minted by `createId("msg")` and meaningful
   * only inside this browser's own IndexedDB. This one is the `activity_events`
   * row the server recorded the turn as, and the difference is what makes
   * feedback possible at all: a rating keyed to a browser-chosen id is a rating
   * anybody could claim to have left about anything.
   *
   * Assistant messages only, and absent on a turn whose activity insert did not
   * land (analytics is best-effort and must never fail an answer). No `turnId`
   * means no feedback panel — the honest outcome when there is nothing to
   * attach a rating to.
   */
  turnId?: string;
  /**
   * What THIS person said about this answer, once they have said it.
   *
   * Stored on the message so it survives a refresh, so a reopened thread shows
   * the words somebody already wrote instead of an empty form, and so the
   * "answer the last one before asking the next" rule can be evaluated against
   * the thread rather than against a component's own memory — which would
   * forget the moment the surface unmounted, and it unmounts every time a
   * manager changes a report filter.
   */
  feedback?: SavedFeedback;
  /**
   * WHO ASKED. User messages only, stamped when the question is sent.
   *
   * Chat history lives in this browser's IndexedDB, and a salon computer is
   * shared: everybody who signs in on it sees every thread it holds. Drawing
   * the signed-in person's initials beside every question put their initials
   * on questions somebody else asked. The avatar reads this instead.
   *
   * Browser-only. It is not in the sync metadata allowlist, so it never reaches
   * the server — an account's own conversations need no stamp to say whose
   * they are. Absent on turns from before it existed; see `askerFor`.
   */
  author?: ChatMessageAuthor;
  mode?: AnswerMode;
  citations?: SourceCitation[];
  recommendedVideoIds?: string[];
  /**
   * LEGACY, READ-ONLY. Never set on a new message.
   *
   * Conversations live in browser IndexedDB, so a manager can still open a
   * thread from before Phase 2 that carries one of these. The field stays on
   * the type so those stored messages deserialize and render as ordinary prose
   * instead of throwing — and `MessageBubble` no longer renders its
   * "Open in Create a Form" redirect for it. See `docs/chat-phase-2.md`.
   */
  formHandoff?: FormHandoff;
  /** Chips the user can click to continue a scripted flow. */
  followUpSuggestions?: string[];
  /**
   * Whether the knowledge base actually covered the question. Rendered as a
   * distinct state so "I do not have that" reads as an honest answer rather
   * than a failure — and so it is never mistaken for a grounded one.
   */
  coverage?: "grounded" | "insufficient" | "not_applicable";
  /**
   * What Sunny is offering to create. Rendered inline; creates nothing.
   *
   * This replaces `pendingFormTemplateId` / `pendingFormValues`, which
   * accumulated half-filled HR values in browser-local chat state and let a
   * missing fact become a demo fact on the next turn.
   */
  formProposal?: ChatFormProposal;
  /** A calendar reminder the chat proposed (propose_reminder): a card; nothing is saved until Add to calendar. */
  reminderProposal?: { title: string; date: string; time: string | null; visibility: "only_me" | "my_team" };
  /**
   * The form choices offered when the request named no form.
   *
   * Present INSTEAD of a proposal: an ambiguous request produces a question,
   * and a question has no template, no employee and no salon to propose.
   */
  formSelection?: ChatFormSelection;
  /**
   * The REAL form this turn created, once the manager confirmed the proposal.
   *
   * A POINTER, NOT A COPY — see `ChatFormInstanceRef`.
   */
  formInstanceRef?: ChatFormInstanceRef;
  /**
   * Set instead of `content` when the turn failed. The chat surface renders
   * this as a distinct, actionable state rather than as an answer — a failure
   * must never be mistaken for something Sunny said.
   */
  error?: ChatTurnError;
}

/**
 * ============================================================================
 * A POINTER TO A REAL FORM — NEVER A COPY OF ONE
 * ============================================================================
 *
 * ONCE THE INSTANCE EXISTS, POSTGRES IS THE SOURCE OF TRUTH. Chat lives in the
 * browser's IndexedDB; a form is an HR record that outlives the browser it was
 * created in, gets edited from Form Monitoring, gets finalized, and gets read by
 * people who were never in this conversation.
 *
 * So this carries an ID and nothing that can go stale against the server. No
 * field values, no checked options, no status, no follow-up date, no finalized
 * flag, no PDF path. Every render fetches the instance by id; a value shown in
 * chat is a value the server just returned.
 *
 * `templateName` is the single exception, and it is PRESENTATION ONLY — a label
 * so the collapsed card can say which form it points at before the fetch
 * resolves. Nothing decides anything from it.
 */
export interface ChatFormInstanceRef {
  /** The `form_instances` row. The only durable authority stored in chat. */
  instanceId: string;
  /** Which proposal became this form, for the audit trail a manager can read. */
  proposalId: string;
  /** Presentation only. The server's own name is used once the fetch lands. */
  templateName: string;
}

/** Who sent a user message, as the avatar beside it shows them. */
/** An attached file as a stored message keeps it: its name and type. */
export interface ChatAttachmentName {
  filename: string;
  mediaType: string;
}

export interface ChatMessageAuthor {
  userId: string;
  name: string;
  initials: string;
}

/** Why a chat turn failed, and what the manager can do about it. */
export interface ChatTurnError {
  kind:
    | "not_configured"
    | "unauthenticated"
    | "retrieval_failed"
    | "model_failed"
    | "rate_limited"
    | "bad_request"
    | "turn_unavailable"
    | "unknown";
  message: string;
  /** Environment variable NAMES that are unset. Never values. */
  missing?: string[];
  /** True when re-sending the same question is worth trying. */
  retryable: boolean;
  /** The question that failed, so the UI can offer to send it again. */
  question: string;
  /**
   * DIAGNOSTIC ONLY (30 Nov 2026 silent-failure scan): the HTTP status the failed request ended with and the
   * server's error code, stored with the error so a failure that never reached the server's own logs can still be
   * told apart afterwards. 503 with `model_failed` is a request that never arrived; 502 an unreadable or missing
   * reply; 500 with `internal` a server exception. Never shown, never a reason, never a question or an answer.
   */
  status?: number;
  code?: string;
}

export interface ChatConversation {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: ChatMessage[];
  /** Files attached to a conversation stay in context for its lifetime. */
  attachedDocumentIds: string[];
}

/**
 * ============================================================================
 * A FORM PROPOSAL — WHAT SUNNY IS OFFERING TO CREATE, AND WHAT IS STILL MISSING
 * ============================================================================
 *
 * THE PROPOSAL IS NOT THE HR RECORD. Nothing here is a form: there is no
 * template version, no instance id, no field values, no follow-up date, no
 * status and no signature. Those belong to `form_instances`, which is the one
 * source of truth, and none of them exist until a manager confirms.
 *
 * SO WHAT IS IT FOR? Showing the manager, before anything is written, exactly
 * which form Sunny matched, who it thinks the form is about, and which salon it
 * would be filed against — with anything it could not establish named as
 * missing rather than filled in with something plausible.
 *
 * `sourceMessageIds` IS THE DURABLE PART. It points at the manager's own turns
 * rather than copying them, so when a form is eventually drafted the authority
 * is what the manager actually said — not a summary of it, and never Sunny's
 * paraphrase of it.
 */
/**
 * ============================================================================
 * ONE FORM CHOICE, AS THE PICKER NEEDS IT
 * ============================================================================
 *
 * A projection of a published template row — key, name, description — and
 * nothing else. It carries no field configuration, no version, no permission
 * and no instance: choosing one sends a sentence back through the same
 * proposal flow a typed request goes through, where the key is resolved
 * against `form_templates` and the template's own `required_permission` is
 * applied again. Nothing here is authority.
 */
export interface ChatFormChoice {
  /** Resolved server-side against the published library on the next turn. */
  templateKey: string;
  templateName: string;
  /** The library's own description. Never written in a component. */
  description: string;
}

/**
 * ============================================================================
 * WHICH FORM? — ASKED WITHOUT EMPTYING THE LIBRARY INTO THE CONVERSATION
 * ============================================================================
 *
 * The honest answer to "create a form" is a question, and it was answered by
 * listing every form the manager may create — thirteen of them, in prose, in a
 * chat bubble. Correct and unreadable.
 *
 * So the choices travel as data: the everyday form offered on its own, the rest
 * collapsed behind a control. `primary` IS NOT A SELECTION. Nothing is created,
 * nothing is pinned, and no template is decided until the manager clicks — the
 * NO DEFAULT TEMPLATE rule is intact, and this is a suggestion of where most
 * people start, made visible rather than made for them.
 *
 * Built only from templates that survived the published-and-permitted filter,
 * so a form this person cannot create is never offered — not even collapsed.
 */
export interface ChatFormSelection {
  /** Shown immediately. Suggested, never selected. */
  primary: ChatFormChoice;
  /** Revealed by "See more forms", in the library's display order. */
  additional: ChatFormChoice[];
  /**
   * `roles` shows every choice at once, none of them recommended. Used when
   * the question is which role an offer letter is for.
   */
  layout?: "roles";
}

export interface ChatFormProposal {
  /** Identifies this proposal within the conversation. Not a form instance id. */
  /**
   * FOLLOW_UP_ANSWER_KEEPS_CREATE_ENABLED: the follow-up date the manager gave in chat for this card (YYYY-MM-DD), which
   * Create saves. Absent when none was given: never a default.
   */
  followUpDate?: string;
  proposalId: string;
  /** Validated against the published, active template library, server-side. */
  templateKey: string;
  templateName: string;
  /**
   * Whether this proposal can become a real form WITHOUT LEAVING CHAT.
   *
   * SERVER-DECIDED, and carried rather than inferred, so no chat component has
   * to know which templates inline creation supports. Phase 3 ships the Coaching
   * Form only; every other published template still proposes, and its card
   * offers no create action rather than a control that does nothing.
   *
   * It is a presentation hint and nothing more. `POST /api/forms/instances`
   * re-checks the template, its published version, the actor's permission and
   * the salon on every call, so a browser that flips this to `true` gains
   * exactly nothing.
   */
  supportsInlineDraft: boolean;
  /**
   * The reading of the document this proposal would pin, for a template that
   * prints as more than one.
   *
   * `null` for the twelve templates that declare no variants, and for those
   * the column has always held null. Set only where the published version
   * declares EXACTLY ONE reading — the SDIT EPP's, whose subject is an ASD
   * reviewed by a Training Salon Director — because a document with several
   * cannot be created from chat at all until something asks which. See
   * `lib/forms/inline-draft.ts`.
   *
   * A presentation hint like `supportsInlineDraft`: the create route
   * revalidates it against the pinned version.
   */
  variantKey: string | null;
  /** Null until the manager names one. Never inferred from an assistant turn. */
  employeeName: string | null;
  /**
   * A close Woven employee for the name the manager typed.
   *
   * Shown under the card as "Woven has Jane Doe". The card still uses the
   * typed spelling. Absent when the flag is off, the name is exact, or
   * nobody in Woven is close. Never a question and never a reason to wait.
   */
  wovenCloseMatch?: string | null;
  /**
   * The employee's job title, where the MANAGER stated it.
   *
   * "Jessica is an SDIT at Lincoln South" says it; nothing else does. It is
   * null whenever they did not, and it is never inferred from the template —
   * an SDIT EPP is frequently written for somebody whose title the manager
   * spells differently, and printing a guessed title on an employment record
   * is the class of default this whole path exists to refuse.
   */
  employeeRole: string | null;
  /**
   * The form's date (`YYYY-MM-DD`), where the MANAGER typed one — "9/11",
   * "Sep 11", "September 11, 2026". A month and day take the current year.
   *
   * Null when they gave none, or only "today", and the form keeps its default
   * of today. Optional because proposals already stored in a browser predate
   * it. The create route revalidates it, and the Date field stays editable.
   */
  formDate?: string | null;
  /**
   * The Corrective Action Form's "Is payroll deduct applicable?", where the
   * MANAGER answered it in the conversation. Null (or absent) when they have
   * not — it is never defaulted. Sent at creation, revalidated by the create
   * route against the pinned version, and written as the manager's statement.
   * See `lib/forms/payroll-deduct.ts`.
   */
  payrollDeduct?: "yes" | "no" | null;
  /**
   * The Corrective Action Form's "Payroll deduction amount", where the manager
   * stated a figure and payroll is Yes. Absent when they have not, when payroll
   * is not Yes, or when the amount field is off. Never a figure taken from a
   * policy. See `payrollAmountFromConversation`.
   */
  payrollDeductAmount?: string | null;
  /**
   * The Corrective Action Form's Type of Warning, where the MANAGER stated it
   * for this form — "create verbal CA for …", "… verbal. …". Null (or absent)
   * when they did not; never defaulted and never a termination or demotion.
   * Sent at creation and written as the manager's statement, only where the
   * pinned version offers that level. See `statedWarningLevel` in
   * `lib/forms/corrective-action-intake.ts`.
   */
  warningLevel?: "verbal" | "written" | null;
  /**
   * The agent loop only (QA's design, 15 Nov 2026): its model decided this Corrective Action is a termination and the
   * manager's words carry a termination word. Create is sent `warningLevel: "termination"` and ticks it only when the
   * conversation's user turns carry that word again, checked server-side (`lib/forms/termination-word.ts`).
   */
  loopTermination?: true;
  /**
   * The agent loop's exit card (a real manager's exit form, 20 Nov 2026): how the person left (a resignation_type option,
   * never the involuntary one), as the model read the manager's words, with the words it quoted. Create ticks it only
   * when that quote is in the chat's manager turns, checked server-side.
   */
  exitHow?: string;
  exitHowQuote?: string;
  /**
   * The agent loop's exit card (port of Ask Bubbles #1034, its QA's round 2, 22 Nov 2026, U22): the lines Create saves, as
   * the reply may read them back ("**<label>:** <value>"); a reply line under an exit field label that is not one of them
   * is handed back.
   */
  exitReadBack?: string[];
  /**
   * The agent loop's exit card (QA's Bubbles round 2, 22 Nov 2026, U26): How Employee Resigned as the model read it (one of
   * the line's own methods) and the manager's words for it. Create writes it only when the quote is in the chat's manager
   * turns and names that method, checked server-side.
   */
  exitMethod?: string;
  exitMethodQuote?: string;
  /** The agent loop's exit card (port of Ask Bubbles #1047, B6, 22 Nov 2026): Reason for Resignation in the manager's words, and their quote; Create checks it again. */
  exitReason?: string;
  exitReasonQuote?: string;
  /** The agent loop's card (QA's third review): Create never runs today's termination reader for it. */
  fromAgentLoop?: true;
  /** The agent loop's coaching card: the topic, in the manager's words, checked against their message (QA, 17 Nov 2026). */
  coachingTopic?: string;
  /**
   * STATED_PLAN_STEPS_ENABLED (Pau via QA, 20 Nov 2026, f062): the Action Plan steps the manager stated, in their words, each
   * checked against them (the loop's plan_steps or the intent reader's planSteps). Create adds them before the closing.
   */
  planSteps?: string[];
  /**
   * The agent loop's Corrective Action card: what the manager described for an attendance offense, kept on their quoted
   * words (QA's production audit, 20 Nov 2026, item 21). "absence" is a missed shift, never written up as lateness.
   */
  attendanceKind?: "absence" | "lateness" | "left_early" | "both";
  /**
   * The agent loop's card (PR 2, the card record): the latest earlier card in this chat was another person's, and it
   * stays creatable (`isProposalSuperseded`). Set from the server's card record, by roster id, never from reply text.
   */
  earlierCardKept?: true;
  /**
   * The Corrective Action Form's prior-actions line, in the manager's words
   * ("prior = manual ack 9/01"). Optional so older proposals still read.
   */
  priorActions?: string | null;
  /**
   * Values read from this template's own fields (the MSB CA's coachings, prior
   * CAs and scores). Create writes a value only when that field is on the form.
   */
  templateFieldValues?: Record<string, string>;
  /** Checkbox groups read the same way (None in the last 3 months). */
  templateChecked?: Record<string, string[]>;
  /**
   * The agent loop's Corrective Action card could not read this person's forms on file (audit, 28 Nov 2026): Create
   * never writes "N/A" into Prior actions for it, and the box is left for the manager to check.
   */
  priorFormsUnread?: true;
  /**
   * The policy the card cites, as its "**Policy:**" line reads after the label ("Late Opening Policy, JBA Policy
   * Manual p.15"). Set by the agent loop's propose_form, whose reply is the model's own words: Create sends this
   * card's policy, not whatever the reply's text says (`cardPolicyFor`). Optional; older cards read the reply.
   */
  policyLine?: string | null;
  /**
   * A time the manager labelled ("time 10:20"). A bare "10-20" is 20 October,
   * not a time.
   */
  incidentTime?: string | null;
  /**
   * What happened, in the manager's words. Optional so older proposals still
   * read. The create path can file it on the observation when that field exists.
   */
  issue?: string | null;
  /** Null unless the authenticated scope proves exactly one salon. */
  locationId: string | null;
  /**
   * Display name for the resolved salon, when one is available.
   *
   * Absent today: there is no salon roster to resolve a name from an id, and
   * inventing one would put a fictional salon in front of a manager about to
   * file a disciplinary record. See `docs/chat-phase-2.md`.
   */
  locationName: string | null;
  locationResolution: "resolved" | "needs_selection" | "not_applicable" | "unavailable";
  /**
   * Salon ids this actor is assigned to, when there is more than one.
   *
   * Their OWN assignment, echoed back so the card can offer a choice rather
   * than a dead end. Ids, not names: there is no salon roster, and the only
   * source of a display name in this app is seeded demo data. Whatever comes
   * back is re-authorized against the scope by `POST /api/forms/instances`, so
   * an edited list buys nothing.
   */
  authorizedLocationIds: string[];
  /**
   * A salon the manager NAMED that their scope does not cover, by its roster
   * name — set only when nothing they named is theirs. It is never filed
   * against; it is why the card asks which of their own salons this is.
   * Optional so conversations stored before it existed still read.
   */
  namedLocationOutOfScope?: string | null;
  /**
   * What is still needed. `ready` means nothing is — NOT that anything exists.
   *
   * There is no "needs_template" state, because a proposal without a validated
   * template is not a proposal: when Sunny cannot tell which form was asked
   * for, or the library does not publish it, the turn carries a question and no
   * proposal at all rather than a card with an empty frame.
   */
  status: "needs_employee" | "needs_location" | "ready";
  /**
   * True on a Corrective Action Form whose employee is known but whose
   * incident the manager has not described yet. The form can still be
   * created; the card says its policy line cannot be cited until Sunny is told
   * what happened, which then redrafts it (`chat-redraft.ts`). Absent on
   * every other proposal.
   */
  awaitingIncident?: true;
  /**
   * The MANAGER turns this proposal was built from, oldest first. Ids, not
   * text: the conversation keeps the words, and this keeps the pointer.
   */
  sourceMessageIds: string[];
  /**
   * "team" for a team-wide Coaching Form, whose `employeeName` is the fixed
   * subject label rather than a person. Absent means one employee — every
   * proposal stored before this existed. See `lib/forms/team-subject.ts`.
   */
  subject?: "team";
  /**
   * SAME_FORM_COPY_NEW_PERSON_ENABLED: the manager's own form this card's
   * draft is copied from ("the same draft that we did with <name>"), set by the
   * chat on the card of the person named after it was asked. An id, never
   * values: the drafting route re-checks that this account created it and may
   * still see it, and copies only its content fields.
   */
  copyFromInstanceId?: string;
}

export interface FormHandoff {
  templateId: string;
  templateName: string;
  values: Record<string, string>;
  checkedOptions: Record<string, string[]>;
}

/* ----------------------------------------------------------------- Forms --- */

export type TemplateFieldType =
  | "text"
  | "long_text"
  | "date"
  | "select"
  | "checkbox_group"
  | "signature";

/** Who is responsible for putting content in a field. */
export type FieldFillRule =
  | "ai_populate"
  | "manager_completes"
  | "signature_never_ai";

export interface TemplateField {
  id: string;
  label: string;
  type: TemplateFieldType;
  fillRule: FieldFillRule;
  required: boolean;
  helpText?: string;
  options?: string[];
  /** Section header this field renders under in the printed form. */
  section: string;
}

export interface UploadedPdfTemplate {
  id: string;
  templateId: string;
  fileName: string;
  isBundledDefault: boolean;
  replacedBy?: string;
  replacedAt?: string;
  sizeBytes: number;
}

export interface FormTemplate {
  id: string;
  name: string;
  shortName: string;
  description: string;
  /** Permission required to create this form. */
  permission: Permission;
  active: boolean;
  updatedAt: string;
  updatedBy: string;
  fields: TemplateField[];
  acknowledgement: string;
  /** True when a saved document template overrides the uploaded PDF. */
  hasDocumentTemplate: boolean;
  pdf: UploadedPdfTemplate;
}

export type GeneratedFormStatus =
  | "draft"
  | "open"
  | "due_soon"
  | "overdue"
  | "followed_up"
  | "completed";

export interface GeneratedForm {
  id: string;
  templateId: string;
  templateName: string;
  employeeName: string;
  employeeRole: string;
  locationId: string;
  locationName: string;
  createdBy: string;
  createdAt: string;
  formDate: string;
  followUpDate: string | null;
  status: GeneratedFormStatus;
  values: Record<string, string>;
  checkedOptions: Record<string, string[]>;
  archived: boolean;
}

export interface FormFollowUp {
  formId: string;
  employeeName: string;
  templateName: string;
  dueDate: string;
  daysUntilDue: number;
  status: GeneratedFormStatus;
}

/* --------------------------------------------------------------- Reviews --- */

export interface ReviewMetric {
  locationId: string;
  locationName: string;
  districtName: string;
  totalReviews: number;
  reviewsGainedThisWeek: number;
  reviewsGainedLastWeek: number;
  averageRating: number;
  weeklyGoal: number;
}

export interface CustomerReview {
  id: string;
  locationId: string;
  locationName: string;
  authorName: string;
  rating: number;
  text: string;
  postedAt: string;
  responded: boolean;
}

/* ------------------------------------------------------------- Reporting --- */

export type MetricTrend = "up" | "down" | "flat";

export interface DashboardMetric {
  id: string;
  label: string;
  value: string;
  helper?: string;
  changeLabel?: string;
  trend?: MetricTrend;
}

export interface TimeSeriesPoint {
  label: string;
  [series: string]: string | number;
}

/* ------------------------------------------------- Resources & platform --- */

export type ResourceCategory =
  | "meetings"
  | "reporting"
  | "documents"
  | "training"
  | "people"
  | "support"
  | "other";

export interface ExternalResource {
  id: string;
  name: string;
  description: string;
  category: ResourceCategory;
  url: string;
  /** External apps open in a new tab; internal ones route inside Ask Sunny. */
  openMode: "new_tab" | "internal" | "modal";
  owner: string;
  /** Honest status — nothing is wired up in this phase. */
  availability: "available" | "coming_soon";
  iconKey: string;
}

export type IntegrationStatus = "connected" | "not_connected" | "planned";

export interface Integration {
  id: string;
  name: string;
  vendor: string;
  description: string;
  status: IntegrationStatus;
  /** What it unlocks once connected. */
  unlocks: string;
  category: "ai" | "documents" | "reporting" | "reviews" | "communication" | "storage";
  iconKey: string;
  notes?: string;
}

export interface AIUsageRecord {
  id: string;
  at: string;
  feature: string;
  model: string;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
  status: "succeeded" | "failed";
}

/* ----------------------------------------------------------------- Brand --- */

export interface BrandConfig {
  /** Machine id — also the knowledge scope id. */
  id: string;
  /** e.g. "Sun Tan City". */
  brandName: string;
  /** e.g. "Ask Sunny". */
  productName: string;
  /** e.g. "Sunny". */
  assistantName: string;
  operatorName: string;
  wordmark: {
    lead: string;
    trail: string;
  };
  tagline: string;
  /** The brand's own slogan, shown under the sign-in headline when set. */
  slogan?: string;
  /**
   * Maps the semantic aliases in globals.css to this brand's raw values.
   * Applied at the app shell, so a second brand is a config swap.
   */
  paletteTokens: Record<string, string>;
  /** Scopes knowledge retrieval to one brand's corpus. */
  knowledgeScopeId: string;
  vocabulary: {
    salonNoun: string;
    salonNounPlural: string;
    dailyReportName: string;
  };
}
