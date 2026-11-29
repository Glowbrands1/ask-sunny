import { randomUUID } from "node:crypto";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { continuationFor } from "@/lib/forms/proposal-continuation";
import { createId } from "@/lib/utils/id";
import { fakeSupabase, type FakeStore } from "@/test/fake-supabase";
import { JBA_MANUAL_CA_CHUNKS } from "@/test/fixtures/jba-manual-ca-sections";
import type { AccessScope, ChatFormProposal, ChatMessage } from "@/types";

/**
 * ============================================================================
 * "A COACHING FORM FOR MY WHOLE STAFF" — STAFF_PICKER_ENABLED
 * ============================================================================
 *
 * PORTED FROM ASK BUBBLES (QA, 30 Oct 2026, production there; same code
 * here). "Create a coaching form." → "Who is this form for?" → "for whole
 * staff - associates" was refused, and "can you create a coaching form for my
 * whole staff?" made a card for "All team members". Pau: list the staff of the
 * manager's salon from Woven, ask which salon when there are several, one
 * person at a time. The managers' wording, through POST /api/chat; the models
 * mocked and counted. Names are invented.
 */

const store: FakeStore = {
  form_instances: [],
  form_instance_values: [],
  form_instance_events: [],
  form_template_versions: [],
  form_templates: [],
  form_template_current: [],
  form_template_assets: [],
  chat_conversations: [],
  chat_messages: [],
  chat_traces: [],
  chat_form_state: [],
  chat_form_incidents: [],
} as unknown as FakeStore;

const revisionAsked = vi.hoisted(() => [] as string[]);
const state = vi.hoisted(() => ({
  slotReading: "none" as "none" | "ca" | "copy",
  remapObservation: null as string | null,
  /** What the form-reading model returns for this turn (extract_form_fields). */
  reading: {} as Record<string, unknown>,
  draft: {} as { values?: Record<string, unknown>; checked?: Record<string, unknown> },
  revision: {} as { values?: Record<string, unknown>; checked?: Record<string, unknown>; clear?: string[] },
  revisionCalls: 0,
  draftCalls: 0,
  toolCalls: 0,
  chatModelCalls: 0,
  directory: [] as unknown[],
  /** A directory outage, as production has it: the never-throwing readers give nothing, `readScopedRoster` throws. */
  rosterFails: false,
}));

vi.mock("@/lib/supabase/server", () => ({ getSupabaseAdmin: () => fakeSupabase(store) }));

vi.mock("@/lib/api/respond", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api/respond")>();
  return {
    ...actual,
    assertLiveMode: () => {},
    assertNoConfigurationProblems: () => {},
    assertWithinRateLimit: () => {},
  };
});

vi.mock("@/lib/config/server-env", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/config/server-env")>();
  return {
    ...actual,
    liveReadiness: () => ({ mode: "live", missing: [], problems: [], ready: true }),
    supabaseReadiness: () => ({ ready: true, missing: [] }),
  };
});

vi.mock("@/lib/auth/server", async () => {
  const { DEFAULT_PERMISSION_MATRIX, hasPermission } = await import("@/lib/permissions");
  const { AuthError } = await import("@/lib/auth/types");
  return {
    authorizeRequest: async (_request: Request, permission: string) => {
      const role = (state as { role?: string }).role ?? "district_manager";
      if (!hasPermission(DEFAULT_PERMISSION_MATRIX, role as never, permission as never)) {
        throw new AuthError("forbidden", "Your role does not have permission to do that.");
      }
      return {
        identity: {
          subject: "qa-manager",
          email: "qa-manager@example.test",
          displayName: "QA Manager",
          role,
          scope: (state as { scope?: unknown }).scope ?? { level: "global", primaryAreaId: null, alsoCoversAreaIds: [] },
          verified: true,
        },
        permission,
        provider: "supabase",
      };
    },
  };
});

vi.mock("@/lib/analytics/record", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/analytics/record")>()),
  openTurn: async () => "turn-qa",
  closeTurn: async () => {},
  recordActivity: async () => {},
  recordActivityAsync: () => {},
}));

const ANSWER = "A grounded answer from the policy manual.";
/** What the answering model says this turn, when a case sets it. */
const said = { answer: null as string | null };

