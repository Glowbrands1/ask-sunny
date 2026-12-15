import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { draftNoInventedPlanEnabled, modelWarningLevelDiscardedEnabled } from "@/lib/config/chat-quality-flags";

import { parseFormDocument } from "@/lib/forms/document";
import { TEMPLATE_SEEDS } from "@/lib/forms/library";

/*
 * CHANGED ON PURPOSE, Corrective Action revision 8 (client request, template
 * approved 4 Nov 2026): expectations on the current form read its four boxes.
 * Tardiness/Leaving Early and Absenteeism are Attendance Policy; Under
 * Performance and Violation of Company Policies are Standards of Conduct.
 * Forms filed on revision 6 or 7 keep their boxes: see
 * `src/lib/forms/offense-revision-8.test.ts`.
 */

/**
 * ============================================================================
 * THE DRAFT ROUTE, EXERCISED RATHER THAN READ
 * ============================================================================
 *
 * The guards on this route were covered by source scans, and a source scan
 * cannot answer the questions that matter here: did the framework's text
 * actually reach the model, did the refusal actually skip the model, and did a
 * refused selection actually fail to reach the persistence call. A mutation that
 * changed a CONDITION rather than deleting a CALL passed every one of those
 * scans while disabling the guard.
 *
 * So this file runs `POST` with the model, the store and every provider mocked,
 * and asserts on WHAT CLAUDE WAS SENT and WHAT THE PERSISTENCE LAYER RECEIVED.
 */

const state = vi.hoisted(() => ({
  /** The prompt the model was given, or null if it was never called. */
  modelInput: null as Record<string, unknown> | null,
  modelCalls: 0,
  /** What the model returns as its tool input. */
  toolInput: {} as Record<string, unknown>,
  /** Role id -> result. */
  roleResults: {} as Record<string, unknown>,
  roleCalls: [] as string[],
  /** Everything handed to the persistence call, in order. */
  persisted: [] as {
    values: Record<string, string>;
    checked: Record<string, string[]>;
    /* The write-time guard reads this, so it is asserted rather than assumed. */
    provenance: Record<string, Record<string, unknown>>;
  }[],
  /** Approved policy `groundPolicy` should find. Empty means none. */
  policyHits: [] as unknown[],
  /** Every call `groundPolicy` made, so the filter itself is assertable. */
  policySearches: [] as { query: string; categories?: string[] }[],
  /** The instance and version the route loads. */
  templateKey: "follow-up-coaching",
  /*
   * THE PUBLISHED VERSION THIS INSTANCE IS PINNED TO, in the one respect that
   * differs between them. An instance created before `policy_violated` was
   * redefined is pinned to a version where the field is still `policyGrounded`,
   * and re-publishing cannot reach it — pinned versions are immutable. Set this
   * to stand where those instances stand.
   */
  policyViolatedGroundedOnPinnedVersion: false,
  /*
   * The official policy manual, as `fetchOfficialPolicyManual` returns it.
   * Null means the knowledge base holds no manual — which is the state every
   * test that does not care about citations runs in.
   */
  policyManual: null as unknown,
  /** The role recorded on the instance. Decides which section of a split. */
  employeeRole: null as string | null,
  /** The employee on the record, when a test names one (default: the synthetic Jordan Vance). */
  employeeName: null as string | null,
  /** One tool input per model call, in order, when set (the last repeats); otherwise `toolInput`. */
  toolInputs: [] as Record<string, unknown>[],
}));

vi.mock("@/lib/api/respond", () => ({
  assertLiveMode: () => {},
  assertNoConfigurationProblems: () => {},
  assertWithinRateLimit: () => {},
  errorResponse: (error: unknown) => {
    throw error;
  },
}));

vi.mock("@/lib/forms/instance-scope", () => ({
  InstanceNotVisibleError: class InstanceNotVisibleError extends Error {},
  // The forms-on-file read's filter and check (see `listInstances` below): this manager sees every row it returns.
  instanceListFilterFor: () => ({}),
  visibleInstances: (_actor: unknown, rows: unknown[]) => rows,
  authorizeInstance: async () => {
    const seed = TEMPLATE_SEEDS.find((entry) => entry.key === state.templateKey)!;
    const document = parseFormDocument(seed.document);

    if (state.policyViolatedGroundedOnPinnedVersion) {
      for (const block of document.blocks) {
        if (block.kind === "field" && block.field.key === "policy_violated") {
          (block.field as { policyGrounded?: boolean }).policyGrounded = true;
        }
      }
    }

    return {
      actor: { id: "demo:salon_director:QA", role: "salon_director", verified: false, scope: null },
      loaded: {
        instance: {
          id: "form-1",
          templateKey: seed.key,
          templateName: seed.name,
          layoutFamily: seed.layoutFamily,
          variantKey: seed.variants[0]?.key ?? null,
          employeeName: state.employeeName ?? "Jordan Vance (test)",
          employeeRole: state.employeeRole,
          locationName: "MO Kansas City Wornall",
          /*
           * `form_date` is set when the record is created and defaults to
           * today, so a manager answering "3. today" has already had it
           * resolved server-side. The corrective path reads it rather than
           * asking the model for a date. See `form-date-grounding.ts`.
           */
          formDate: "2026-09-10",
          status: "draft",
        },
        version: {
          document,
          variants: seed.variants,
        },
      },
    };
  },
}));

vi.mock("@/lib/knowledge/providers/supabase", () => ({
  SupabaseKnowledgeProvider: class {
    async search(input: { query: string; categories?: string[] }) {
      state.policySearches.push(input);
      return state.policyHits;
    }
    async fetchRoleGrounding(role: { id: string }) {
      state.roleCalls.push(role.id);
      return state.roleResults[role.id] ?? null;
    }
    async fetchOfficialPolicyManual() {
      return (
        state.policyManual ?? {
          ok: false,
          reason: "The official policy manual is not in the knowledge base.",
        }
      );
    }
  },
}));

// `groundPolicy` searches through this. An empty result is "no approved policy".
vi.mock("@/lib/knowledge", () => ({
  /* Server code must search through SupabaseKnowledgeProvider; the browser client cannot run here. */
  getKnowledgeProvider: () => {
    throw new Error("getKnowledgeProvider() is the browser knowledge client and must not be used on the server");
  },
}));

/*
 * FORM_EDIT_SINGLE_WRITER_ENABLED (step 2b, ported from Ask Bubbles): the one
 * writer (`form-write.ts`) reads the form before and after it writes, so this
 * mock also has a `loadInstance` that returns the form as the writers below
 * saved it (`src/test/forms/saved-form-instances.ts`). Flag off, the writers
 * behave exactly as before.
 */
vi.mock("@/lib/forms/instances", async () =>
  (await import("@/test/forms/saved-form-instances")).savedFormInstances(
    {
  /*
   * The forms on file for the employee: none, read successfully (as production reads them). Added on purpose (audit, 28
   * Nov 2026): without it the history read failed in this stand-in, and a failed read now leaves Prior actions to the
   * manager instead of keeping a "None" line.
   */
  listInstances: async () => [],
  // MODEL_WARNING_LEVEL_DISCARDED_ENABLED: a level the manager said is written as their statement, before the model runs.
  applyStatedFacts: async (_id: string, stated: { values?: Record<string, string>; checked?: Record<string, string[]> }) => [
    ...Object.keys(stated.values ?? {}),
    ...Object.keys(stated.checked ?? {}),
  ],
  applyAssistantDraft: async (
    _id: string,
    draft: { values: Record<string, string>; checked: Record<string, string[]> },
    _actor: string,
    provenance: Record<string, Record<string, unknown>> = {},
  ) => {
    state.persisted.push({
      values: draft.values ?? {},
      checked: draft.checked ?? {},
      provenance,
    });
    return {
      accepted: { values: draft.values ?? {}, checked: draft.checked ?? {} },
      rejected: [],
      policyRefused: [],
    };
  },
    },
    async (id) =>
      (await (await import("@/lib/forms/instance-scope")).authorizeInstance(new Request("http://localhost/api/forms"), id, "view")).loaded,
  ),
);
beforeEach(async () => (await import("@/test/forms/saved-form-instances")).resetSavedForms());

vi.mock("@/lib/ai/anthropic", () => ({
  getAnthropicClient: () => ({
    messages: {
      create: async (input: Record<string, unknown>) => {
        state.modelCalls += 1;
        state.modelInput = input;
        return {
          content: [{ type: "tool_use", name: "write_form_fields", input: (state.toolInputs.length > 0 ? state.toolInputs[Math.min(state.modelCalls - 1, state.toolInputs.length - 1)] : undefined) ?? state.toolInput }],
        };
      },
    },
  }),
}));

/* ------------------------------------------------------------- fixtures -- */

const PROGRESSION_ID = "performance_management_framework";

function healthyProgression() {
  return {
    ok: true as const,
    grounding: {
      role: { id: PROGRESSION_ID },
      documentId: "doc-progression",
      documentTitle: "ASK SUNNY PERFORMANCE MANAGEMENT FRAMEWORK KB TEXT",
      matchedBy: "tag" as const,
      rows: [
        {
          chunk_id: "pmf-0",
          document_id: "doc-progression",
          document_title: "ASK SUNNY PERFORMANCE MANAGEMENT FRAMEWORK KB TEXT",
          category: "leadership_coaching",
          locator: "SECTION 2 – PERFORMANCE MANAGEMENT LADDER",
          page: null,
          section: null,
          content: "Solve the issue at the lowest appropriate level.",
          similarity: 0,
        },
        {
          chunk_id: "pmf-1",
          document_id: "doc-progression",
          document_title: "ASK SUNNY PERFORMANCE MANAGEMENT FRAMEWORK KB TEXT",
          category: "leadership_coaching",
          locator: "10.7 Final operating rule for Ask Sunny",
          page: null,
          section: null,
          content: "Classify the issue: skill, knowledge, confidence, effort, policy or leadership.",
          similarity: 0,
        },
      ],
      presentGroups: ["escalation_ladder", "final_operating_rule"],
    },
  };
}

const DOWN = { ok: false, failure: { code: "role_document_not_found", detail: "x" } };

async function post(notes: string) {
  const { POST } = await import("./instances/[id]/draft/route");
  const request = new Request("http://localhost/api/forms/instances/form-1/draft", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ notes }),
  });
  const response = await POST(request, { params: Promise.resolve({ id: "form-1" }) });
  return (await response.json()) as Record<string, unknown>;
}

