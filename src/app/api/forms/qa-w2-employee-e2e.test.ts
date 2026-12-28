import { beforeEach, describe, expect, it, vi } from "vitest";

import { fakeSupabase, type FakeStore } from "@/test/fake-supabase";
import type { AccessScope, ChatMessage } from "@/types";

/**
 * ============================================================================
 * QA, 22 OCT 2026 — WHO THE FORM IS FOR, END TO END (W2)
 * ============================================================================
 *
 * Replayed through Ask Sunny's real proposal flow, `createInlineForm` and the
 * real create / draft / review routes, so what is checked is what the card
 * shows AND what is saved:
 *
 *   F-02  "kearney" / "sorry, lincoln o street" after the employee was named
 *         became the employee
 *   F-09  "for the manager Jane Doe" named nobody
 *   F-06  "for pat rivera and sam jones" went to Pat without a word
 *   spelling  the manager's own, unless the directory matches exactly
 *
 * Only identity, the model, the knowledge provider, the employee directory
 * read and the database are stand-ins. Every person is synthetic.
 */

const store: FakeStore = {
  form_instances: [],
  form_instance_values: [],
  form_instance_events: [],
  form_template_versions: [],
  form_templates: [],
  form_template_current: [],
  form_template_assets: [],
};

const state = vi.hoisted(() => ({
  role: "salon_director",
  scope: null as unknown,
  /** What the drafting model returns. */
  draft: {} as { values?: Record<string, unknown>; checked?: Record<string, unknown> },
  /** What the drafting model was given, per call: its system prompt and messages. */
  modelNotes: [] as string[],
  manual: null as null | { chunks: unknown[] },
  directory: [] as unknown[],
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

vi.mock("@/lib/auth/server", async () => {
  const { AuthError } = await import("@/lib/auth/types");
  const { DEFAULT_PERMISSION_MATRIX, hasPermission } = await import("@/lib/permissions");
  return {
    authorizeRequest: async (_request: Request, permission: string) => {
      if (!hasPermission(DEFAULT_PERMISSION_MATRIX, state.role as never, permission as never)) {
        throw new AuthError("forbidden", "Your role does not have permission to do that.");
      }
      return {
        identity: {
          subject: "manager-1",
          email: "manager@example.com",
          displayName: "Manager",
          role: state.role,
          scope: state.scope,
          verified: true,
        },
        permission,
        provider: "supabase",
      };
    },
  };
});

vi.mock("@/lib/ai/anthropic", () => ({
  getAnthropicClient: () => ({
    messages: {
      create: async (request: { system?: unknown; messages?: unknown[] }) => {
        state.modelNotes.push(JSON.stringify([request.system ?? null, request.messages ?? []]));
        return {
          content: [{ type: "tool_use", name: "write_form_fields", input: state.draft }],
        };
      },
    },
  }),
}));

vi.mock("@/lib/knowledge/providers/supabase", () => ({
  SupabaseKnowledgeProvider: class {
    async search() {
      return [];
    }
    // A healthy Performance Management Framework, so the governed draft runs.
    async fetchRoleGrounding() {
      const row = (index: number, locator: string, content: string) => ({
        chunk_id: `pmf-${index}`,
        document_id: "doc-progression",
        document_title: "ASK SUNNY PERFORMANCE MANAGEMENT FRAMEWORK KB TEXT",
        category: "leadership_coaching",
        locator,
        page: null,
        section: null,
        content,
        similarity: 0,
      });
      return {
        ok: true,
        grounding: {
          role: { id: "performance_management_framework" },
          documentId: "doc-progression",
          documentTitle: "ASK SUNNY PERFORMANCE MANAGEMENT FRAMEWORK KB TEXT",
          matchedBy: "tag",
          rows: [
            row(0, "SECTION 2 – PERFORMANCE MANAGEMENT LADDER", "Solve the issue at the lowest appropriate level."),
            row(1, "10.7 Final operating rule for Ask Sunny", "Classify the issue before escalating."),
          ],
          presentGroups: ["escalation_ladder", "final_operating_rule"],
        },
      };
    }
    async fetchOfficialPolicyManual() {
      if (!state.manual) return { ok: false, reason: "The official policy manual is not in the knowledge base." };
      return {
        ok: true,
        documentId: "doc-manual",
        documentTitle: "JBA Policy Manual",
        documentCategory: "policies_compliance",
        matchedBy: "fallback",
        chunks: state.manual.chunks,
      };
    }
  },
}));

vi.mock("@/lib/knowledge", () => ({
  getKnowledgeProvider: () => {
    throw new Error("getKnowledgeProvider() is the browser knowledge client and must not be used on the server");
  },
}));

/*
 * THE DIRECTORY READ IS FAKED; ITS SCOPING IS NOT — see
 * `coaching-feedback-e2e.test.ts`.
 */
vi.mock("@/lib/forms/employee-roster", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/forms/employee-roster")>();
  return {
    ...actual,
    loadScopedRoster: async (scope: AccessScope | null) => actual.scopeRoster(state.directory as never, scope),
  };
});

process.env.NEXT_PUBLIC_DEMO_MODE = "false";

const { ensureTemplateLibrary, listTemplateSummaries } = await import("@/lib/forms/repository");
const { proposeFormForTurn } = await import("@/lib/ai/form-proposal");
const { createInlineForm } = await import("@/features/chat/create-inline-form");
const instancesRoute = await import("./instances/route");
const instanceRoute = await import("./instances/[id]/route");
const draftRoute = await import("./instances/[id]/draft/route");

/** The view's join, which the fake does not model — see `exit-form-e2e.test.ts`. */
function joinOverview() {
  for (const row of store.form_instances ?? []) {
    const template = store.form_templates!.find((entry) => entry.id === row.template_id);
    const version = store.form_template_versions.find((entry) => entry.id === row.template_version_id);
    Object.assign(row, {
      form_date: row.form_date ?? "2026-10-21",
      template_key: template?.key,
      template_name: template?.name,
      layout_family: template?.layout_family,
      template_version: version?.version,
    });
  }
}

const requests: { url: string; body: Record<string, unknown> }[] = [];

/** The browser's `formsFetch`, dispatched straight into the route handlers. */
async function call<T>(url: string, init?: RequestInit): Promise<T> {
  requests.push({ url, body: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown> });
  const request = new Request(`https://app.test${url}`, init);
  const draft = /^\/api\/forms\/instances\/([^/]+)\/draft$/.exec(url);
  const response = draft
    ? await draftRoute.POST(request, { params: Promise.resolve({ id: draft[1]! }) })
    : url === "/api/forms/instances"
      ? await instancesRoute.POST(request)
      : null;
  if (!response) throw new Error(`no route for ${url}`);
  joinOverview();
  const body = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(body.error ?? `HTTP ${response.status}`);
  return body;
}

async function review(id: string) {
  joinOverview();
  const response = await instanceRoute.GET(new Request(`https://app.test/api/forms/instances/${id}`), {
    params: Promise.resolve({ id }),
  });
  expect(response.status).toBe(200);
  return (await response.json()) as {
    instance: Record<string, unknown>;
    values: {
      fieldKey: string;
      value: string | null;
      checked: string[];
      filledBy: string;
      provenance?: Record<string, unknown>;
    }[];
  };
}

let sequence = 0;
const said = (content: string): ChatMessage => ({
  id: `m${(sequence += 1)}`,
  role: "user",
  content,
  createdAt: "2026-10-21T18:00:00Z",
});

/**
 * Plays the manager's turns through the real proposal flow — Ask Sunny's own
 * answers fed forward as history, and the open card's template sent as the
 * browser does — and returns every turn's response plus a `create` that files
 * the last card exactly as the chat's Create draft button does.
 */
async function conversation(turns: string[]) {
  const messages: ChatMessage[] = [];
  const responses: NonNullable<Awaited<ReturnType<typeof proposeFormForTurn>>>[] = [];
  let open: string | undefined;
  for (const text of turns) {
    const message = said(text);
    const response = await proposeFormForTurn({
      history: messages,
      question: message.content,
      questionMessageId: message.id,
      actor: { role: state.role as never, scope: state.scope as AccessScope },
      summaries: await listTemplateSummaries(),
      today: "2026-10-21",
      /* The pinned manual, as server-ask supplies it. */
      policyManual: async () => (state.manual?.chunks as never) ?? null,
      ...(open ? { continueTemplateKey: open } : {}),
    });
    expect(response, `turn left the form intake: ${JSON.stringify(text)}`).not.toBeNull();
    responses.push(response!);
    if (response!.formProposal) open = response!.formProposal.templateKey;
    messages.push(message, {
      id: `a${sequence}`,
      role: "assistant",
      content: response!.content,
      createdAt: "2026-10-21T18:00:01Z",
      ...(response!.formProposal ? { formProposal: response!.formProposal } : {}),
    } as ChatMessage);
  }
  const last = responses[responses.length - 1]!;
  return {
    responses,
    last,
    proposal: last.formProposal!,
    create: async () => createInlineForm({ proposal: last.formProposal!, messages, call, onCreated: () => {} }),
  };
}

/**
 * Every turn's response, null included — for a turn that may leave the forms
 * path (the browser then shows an answer, not a card). What is checked is that
 * no response ever puts a place, or a word like "both", on the card.
 */
async function everyTurn(turns: string[]) {
  const messages: ChatMessage[] = [];
  const responses: (Awaited<ReturnType<typeof proposeFormForTurn>> | null)[] = [];
  let open: string | undefined;
  for (const text of turns) {
    const message = said(text);
    const response = await proposeFormForTurn({
      history: messages,
      question: message.content,
      questionMessageId: message.id,
      actor: { role: state.role as never, scope: state.scope as AccessScope },
      summaries: await listTemplateSummaries(),
      today: "2026-10-21",
      policyManual: async () => (state.manual?.chunks as never) ?? null,
      ...(open ? { continueTemplateKey: open } : {}),
    });
    responses.push(response);
    if (response?.formProposal) open = response.formProposal.templateKey;
    messages.push(message, {
      id: `a${sequence}`,
      role: "assistant",
      content: response?.content ?? "(answered outside the forms path)",
      createdAt: "2026-10-21T18:00:01Z",
      ...(response?.formProposal ? { formProposal: response.formProposal } : {}),
    } as ChatMessage);
  }
  return responses;
}

/* Synthetic people only. */
const DIRECTORY = [
  { id: "e-1", firstName: "Pat", lastName: "Rivera", preferredFirstName: null, employmentStatus: "active", salonIds: ["loc-0310"] },
  { id: "e-2", firstName: "Sam", lastName: "Jones", preferredFirstName: null, employmentStatus: "active", salonIds: ["loc-0310"] },
];

/* THE MANUAL AS THE KNOWLEDGE BASE HOLDS IT: real headings, and the page the manual prints. */
const chunk = (index: number, heading: string, printedPage: number, body: string, sections = [{ heading, page: printedPage }]) => ({
  chunkIndex: index,
  page: printedPage + 1,
  printedPage,
  sections,
  section: heading,
  content: `${printedPage} | P a g e\n${heading}\n${body}`,
});

const MANUAL = {
  chunks: [
    chunk(30, "Standards of Conduct", 12, "The following are examples (non-inclusive list) of infractions that may result in disciplinary\naction:\no Insubordination -the refusal to follow the directions of the manager.\no Register / Bank shortages"),
    chunk(33, "Attendance", 14, "It is the responsibility of each employee to know his or her work schedule and to always be on\ntime."),
    chunk(34, "Late Opening", 15, "When an employee assigned to open a location is unable to open the location at the proper\ntime, the employee must notify the manager as soon as possible. The employee will reimburse The\nCompany $25.00 via payroll deduction."),
    chunk(43, "Cell Phone/Smart Watch Policy", 19, "Personal Employee cell phones are permitted in the workplace but must be kept out of sight."),
    chunk(64, "Visitors in the Workplace", 30, "For personal visitors, Employees must obtain approval from direct Supervisors each time they\ninvite a visitor into the workplace."),
    // Real headings an account's ordinary words also say ("payroll deduct", "time records"): never cited unasked.
    chunk(100, "Payroll Deductions", 39, "Deductions from an employee's pay are made only as required by law."),
    chunk(98, "Time Records", 36, "Employees must record their own time worked accurately."),
  ],
};

beforeEach(async () => {
  for (const key of Object.keys(store) as (keyof FakeStore)[]) store[key] = [];
  requests.length = 0;
  state.role = "salon_director";
  state.scope = { level: "salon", primaryAreaId: "loc-0310", alsoCoversAreaIds: [] };
  state.draft = { values: {}, checked: {} };
  state.modelNotes = [];
  state.manual = MANUAL;
  state.directory = DIRECTORY;
  sequence = 0;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-21T18:00:00Z"));
  await ensureTemplateLibrary("system");
});

async function filed(turns: string[], observation: string, checked: Record<string, string[]> = {}) {
  const played = await conversation(turns);
  state.draft = { values: { observation: `Observed:\n${observation}` }, checked };
  const { reference } = await played.create();
  return { ...played, form: await review(reference.instanceId) };
}

const SINGLE: AccessScope = { level: "salon", primaryAreaId: "loc-0310", alsoCoversAreaIds: [] };
const MULTI: AccessScope = { level: "salon", primaryAreaId: "loc-0310", alsoCoversAreaIds: ["loc-0311"] };
const DISTRICT: AccessScope = { level: "district", primaryAreaId: "dist-ne-central", alsoCoversAreaIds: [] };
const OPEN = "create a coaching form for pat rivera, late 3 times this week";

describe("F-02: a salon reply never replaces the employee — on the card or on the saved form", () => {
  it.each(["at kearney", "sorry, it's at kearney", "she works at kearney", "grand island"])(
    "salon director, a salon outside their own: %s",
    async (reply) => {
      state.scope = SINGLE;
      const { proposal } = await conversation([OPEN, reply]);
      expect(proposal.templateKey).toBe("coaching");
      expect(proposal.employeeName).toBe("Pat Rivera");
      // Not theirs: never filed against it.
      expect(proposal.locationId).not.toBe("loc-0309");
      expect(proposal.locationId).not.toBe("loc-0307");
    },
  );

  it.each(["kearney", "Kearney", "KEARNEY", "lawrence", "omaha", "sorry, it's grand island"])(
    "a reply that is only a one-word salon never becomes the employee: %s",
    async (reply) => {
      state.scope = SINGLE;
      const responses = await everyTurn([OPEN, reply]);
      expect(responses[0]!.formProposal!.employeeName).toBe("Pat Rivera");
      expect(responses[1]?.formProposal?.employeeName ?? "Pat Rivera").toBe("Pat Rivera");
    },
  );

  it("two salons: naming the second one keeps the employee, and the saved form carries both", async () => {
    state.scope = MULTI;
    const { proposal, form } = await filed([OPEN, "sorry, it's at lincoln o street"], "Pat Rivera was late three times this week.");
    expect(proposal).toMatchObject({ employeeName: "Pat Rivera", locationId: "loc-0311", status: "ready" });
    expect(form.instance.employeeName).toBe("Pat Rivera");
    expect(form.instance.locationId).toBe("loc-0311");
  });

  // Changed on purpose (Pau, 25 Nov 2026: "i need this in sunny please"): Kearney is in this district on the roster, so
  // it is now the salon on the form (`dm-district-forms-visibility.test.ts`). The employee still stays.
  it("a district manager: the employee stays, and a salon of their district is the salon", async () => {
    state.role = "district_manager";
    // Pat's salon (Lincoln O Street) is in Omaha NE from January 2027 (Madeline, 28 Dec 2026), so this manager covers both.
    state.scope = { ...DISTRICT, alsoCoversAreaIds: ["dist-omaha-ne"] };
    const { proposal } = await conversation([OPEN, "at kearney"]);
    // Changed on purpose (E2, owner's review, 28 Nov 2026): a district manager's names are checked against the roster of
    // the salons they cover, so the card takes the roster's spelling, as a salon manager's does ("Pat Rivera", above).
    expect(proposal.employeeName).toBe("Pat Rivera");
    expect(proposal.locationId).toBe("loc-0309");
  });

  it("with nobody named yet, a salon reply is not the employee", async () => {
    for (const reply of ["kearney", "at kearney", "grand island"]) {
      const responses = await everyTurn(["i need a coaching form", reply]);
      expect(responses[1]?.formProposal?.employeeName ?? null).toBeNull();
    }
  });

  it("an explicit change of person still changes it, and is what gets saved", async () => {
    const { proposal, form } = await filed([OPEN, "at kearney", "actually it's for sam jones"], "Sam Jones was late.");
    expect(proposal.employeeName).toBe("Sam Jones");
    expect(form.instance.employeeName).toBe("Sam Jones");
  });

  it("'not pat rivera, it's dana moss' names Dana Moss", async () => {
    const { proposal } = await conversation([OPEN, "not pat rivera, it's dana moss"]);
    expect(proposal.employeeName).toBe("dana moss");
  });
});

describe("F-09: a role before the name names the subject", () => {
  it.each([
    ["Create a CA for the manager Jane Doe, she was late", "dpoa", "Jane Doe"],
    ["coaching form for her coworker Amy Lee, she was late twice", "coaching", "Amy Lee"],
    ["coaching form for my assistant manager jane doe, late twice", "coaching", "jane doe"],
  ])("%s", async (text, templateKey, employee) => {
    const { last } = await conversation([text]);
    expect(last.formProposal?.templateKey).toBe(templateKey);
    expect(last.formProposal?.employeeName).toBe(employee);
    expect(last.content).not.toMatch(/who is this/i);
  });

  it("someone else in the account is not asked about", async () => {
    const { proposal } = await conversation(["Create a coaching form for Jane Smith. Her coworker Amy Lee covered her shift"]);
    expect(proposal.employeeName).toBe("Jane Smith");
  });
});

describe("F-06: two people is a question, never a form for one of them", () => {
  it("asks which of them, with no ready card", async () => {
    const { last } = await conversation(["coaching form for pat rivera and sam jones, both late"]);
    expect(last.formProposal?.status ?? "needs_employee").toBe("needs_employee");
    expect(last.formProposal?.employeeName ?? null).toBeNull();
    expect(last.content).toMatch(/pat rivera/i);
    expect(last.content).toMatch(/sam jones/i);
  });

  it("the answer naming one of them proceeds for that person, and only that person is saved", async () => {
    const { proposal, form } = await filed(
      ["coaching form for pat rivera and sam jones, both late", "sam jones"],
      "Sam Jones was late.",
    );
    expect(proposal).toMatchObject({ employeeName: "Sam Jones", status: "ready" });
    expect(form.instance.employeeName).toBe("Sam Jones");
  });

  it("'both' or 'either' is not an employee", async () => {
    for (const reply of ["both", "either"]) {
      const responses = await everyTurn(["coaching form for pat rivera and sam jones, both late", reply]);
      expect(responses[1]?.formProposal?.employeeName ?? null).toBeNull();
    }
  });
});

describe("spelling: the manager's own, unless the directory matches exactly", () => {
  it("off the directory: as typed, on the card and on the saved form", async () => {
    const { proposal, form } = await filed(["coaching form for jane doe, late twice"], "Jane was late.");
    expect(proposal.employeeName).toBe("jane doe");
    expect(form.instance.employeeName).toBe("jane doe");
  });

  it("all capitals stay as typed", async () => {
    const { proposal } = await conversation(["COACHING FORM FOR JANE DOE"]);
    expect(proposal.employeeName).toBe("JANE DOE");
  });

  it("an exact directory match lends the directory's spelling", async () => {
    const { proposal, form } = await filed([OPEN], "Pat was late.");
    expect(proposal.employeeName).toBe("Pat Rivera");
    expect(form.instance.employeeName).toBe("Pat Rivera");
  });
});