vi.mock("@/lib/ai/call-claude", () => ({
  /*
   * The AI reader (AI_READS_CODE_CHECKS_ENABLED), as the live model reads a
   * lone first name: the name exactly as typed, with its sentence as evidence.
   */
  callClaudeToolTimed: async (input: { messages?: { content?: unknown }[] }) => {
    state.toolCalls += 1;
    const text = JSON.stringify(input.messages ?? []);
    const manager = (text.split("Manager: ").pop() ?? "").split("\n")[0]!.replace(/\\"/g, '"').replace(/"\}.*$/, "");
    const named = String(state.reading.employeeName ?? "");
    const name = /\b(katrin)\b/i.exec(manager)?.[1] ?? (named && manager.toLowerCase().includes(named.toLowerCase()) ? named : null);
    return {
      input: {
        employee: name ? { value: name, evidence: manager } : null,
        incident: /late/.test(manager) ? { value: "late", evidence: manager } : null,
        incidentDate: /10\/20/.test(manager) ? { value: "2026-10-20", evidence: "10/20" } : null,
      },
      usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 },
    };
  },
  callClaude: async () => {
    state.chatModelCalls += 1;
    return said.answer ?? ANSWER;
  },
  callClaudeTool: async (input: { tool?: { name?: string }; messages?: { content?: unknown }[] }) => {
    state.toolCalls += 1;
    if (input.tool?.name === "extract_form_fields") {
      const text = JSON.stringify(input.messages ?? []);
      return {
        templateKey: /follow-?up coaching/i.test(text) ? "follow-up-coaching" : /\b(?:ca|corrective action)\b/i.test(text) ? "dpoa" : null,
        employeeName: null,
        observation: state.remapObservation,
        actionPlan: null,
        ...state.reading,
      };
    }
    if (input.tool?.name !== "record_intent_slots") return null;
    if (state.slotReading === "copy") {
      const text = JSON.stringify(input.messages ?? []);
      // The model reads the whole conversation; the warning level only from an answer to its question.
      const manager = (text.split("Manager:").pop() ?? text).replace(/\n/g, "\n");
      const all = text.split("Manager:").slice(1).map((turn) => turn.split("Assistant:")[0]!).join("\n");
      const dates = all.match(/\b\d{1,2}-\d{1,2}\b/g) ?? [];
      return {
        employee: /quinn marlowe/i.test(all) ? "Quinn Marlowe" : null,
        salon: /kearney/i.test(all) ? "Kearney" : null,
        title: null,
        incidentType: /\blate\b/i.test(all) ? "late" : null,
        incidentDate: dates[0] ?? null,
        payrollAmount: null,
        warningLevel: /^\s*(verbal|written)\W*$/i.exec(manager)?.[1]?.toLowerCase() ?? null,
        formType: "Corrective Action Form",
        formTurn: true,
        policyHeading: null,
      };
    }
    return {
      employee: null,
      salon: null,
      title: null,
      incidentType: null,
      incidentDate: null,
      payrollAmount: null,
      warningLevel: null,
      formType: state.slotReading === "ca" ? "Corrective Action Form" : null,
      formTurn: state.slotReading === "ca",
      policyHeading: null,
    };
  },
}));

vi.mock("@/lib/ai/anthropic", () => ({
  getAnthropicClient: () => ({
    messages: {
      create: async (request: { tool_choice?: { name?: string } }) => {
        const revising = request.tool_choice?.name === "revise_form_fields";
        if (!revising) state.draftCalls += 1;
        if (revising) {
          state.revisionCalls += 1;
          revisionAsked.push(JSON.stringify((request as { messages?: unknown }).messages ?? []));
        }
        return {
          stop_reason: "tool_use",
          content: [
            {
              type: "tool_use",
              name: revising ? "revise_form_fields" : "write_form_fields",
              input: revising ? state.revision : state.draft,
            },
          ],
        };
      },
    },
  }),
}));

vi.mock("@/lib/knowledge/providers/supabase", () => ({
  SupabaseKnowledgeProvider: class {
    // A seed names the handbook; offline there is none, as a failed lookup.
    async fetchNamedHandbook() {
      return { ok: false, reason: "offline", problem: "not_found" };
    }
    async search() {
      return [];
    }
    async match() {
      return [];
    }
    async fetchRoleGrounding(role: { id: string }) {
      return {
        ok: true,
        grounding: {
          role: { id: role.id },
          documentId: "doc-progression",
          documentTitle: "PERFORMANCE MANAGEMENT FRAMEWORK KB TEXT",
          matchedBy: "tag",
          rows: [
            {
              chunk_id: "pmf-0",
              document_id: "doc-progression",
              document_title: "PERFORMANCE MANAGEMENT FRAMEWORK KB TEXT",
              category: "leadership_coaching",
              locator: "SECTION 2",
              page: null,
              section: null,
              content: "Solve the issue at the lowest appropriate level.",
              similarity: 0,
            },
          ],
          presentGroups: ["escalation_ladder"],
        },
      };
    }
    async fetchOfficialPolicyManual() {
      return {
        ok: true,
        documentId: "doc-manual",
        documentTitle: "2025 JBA Policy Manual - Edited 5-2025",
        documentCategory: "policies_compliance",
        matchedBy: "tag",
        chunks: JBA_MANUAL_CA_CHUNKS,
      };
    }
  },
}));