/** The whole user-turn prompt the model was sent. */
function prompt(): string {
  const messages = state.modelInput?.messages as { content: string }[] | undefined;
  return messages?.[0]?.content ?? "";
}

function systemPrompt(): string {
  return String(state.modelInput?.system ?? "");
}

const NOTES =
  "She skipped the membership conversation with two eligible guests. We coached this last month and agreed to look again in two weeks.";

beforeEach(() => {
  vi.resetModules();
  state.modelInput = null;
  state.modelCalls = 0;
  state.toolInput = {};
  state.roleCalls = [];
  state.roleResults = { [PROGRESSION_ID]: healthyProgression() };
  state.persisted = [];
  state.policyHits = [];
  state.policySearches = [];
  state.templateKey = "follow-up-coaching";
  state.policyViolatedGroundedOnPinnedVersion = false;
  state.policyManual = null;
  state.employeeRole = null;
  state.employeeName = null;
  state.toolInputs = [];
});

/* ==================================================================== */
/*  THE FRAMEWORK REACHES THE DRAFT                                     */
/* ==================================================================== */

describe("the progression framework reaches a governed draft", () => {
  it("sends the framework's own text, with its provenance, for Follow-Up Coaching", async () => {
    await post(NOTES);

    expect(state.roleCalls).toContain(PROGRESSION_ID);
    expect(state.modelCalls).toBe(1);

    // The framework's own rows, not a paraphrase living in the route.
    expect(prompt()).toContain("PERFORMANCE MANAGEMENT FRAMEWORK");
    expect(prompt()).toContain("Solve the issue at the lowest appropriate level.");
    // With provenance a reader could follow back to the Knowledge Base.
    expect(prompt()).toContain("ASK SUNNY PERFORMANCE MANAGEMENT FRAMEWORK KB TEXT");
    expect(prompt()).toContain("SECTION 2 – PERFORMANCE MANAGEMENT LADDER");
  });

  it("sends it for the DPOA too", async () => {
    state.templateKey = "dpoa";
    await post(NOTES);

    expect(state.roleCalls).toContain(PROGRESSION_ID);
    expect(prompt()).toContain("Solve the issue at the lowest appropriate level.");
  });

  it("carries the reasoning order in the system prompt", async () => {
    await post(NOTES);

    expect(systemPrompt()).toMatch(/classify it as a skill, knowledge, confidence, effort, policy or leadership issue/i);
    expect(systemPrompt()).toMatch(/LOWEST rung that fits/);
    expect(systemPrompt()).toMatch(/NEVER SELECT A TERMINATION, DEMOTION OR SUSPENSION/);
    expect(systemPrompt()).toMatch(/LEAVE THE STEP UNSET/);
  });

  it("does NOT send it, or the rules, for the plain Coaching Form", async () => {
    /*
     * The exclusion, behaviourally. The framework fails closed, so governing
     * the everyday coaching form would mean a corpus missing one document could
     * not draft the form a Salon Director reaches for most.
     */
    state.templateKey = "coaching";
    await post(NOTES);

    expect(state.roleCalls).not.toContain(PROGRESSION_ID);
    expect(state.modelCalls).toBe(1);
    expect(prompt()).not.toContain("PERFORMANCE MANAGEMENT FRAMEWORK");
    expect(systemPrompt()).not.toMatch(/LOWEST rung that fits/);
  });
});

/* ==================================================================== */
/*  UNAVAILABLE MEANS NO AI DRAFT                                       */
/* ==================================================================== */

describe("a governed draft is blocked when the framework is unavailable", () => {
  it.each(["follow-up-coaching", "dpoa", "policy-review", "sdit-epp"])(
    "%s is not drafted at all",
    async (key) => {
      state.templateKey = key;
      state.roleResults = { [PROGRESSION_ID]: DOWN };

      const payload = await post(NOTES);

      // THE MODEL IS NEVER CALLED. No general-HR fallback.
      expect(state.modelCalls).toBe(0);
      // And nothing is written.
      expect(state.persisted).toEqual([]);

      // The form stays usable by hand, and the notice says why.
      expect(String(payload.notice)).toContain("Performance Management Framework");
    // Silent-failure check (15 Dec 2026): sent as the card's warning too, so the blank form is never shown as drafted.
    expect(String(payload.warning)).toContain("Performance Management Framework");
      expect(payload.values).toEqual({});
      expect(payload.checked).toEqual({});
    },
  );

  it("blocks on a retrieval outage as well as a missing document", async () => {
    state.templateKey = "dpoa";
    state.roleResults = {};
    // The provider throwing, rather than returning an unhealthy result.
    const { SupabaseKnowledgeProvider } = await import("@/lib/knowledge/providers/supabase");
    vi.spyOn(SupabaseKnowledgeProvider.prototype, "fetchRoleGrounding").mockRejectedValue(
      new Error("network"),
    );

    const payload = await post(NOTES);

    expect(state.modelCalls).toBe(0);
    expect(String(payload.notice)).toContain("Performance Management Framework");
    // Silent-failure check (15 Dec 2026): sent as the card's warning too, so the blank form is never shown as drafted.
    expect(String(payload.warning)).toContain("Performance Management Framework");
  });

  it("still drafts the Coaching Form when the framework is down", async () => {
    // The point of the exclusion: an ungoverned form is unaffected.
    state.templateKey = "coaching";
    state.roleResults = { [PROGRESSION_ID]: DOWN };

    await post(NOTES);

    expect(state.modelCalls).toBe(1);
  });
});

/* ==================================================================== */
/*  A TERMINATION NEVER REACHES THE STORE                               */
/* ==================================================================== */

describe("a sensitive final action never reaches the persistence call", () => {
  beforeEach(() => {
    state.templateKey = "dpoa";
    // Approved policy exists, so the policy fields are not the thing being
    // tested here.
    state.policyHits = [
      {
        chunkId: "c1",
        documentId: "doc-manual",
        documentTitle: "JBA Policy Manual",
        locator: "Page 12",
        content: "Attendance standards are set out as follows.",
        score: 0.9,
      },
    ];
  });

  it("strips a model-selected termination before anything is stored", async () => {
    state.toolInput = {
      values: { observation: "Arrived late three times in two weeks." },
      checked: { warning_type: ["written", "termination"] },
    };

    const payload = await post(NOTES);

    expect(state.persisted).toHaveLength(1);
    // Changed on purpose (14 Nov 2026, MODEL_WARNING_LEVEL_DISCARDED_ENABLED): the model never sets the Type of Warning;
    // these notes state no level, so with the flag on nothing is ticked (the Termination is still refused and reported).
    expect(state.persisted[0]!.checked.warning_type).toEqual(modelWarningLevelDiscardedEnabled() ? undefined : ["written"]);
    expect(state.persisted[0]!.checked.warning_type ?? []).not.toContain("termination");

    // And the manager is told, because a silently unticked box reads as "Ask
    // Sunny judged this not to apply".
    expect(String(payload.notice)).toMatch(/termination, demotion or suspension/i);
    // Silent-failure check (15 Dec 2026): a refused box is the guard working, not a failure: never the card's warning.
    expect(payload.warning ?? null).toBeNull();
    expect(payload.sensitiveRefused).toEqual({ warning_type: ["termination"] });
  });

  it("stores no selection at all when the sensitive action was the only one", async () => {
    state.toolInput = {
      values: { observation: "Repeated policy breach." },
      checked: { warning_type: ["termination"] },
    };

    await post(NOTES);

    expect(state.persisted[0]!.checked.warning_type).toBeUndefined();
  });

  it("leaves a legitimate written warning alone", async () => {
    state.toolInput = {
      values: { observation: "Third occurrence after documented coaching." },
      checked: { warning_type: ["written"] },
    };

    const payload = await post(NOTES);

    // Changed on purpose (14 Nov 2026, MODEL_WARNING_LEVEL_DISCARDED_ENABLED): the model never sets the Type of Warning;
    // these notes state no level, so with the flag on nothing is ticked.
    expect(state.persisted[0]!.checked.warning_type).toEqual(modelWarningLevelDiscardedEnabled() ? undefined : ["written"]);
    expect(payload.sensitiveRefused).toEqual({});
    // Control (silent-failure check, 15 Dec 2026): nothing refused, no warning on the card.
    expect(payload.warning ?? null).toBeNull();
  });
});

/* ==================================================================== */
/*  UNVERIFIED POLICY NEVER REACHES THE STORE                           */
/* ==================================================================== */

describe("an unverified policy value never reaches the persistence call", () => {
  /*
   * THE MODEL'S OWN POLICY WORDING NEVER REACHES THE RECORD.
   *
   * Both fields are derived now — Policy Violated from the ticked offense,
   * Direct policy from the retrieved manual — so a model that composed a
   * plausible policy title and a consequence quoted from memory has both
   * replaced. With nothing retrieved and no box ticked, both come out empty.
   */
  it("never persists a policy title or quotation the model composed", async () => {
    state.templateKey = "dpoa";
    // No approved policy matched, and the model ticked nothing.
    state.policyHits = [];
    state.toolInput = {
      values: {
        observation: "Arrived twenty minutes late.",
        policy_violated: "Attendance Policy Section 4.2",
        policy_language: "Three unexcused absences result in immediate termination.",
      },
    };

    const payload = await post(NOTES);

    expect(state.persisted).toHaveLength(1);
    const values = state.persisted[0]!.values;

    expect(values.policy_violated).toBeUndefined();
    expect(values.policy_language).toBeUndefined();
    // Neither invention survives anywhere on the record.
    expect(JSON.stringify(values)).not.toContain("Attendance Policy Section 4.2");
    expect(JSON.stringify(values)).not.toContain("immediate termination");
    // The ordinary field still went through.
    expect(values.observation).toBe("Arrived twenty minutes late.");

    /*
     * BOTH ARE REPORTED AS WANTED AND NOT WRITTEN, for two different reasons:
     * no box was ticked, so there is no category to copy; and no manual
     * answered, so there is none to name. The manager fills both.
     */
    expect(payload.withheld).toEqual(["policy_violated", "policy_language"]);
  });
});

/* ==================================================================== */
/*  THE §9.2 TIMEFRAME                                                  */
/* ==================================================================== */

