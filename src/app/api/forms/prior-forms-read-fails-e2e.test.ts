import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fakeSupabase, type FakeStore } from "@/test/fake-supabase";
import type { AccessScope, ChatMessage } from "@/types";

/**
 * ============================================================================
 * THE CHAT AND THE DRAFT WHEN THE FORMS ON FILE CANNOT BE READ (audit, 28 Nov 2026, finding 2)
 * ============================================================================
 *
 * The audit: a failed read of the employee's history read as "no prior forms". The chat said nothing, and with
 * ALL_FIELDS_REQUIRED_ENABLED (on in production) the draft wrote "N/A" into Prior actions: a Corrective Action drafted
 * as the first, and a record telling HR there was no history. Now the chat says it couldn't check the forms on file and
 * asks the manager to check Prior actions, and the drafted form's box is left blank. With the read working, nothing
 * changes. The older chat path end to end, as qa-w3-prior-forms-identity.test.ts runs it: conversation -> proposal ->
 * `createInlineForm` -> POST /api/forms/instances -> POST .../draft -> GET .../[id]. Invented names only.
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

const state = vi.hoisted(() => ({ role: "salon_director", scope: null as unknown, formsOnFileDown: false }));

vi.mock("@/lib/supabase/server", () => ({ getSupabaseAdmin: () => fakeSupabase(store) }));
/** The forms-on-file read (a list read by the person's name) throws while `state.formsOnFileDown`, as an outage would. */
vi.mock("@/lib/forms/instances", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/forms/instances")>();
  return {
    ...actual,
    listInstances: ((...args: Parameters<typeof actual.listInstances>) => {
      const filter = args[1] as { employeeNameWords?: readonly string[] } | undefined;
      if (state.formsOnFileDown && filter?.employeeNameWords?.length) return Promise.reject(new Error("test fault: forms on file unreachable"));
      return actual.listInstances(...args);
    }) as typeof actual.listInstances,
  };
});

vi.mock("@/lib/api/respond", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api/respond")>();
  return { ...actual, assertLiveMode: () => {}, assertNoConfigurationProblems: () => {}, assertWithinRateLimit: () => {} };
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
        identity: { subject: "manager-1", email: "m@example.com", displayName: "Manager", role: state.role, scope: state.scope, verified: true },
        permission,
        provider: "supabase",
      };
    },
  };
});

vi.mock("@/lib/ai/anthropic", () => ({
  getAnthropicClient: () => ({
    messages: {
      create: async () => ({
        content: [
          {
            type: "tool_use",
            name: "write_form_fields",
            input: { values: { observation: "Observed: Wren Ashdown arrived 30 minutes late today." }, checked: { warning_type: ["verbal"] } },
          },
        ],
      }),
    },
  }),
}));

vi.mock("@/lib/knowledge/providers/supabase", () => ({
  SupabaseKnowledgeProvider: class {
    async search() {
      return [];
    }
    async fetchRoleGrounding() {
      const row = (index: number, locator: string) => ({
        chunk_id: `pmf-${index}`,
        document_id: "doc-progression",
        document_title: "ASK SUNNY PERFORMANCE MANAGEMENT FRAMEWORK KB TEXT",
        category: "leadership_coaching",
        locator,
        page: null,
        section: null,
        content: `Framework text: ${locator}.`,
        similarity: 0,
      });
      return {
        ok: true,
        grounding: {
          role: { id: "performance_management_framework" },
          documentId: "doc-progression",
          documentTitle: "ASK SUNNY PERFORMANCE MANAGEMENT FRAMEWORK KB TEXT",
          matchedBy: "tag",
          rows: [row(0, "SECTION 2 – PERFORMANCE MANAGEMENT LADDER"), row(1, "10.7 Final operating rule for Ask Sunny")],
          presentGroups: ["escalation_ladder", "final_operating_rule"],
        },
      };
    }
    async fetchOfficialPolicyManual() {
      return { ok: false, reason: "not needed" };
    }
  },
}));

vi.mock("@/lib/knowledge", () => ({
  getKnowledgeProvider: () => {
    throw new Error("browser knowledge client");
  },
}));

process.env.NEXT_PUBLIC_DEMO_MODE = "false";

const { ensureTemplateLibrary, listTemplateSummaries } = await import("@/lib/forms/repository");
const { proposeFormForTurn } = await import("@/lib/ai/form-proposal");
const { createInlineForm } = await import("@/features/chat/create-inline-form");
const { priorFormsReadingForChat } = await import("@/lib/forms/prior-forms");
const { loadInstance } = await import("@/lib/forms/instances");
const instancesRoute = await import("./instances/route");
const instanceRoute = await import("./instances/[id]/route");
const draftRoute = await import("./instances/[id]/draft/route");

function joinOverview() {
  for (const row of store.form_instances ?? []) {
    const template = store.form_templates!.find((entry) => entry.id === row.template_id);
    const version = store.form_template_versions.find((entry) => entry.id === row.template_version_id);
    Object.assign(row, {
      form_date: row.form_date ?? "2026-09-29",
      template_key: template?.key,
      template_name: template?.name,
      layout_family: template?.layout_family,
      template_version: version?.version,
    });
  }
}