/** A question that is not a form request searches the manual; nothing to embed offline. */
vi.mock("@/lib/knowledge/recall-match", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/knowledge/recall-match")>()),
  matchRecallKnowledge: async () => [],
}));

vi.mock("@/lib/knowledge", () => ({
  getKnowledgeProvider: () => {
    throw new Error("getKnowledgeProvider() is the browser knowledge client and must not be used on the server");
  },
}));

vi.mock("@/lib/reporting/read/report-briefing", () => ({ loadReportBriefing: async () => null }));
vi.mock("@/lib/reporting/read/employee-facts", () => ({
  loadEmployeeFacts: async () => null,
  NO_EMPLOYEE_DATA_REASON: "no dataset",
  NO_EMPLOYEE_DATASET_REASON: "no dataset",
  EMPLOYEE_DATA_HEADING: "CURRENT EMPLOYEE PERFORMANCE DATA",
}));

vi.mock("@/lib/forms/employee-roster", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/forms/employee-roster")>();
  return {
    ...actual,
    readDirectoryFacts: async (scope: AccessScope | null) =>
      // No position on record unless the case gives one: the title is the manager's or asked.
      // Woven's position for each person, as the directory read returns it.
      (state.rosterFails ? [] : actual.scopeRoster(state.directory as never, scope)).map((person) => ({
        ...person,
        title: (state.directory as { id: string; positionName?: string | null }[]).find((row) => row.id === person.id)?.positionName ?? null,
        primaryLocationName: "Kearney",
      })),
    loadScopedRoster: async (scope: AccessScope | null) => (state.rosterFails ? [] : actual.scopeRoster(state.directory as never, scope)),
    readScopedRoster: async (scope: AccessScope) => {
      if (state.rosterFails) throw new Error("The employee directory could not be read.");
      return actual.scopeRoster(state.directory as never, scope);
    },
  };
});

vi.mock("@/lib/forms/prior-forms", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/forms/prior-forms")>()),
  priorFormsReadingForChat: async () => ({ attach: [], possible: [], identity: "none" }),
}));

process.env.NEXT_PUBLIC_DEMO_MODE = "false";

vi.setConfig({ hookTimeout: 30_000, testTimeout: 30_000 });

const { ensureTemplateLibrary } = await import("@/lib/forms/repository");
const { createInlineForm } = await import("@/features/chat/create-inline-form");
const chatRoute = await import("./route");
const instancesRoute = await import("../forms/instances/route");
const draftRoute = await import("../forms/instances/[id]/draft/route");

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const request = new Request(`https://app.test${url}`, init);
  const draft = /^\/api\/forms\/instances\/([^/]+)\/draft$/.exec(url);
  const response = draft
    ? await draftRoute.POST(request, { params: Promise.resolve({ id: draft[1]! }) })
    : url === "/api/forms/instances"
      ? await instancesRoute.POST(request)
      : null;
  if (!response) throw new Error(`no route for ${url}`);
  const body = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(body.error ?? `HTTP ${response.status}`);
  return body;
}

/** The chat route only accepts a UUID for the open form; the fake numbers rows `fake-N`. */
function toUuid(id: string): string {
  if (/^[0-9a-f-]{36}$/.test(id)) return id;
  const uuid = randomUUID();
  for (const table of ["form_instances", "form_instance_values", "form_instance_events"] as const) {
    for (const row of store[table]) {
      if (row.id === id) row.id = uuid;
      if (row.instance_id === id) row.instance_id = uuid;
    }
  }
  return uuid;
}

const TODAY = "2026-10-26";