describe("the follow-up timeframe field", () => {
  it("is permitted, and kept when the manager gave a timeframe", async () => {
    state.toolInput = {
      values: {
        original_topic: "Membership conversations",
        next_follow_up: "In two weeks, at her next closing shift",
      },
    };

    await post(NOTES);

    // The generic no-scheduling rule is replaced for this form, not applied.
    expect(systemPrompt()).toMatch(/ONE FIELD ON THIS FORM ASKS FOR A FOLLOW-UP TIMEFRAME/);
    expect(systemPrompt()).not.toMatch(
      /Do not mention follow-up dates or scheduling at all/,
    );

    // The employee by first name, not by pronoun (HR feedback, 3 Oct 2026).
    expect(state.persisted[0]!.values.next_follow_up).toBe(
      "In two weeks, at Jordan's next closing shift",
    );
  });

  it("is emptied when the manager gave nothing to base one on", async () => {
    state.toolInput = {
      values: {
        original_topic: "Membership conversations",
        next_follow_up: "In two weeks",
      },
    };

    const payload = await post(
      "She skipped the membership conversation with two eligible guests on the floor.",
    );

    expect(state.persisted[0]!.values.next_follow_up).toBeUndefined();
    expect(payload.timeframeEmptied).toEqual(["next_follow_up"]);
  });

  it("keeps the blanket rule on a form with no timeframe field", async () => {
    state.templateKey = "coaching";
    await post(NOTES);

    expect(systemPrompt()).toMatch(/Do not mention follow-up dates or scheduling at all/);
    expect(systemPrompt()).not.toMatch(/ONE FIELD ON THIS FORM ASKS FOR A FOLLOW-UP TIMEFRAME/);
  });
});

/* ==================================================================== */
/*  THE CORRECTIVE ACTION FORM'S ACCEPTANCE CASES                       */
/* ==================================================================== */

/**
 * ============================================================================
 * THE FOUR GENERATION CASES THE BUSINESS ASKED FOR
 * ============================================================================
 *
 * Attendance, dress code, no policy found, and the policy-title echo. All four
 * turn on ONE distinction, which is the whole reason this form is treated
 * differently from every other template in the library:
 *
 *   THE PERFORMANCE MANAGEMENT FRAMEWORK says HOW to reason, classify,
 *   document and structure. It is retrieved deterministically, by the
 *   document's canonical role rather than by hoping semantic search ranks it
 *   highly, and drafting fails closed without it.
 *
 *   THE APPROVED POLICY MANUAL says WHAT THE POLICY IS. It is retrieved
 *   separately, from the manager's own words, filtered to the corpus category
 *   the manual lives in, and it is the ONLY thing that may populate a policy
 *   field or support a claim that a rule was broken.
 *
 * The framework is never allowed to answer the second question. That is what
 * these tests hold in place, and it is why every one of them asserts on both
 * retrievals rather than on the prose that came out.
 */
describe("the Corrective Action Form's generation behaviour", () => {
  beforeEach(() => {
    state.templateKey = "dpoa";
  });

  /** An approved manual entry `groundPolicy` will find. */
  function approvedPolicy(title: string, locator: string, content: string) {
    return [
      {
        chunkId: "policy-1",
        documentId: "doc-manual",
        documentTitle: title,
        locator,
        content,
        score: 0.82,
      },
    ];
  }

  /* ---------------------------------------------------------- attendance -- */

  describe("B. attendance — an employee was late today", () => {
    const LATE = "She was late today. Her shift started at 10 and she clocked in at 10:20.";

    it("retrieves the framework and the approved attendance policy, separately", async () => {
      state.policyHits = approvedPolicy(
        "JBA Policy Manual",
        "Attendance & Punctuality, page 12",
        "Employees are expected to be clocked in and ready to work at their scheduled start time.",
      );
      state.toolInput = {
        values: {
          observation: "Sarah clocked in twenty minutes after her scheduled start time.",
          policy_violated: "Attendance & Punctuality",
          policy_language:
            "Employees are expected to be clocked in and ready to work at their scheduled start time.",
        },
        checked: { offense_type: ["tardiness"] },
      };

      const payload = await post(LATE);

      // HOW: the framework, pinned by its role, with its own provenance.
      expect(state.roleCalls).toContain(PROGRESSION_ID);
      expect(prompt()).toContain("PERFORMANCE MANAGEMENT FRAMEWORK");

      // WHAT: the manual, in its own block, quoted verbatim only.
      expect(prompt()).toContain("APPROVED POLICY (quote only from this, verbatim)");
      expect(prompt()).toContain("Attendance & Punctuality, page 12");

      /*
       * BOTH FIELDS FILLED, AND NEITHER COMPOSED. Policy Violated is the box
       * the manager's account ticked; Direct policy names the manual that
       * answered, with its section and page.
       */
      expect(state.persisted[0]!.values.policy_violated).toBe("Attendance Policy");
      expect(state.persisted[0]!.values.policy_language).toBe(
        "Employees are expected to be clocked in and ready to work at their scheduled start time.\n\n" +
          "Source: JBA Policy Manual — Attendance & Punctuality, page 12",
      );
      expect(payload.policyDerived).toEqual(["policy_violated", "policy_language"]);
      expect(payload.withheld).toEqual([]);

      // Classified as tardiness, from the manager's own account.
      expect(state.persisted[0]!.checked.offense_type).toEqual(["attendance_policy"]);
    });

    it("keeps the observation to what was seen", async () => {
      state.policyHits = [];
      state.toolInput = {
        values: {
          observation:
            "Sarah clocked in twenty minutes after her scheduled start time, which is a violation of the attendance policy.",
        },
      };

      const payload = await post(LATE);

      expect(state.persisted[0]!.values.observation).toBe(
        "Sarah clocked in twenty minutes after her scheduled start time.",
      );
      expect(payload.policyClaims).toEqual({ adjusted: ["observation"], emptied: [] });
    });
  });

  /* ---------------------------------------------------------- dress code -- */

  describe("C. dress code — the QA case, verbatim", () => {
    const SKIRT = "She was wearing a mini skirt today at the Kearny salon.";

    it("does not invent a uniform requirement when the manual has none", async () => {
      state.policyHits = [];
      /*
       * WRITTEN IN THE SHAPE THE FIELD ASKS FOR. Observation of Offense is
       * marked `observed_expectation`, so a draft that ignored the three
       * labelled sections would be emptied by the narrative guard before this
       * one ever saw it — a different rule, correctly applied, and not the
       * one under test here.
       *
       * The date is the manager's own word, "today", for the same reason: an
       * invented calendar date is an ungrounded specific and the narrative
       * guard removes the sentence carrying it. What is left for THIS guard is
       * the finding — the clause that says a rule was broken.
       */
      state.toolInput = {
        values: {
          observation: [
            "Observed: Sarah Test was observed wearing a mini skirt at the Kearny salon today, which is not in compliance with the Sun Tan City dress code policy.",
            "",
            "Expectation: employees are expected to meet the salon's appearance standards for every scheduled shift.",
            "",
            "Going Forward: Sarah checks her outfit against the current standard before her shift and asks a manager when she is unsure.",
          ].join("\n"),
          policy_violated: "Dress Code Violation",
          policy_language: "Employees must wear approved company attire at all times.",
          action_plan: "Sarah must wear pants instead of skirts on every shift.",
        },
        checked: { offense_type: ["dress_code"] },
      };

      const payload = await post(SKIRT);

      // The framework still structures the form.
      expect(state.roleCalls).toContain(PROGRESSION_ID);
      expect(state.persisted).toHaveLength(1);

      // The finding is cut; the fact, and the rest of the shape, survive.
      // The narrative guard puts each label on its own line, so the fact is
      // asserted as its own line rather than as part of the label's.
      const observation = state.persisted[0]!.values.observation!;
      expect(observation).toContain(
        "Sarah Test was observed wearing a mini skirt at the Kearny salon today.",
      );
      expect(observation).not.toMatch(/not in compliance/i);
      expect(observation).not.toMatch(/dress code policy/i);
      expect(observation).toContain("Expectation:");
      // DRAFT_NO_INVENTED_PLAN_ENABLED (intended change, QA 25-26 Oct 2026): on the Corrective Action Form the model's "Going Forward" is dropped — the plan is the manager's Action Plan. Off, it stays as before.
      if (draftNoInventedPlanEnabled()) expect(observation).not.toContain("Going Forward:");
      else expect(observation).toContain("Going Forward:");
      expect(payload.policyClaims).toEqual({ adjusted: ["observation"], emptied: [] });

      /*
       * POLICY VIOLATED IS THE TICKED CATEGORY, which is a restatement of the
       * box printed above it rather than a claim about a manual. DIRECT POLICY
       * is empty, because no manual answered — and the model's invented title
       * and placeholder are both gone.
       */
      expect(state.persisted[0]!.values.policy_violated).toBe("Dress Code Violation");
      expect(state.persisted[0]!.values.policy_language).toBeUndefined();
      expect(payload.withheld).toEqual(["policy_language"]);

      // And the classification the manager's account supports is still ticked.
      expect(state.persisted[0]!.checked.offense_type).toEqual(["dress_code"]);
    });

    it("tells the manager the exact policy still has to be verified", async () => {
      state.policyHits = [];
      state.toolInput = { values: { policy_violated: "Dress Code Violation" } };

      const payload = await post(SKIRT);

      expect(String(payload.notice)).toMatch(/Woven does not see a matching policy in the knowledge base/);
    });

    it("populates the policy fields once the manual actually answers", async () => {
      state.policyHits = approvedPolicy(
        "JBA Policy Manual",
        "Appearance Standards, page 8",
        "Skirts and dresses must reach mid-thigh or longer while on the salon floor.",
      );
      state.toolInput = {
        values: {
          observation: "Sarah was observed wearing a mini skirt on the salon floor.",
        },
        checked: { offense_type: ["dress_code"] },
      };

      const payload = await post(SKIRT);

      expect(state.persisted[0]!.values.policy_violated).toBe("Dress Code Violation");
      expect(state.persisted[0]!.values.policy_language).toBe(
        `${"Skirts and dresses must reach mid-thigh or longer while on the salon floor."}\n\nSource: JBA Policy Manual — Appearance Standards, page 8`,
      );
      expect(payload.withheld).toEqual([]);
      // Nothing was cut, because nothing unsupported was claimed.
      expect(payload.policyClaims).toEqual({ adjusted: [], emptied: [] });
    });
  });

  /* --------------------------------------------------- the category echo -- */

  /**
   * "Dress Code Violation" is a tick box. It is not a policy, it is in no
   * manual, and a manager who later has to defend the record cannot look it
   * up. It is a DISTINCT failure from an invented quotation, because it only
   * arises when retrieval SUCCEEDED — with nothing retrieved the field is
   * withheld outright and there is nothing to echo.
   */
  /*
   * ==========================================================================
   * THE DERIVATION IS WHAT SETTLES THIS NOW
   * ==========================================================================
   *
   * This used to assert that "Dress Code Violation" was REFUSED as a policy
   * title, because Policy Violated meant "the policy's own title". The business
   * settled that the field holds the offense CATEGORY, so the refusal no longer
   * applies to it — and a stronger property took its place: neither field is
   * the model's to write at all. Whatever it composed is overridden by the tick
   * and by the retrieval.
   */
  it("overrides whatever the model composed in either policy field", async () => {
    state.policyHits = approvedPolicy(
      "JBA Policy Manual",
      "Appearance Standards, page 8",
      "Skirts and dresses must reach mid-thigh or longer while on the salon floor.",
    );
    state.toolInput = {
      values: {
        policy_violated: "Sun Tan City Handbook 4.1 (invented)",
        policy_language: "Employees may never wear skirts of any length. (invented)",
      },
      checked: { offense_type: ["dress_code"] },
    };

    const payload = await post("She was wearing a mini skirt today.");

    expect(state.persisted[0]!.values.policy_violated).toBe("Dress Code Violation");
    expect(state.persisted[0]!.values.policy_language).toBe(
      `${"Skirts and dresses must reach mid-thigh or longer while on the salon floor."}\n\nSource: JBA Policy Manual — Appearance Standards, page 8`,
    );
    expect(JSON.stringify(state.persisted[0]!.values)).not.toContain("invented");
    expect(payload.policyDerived).toEqual(["policy_violated", "policy_language"]);
  });

  /* ------------------------------------------------------- no policy at all */

  describe("D. no approved policy is found", () => {
    it("still structures the form from the framework, and invents nothing", async () => {
      state.policyHits = [];
      state.toolInput = {
        values: {
          observation: "Sarah left the salon floor unattended for fifteen minutes.",
          policy_violated: "Standards of Conduct",
          policy_language: "[Verify exact policy language from official manual]",
          action_plan:
            "Sarah is expected to remain on the salon floor for the duration of her shift.",
        },
      };

      const payload = await post(
        "She left the floor unattended for about fifteen minutes this afternoon.",
      );

      // The framework was still retrieved and still governs the draft.
      expect(state.roleCalls).toContain(PROGRESSION_ID);
      expect(prompt()).toContain("APPROVED POLICY: none found. Leave every policy field empty.");

      // Nothing policy-shaped is written, the bracketed placeholder included.
      expect(state.persisted[0]!.values.policy_violated).toBeUndefined();
      expect(state.persisted[0]!.values.policy_language).toBeUndefined();
      expect(JSON.stringify(state.persisted[0]!.values)).not.toContain("Verify exact policy");

      // The rest of the form is drafted normally.
      expect(state.persisted[0]!.values.observation).toContain("unattended");
      // The Action Plan is built, not drafted (District Manager feedback, 21 Oct 2026): with
      // nothing cited and no offense ticked, it names the applicable company policy.
      expect(state.persisted[0]!.values.action_plan).toBe(
        "Management will review the applicable company policy with Jordan. Future policy violations may result in additional corrective action up to and including termination of employment.",
      );

      // And the manager is told why the two fields are theirs.
      expect(String(payload.notice)).toMatch(/policy fields are left for you to complete/i);
    });

    it("says so through the separation rules in the prompt as well", async () => {
      state.policyHits = [];
      await post("She left the floor unattended this afternoon.");

      expect(systemPrompt()).toMatch(
        /An observation states WHAT WAS SEEN OR HEARD and never whether it broke a rule/,
      );
      expect(systemPrompt()).toMatch(
        /The Type of Offense boxes are CATEGORIES you may tick\. They are not policies\./,
      );
    });

    it("sends no separation rules to a form with no policy fields", async () => {
      state.templateKey = "coaching";
      await post("She skipped the membership conversation with two eligible guests.");

      expect(systemPrompt()).not.toMatch(/The Type of Offense boxes are CATEGORIES/);
    });
  });
});