async function call<T>(url: string, init?: RequestInit): Promise<T> {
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

async function priorActionsOn(id: string): Promise<string | null> {
  joinOverview();
  const response = await instanceRoute.GET(new Request(`https://app.test/api/forms/instances/${id}`), { params: Promise.resolve({ id }) });
  expect(response.status).toBe(200);
  const { values } = (await response.json()) as { values: { fieldKey: string; value: string | null }[] };
  return values.find((row) => row.fieldKey === "prior_actions")?.value ?? null;
}

/** A finalized form on file, filed by somebody else (another manager's record). */
async function onFile(templateKey: string, formDate: string, employeeName: string, locationId: string, level = "verbal") {
  const { createInstance, finalizeInstance, saveInstanceValues } = await import("@/lib/forms/instances");
  const instance = await createInstance({ templateKey, variantKey: null, employeeName, locationId, createdBy: "manager-2", source: "ask_sunny", formDate });
  if (templateKey === "dpoa") await saveInstanceValues(instance.id, { checked: { warning_type: [level] } }, "manager-2");
  // A record filed before ALL_FIELDS_REQUIRED_ENABLED: finalized as it was then.
  const required = process.env.ALL_FIELDS_REQUIRED_ENABLED;
  delete process.env.ALL_FIELDS_REQUIRED_ENABLED;
  await finalizeInstance(instance.id, "manager-2", null, { acknowledgeUnverifiedPolicy: true });
  if (required !== undefined) process.env.ALL_FIELDS_REQUIRED_ENABLED = required;
  joinOverview();
  return instance;
}

const actor = () => ({ role: state.role as never, scope: state.scope as AccessScope, subject: "manager-1", verified: true });

let sequence = 0;
const said = (content: string): ChatMessage => ({ id: `m${(sequence += 1)}`, role: "user", content, createdAt: "2026-09-29T15:00:00Z" });

/** Two manager turns through the real proposal, as the browser sends them, then Create draft. */
async function caFor(name: string, second = "verbal, payroll deduct no.", where = "") {
  const messages: ChatMessage[] = [];
  let proposal: NonNullable<Awaited<ReturnType<typeof proposeFormForTurn>>>["formProposal"];
  let content = "";
  for (const text of [`I need a CA for ${name}${where}. She was 30 minutes late today.`, second]) {
    const message = said(text);
    const response = await proposeFormForTurn({
      history: messages,
      question: message.content,
      questionMessageId: message.id,
      actor: actor(),
      summaries: await listTemplateSummaries(),
      today: "2026-09-29",
      priorFormsOnFile: (employeeName, locationId) => priorFormsReadingForChat(actor(), employeeName, locationId),
      ...(proposal ? { continueTemplateKey: proposal.templateKey } : {}),
    });
    expect(response?.formProposal, text).toBeDefined();
    proposal = response!.formProposal!;
    content = response!.content;
    messages.push(message, { id: `a${sequence}`, role: "assistant", content, createdAt: "2026-09-29T15:00:01Z", formProposal: proposal } as ChatMessage);
  }
  const result = await createInlineForm({ proposal: proposal!, messages: messages.filter((m) => m.role === "user"), call, onCreated: () => {} });
  return { content, proposal: proposal!, id: result.reference.instanceId };
}

beforeEach(async () => {
  for (const key of Object.keys(store) as (keyof FakeStore)[]) store[key] = [];
  state.role = "salon_director";
  state.scope = { level: "salon", primaryAreaId: "loc-0310", alsoCoversAreaIds: [] };
  state.formsOnFileDown = false;
  process.env.ALL_FIELDS_REQUIRED_ENABLED = "true";
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-09-29T15:00:00Z"));
  await ensureTemplateLibrary("system");
});
afterEach(() => {
  delete process.env.ALL_FIELDS_REQUIRED_ENABLED;
});

const COULD_NOT_CHECK = "I couldn't check **Wren Ashdown**'s forms on file just now, so I can't say whether there are prior coaching or corrective actions. Please check Prior actions before you finalize.";

describe("the forms on file cannot be read", () => {
  it('the reply says it couldn\'t check and asks the manager to check Prior actions; the drafted form\'s Prior actions is never "N/A"', async () => {
    await onFile("dpoa", "2026-09-21", "Wren Ashdown", "loc-0310");
    state.formsOnFileDown = true;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { content, id } = await caFor("Wren Ashdown");
    warn.mockRestore();
    expect(content).toContain(COULD_NOT_CHECK);
    expect(content).not.toContain("On file in Form Monitoring");
    const prior = (await priorActionsOn(id)) ?? "";
    expect(prior, `Prior actions was written "${prior}" though the forms on file could not be read`).not.toMatch(/^\s*(?:n\s*\/?\s*a\.?|none\b.*)\s*$/i);
    expect(prior.trim()).toBe("");
    // Recorded on the form, so Finalize does not write "N/A" into the box either.
    const loaded = (await loadInstance(id))!;
    expect(loaded.events.some((event) => event.kind === "drafted" && Array.isArray(event.detail?.priorFormsUnavailable))).toBe(true);
  });
});

describe("control: the forms on file are read", () => {
  it('nothing on file: no "couldn\'t check", and Prior actions reads "N/A" as before', async () => {
    const { content, id } = await caFor("Wren Ashdown");
    expect(content).not.toContain("couldn't check");
    expect(await priorActionsOn(id)).toBe("N/A");
    const loaded = (await loadInstance(id))!;
    expect(loaded.events.some((event) => Array.isArray(event.detail?.priorFormsUnavailable))).toBe(false);
  });

  it("a Verbal CA on file: read back in chat and written onto the form, as before", async () => {
    await onFile("dpoa", "2026-09-21", "Wren Ashdown", "loc-0310");
    const { content, id } = await caFor("Wren Ashdown");
    expect(content).toContain("**On file in Form Monitoring for Wren Ashdown:** Verbal corrective action — signed 09/21/2026.");
    expect(content).not.toContain("couldn't check");
    expect(await priorActionsOn(id)).toBe("Verbal corrective action — signed 09/21/2026");
  });
});