/** This app's production env, as the sibling e2e tests pin it (see `job-title-from-words-e2e.test.ts`). */
const PRODUCTION = [
  "APP_PASSWORD_HELP_ENABLED",
  "DRAFT_NEVER_BLANK_ENABLED",
  "DRAFT_REUSE_SAME_CHAT_ONLY_ENABLED",
  "EXIT_INTAKE_FIX_ENABLED",
  "FOLLOW_UP_NOT_PRIOR_ENABLED",
  "LATE_OPEN_PAYROLL_FROM_FORM_ENABLED",
  "MANUAL_NEGATED_LIST_NOTE_ENABLED",
  "NAME_BEFORE_TITLE_ENABLED",
  "POLICY_SPECIFIC_TOPICS_ENABLED",
  "REOPEN_VERB_GUARD_ENABLED",
  "SENSITIVE_DEFAULTS_REDACT_ENABLED",
  "STATE_CODE_NOT_A_PERSON_ENABLED",
  "ACTION_PLAN_MANAGER_ONLY_ENABLED",
  "ACTION_PLAN_SENTENCES_ENABLED",
  "ATTENDANCE_POLICY_CITATION_ENABLED",
  "CA_TEMPLATE_MAP_ENABLED",
  "CHAT_STYLE_RULES_ENABLED",
  "CHAT_TRACE_ENABLED",
  "CROSS_CHAT_REPLY_GUARD_ENABLED",
  "CURRENT_MANUAL_SCOPE_ENABLED",
  "DRAFT_MERGE_ENABLED",
  "FEWSHOT_EXAMPLES_ENABLED",
  "FORM_CHOICE_STATED_ENABLED",
  "FULL_MANUAL_CONTEXT_ENABLED",
  "GLOBAL_SALON_ASK_ENABLED",
  "GROUNDED_ENTITIES_ENABLED",
  "HYBRID_SEARCH_ENABLED",
  "INTENT_EXTRACTION_ENABLED",
  "KEEP_FORM_EMPLOYEE_ENABLED",
  "LATE_OPEN_DATE_ENABLED",
  "LONG_CONTEXT_ENABLED",
  "MANAGER_PAYROLL_AMOUNT_ONLY_ENABLED",
  "MANAGER_WORDS_ONLY_ENABLED",
  "MANUAL_SECTION_DEDUPE_ENABLED",
  "NOT_A_NAME_GUARD_ENABLED",
  "PAYROLL_AMOUNT_FIELD_ENABLED",
  "PLACE_SPAN_GUARD_ENABLED",
  "POLICY_PAGE_REQUIRED_ENABLED",
  "PRINTED_PAGE_CITATION_ENABLED",
  "PRIOR_ACTIONS_PARSE_ENABLED",
  "PRIOR_COACHING_OPTIONAL_ENABLED",
  "QUERY_REWRITE_ENABLED",
  "RETRIEVAL_RECALL_ENABLED",
  "SELF_CHECK_ENABLED",
  "SEND_AFTER_HYDRATE_ENABLED",
  "TITLE_WHOLE_WORD_ENABLED",
  "TYPED_NAME_PROCEEDS_ENABLED",
  "WARNING_LEVEL_MANAGER_ONLY_ENABLED",
  "FIELD_ACCURACY_ENABLED",
  "SLOT_RETENTION_ENABLED",
  "DRAFT_DEDUPE_ENABLED",
  "SECOND_FORM_ENABLED",
  "STORED_SLOTS_NOT_A_REQUEST_ENABLED",
] as const;
/** Not production here: the full remap and the flags QA-6 ran it with, as extra coverage. */
const REMAP_EXTRA = ["FORM_FULL_REMAP_ENABLED", "REMAP_INCIDENT_FIX_ENABLED"] as const;
const FLAG = "PRIOR_SENTENCE_FIX_ENABLED";
/** FORM_DATE_INCIDENT_ONLY_ENABLED (D3, =0 in production) is pinned by each case, never read from the shell. */
const FIO = "FORM_DATE_INCIDENT_ONLY_ENABLED";
const ALL_FLAGS = [...PRODUCTION, ...REMAP_EXTRA, FLAG, FIO, "CODE_SLOTS_ENABLED", "POLICY_CITATION_ENABLED", "FORM_STATE_ENABLED", "REMAP_DRAFT_SOURCES_ENABLED", "NEXT_PUBLIC_REMAP_DRAFT_SOURCES_ENABLED", "INTENT_PAYROLL_MANAGER_ONLY_ENABLED", "CHAT_DATA_TOOLS_ENABLED", "CHAT_MEMORY_ENABLED", "EDIT_SEES_SAVED_FORM_ENABLED", "CARD_CHECKED_AGAINST_WORDS_ENABLED"];

type Answer = {
  content: string;
  formProposal?: ChatFormProposal;
  formSelection?: unknown;
  formOpened?: { instanceId: string; revisesInstanceId?: string | null };
  formUpdate?: { instanceId: string; updated: string[] };
};

/** The thread as the browser holds it: a card the answer carried stays open. */
class Thread {
  readonly messages: ChatMessage[] = [];
  proposal: ChatFormProposal | null = null;
  instanceId: string | null = null;
  private sequence = 0;
  // A well-formed client id, so the route keeps the intake state between turns (`isClientConversationId`).
  private readonly conversationId = createId("conv");