/* ==================================================================== */
/*  THE MINI-SKIRT CASE, END TO END, THROUGH THE REAL CHAIN             */
/* ==================================================================== */

/**
 * ============================================================================
 * QA'S CONVERSATION, AND THE THREE THINGS THAT WENT WRONG IN IT
 * ============================================================================
 *
 *   "corrective action form"
 *   1. Sarah Test / 2. Kearny / 3. today / 4. she was wearing mini skirt today
 *   5. verbal warning / 6. this is the first time
 *
 * The model output below is the reference platform's own, replayed verbatim,
 * because it contains all three defects at once:
 *
 *   an invented calendar date, where the manager said "today";
 *   a breach conclusion, on a form whose policy fields nothing could fill;
 *   an invented clothing rule in the Action Plan.
 *
 * Every guard in the chain runs. What comes out is what a manager would sign.
 */
describe("the mini-skirt case, end to end", () => {
  const NOTES = [
    "1. Sarah Test",
    "2. Kearny",
    "3.today",
    "4.she was wearing mini skirt today",
    "5. verbal warning",
    "6.this is the first time",
  ].join("\n");

  /** The reference platform's output, defects and all. */
  const QA_MODEL_OUTPUT = {
    values: {
      observation: [
        "Observed: On September 10, 2026, Sarah Test was observed wearing a mini skirt at the Kearny salon location, which is not in compliance with the Sun Tan City dress code policy.",
        "",
        "Expectation: Sarah is expected to adhere to the Sun Tan City dress code by wearing appropriate attire.",
        "",
        "Going Forward: She should check her outfit against the current standard before her shift.",
      ].join("\n"),
      policy_violated: "Dress Code Violation",
      policy_language: "[Verify exact policy language from official manual]",
      action_plan:
        "Sarah must wear pants instead of skirts. Management will monitor compliance and provide coaching as needed.",
      // Revision 5: the prior-actions list replaced `previous_action`.
      prior_actions: "None - first occurrence",
    },
    checked: { offense_type: ["dress_code"], warning_type: ["verbal"] },
  };

  beforeEach(() => {
    state.templateKey = "dpoa";
    state.policyHits = [];
    state.toolInput = QA_MODEL_OUTPUT;
  });

  it("keeps the observation factual, dated from the form rather than the model", async () => {
    const payload = await post(NOTES);

    const observation = state.persisted[0]!.values.observation!;

    // The fact is there. Before this work the whole sentence was deleted,
    // because the model's invented date made it ungrounded.
    expect(observation).toContain("Sarah Test was observed wearing a mini skirt");
    expect(observation).toContain("Kearny");

    // The date is the form's own, resolved from `form_date`, not the model's.
    expect(observation).toContain("September 10, 2026");
    expect(payload.datesCorrected).toEqual([]);

    // And no breach conclusion, because nothing was retrieved to support one.
    expect(observation).not.toMatch(/not in compliance/i);
    expect(observation).not.toMatch(/violat/i);
    expect(payload.policyClaims).toEqual({ adjusted: ["observation"], emptied: [] });

    // The concurrent narrative shape is untouched.
    expect(observation).toContain("Observed:");
    expect(observation).toContain("Expectation:");
    // DRAFT_NO_INVENTED_PLAN_ENABLED (intended change, QA 25-26 Oct 2026): on the Corrective Action Form the model's "Going Forward" is dropped — the plan is the manager's Action Plan. Off, it stays as before.
    if (draftNoInventedPlanEnabled()) expect(observation).not.toContain("Going Forward:");
    else expect(observation).toContain("Going Forward:");
  });

  it("fills Policy Violated from the tick and leaves the manual unnamed", async () => {
    const payload = await post(NOTES);

    // The category the manager's account ticked — a restatement of the box.
    expect(state.persisted[0]!.values.policy_violated).toBe("Dress Code Violation");
    // No manual answered, so none is named, and the placeholder is gone.
    expect(state.persisted[0]!.values.policy_language).toBeUndefined();
    expect(JSON.stringify(state.persisted[0]!.values)).not.toContain("Verify exact policy");

    /*
     * TWO DIFFERENT GUARDS REFUSED THE TWO FIELDS, and the payload says which.
     * `policy_language` never reached the policy guard: it was a bracketed
     * placeholder, so `stripPlaceholdersFromDraft` emptied it first. That is
     * the chain working, not a gap — what matters is that neither value is on
     * the record and the manager is told why.
     */
    expect(payload.withheld).toEqual(["policy_language"]);
  });

  it("never lets the invented clothing rule reach the Action Plan, which is built from the form", async () => {
    const payload = await post(NOTES);

    const plan = state.persisted[0]!.values.action_plan!;

    expect(plan).not.toMatch(/must wear pants/i);
    expect(plan).not.toMatch(/instead of skirts/i);
    /*
     * The Corrective Action Form's plan is no longer drafted (District Manager
     * feedback, 21 Oct 2026; `ca-action-plan.ts`): the model's plan is dropped
     * before any guard, and the policy named is the offense Policy Violated
     * names, because no manual section was cited.
     */
    expect(plan).toBe("Management will review the Dress Code policy with Jordan. Future policy violations may result in additional corrective action up to and including termination of employment.");
    expect(payload.policyRequirements).toEqual({ adjusted: [], replaced: [] });
  });

  it("classifies the offense and the warning level from the manager's own answers", async () => {
    await post(NOTES);

    expect(state.persisted[0]!.checked.offense_type).toEqual(["dress_code"]);
    // Changed on purpose (14 Nov 2026, MODEL_WARNING_LEVEL_DISCARDED_ENABLED): "5. verbal warning" is the manager's own
    // answer, so with the flag on Verbal is written as their statement before the model runs, not by the draft.
    if (modelWarningLevelDiscardedEnabled()) {
      expect(state.persisted[0]!.checked.warning_type).toBeUndefined();
      const stated = (await import("@/test/forms/saved-form-instances")).savedRows("form-1").warning_type;
      expect(stated?.checked).toEqual(["verbal"]);
      // Written as a stated fact: `applyStatedFacts` stores it as "system" with the manager's statement as provenance.
      expect(stated?.filledBy).toBe("system");
    } else {
      expect(state.persisted[0]!.checked.warning_type).toEqual(["verbal"]);
    }
    expect(state.persisted[0]!.values.prior_actions).toBe("None - first occurrence");
  });

  it("HIDE_NO_POLICY_MATCH_NOTICE_ENABLED (Pau, 26 Oct 2026): the \"Woven does not see a matching policy\" note is not shown, the other notes still are", async () => {
    const before = process.env.HIDE_NO_POLICY_MATCH_NOTICE_ENABLED;
    process.env.HIDE_NO_POLICY_MATCH_NOTICE_ENABLED = "1";
    try {
      const payload = await post(NOTES);

      expect(String(payload.notice)).not.toMatch(/Woven does not see a matching policy/);
      expect(String(payload.notice)).toMatch(/removed the statement that a policy was breached/i);
      // The policy fields stay blank for the manager, as with the note.
      expect(payload.withheld).toEqual(["policy_language"]);
    } finally {
      if (before === undefined) delete process.env.HIDE_NO_POLICY_MATCH_NOTICE_ENABLED;
      else process.env.HIDE_NO_POLICY_MATCH_NOTICE_ENABLED = before;
    }
  });

  it("tells the manager everything it removed and why", async () => {
    const payload = await post(NOTES);

    expect(String(payload.notice)).toMatch(/Woven does not see a matching policy in the knowledge base/);
    expect(String(payload.notice)).toMatch(/removed the statement that a policy was breached/i);
    // The plan's invented requirement never reached a guard: the plan is built, not drafted.
    expect(String(payload.notice)).not.toMatch(/removed a specific requirement/i);
  });

  it("still retrieves the framework deterministically, by its role", async () => {
    await post(NOTES);

    expect(state.roleCalls).toContain(PROGRESSION_ID);
    expect(prompt()).toContain("PERFORMANCE MANAGEMENT FRAMEWORK");
    // And the form's own date is given rather than left to be invented.
    expect(systemPrompt()).toMatch(/FORM DATE: September 10, 2026 \(Thursday\)/);
  });

  /*
   * THE SAME TURN WITH THE MANUAL ANSWERING. Everything the guards removed
   * above is exactly what the form is for once an approved source backs it.
   */
  it("keeps the finding and the policy once the manual answers", async () => {
    state.policyHits = [
      {
        chunkId: "c1",
        documentId: "doc-manual",
        documentTitle: "JBA Policy Manual",
        locator: "Appearance Standards, Section 3.2",
        content: "Skirts and dresses must reach mid-thigh or longer while on the salon floor.",
        score: 0.81,
      },
    ];
    state.toolInput = {
      ...QA_MODEL_OUTPUT,
      values: {
        ...QA_MODEL_OUTPUT.values,
        policy_violated: "Appearance Standards, Section 3.2",
        policy_language:
          "Skirts and dresses must reach mid-thigh or longer while on the salon floor.",
        action_plan: "Sarah must ensure skirts reach mid-thigh or longer on every shift.",
      },
    };

    const payload = await post(NOTES);

    expect(state.persisted[0]!.values.policy_violated).toBe("Dress Code Violation");
    expect(state.persisted[0]!.values.policy_language).toBe(
      `${"Skirts and dresses must reach mid-thigh or longer while on the salon floor."}\n\nSource: JBA Policy Manual — Appearance Standards, Section 3.2`,
    );
    // The Action Plan is built: a retrieved passage is not a manual section, so it names what Policy Violated names.
    expect(state.persisted[0]!.values.action_plan).toBe(
      "Management will review the Dress Code policy with Jordan. Future policy violations may result in additional corrective action up to and including termination of employment.",
    );
    expect(payload.withheld).toEqual([]);
    expect(payload.policyRequirements).toEqual({ adjusted: [], replaced: [] });
    // And the observation may now say a rule was broken, because one was named.
    expect(state.persisted[0]!.values.observation).toMatch(/not in compliance/i);
  });
});

/* ==================================================================== */
/*  THE VERSION AN INSTANCE IS PINNED TO MUST NOT EMPTY THE FIELD       */
/* ==================================================================== */

/**
 * ============================================================================
 * POLICY VIOLATED CAME BACK BLANK ON FORMS WHOSE OFFENSE BOX WAS TICKED
 * ============================================================================
 *
 * The business reported the field still empty after the field was redefined and
 * the policy search was widened, and the reason was neither of those: the form
 * in front of them was PINNED to the version published before the redefinition,
 * where `policy_violated` still carried `policyGrounded`.
 *
 * On that version the retrieval gate ran over a value copied off a tick box,
 * found no verified retrieval standing behind it — because there is none to
 * have, and none is needed — and withheld it. The manager saw
 *
 *     Type of Offense: ☑ Dress Code Violation
 *     Policy Violated:
 *
 * which is the app refusing to repeat a word printed two lines above it.
 *
 * RE-PUBLISHING CANNOT FIX IT AND MUST NOT TRY. A pinned version is immutable
 * by design; a filed form keeps the document it was filed under. So the
 * exemption is keyed on what the FIELD MEANS, which does not change with the
 * version, and this block runs the same turn against both — the new version and
 * the old one — and demands the same answer.
 */
describe("an instance pinned to the older published version", () => {
  const NOTES = [
    "1. Sarah Test",
    "2. Kearny",
    "3.today",
    "4.she was wearing mini skirt today",
    "5. verbal warning",
    "6.this is the first time",
  ].join("\n");

  beforeEach(() => {
    state.templateKey = "dpoa";
    state.policyHits = [];
    state.toolInput = {
      values: {
        observation: "Observed: Sarah Test wore a mini skirt.",
        policy_violated: "Sun Tan City Dress Code Policy 4.1",
        policy_language: "[Verify exact policy language from official manual]",
      },
      checked: { offense_type: ["dress_code"], warning_type: ["verbal"] },
    };
  });

  it.each([false, true])(
    "fills Policy Violated from the tick — older pinned version: %s",
    async (older) => {
      state.policyViolatedGroundedOnPinnedVersion = older;

      const payload = await post(NOTES);

      expect(state.persisted[0]!.values.policy_violated).toBe("Dress Code Violation");
      // And the title the model invented is nowhere on the record.
      expect(JSON.stringify(state.persisted[0]!.values)).not.toContain("4.1");
      // Nor is the manager told to go and fill in a line that is filled.
      expect(payload.withheld).toEqual(["policy_language"]);
      expect(payload.policyDerived).toEqual(["policy_violated"]);
    },
  );

  /*
   * THE WRITE-TIME GUARD IS THE ONE THAT ACTUALLY REFUSES, and on the older
   * version it reads `policy_violated` as policy-grounded. It allows a value
   * through only on provenance that says verified, so the derived value has to
   * carry its own — naming the form as the source rather than a manual, which
   * is the distinction the audit trail has to keep.
   */
  it("sends the tick's own provenance to the write, not a retrieval's", async () => {
    state.policyViolatedGroundedOnPinnedVersion = true;

    await post(NOTES);

    expect(state.persisted[0]!.provenance.policy_violated).toEqual({
      grounded: false,
      derived: true,
      source: "offense_type",
      verified: true,
    });
  });

  /*
   * AND THE FIELD THAT NAMES A MANUAL IS NOT EXEMPTED WITH IT. This is the half
   * that must not have been loosened: on the older version, exactly as on the
   * new one, an unsourced `policy_language` stays off the record.
   */
  it("still fails closed on the field that names a manual", async () => {
    state.policyViolatedGroundedOnPinnedVersion = true;
    state.toolInput = {
      values: {
        observation: "Observed: Sarah Test wore a mini skirt.",
        policy_language: "Skirts must reach mid-thigh.",
      },
      checked: { offense_type: ["dress_code"] },
    };

    const payload = await post(NOTES);

    expect(state.persisted[0]!.values.policy_language).toBeUndefined();
    expect(state.persisted[0]!.provenance.policy_language).toBeUndefined();
    expect(payload.withheld).toContain("policy_language");
  });

  /*
   * ONCE A MANUAL DOES ANSWER, the older version behaves like the new one in
   * both fields — the reference is written with the retrieval's own provenance,
   * which is what the finalize gate and the form card read.
   */
  it("names the manual on the older version too, with the retrieval's provenance", async () => {
    state.policyViolatedGroundedOnPinnedVersion = true;
    state.policyHits = [
      {
        chunkId: "c1",
        documentId: "doc-manual",
        documentTitle: "Driven to Shine Policy Manual 2.2025",
        locator: "Dress for Success — Tanning Consultant, page 12",
        content: "Skirts and dresses must reach mid-thigh or longer while on the salon floor.",
        score: 0.79,
      },
    ];
    state.toolInput = {
      values: {
        observation: "Observed: Sarah Test wore a mini skirt.",
        policy_language: "Skirts and dresses must reach mid-thigh or longer while on the salon floor.",
      },
      checked: { offense_type: ["dress_code"] },
    };

    const payload = await post(NOTES);

    expect(state.persisted[0]!.values.policy_violated).toBe("Dress Code Violation");
    expect(state.persisted[0]!.values.policy_language).toBe(
      `${"Skirts and dresses must reach mid-thigh or longer while on the salon floor."}\n\nSource: Driven to Shine Policy Manual 2.2025 — Dress for Success — Tanning Consultant, page 12`,
    );
    expect(state.persisted[0]!.provenance.policy_language).toMatchObject({
      grounded: true,
      verified: true,
    });
    expect(payload.withheld).toEqual([]);
  });
});

/* ==================================================================== */
/*  THE MANUAL IS NAMED BY IDENTITY, NOT FOUND BY SIMILARITY            */
/* ==================================================================== */

/**
 * ============================================================================
 * "REFER ALWAYS TO THIS"
 * ============================================================================
 *
 * Direct policy from official manual stayed blank on a form whose offense box
 * was ticked, and the manual was in the corpus the whole time — indexed, 105
 * chunks, holding the section the business names. What it was not was
 * RETRIEVABLE from the sentence a manager types: "she was wearing slippers
 * today" carries none of the manual's vocabulary, and the reference was built
 * from a semantic search gated at the threshold the open-ended chat path uses.
 *
 * So the manual is pinned by identity and the ticked offense chooses the
 * section, which is what the business asked for in those words. These are the
 * two halves that have to hold together: the citation appears when the manual
 * answers, and NOTHING appears when it does not.
 */