  async say(question: string, reading: Record<string, unknown> = {}): Promise<Answer> {
    state.reading = reading;
    const history = this.messages.map(({ id, role, content, formProposal }) => ({ id, role, content, ...(formProposal ? { formProposal } : {}) }));
    const id = `m${(this.sequence += 1)}`;
    const response = await chatRoute.POST(
      new Request("https://app.test/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          question,
          mode: "standard",
          history,
          questionMessageId: id,
          conversationId: this.conversationId,
          // As the browser does: the card on screen, or the intake still asking (`continuationFor`).
          ...(!this.instanceId && continuationFor(this.messages) ? { continueProposalTemplateKey: continuationFor(this.messages)!.templateKey } : {}),
          ...(this.instanceId ? { activeFormInstanceId: this.instanceId } : {}),
        }),
      }),
    );
    const payload = (await response.json()) as Answer & { error?: string };
    expect(response.status, JSON.stringify(payload)).toBe(200);
    this.messages.push(
      { id, role: "user", content: question, createdAt: `${TODAY}T12:28:00Z` } as ChatMessage,
      {
        id: `a${this.sequence}`,
        role: "assistant",
        content: payload.content,
        createdAt: `${TODAY}T12:28:01Z`,
        ...(payload.formProposal ? { formProposal: payload.formProposal } : {}),
      } as ChatMessage,
    );
    if (payload.formProposal) this.proposal = payload.formProposal;
    if (payload.formOpened) this.instanceId = toUuid(payload.formOpened.instanceId);
    return payload;
  }

  /** The card's Create, as the browser does it. */
  async create(): Promise<string> {
    expect(this.proposal, "no card to create from").not.toBeNull();
    const result = await createInlineForm({ proposal: this.proposal!, messages: this.messages, call, onCreated: () => {} });
    this.instanceId = toUuid(result.reference.instanceId);
    return this.instanceId;
  }
}