describe("the official policy manual, pinned", () => {
  const NOTES = "Rosalyn was wearing slippers on shift today.";

  /**
   * The real manual's shape: the heading opens the sheet, the extractor kept it
   * on the chunk, and the page is the PDF sheet a manager turns to.
   */
  const SHEET = (sheet: number, heading: string, body: string) => ({
    chunkIndex: sheet,
    page: sheet,
    /* The number this sheet prints in its footer: the cover is unnumbered. */
    printedPage: sheet - 1,
    sections: [{ heading, page: sheet - 1 }],
    section: heading,
    content: `${heading}\n${body}`,
  });

  const MANUAL = {
    ok: true,
    documentId: "doc-manual",
    documentTitle: "JBA Policy Manual Edited 5.2025",
    matchedBy: "fallback",
    chunks: [
      {
        chunkIndex: 1,
        page: 3,
        printedPage: 2,
        sections: [],
        section: "Table of Contents",
        /*
         * The manual's own index. It lists every heading against the PRINTED
         * page, one less than the PDF's throughout this document — so it is a
         * hazard rather than a source, and nothing may be cited from it.
         */
        content:
          "2 | P a g e\nTable of Contents\n" +
          "Standards of Conduct .......... 12\nAttendance .......... 14\n" +
          "Dress Code for The Company .......... 15\n",
      },
      SHEET(13, "Standards of Conduct", "The Company expects Employees to follow rules of conduct"),
      SHEET(15, "Attendance", "It is the responsibility of each employee to know his or her work schedule"),
      SHEET(16, "Dress Code for The Company", "The Company Employees are to keep a neat, clean, professional appearance"),
    ],
  };

  beforeEach(() => {
    state.templateKey = "dpoa";
    state.policyHits = [];
    state.policyManual = MANUAL;
    state.toolInput = {
      values: { observation: "Observed: Rosalyn wore slippers on shift." },
      checked: { offense_type: ["dress_code"], warning_type: ["verbal"] },
    };
  });

  it("cites the manual, the section and the page the manual prints", async () => {
    const payload = await post(NOTES);

    expect(state.persisted[0]!.values.policy_language).toBe(
      "The Company Employees are to keep a neat, clean, professional appearance\n\nSource: JBA Policy Manual — Dress Code for The Company, p. 15",
    );
    expect(payload.withheld).toEqual([]);
    expect(payload.policyDerived).toEqual(["policy_violated", "policy_language"]);
  });

  it("does it with NOTHING retrieved, which is the whole point", async () => {
    // `state.policyHits` is empty: the semantic search found nothing, exactly
    // as it did in production. The citation no longer depends on it.
    await post(NOTES);

    expect(state.persisted[0]!.values.policy_language).toContain("Source: JBA Policy Manual — Dress Code for The Company, p. 15");
  });

  it("carries provenance naming the document rather than a score", async () => {
    await post(NOTES);

    expect(state.persisted[0]!.provenance.policy_language).toMatchObject({
      grounded: true,
      verified: true,
      source: "official_policy_manual",
      documentId: "doc-manual",
      sections: [
        {
          locator: "Dress Code for The Company",
          page: 15,
          foundBy: "sheet_heading",
        },
      ],
    });
  });

  it("cites the company-wide dress code for a manager too", async () => {
    /*
     * THIS MANUAL SPLITS THE DRESS CODE BY BRAND, NOT BY ROLE. Its Sun Tan City
     * and Buff City Soap sub-sections say what a shirt may look like under
     * headings that name no policy; the company-wide section states the rule
     * and the consequence, and governs everybody. So a Salon Director cites
     * what a consultant cites.
     */
    state.employeeRole = "Salon Director";
    state.toolInput = {
      values: { observation: "Observed: she wore slippers on shift." },
      checked: { offense_type: ["dress_code"] },
    };

    await post(NOTES);

    expect(state.persisted[0]!.values.policy_language).toBe(
      "The Company Employees are to keep a neat, clean, professional appearance\n\nSource: JBA Policy Manual — Dress Code for The Company, p. 15",
    );
  });

  /*
   * ==========================================================================
   * THE FAIL-CLOSED HALF
   * ==========================================================================
   *
   * Everything below leaves the field EMPTY, reports it as withheld, and leaves
   * the finalize acknowledgement in force. A citation that appeared anyway
   * would be the failure this whole area exists to prevent — it would look
   * checked.
   */
  it("cites nothing for an offense the manual states no section for", async () => {
    // Under Performance, deliberately: §7 of the framework is that being below
    // target is not a policy breach, so there is no policy to cite.
    state.toolInput = {
      values: { observation: "Observed: her Club Close is below target." },
      checked: { offense_type: ["under_performance"] },
    };

    const payload = await post("Her Club Close has been low.");

    // CHANGED ON PURPOSE, Corrective Action revision 8 (client request, template approved 4 Nov 2026): Under Performance is the Standards of Conduct box now, and its section is cited (heading and page from the manual).
    expect(state.persisted[0]!.values.policy_language).toMatch(/Standards of Conduct/);
    expect(payload.withheld ?? []).not.toContain("policy_language");
  });

  /*
   * ==========================================================================
   * LATENESS AND ABSENCE BOTH CITE THE ATTENDANCE SECTION
   * ==========================================================================
   *
   * Which is where this manual puts both: it opens on knowing your schedule and
   * always being on time, and closes on excessive absenteeism and the no-call
   * no-show. There is no separate Absenteeism section to cite.
   */
  it("cites the attendance section for lateness, at the printed page", async () => {
    state.toolInput = {
      values: { observation: "Observed: she clocked in twenty minutes late." },
      checked: { offense_type: ["tardiness"] },
    };

    await post("Rosalyn was twenty minutes late today.");

    expect(state.persisted[0]!.values.policy_language).toBe(
      "It is the responsibility of each employee to know his or her work schedule\n\nSource: JBA Policy Manual — Attendance, p. 14",
    );
  });

  it("cites the same section for absence, and only once when both are ticked", async () => {
    state.toolInput = {
      values: { observation: "Observed: she missed her shift without notice." },
      checked: { offense_type: ["tardiness", "absenteeism"] },
    };

    await post("She missed her shift and did not call.");

    expect(state.persisted[0]!.values.policy_language).toBe(
      "It is the responsibility of each employee to know his or her work schedule\n\nSource: JBA Policy Manual — Attendance, p. 14",
    );
  });

  it("cites each ticked section, and only what was ticked", async () => {
    state.toolInput = {
      values: { observation: "Observed: she wore slippers and was insubordinate." },
      checked: { offense_type: ["dress_code", "standards_of_conduct"] },
    };

    await post(NOTES);

    const cited = state.persisted[0]!.values.policy_language!;
    expect(cited).toBe(
      "The Company Employees are to keep a neat, clean, professional appearance\n\nSource: JBA Policy Manual — Dress Code for The Company, p. 15\n\n" +
        "The Company expects Employees to follow rules of conduct\n\nSource: JBA Policy Manual — Standards of Conduct, p. 12",
    );
    // A dress-code-and-conduct form says nothing about attendance.
    expect(cited).not.toMatch(/attendance/i);
  });

  /*
   * THE CONTENTS PAGE IS NEVER THE SOURCE. It lists every heading in this
   * manual against the PRINTED number, one less than the PDF's — so a citation
   * taken from it would name a real page of this manual and the wrong one.
   */
  it("cites nothing from the contents page when the sheet is missing", async () => {
    state.policyManual = { ...MANUAL, chunks: [MANUAL.chunks[0]] };

    const payload = await post(NOTES);

    expect(state.persisted[0]!.values.policy_language).toBeUndefined();
    expect(payload.withheld).toContain("policy_language");
  });

  it("cites nothing when no box is ticked", async () => {
    state.toolInput = { values: { observation: "Observed: something happened." }, checked: {} };

    const payload = await post(NOTES);

    expect(state.persisted[0]!.values.policy_language).toBeUndefined();
    expect(payload.withheld).toContain("policy_language");
  });

  it("cites nothing when the manual is not in the knowledge base", async () => {
    state.policyManual = { ok: false, reason: "not indexed" };

    const payload = await post(NOTES);

    expect(state.persisted[0]!.values.policy_language).toBeUndefined();
    expect(payload.withheld).toContain("policy_language");
  });

  it("cites nothing when two documents claim to be the manual", async () => {
    state.policyManual = { ok: false, reason: "More than one document claims to be it." };

    const payload = await post(NOTES);

    expect(state.persisted[0]!.values.policy_language).toBeUndefined();
    expect(payload.withheld).toContain("policy_language");
  });

  it("drafts the rest of the form when the manual cannot be read at all", async () => {
    state.policyManual = { ok: false, reason: "The official policy manual could not be read." };

    await post(NOTES);

    // A knowledge-base outage costs a citation, never the draft.
    expect(state.persisted[0]!.values.observation).toContain("slippers");
    expect(state.persisted[0]!.values.policy_violated).toBe("Dress Code Violation");
  });

  /*
   * AND THE OBSERVATION IS UNCHANGED BY ANY OF IT. Naming the manual a category
   * was checked against is a different claim from asserting the manual was
   * BROKEN, and only a retrieved passage still licenses the second one.
   */
  it("does not let the citation license a breach conclusion in the observation", async () => {
    state.toolInput = {
      values: {
        observation:
          "Observed: Rosalyn wore slippers on shift, which is not in compliance with the dress code policy.",
      },
      checked: { offense_type: ["dress_code"] },
    };

    const payload = await post(NOTES);

    expect(state.persisted[0]!.values.observation).not.toMatch(/not in compliance/i);
    expect(payload.policyClaims).toEqual({ adjusted: ["observation"], emptied: [] });
  });
});

/* ==================================================================== */
/*  WHERE APPROVED POLICY IS ALLOWED TO COME FROM                       */
/* ==================================================================== */

/**
 * ============================================================================
 * THE BLANK POLICY FIELDS WERE A FILTER, NOT A MISSING DOCUMENT
 * ============================================================================
 *
 * Every Corrective Action Form came back with Policy Violated and Direct
 * policy empty, and the notice dutifully said no approved policy had matched.
 * The manual was in the corpus the whole time.
 *
 * `groundPolicy` searched `["policies_compliance"]` alone, on the assumption —
 * written into the old comment — that this was "the corpus's own category for
 * the manual". It is not. The Driven to Shine Policy Manual, which holds Dress
 * for Success, Attendance, Absenteeism and the Standards of Conduct, is filed
 * under OPERATIONS. So the one document a corrective action needs to quote was
 * the one document the search could not see.
 *
 * A CATEGORY IS A FILING DECISION. Whoever uploads the manual picks the shelf,
 * and they are not thinking about this function when they do it.
 */
describe("the approved-policy search", () => {
  beforeEach(() => {
    state.templateKey = "dpoa";
  });

  it("looks where the business actually files its policy manual", async () => {
    await post("She was wearing a mini skirt at the front desk today.");

    expect(state.policySearches).toHaveLength(1);
    const categories = state.policySearches[0]!.categories ?? [];

    // The regression: Operations is where the live manual sits.
    expect(categories).toContain("operations");
    expect(categories).toContain("policies_compliance");
    // And the other shelves that hold rules the company issues.
    expect(categories).toEqual(
      expect.arrayContaining(["safety", "equipment_procedures", "bonuses_compensation"]),
    );
  });

  /*
   * THE EXCLUSIONS ARE THE IMPORTANT HALF. This is a widening, so what still
   * enforces the source hierarchy is what is kept OUT — above all the
   * framework's own shelf, because the framework says HOW to document and is
   * explicitly not a source of official policy.
   */
  it("never lets the Performance Management Framework answer a policy question", async () => {
    await post("She was wearing a mini skirt at the front desk today.");

    const categories = state.policySearches[0]!.categories ?? [];
    for (const excluded of [
      "leadership_coaching",
      "training",
      "sales_client_experience",
      "reports_analytics",
      "other",
    ]) {
      expect(categories, excluded).not.toContain(excluded);
    }
  });

  it("searches on the manager's own words, never on the model's output", async () => {
    await post("She was wearing a mini skirt at the front desk today.");

    expect(state.policySearches[0]!.query).toContain("mini skirt");
    // The model has not run when the policy query is built.
    expect(state.policySearches[0]!.query).not.toContain("Appearance Standards");
  });

  it("populates both fields once the manual is reachable", async () => {
    state.policyHits = [
      {
        chunkId: "c1",
        documentId: "doc-manual",
        // Filed under Operations, exactly as the live corpus has it.
        documentTitle: "Driven to Shine Policy Manual 2.2025",
        locator: "Dress for Success — Tanning Consultant, page 12",
        content:
          "Employees are to keep a neat, clean and professional appearance always. Anyone violating this policy can and may be sent home to change into proper work attire.",
        score: 0.71,
      },
    ];
    state.toolInput = {
      values: {},
      checked: { offense_type: ["dress_code"] },
    };

    const payload = await post("She was wearing a mini skirt at the front desk today.");

    /*
     * THE MANUAL, NAMED WITH ITS SECTION AND PAGE, exactly as the business
     * asked — and the offense category from the tick beside it.
     */
    expect(state.persisted[0]!.values.policy_violated).toBe("Dress Code Violation");
    expect(state.persisted[0]!.values.policy_language).toBe(
      "Employees are to keep a neat, clean and professional appearance always. Anyone violating this policy can and may be sent home to change into proper work attire.\n\n" +
        "Source: Driven to Shine Policy Manual 2.2025 — Dress for Success — Tanning Consultant, page 12",
    );
    expect(payload.withheld).toEqual([]);
    expect(payload.sources).toEqual([
      expect.objectContaining({ documentTitle: "Driven to Shine Policy Manual 2.2025" }),
    ]);
  });
});

/*
 * ============================================================================
 * HR FEEDBACK, 30 SEP 2026 — THE POLICY FOR A MISSED WOVEN DEADLINE
 * ============================================================================
 *
 * "I had to tell Sunny the applicable policy (which was the Standards of
 * Conduct) for the CA for missing the Woven deadline." In Production the model
 * ticked Under Performance and Other, which cite no section, and the policy
 * came back blank. The manager's words are now read for the incident, and
 * Standards of Conduct is ticked only where the pinned manual's own section —
 * the Production manual's text, below — lists the infraction.
 */