const saved = new Map<string, string | undefined>();
function joinOverview() {
  for (const row of store.form_instances ?? []) {
    const template = store.form_templates!.find((entry) => entry.id === row.template_id);
    const version = store.form_template_versions.find((entry) => entry.id === row.template_version_id);
    Object.assign(row, { template_key: template?.key, template_name: template?.name, layout_family: template?.layout_family, template_version: version?.version });
  }
}
class JoiningRows extends Array<Record<string, unknown>> {
  override push(...rows: Record<string, unknown>[]) {
    const count = super.push(...rows);
    joinOverview();
    return count;
  }
}
beforeEach(async () => {
  for (const key of Object.keys(store) as (keyof FakeStore)[]) store[key] = [];
  store.form_instances = new JoiningRows() as never;
  state.slotReading = "none";
  state.remapObservation = null;
  state.reading = {};
  state.draft = { values: {} };
  state.revision = { values: {} };
  state.directory = [
    { id: "e-1", firstName: "Quinn", lastName: "Marlowe", preferredFirstName: null, employmentStatus: "active", salonIds: ["loc-66"], positionName: null },
    { id: "e-2", firstName: "Dale", lastName: "Ferris", preferredFirstName: null, employmentStatus: "active", salonIds: ["loc-66"], positionName: null },
    { id: "e-3", firstName: "Ivy", lastName: "Hollis", preferredFirstName: null, employmentStatus: "active", salonIds: ["loc-66"], positionName: null },
  ];
  for (const name of ALL_FLAGS) saved.set(name, process.env[name]);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${TODAY}T15:30:00Z`));
  await ensureTemplateLibrary("system");
});
afterEach(() => {
  for (const [name, value] of saved) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  vi.useRealTimers();
});





const JT = "JOB_TITLE_FROM_WORDS_ENABLED";

function setProduction(on: boolean) {
  for (const name of [...ALL_FLAGS, JT]) {
    if (!saved.has(name)) saved.set(name, process.env[name]);
    delete process.env[name];
  }
  for (const name of PRODUCTION) process.env[name] = "true";
  // Live in this app.
  for (const name of [FLAG, "POSITION_ANSWER_GUARD_ENABLED", "PRIOR_STEP_SENTENCE_ENABLED", "DATE_ANSWER_APPLIED_ENABLED", "DATE_ANSWER_KEEPS_OPEN_ENABLED", "NAME_QUESTION_ONLY_ENABLED"]) process.env[name] = "true";
  process.env.REMAP_DRAFT_SOURCES_ENABLED = "true";
  process.env.NEXT_PUBLIC_REMAP_DRAFT_SOURCES_ENABLED = "true";
  if (on) process.env[JT] = "true";
}



const PICK = "STAFF_PICKER_ENABLED";

function flags(on: boolean) {
  setProduction(false);
  if (!saved.has(PICK)) saved.set(PICK, process.env[PICK]);
  delete process.env[PICK];
  if (on) process.env[PICK] = "true";
}

const LOCATION_SCOPE = { level: "salon", primaryAreaId: "loc-0309", alsoCoversAreaIds: [] };
const GLOBAL_SCOPE = { level: "global", primaryAreaId: null, alsoCoversAreaIds: [] };

function directory() {
  state.directory = [
    { id: "e-1", firstName: "Marnie", lastName: "Holloway", preferredFirstName: null, employmentStatus: "active", salonIds: ["loc-0309"], positionName: "Tanning Consultant" },
    { id: "e-2", firstName: "Remy", lastName: "Calder", preferredFirstName: null, employmentStatus: "active", salonIds: ["loc-0309"], positionName: "Tanning Consultant" },
    { id: "e-3", firstName: "Juno", lastName: "Paxton", preferredFirstName: null, employmentStatus: "active", salonIds: ["loc-0309"], positionName: "Assistant Salon Director" },
    // Another salon's consultant, and a former one at this salon: never listed.
    { id: "e-4", firstName: "Tobin", lastName: "Areli", preferredFirstName: null, employmentStatus: "active", salonIds: ["loc-0307"], positionName: "Tanning Consultant" },
    { id: "e-5", firstName: "Wren", lastName: "Galloway", preferredFirstName: null, employmentStatus: "terminated", salonIds: ["loc-0309"], positionName: "Tanning Consultant" },
  ];
}

function setScope(scope: unknown) {
  (state as { scope?: unknown }).scope = scope;
}

afterEach(() => {
  setScope(undefined);
});

describe('"Create a coaching form." → "Who is this form for?" → "for whole staff - associates" (one salon)', () => {
  async function ask() {
    directory();
    setScope(LOCATION_SCOPE);
    const thread = new Thread();
    await thread.say("Create a coaching form.", { templateKey: "coaching" });
    state.toolCalls = 0;
    state.chatModelCalls = 0;
    const reply = await thread.say("for whole staff - associates", { templateKey: "coaching" });
    return reply;
  }

  it("off (production today): no staff list", async () => {
    flags(false);
    const reply = await ask();
    expect(reply.content).not.toContain("Remy Calder");
  });

  it("STAFF_PICKER: the salon's staff by name and position, who it is for, no card and no model call", async () => {
    flags(true);
    const reply = await ask();
    expect(reply.formProposal).toBeUndefined();
    expect(reply.content).toContain("**NE Kearney**");
    expect(reply.content).toMatch(/\*\*Tanning Consultant\*\*\n- Marnie Holloway\n- Remy Calder/);
    expect(reply.content).toMatch(/\*\*Assistant Salon Director\*\*\n- Juno Paxton/);
    expect(reply.content).not.toContain("Tobin Areli");
    expect(reply.content).not.toContain("Wren Galloway");
    expect(reply.content).toContain("Who is this form for?");
    expect(reply.content).toMatch(/do the same coaching form for/i);
    expect(state.toolCalls + state.chatModelCalls).toBe(0);
  });
});

describe('"can you create a coaching form for my whole staff?" (an account over several salons)', () => {
  const ASK = "can you create a coaching form for my whole staff?";

  it("off (production today): no location question", async () => {
    flags(false);
    directory();
    setScope(GLOBAL_SCOPE);
    const reply = await new Thread().say(ASK, { templateKey: "coaching" });
    expect(reply.content).not.toContain("Which salon's staff should I list?");
  });

  it("STAFF_PICKER: asks which salon, never guessing, then lists only that salon", async () => {
    flags(true);
    directory();
    setScope(GLOBAL_SCOPE);
    const thread = new Thread();
    const which = await thread.say(ASK, { templateKey: "coaching" });
    expect(which.formProposal).toBeUndefined();
    expect(which.content).toContain("Which salon's staff should I list?");
    expect(which.content).toContain("- NE Kearney");
    expect(which.content).toContain("- NE Grand Island");
    expect(which.content).not.toContain("Marnie Holloway");
    state.toolCalls = 0;
    state.chatModelCalls = 0;
    const listed = await thread.say("Grand Island");
    expect(listed.content).toContain("**NE Grand Island**");
    expect(listed.content).toContain("Tobin Areli");
    expect(listed.content).not.toContain("Marnie Holloway");
    expect(state.toolCalls + state.chatModelCalls).toBe(0);
  });

  it("STAFF_PICKER: a salon-scoped account is never shown another salon's staff, even when it names one", async () => {
    flags(true);
    directory();
    setScope(LOCATION_SCOPE);
    const reply = await new Thread().say("can you create a coaching form for my whole staff at Grand Island?", { templateKey: "coaching" });
    expect(reply.content).not.toContain("Tobin Areli");
    expect(reply.content).toContain("**NE Kearney**");
  });
});

/*
 * INDEPENDENT REVIEW, 31 Oct 2026: the whole-staff reading fired on "the whole
 * store" / "the whole team" anywhere in a form request, and with a draft open
 * it dropped the edit.
 */
describe("the whole store or team inside an account is not a whole-staff request", () => {
  it('STAFF_PICKER: "Coaching form for Jordan, he yelled at customers in front of the whole salon" is Jordan\'s card', async () => {
    flags(true);
    directory();
    state.directory = [
      ...state.directory,
      { id: "e-6", firstName: "Jordan", lastName: "Ives", preferredFirstName: null, employmentStatus: "active", salonIds: ["loc-0309"], positionName: "Tanning Consultant" },
    ];
    setScope(LOCATION_SCOPE);
    const reply = await new Thread().say("Coaching form for Jordan, he yelled at customers in front of the whole salon", { templateKey: "coaching" });
    expect(reply.content).not.toContain("Here is the staff at");
    expect(reply.content).not.toContain("Which salon's staff should I list?");
  });

  it('STAFF_PICKER: with a draft open, "update the draft: he told the whole team he was quitting" is never the picker', async () => {
    flags(true);
    directory();
    setScope(LOCATION_SCOPE);
    const thread = new Thread();
    const card = await thread.say("create a coaching form for Marnie Holloway", { templateKey: "coaching", employeeName: "Marnie Holloway" });
    expect(card.formProposal?.templateKey).toBe("coaching");
    await thread.create();
    const reply = await thread.say("update the draft: he told the whole team he was quitting");
    expect(reply.content).not.toContain("Here is the staff at");
  });
});

/*
 * INDEPENDENT REVIEW, 31 Oct 2026, item 11: the picker checked only the scope.
 * Every role may ask questions, so an employee at a salon got that salon's
 * staff by name and title. Now only a role that may create the form.
 */
describe("only a role that may create the form is shown the staff", () => {
  afterEach(() => {
    delete (state as { role?: string }).role;
    delete process.env.NEXT_PUBLIC_ASSISTANT_MANAGER_CREATE_ENABLED;
  });

  it.each(["employee", "assistant_salon_director"])('STAFF_PICKER: "can you create a coaching form for my whole staff?" as %s (ASD create flag off): no staff list', async (role) => {
    flags(true);
    directory();
    setScope(LOCATION_SCOPE);
    (state as { role?: string }).role = role;
    const reply = await new Thread().say("can you create a coaching form for my whole staff?", { templateKey: "coaching" });
    expect(reply.content).not.toContain("Here is the staff at");
    expect(reply.content).not.toContain("Remy Calder");
  });

  it("STAFF_PICKER: a salon director is shown the staff", async () => {
    flags(true);
    directory();
    setScope(LOCATION_SCOPE);
    (state as { role?: string }).role = "salon_director";
    const reply = await new Thread().say("can you create a coaching form for my whole staff?", { templateKey: "coaching" });
    expect(reply.content).toContain("Here is the staff at");
  });
});

/*
 * QA, 31 Oct 2026 (ported from the sibling app): the directory affiliates
 * office accounts with a salon too. STAFF_PICKER_STORE_TITLES_ENABLED lists
 * the salon's staff only. Names invented; the titles are this app's Woven
 * titles.
 */
describe("STAFF_PICKER_STORE_TITLES: the salon's staff, not the office", () => {
  const TITLES = "STAFF_PICKER_STORE_TITLES_ENABLED";
  function officeToo() {
    directory();
    state.directory = [
      { id: "s-1", firstName: "Marnie", lastName: "Holloway", preferredFirstName: null, employmentStatus: "active", salonIds: ["loc-0309"], positionName: "Tanning Consultant" },
      { id: "s-2", firstName: "Remy", lastName: "Calder", preferredFirstName: null, employmentStatus: "active", salonIds: ["loc-0309"], positionName: "Tanning Consultant" },
      { id: "s-3", firstName: "Juno", lastName: "Paxton", preferredFirstName: null, employmentStatus: "active", salonIds: ["loc-0309"], positionName: "Salon Director" },
      { id: "s-4", firstName: "Ilsa", lastName: "Varden", preferredFirstName: null, employmentStatus: "active", salonIds: ["loc-0309"], positionName: "Assistant Salon Director" },
      { id: "s-5", firstName: "Corin", lastName: "Ashby", preferredFirstName: null, employmentStatus: "active", salonIds: ["loc-0309"], positionName: "Franchise Support" },
      { id: "s-6", firstName: "Delia", lastName: "Strand", preferredFirstName: null, employmentStatus: "active", salonIds: ["loc-0309"], positionName: "Loss Prevention" },
      { id: "s-7", firstName: "Oren", lastName: "Fitch", preferredFirstName: null, employmentStatus: "active", salonIds: ["loc-0309"], positionName: "District Manager" },
      { id: "s-8", firstName: "Pell", lastName: "Mercer", preferredFirstName: null, employmentStatus: "active", salonIds: ["loc-0309"], positionName: "Regional Director" },
      { id: "s-9", firstName: "Tamsin", lastName: "Reed", preferredFirstName: null, employmentStatus: "active", salonIds: ["loc-0309"], positionName: null },
    ];
  }
  async function ask(on: boolean) {
    flags(true);
    if (!saved.has(TITLES)) saved.set(TITLES, process.env[TITLES]);
    delete process.env[TITLES];
    if (on) process.env[TITLES] = "true";
    officeToo();
    setScope(LOCATION_SCOPE);
    const thread = new Thread();
    await thread.say("Create a coaching form.", { templateKey: "coaching" });
    return thread.say("for whole staff - associates", { templateKey: "coaching" });
  }

  it("off: every person the directory affiliates with the salon, office titles included", async () => {
    const reply = await ask(false);
    expect(reply.content).toContain("**Franchise Support**");
    expect(reply.content).toContain("Pell Mercer");
  });

  it("on: Tanning Consultants and the salon's directors only; no title on file is kept", async () => {
    const reply = await ask(true);
    for (const name of ["Marnie Holloway", "Remy Calder", "Juno Paxton", "Ilsa Varden", "Tamsin Reed"]) expect(reply.content).toContain(name);
    for (const name of ["Corin Ashby", "Delia Strand", "Oren Fitch", "Pell Mercer"]) expect(reply.content).not.toContain(name);
    expect(reply.content).not.toMatch(/\*\*(?:Franchise Support|Loss Prevention|District Manager|Regional Director)\*\*/);
  });
});

afterEach(() => {
  said.answer = null;
  state.rosterFails = false;
});

/*
 * PORTED FROM THE SIBLING APP (its audit of 29 Nov 2026, item 5): the picker runs before the agent loop, and its readers
 * never throw, so "a coaching form for my whole staff" while the directory could not be read said "I couldn't find
 * anyone on the directory for **<salon>**". The manager's words, through POST /api/chat.
 */
describe('"a coaching form for my whole staff" while the staff list cannot be read', () => {
  const ASK = "a coaching form for my whole staff";

  it("says the staff list couldn't be checked right now and to try again, never that nobody is at the salon", async () => {
    flags(true);
    directory();
    setScope(LOCATION_SCOPE);
    state.rosterFails = true;
    state.toolCalls = 0;
    state.chatModelCalls = 0;
    const reply = await new Thread().say(ASK, { templateKey: "coaching" });
    expect(reply.formProposal).toBeUndefined();
    expect(reply.content, reply.content).toMatch(/staff list couldn't be checked right now/);
    expect(reply.content, reply.content).toMatch(/try again in a moment/);
    expect(reply.content, reply.content).toContain("**NE Kearney**");
    expect(reply.content, reply.content).not.toMatch(/couldn't find anyone/);
    expect(state.toolCalls + state.chatModelCalls).toBe(0);
  });

  it("the list reads again once the directory answers: the salon's staff, as before", async () => {
    flags(true);
    directory();
    setScope(LOCATION_SCOPE);
    const reply = await new Thread().say(ASK, { templateKey: "coaching" });
    expect(reply.content).toContain("Marnie Holloway");
    expect(reply.content).not.toMatch(/couldn't be checked/);
  });

  it("a salon the directory reads with nobody on it is still \"couldn't find anyone\" (an empty salon is not an outage)", async () => {
    flags(true);
    state.directory = [];
    setScope(LOCATION_SCOPE);
    const reply = await new Thread().say(ASK, { templateKey: "coaching" });
    expect(reply.content, reply.content).toMatch(/couldn't find anyone on the directory for \*\*NE Kearney\*\*/);
    expect(reply.content).not.toMatch(/couldn't be checked/);
  });
});