describe("HR feedback 30 Sep — the Corrective Action's policy, from the manager's words", () => {
  afterEach(() => vi.unstubAllEnvs());

  const SOC_OPENING =
    "The Company expects Employees to follow rules of conduct that will protect the interests and\n" +
    "safety of all customers, Employees, and The Company.\n" +
    "The following are examples (non-inclusive list) of infractions that may result in disciplinary\n" +
    "action, up to and including transfer, suspension with or without pay, demotion, or immediate\n" +
    "termination of employment, as well as potential civil or criminal prosecution depending on the\n" +
    "severity and circumstances involved:\n" +
    "o Failing to follow the policies and procedures of The Company";

  /** The Production manual's Standards of Conduct (chunks 36 and 37), and the sections around it. */
  const PRODUCTION_MANUAL = {
    ok: true,
    documentId: "doc-woven-manual",
    documentTitle: "JBA Policy Manual Edited 5.2025",
    matchedBy: "fallback",
    chunks: [
      {
        chunkIndex: 36,
        page: 13,
        printedPage: 12,
        sections: [{ heading: "Standards of Conduct", page: 12 }],
        section: "Standards of Conduct",
        content: `Standards of Conduct\n${SOC_OPENING}`,
      },
      {
        chunkIndex: 37,
        page: 13,
        printedPage: 12,
        sections: [],
        section: "Standards of Conduct",
        content:
          "o Lack of sales performance\no Indecent or immoral behavior\n" +
          "o Insubordination -the refusal to follow the directions of the manager.",
      },
      {
        chunkIndex: 40,
        page: 15,
        printedPage: 14,
        sections: [{ heading: "Attendance", page: 14 }],
        section: "Attendance",
        content: "Attendance\nIt is the responsibility of each employee to know his or her work schedule",
      },
    ],
  };

  /** The same section, cut before it lists any infraction. */
  const SECTION_WITHOUT_INFRACTIONS = {
    ...PRODUCTION_MANUAL,
    chunks: [
      {
        ...PRODUCTION_MANUAL.chunks[0]!,
        content: "Standards of Conduct\nThe Company expects Employees to follow rules of conduct",
      },
      PRODUCTION_MANUAL.chunks[2]!,
    ],
  };

  const CITED = `${SOC_OPENING}\n\nSource: JBA Policy Manual — Standards of Conduct, p. 12`;

  /** What the model ticked for Delphine in Production. */
  const PRODUCTION_TICKS = {
    values: {
      observation: "Observed:\nDelphine did not meet the Woven deadline.",
      other_offense: "Failure to complete required task — Woven deadline not met",
    },
    checked: { offense_type: ["under_performance"], warning_type: ["verbal"] },
  };

  beforeEach(() => {
    state.templateKey = "dpoa";
    state.employeeRole = "Tanning Consultant";
    state.policyManual = PRODUCTION_MANUAL;
    state.toolInput = structuredClone(PRODUCTION_TICKS);
  });

  it.each([
    "Create a corrective action for Delphine for missing the Woven deadline.",
    "write a corrective action for delphine ashworth, tanning consultant at manhattan, for not meeting the woven 9-30-26 deadline. this is a verbal warning.",
  ])("cites the Standards of Conduct from the current manual for: %s", async (notes) => {
    const payload = await post(notes);
    const stored = state.persisted[0]!;

    expect(stored.checked.offense_type).toEqual(["standards_of_conduct"]);
    expect(stored.values).not.toHaveProperty("other_offense");
    expect(stored.values.policy_violated).toBe("Standards of Conduct");
    expect(stored.values.policy_language).toBe(CITED);
    expect(stored.provenance.policy_language).toMatchObject({ source: "official_policy_manual", verified: true });
    expect(payload.caPolicy).toEqual({
      applied: true,
      source: "incident",
      section: "Standards of Conduct",
      page: 12,
      anchor: "o Failing to follow the policies and procedures of The Company",
      // CHANGED ON PURPOSE, Corrective Action revision 8 (client request, template approved 4 Nov 2026): the model's Under Performance tick is already the Standards of Conduct, and the form has no Other write-in, so nothing is replaced.
      replaced: [],
    });
    expect(payload.withheld ?? []).not.toContain("policy_language");
    expect(prompt()).toMatch(/required Woven items or training not completed, and a manager.s direction not followed, are standards_of_conduct/);
  });

  it("rests a direction not followed on the manual's insubordination line", async () => {
    vi.stubEnv("POLICY_SPECIFIC_TOPICS_ENABLED", "");
    const payload = await post("Delphine was told to restock the lotion wall before close and refused.");
    expect(state.persisted[0]!.checked.offense_type).toEqual(["standards_of_conduct"]);
    expect(state.persisted[0]!.values.policy_language).toBe(CITED);
    expect(payload.caPolicy).toMatchObject({
      applied: true,
      anchor: "o Insubordination -the refusal to follow the directions of the manager.",
    });
  });

  it("POLICY_SPECIFIC_TOPICS_ENABLED on: rests a direction not followed on the manual's insubordination line, quoting the bullet", async () => {
    vi.stubEnv("POLICY_SPECIFIC_TOPICS_ENABLED", "true");
    const payload = await post("Delphine was told to restock the lotion wall before close and refused.");
    expect(state.persisted[0]!.checked.offense_type).toEqual(["standards_of_conduct"]);
    /*
     * POLICY_SPECIFIC_TOPICS_ENABLED changes this one on purpose (QA ruling,
     * 26 Oct 2026): the policy quotes the manual's insubordination bullet, not
     * the top of the section, and cites the printed page that bullet is on. In
     * this fixture manual the bullet is on p. 12 (in the production manual it
     * is p. 13: policy-specific-topics-oct26.test.ts).
     */
    expect(state.persisted[0]!.values.policy_language).toBe(
      "Insubordination -the refusal to follow the directions of the manager.\n\nSource: JBA Policy Manual — Standards of Conduct, p. 12",
    );
    expect(payload.caPolicy).toMatchObject({
      applied: true,
      anchor: "o Insubordination -the refusal to follow the directions of the manager.",
    });
  });

  it("keeps every other box the model ticked", async () => {
    state.toolInput = { values: { observation: "Observed: x." }, checked: { offense_type: ["dress_code", "under_performance"] } };
    await post("Delphine missed the Woven deadline and wore flip flops on shift.");
    expect(state.persisted[0]!.checked.offense_type).toEqual(["standards_of_conduct", "dress_code"]);
  });

  /* ---------------------------------------------------- it fails closed -- */

  it("does not tick it when the manual's section lists no such infraction", async () => {
    state.policyManual = SECTION_WITHOUT_INFRACTIONS;
    const payload = await post("Create a corrective action for Delphine for missing the Woven deadline.");
    expect(state.persisted[0]!.checked.offense_type).toEqual(["standards_of_conduct"]);
    /*
     * CHANGED ON PURPOSE, Corrective Action revision 8 (client request, template approved 4 Nov 2026): the reading
     * still does not apply (below), but the model's Under Performance tick IS
     * the Standards of Conduct box now, so Direct policy cites that section
     * from the manual — what the client asked for. (It was left blank.)
     */
    expect(state.persisted[0]!.values.policy_language).toMatch(/Source: JBA Policy Manual — Standards of Conduct/);
    expect(payload.withheld ?? []).not.toContain("policy_language");
    expect(payload.caPolicy).toEqual({ applied: false, reason: "not_supported", ambiguous: null });
  });

  it("does not tick it when there is no manual to check", async () => {
    state.policyManual = { ok: false, reason: "not indexed" };
    const payload = await post("Create a corrective action for Delphine for missing the Woven deadline.");
    expect(state.persisted[0]!.checked.offense_type).toEqual(["standards_of_conduct"]); // CHANGED ON PURPOSE, Corrective Action revision 8 (template approved 4 Nov 2026): Under Performance is the Standards of Conduct box.
    expect(state.persisted[0]!.values.policy_language).toBeUndefined();
    expect(payload.caPolicy).toMatchObject({ applied: false, reason: "no_manual" });
  });

  it("does not tick it when the section is not in the manual at all", async () => {
    state.policyManual = { ...PRODUCTION_MANUAL, chunks: [PRODUCTION_MANUAL.chunks[2]] };
    const payload = await post("Create a corrective action for Delphine for missing the Woven deadline.");
    expect(state.persisted[0]!.values.policy_language).toBeUndefined();
    expect(payload.caPolicy).toMatchObject({ applied: false, reason: "no_section" });
  });

  /* ----------------------------------------------- when it is a question -- */

  it("chooses nothing when the account also reads as attendance, and says so", async () => {
    state.toolInput = { values: { observation: "Observed: x." }, checked: { offense_type: ["tardiness"] } };
    const payload = await post("Delphine came in late and didn't finish her opening tasks.");
    /* The model's pick is a guess the manager was asked about: it is not ticked (QA, 22 Oct 2026). */
    expect(state.persisted[0]!.checked.offense_type ?? []).toEqual([]);
    expect(state.persisted[0]!.values.policy_language).toBeUndefined();
    expect(payload.caPolicy).toMatchObject({
      applied: false,
      ambiguous: ["standards_of_conduct", "attendance"],
      leftForManager: true,
    });
    expect(String(payload.notice)).toMatch(
      /This could fall under Standards of Conduct or Attendance, and you didn't say which/,
    );
  });

  /* ------------------------------------------------- what the manager said -- */

  it("ticks it when the manager named it, quoting the section", async () => {
    // Named outright: the section is quoted for them even where it lists no matching line.
    state.policyManual = SECTION_WITHOUT_INFRACTIONS;
    const payload = await post(
      "Create a corrective action for Delphine for missing the Woven deadline.\n\nthe policy violated is the standards of conduct",
    );
    expect(state.persisted[0]!.checked.offense_type).toEqual(["standards_of_conduct"]);
    expect(state.persisted[0]!.values.policy_language).toBe(
      "The Company expects Employees to follow rules of conduct\n\nSource: JBA Policy Manual — Standards of Conduct, p. 12",
    );
    expect(payload.caPolicy).toMatchObject({
      applied: true,
      source: "stated",
      stated: "standards_of_conduct",
      ticked: ["standards_of_conduct"],
    });
  });

  /*
   * THE MANAGER'S SELECTION WINS, whatever the model ticked. The account also
   * mentions unfinished tasks, and the model ticked Standards of Conduct; the
   * manager said attendance, so Attendance is what is ticked and quoted.
   */
  it("ticks a different policy the manager named over the model's choice", async () => {
    state.toolInput = { values: { observation: "Observed: x." }, checked: { offense_type: ["standards_of_conduct"] } };
    const payload = await post(
      "Create a corrective action for Delphine because she came in late and didn't finish her opening tasks.\n\nstandards of conduct\n\nactually use attendance",
    );
    expect(state.persisted[0]!.checked.offense_type).toEqual(["attendance_policy"]);
    expect(state.persisted[0]!.values.policy_violated).toBe("Attendance Policy");
    expect(state.persisted[0]!.values.policy_language).toBe(
      "It is the responsibility of each employee to know his or her work schedule\n\nSource: JBA Policy Manual — Attendance, p. 14",
    );
    expect(payload.caPolicy).toMatchObject({ applied: true, source: "stated", stated: "attendance", replaced: ["standards_of_conduct"] });
  });

  it("ticks a named policy with no section, and leaves Direct policy blank rather than inventing one", async () => {
    state.toolInput = { values: { observation: "Observed: x." }, checked: { offense_type: ["standards_of_conduct"] } };
    const payload = await post(
      "Create a corrective action for Delphine for missing the Woven deadline.\n\nit's under performance",
    );
    expect(state.persisted[0]!.checked.offense_type).toEqual(["standards_of_conduct"]);
    // CHANGED ON PURPOSE, Corrective Action revision 8 (client request, template approved 4 Nov 2026): Under Performance is the Standards of Conduct box, whose section is cited (it was left blank).
    expect(state.persisted[0]!.values.policy_language).toMatch(/Source: JBA Policy Manual — Standards of Conduct/);
    expect(payload.withheld ?? []).not.toContain("policy_language");
    expect(payload.caPolicy).toMatchObject({ applied: true, source: "stated", stated: "under_performance" });
  });

  it("leaves a case it does not recognise to the model, as before", async () => {
    state.toolInput = { values: { observation: "Observed: x." }, checked: { offense_type: ["dress_code"] } };
    const payload = await post("Delphine wore slippers on shift today.");
    expect(state.persisted[0]!.checked.offense_type).toEqual(["dress_code"]);
    expect(payload.caPolicy).toMatchObject({ applied: false, reason: "no_suggestion" });
  });
});

/* ==================================================================== */
/*  FORM_EDIT_SINGLE_WRITER_ENABLED: THE DRAFT KEEPS THE FACTS GIVEN    */
/* ==================================================================== */

/*
 * QA spec (step 2b, ported from Ask Bubbles 44856eb0; final decision: detect
 * and report only). In the sibling app, live, "Create a Corrective Action for
 * <first> <last>, she was late to open on 10-20-26" was drafted as "<first>
 * was late …": the last name gone from the Observation. With the flag on, the
 * guarded draft is read against the header's name and the dates and amounts
 * the notes state; a miss is saved and the reply (the route's notice) says
 * what it left out — no retry, the drafting call count unchanged. Logged in
 * the trace as kinds only. In this app's setting: Jane Doe (invented).
 */
describe("FORM_EDIT_SINGLE_WRITER_ENABLED: the post-draft consistency check", () => {
  const CREATE = "Create a Corrective Action for Jane Doe, she was late to open on 10-20-26";
  const SHORT = { values: { observation: "Jane was late." }, checked: { offense_type: ["tardiness"] } };
  const WHOLE = { values: { observation: "Jane Doe was late to open on 10-20-26." }, checked: { offense_type: ["tardiness"] } };

  async function traced(notes: string) {
    const { runChatTrace } = await import("@/lib/ai/chat-trace-store");
    const draft = { startedAt: Date.now() } as unknown as import("@/lib/ai/chat-trace-store").ChatTraceDraft;
    const payload = await runChatTrace(draft, () => post(notes));
    return { payload, check: draft.draftCheck };
  }

  beforeEach(() => {
    vi.stubEnv("FORM_EDIT_SINGLE_WRITER_ENABLED", "true");
    state.templateKey = "dpoa";
    state.employeeName = "Jane Doe";
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('"Jane was late": the miss is detected and reported, and the drafting call count is unchanged', async () => {
    state.toolInputs = [SHORT];
    const { payload, check } = await traced(CREATE);

    expect(state.modelCalls).toBe(1);
    // Saved, and said: never silently.
    expect(state.persisted.at(-1)!.values.observation).toBe("Jane was late.");
    /*
     * Changed on purpose (QA's f078, 20 Nov 2026): in this app the account names the person by their first name (Pau's
     * rule), so "Doe" is never a fact the draft left out; the date still is. Was: "left out Doe and 10-20-26", ["name", "date"].
     */
    expect(payload.notice).toContain("The draft left out 10-20-26 in Observation of Offense; tell me if you want it added.");
    expect(String(payload.notice)).not.toContain("Doe");
    expect(check).toEqual({ checked: true, missing_keys: ["date"] });
  });

  it("a clean draft: no note is added, and no extra call", async () => {
    state.toolInputs = [WHOLE];
    const { payload, check } = await traced(CREATE);

    expect(state.modelCalls).toBe(1);
    expect(String(payload.notice ?? "")).not.toContain("left out");
    expect(check).toEqual({ checked: true, missing_keys: [] });
  });

  it("the drafting model never writes the header's Employee Name", async () => {
    state.toolInputs = [{ values: { ...WHOLE.values, employee_name: "Jane D." }, checked: WHOLE.checked }];
    await traced(CREATE);
    expect(state.persisted.every((write) => !("employee_name" in write.values))).toBe(true);
  });

  it("flag off: no check, no note, no trace key", async () => {
    vi.stubEnv("FORM_EDIT_SINGLE_WRITER_ENABLED", "");
    state.toolInputs = [SHORT];
    const { payload, check } = await traced(CREATE);
    expect(state.modelCalls).toBe(1);
    expect(String(payload.notice ?? "")).not.toContain("left out");
    expect(check).toBeUndefined();
  });
});
