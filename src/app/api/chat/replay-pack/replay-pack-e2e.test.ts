import { personPronoun } from "./reply-checks";
import { extractEmployeeNames, samePerson } from "@/lib/forms/proposal";
import { PROGRESS_HEADER, PROGRESS_STREAM, STREAM_HEADER, readStreamedLines, unwrapStreamed } from "@/lib/api/streamed-response";
import { createHash, randomUUID } from "node:crypto";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { appendFileSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import PRODUCTION_FLAGS from "@/config/production-flags.json";
import { continuationFor, offeredCopyForTurn, type OfferedCopy } from "@/lib/forms/proposal-continuation";
import { createId } from "@/lib/utils/id";
import { GOOGLE_REVIEW_LOCATIONS } from "@/lib/reviews/store-codes";
import { fakeSupabase, type FakeStore } from "@/test/fake-supabase";
import { JBA_MANUAL_CA_CHUNKS } from "@/test/fixtures/jba-manual-ca-sections";
import { fullPolicyManualChunks, replayReadsFullPolicyManual } from "@/test/fixtures/jba-manual-full";
import type { AccessScope, ChatFormProposal, ChatMessage } from "@/types";

import type { ReplayContext } from "./cases";
import { CASES } from "./index";
import { forgetManualIndexForTests } from "@/lib/ai/intent-extraction";
import { liveRecording, loopStandIn } from "./loop-stand-in";

/**
 * ============================================================================
 * THE REPLAY PACK — EVERY REPORTED WORDING, WITH PRODUCTION'S FLAGS
 * ============================================================================
 *
 * QA, 3 Nov 2026 (Pau: "This is a repeated problem. I've fixed some of it
 * before but still keep appearing."). Fixes kept landing on one reader or one
 * path, default off, tested with a flag set production does not run — so a
 * new wording slipped past them. Every reported chat is a case here (`cases/`,
 * the manager's exact words, invented people), run through POST /api/chat
 * with the flags in `src/config/production-flags.json`, and asserted as an
 * invariant (no refusal repeated, no "updated" without an update, the card's
 * subject is the person named, …), not as wording.
 *
 * A case still broken in production is `status: "open"`: it is expected to
 * fail, so the day it passes (a flag turned on, a fix merged) the pack says so
 * and the case is moved to "fixed". `fixFlags` are run as well: with them on
 * the case must pass, so a fix cannot miss the path production takes.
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
  // PR 4: a closed turn's outcome (category, succeeded), recorded by the closeTurn mock below.
  activity_events: [],
  chat_form_state: [],
  chat_form_incidents: [],
  // The two tables a turn's memory writes (QA, 10 Nov 2026: CHAT_PARALLEL_LOADS must write exactly as often as before;
  // without them every write failed silently and the record's row counts were always 0).
  user_memory: [],
  chat_context_summaries: [],
  // Board f066 (20 Nov 2026): the deletion record, written by the fake as the BEFORE DELETE trigger writes it.
  form_instance_deletions: [],
  // AI Training -> Assignments (23 Nov 2026): the AI assignment tracker read_ai_assignments reads.
  ai_assignment_people: [],
  ai_assignment_marks: [],
  // Pau, 15 Dec 2026: the tracker lays this app's AI Training submissions over the marks.
  ai_training_submissions: [],
  // HR approval (23 Nov 2026, migration 20261123001000): the approver list, the approval history, the 6 AM reminder's
  // record, the bell, and the user directory the bell and the queue read names and emails from.
  form_hr_approvers: [],
  form_hr_approval_events: [],
  form_hr_reminder_sends: [],
  app_notifications: [],
  app_users: [],
  // The Calendar (26 Nov 2026, migration 20261127001000): personal reminders and the Hub read's nonces.
  calendar_reminders: [],
  calendar_partner_nonces: [],
  // Coaching answers link the closest ready training video (26 Nov 2026, `ai/coaching-video.ts`).
  training_videos: [],
  // HR's tracking spreadsheet (9 Dec 2026, migration 20261210001000): find_past_forms adds a person's lines for HR.
  hr_tracking_records: [],
} as unknown as FakeStore;

// As production builds the role table when the ASD may create forms (NEXT_PUBLIC_, read once at load).
vi.hoisted(() => {
  process.env.NEXT_PUBLIC_ASSISTANT_MANAGER_CREATE_ENABLED = "true";
});

const revisionAsked = vi.hoisted(() => [] as string[]);
/** What the drafting model was given, per Create. */
const draftAsked = vi.hoisted(() => [] as string[]);
/** The drafting model's system prompt, per Create, as text (CA_SALES_POLICY_ENABLED prompt lines). */
const draftSystemAsked = vi.hoisted(() => [] as string[]);
/** The draft call's tools, as sent (CA_SALES_POLICY_ENABLED adds an optional property). */
const draftToolsAsked = vi.hoisted(() => [] as string[]);
const state = vi.hoisted(() => ({
  slotReading: "none" as "none" | "ca" | "copy",
  /** Chunks the pinned manual also has, when a case sets them (`manualAlsoHas`); none by default. */
  manualExtra: [] as Record<string, unknown>[],
  /** `manualAlsoHas(…, { inPlace: true })`: the added chunks replace the pinned ones with the same chunk numbers. */
  manualExtraInPlace: false,
  /** FULL_MANUAL_KEEPS_RETRIEVAL: what the knowledge search returns (`knowledgeHas`), the normalizer's label, the full manual. */
  knowledgeRows: [] as Record<string, unknown>[],
  /** SOURCES_ON_TOPIC (24 Nov 2026): a knowledge role's own document (`roleDocumentHas`), in place of the stand-in one. */
  roleGrounding: {} as Record<string, unknown>,
  /** POLICY_CARRY_RETRIEVAL (#248 rebuilt, 12 Nov 2026): every knowledge search's query, in order (`searches`). */
  knowledgeQueries: [] as string[],
  normalizerIntent: null as string | null,
  fullManualLoads: false,
  /** PR 6 item 2: reads of the official policy manual this case (once per loop turn). */
  manualReads: 0,
  /** PR 6: the agent loop's per-turn check of the manual's document and version. */
  manualVersionChecks: 0,
  /** The grounding block the answering model was last given (`lastGrounding`). */
  lastGrounding: "",
  /** The FORMS ON FILE block the answering model was last given (`lastFormRecords`). */
  lastFormRecords: "",
  /** The attached files the answering model was last given (`lastAttachments`). */
  lastAttachments: [] as unknown[],
  /** The REPORT DATA and the system prompt the answering model was last given (`lastReportData`, `lastSystem`). */
  lastReportData: "",
  lastSystem: "",
  /** `t.reviewsOnFile()`: the Google Reviews page holds the fixed figures below, this case only. */
  reviewsOnFile: false,
  /** `t.reviewsOnFile({ today, counted, removed })` (10 Dec 2026): the page's day and month-by-month rows, this case only (unset: the fixed ones). */
  reviewsOnFileData: null as null | { today: string; counted: { id: string; store_code: string; counted_at: string }[]; removed: { id: string; store_code: string; counted_at: string; removed_from_google_at: string }[] },
  /** What the slot model (record_intent_slots) reads this turn, when a case sets it — as a production trace shows. */
  slotsRead: {} as Record<string, unknown>,
  /** The employee the AI reader quotes this turn, when a case sets it (it is checked against the roster as in production). */
  readerEmployee: null as string | null,
  slotsOnlyIfSaid: false,
  remapObservation: null as string | null,
  /** What the form-reading model returns for this turn (extract_form_fields). */
  reading: {} as Record<string, unknown>,
  draft: {} as { values?: Record<string, unknown>; checked?: Record<string, unknown>; [extra: string]: unknown },
  revision: {} as { values?: Record<string, unknown>; checked?: Record<string, unknown>; clear?: string[] },
  revisionCalls: 0,
  draftCalls: 0,
  toolCalls: 0,
  chatModelCalls: 0,
  directory: [] as unknown[],
}));

/*
 * STEP B'S FORM-PATCH MODEL (FORM_PATCH_REDUCER_ENABLED), scripted per case:
 * `t.patchWrites([...])` lists the model's raw outputs in the order the calls
 * are made; `null`, or a call past the end, is the call's fallback, and the
 * turn runs on the old path. Only the raw output is scripted: the zod parse,
 * the evidence and date checks, the reducer, the writes and the reload are
 * the real ones.
 */
const systemPrompts = vi.hoisted(() => ({ hashes: [] as string[], texts: [] as string[] }));
const patchScript = vi.hoisted(() => ({
  outputs: [] as unknown[],
  calls: 0,
  byLatest: null as Record<string, unknown> | null,
  // EDIT_SEES_SAVED_FORM_ENABLED: the check rounds' outputs (`t.patchChecks`), apart from the readings above.
  checks: [] as unknown[],
  checkCalls: 0,
  // CARD_CHECKED_AGAINST_WORDS_ENABLED: the card check's model outputs (`t.cardChecks`).
  cards: [] as unknown[],
  cardCalls: 0,
  // QA's audit (item 14b): how long each form-patch call takes this case (`t.patchTakes`), in real time.
  delayMs: 0,
}));
vi.mock("@/lib/forms/form-patch-call", () => ({
  FORM_PATCH_DEFAULT_TIMEOUT_MS: 5_000,
  formPatchTimeoutMs: () => 5_000,
  callFormPatchModel: async (input?: { prompt?: string }) => {
    /* PR 6: a model call made inside a loop tool counts toward the step limit, as the real call notes itself. */
    (await import("@/lib/ai/model-call-scope")).noteModelCall();
    if (patchScript.delayMs > 0) await new Promise<void>((resolve) => setTimeout(resolve, patchScript.delayMs));
    /*
     * EDIT_SEES_SAVED_FORM_ENABLED (coding 6, 13 Nov 2026): a check round (the prompt holds "SAVED AFTER YOUR LAST
     * PATCH") never takes a reading from the script above. It answers `t.patchChecks([...])` in order; past the end,
     * the model confirms the saved form (turn "this_form", no set, no clear). `null` is the call's fallback.
     */
    /*
     * CARD_CHECKED_AGAINST_WORDS_ENABLED (coding 6, 13 Nov 2026): the card check's call (its prompt starts "CARD CHECK")
     * answers `t.cardChecks([...])` in order; past the end, or `null`, it falls back and only the code's checks run.
     */
    if ((input?.prompt ?? "").startsWith("CARD CHECK")) {
      const output = patchScript.cards[patchScript.cardCalls];
      patchScript.cardCalls += 1;
      return output === undefined || output === null ? { fallback: "error" } : { ok: true, output };
    }
    if ((input?.prompt ?? "").includes("SAVED AFTER YOUR LAST PATCH")) {
      const output = patchScript.checkCalls < patchScript.checks.length ? patchScript.checks[patchScript.checkCalls] : { turn: "this_form", set: [], clear: [] };
      patchScript.checkCalls += 1;
      return output === undefined || output === null ? { fallback: "error" } : { ok: true, output };
    }
    /*
     * `t.patchReads` (coding 5, 7 Nov 2026): the reading is picked by the
     * manager's latest message, so a turn another path answers first (a
     * correction, a policy change) never shifts the script.
     */
    if (patchScript.byLatest) {
      patchScript.calls += 1;
      const marker = "LATEST MESSAGE FROM THE MANAGER: ";
      const prompt = input?.prompt ?? "";
      const latest = prompt.slice(prompt.lastIndexOf(marker) + marker.length).trim();
      const output = patchScript.byLatest[latest];
      return output === undefined || output === null ? { fallback: "error" } : { ok: true, output };
    }
    const output = patchScript.outputs[patchScript.calls];
    patchScript.calls += 1;
    return output === undefined || output === null ? { fallback: "error" } : { ok: true, output };
  },
}));

/*
 * `t.failSavesOf` (QA, 9 Nov 2026): a save of the form's values that includes the named field returns an error, as a
 * failed database write would, so a case can make a turn throw part-way.
 */
const faults = vi.hoisted(() => ({ reviewTimeouts: null as number | null, field: null as string | null, strayDraftField: null as string | null, deleteTable: null as string | null, formsOnFile: false as false | "all" | "history" }));

/*
 * `t.formsOnFileFail` (audit, 28 Nov 2026): a read of one person's forms on file (a forms list read by the person's
 * name, as the Corrective Action history reads them) throws, as a database outage would. Every other read is the real one.
 */
vi.mock("@/lib/forms/instances", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/forms/instances")>();
  return {
    ...actual,
    listInstances: ((...args: Parameters<typeof actual.listInstances>) => {
      const filter = args[1] as { employeeNameWords?: readonly string[]; formDateFrom?: string } | undefined;
      // "history": only the person's history read fails; the same-incident check (a read for one form date) still works.
      const hit = faults.formsOnFile === "all" || (faults.formsOnFile === "history" && !filter?.formDateFrom);
      if (hit && filter?.employeeNameWords?.length) return Promise.reject(new Error("replay fault: the forms on file could not be read"));
      return actual.listInstances(...args);
    }) as typeof actual.listInstances,
  };
});
/** AGENT_LOOP_ENABLED: the case's stand-in (`t.loopModel`) and the roster fault (`t.rosterFails`). */
const loop = vi.hoisted(() => ({ standIn: null as import("./loop-stand-in").LoopStandIn | null, rosterFails: false, users: undefined as string | undefined, listed: false }));
/** `t.summaryWrites`: what the long-context summary model returns; none by default (the summary call fails, as unscripted). */
const summaries = vi.hoisted(() => ({ reply: null as string | null }));

/*
 * `t.draftWriteCarries` (coding 6, 10 Nov 2026; DRAFT_WRITE_NEVER_SILENT_ENABLED): the draft route's next write through
 * the one writer also carries this field, once, as a stray value would; the REAL writer then refuses it, and with it
 * the whole write (all or nothing). Every other call is the real `draftWrite`.
 */
vi.mock("@/lib/forms/form-write", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/forms/form-write")>();
  return {
    ...actual,
    draftWrite: ((instanceId, draft, ...rest) => {
      const stray = faults.strayDraftField;
      faults.strayDraftField = null;
      const carried = stray ? { ...draft, values: { ...(draft.values ?? {}), [stray]: "stray" } } : draft;
      return actual.draftWrite(instanceId, carried, ...rest);
    }) as typeof actual.draftWrite,
  };
});
/** `t.reviewsReadTimesOut(n)`: what each Google Reviews read gives; the directory's first n reads are stopped with 57014. */
const REVIEW_ROWS: Record<string, unknown[]> = {
  google_review_location_directory: GOOGLE_REVIEW_LOCATIONS.map((listing) => ({
    location_id: `l-${listing.storeCode}`, store_code: listing.storeCode, salon_number: listing.salonNumber, location_name: listing.googleLabel,
    district: null, region: null, google_location_label: listing.googleLabel, website_url: null, listing_state: "verified", is_active: true,
    counted_through_external_review_id: `anchor-${listing.storeCode}`, counted_through_reviewer: null,
  })),
  google_reviews_enriched: GOOGLE_REVIEW_LOCATIONS.flatMap((listing) =>
    Array.from({ length: 6 }, (_, i) => ({ id: `${listing.storeCode}-${i}`, store_code: listing.storeCode })),
  ),
  google_review_location_backlog: [{ location_id: "l-143", store_code: "143", historical_reviews: 40, historical_qualifying: 40, historical_unanswered: 0, historical_critical_unanswered: 0, rating_sum: 200 }],
};
function reviewRead(table: string): unknown {
  const chain: object = new Proxy({}, {
    get(_, key) {
      if (key !== "then") return () => chain;
      return (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => {
        const stopped = table === "google_review_location_directory" && (faults.reviewTimeouts ?? 0) > 0;
        if (stopped) faults.reviewTimeouts! -= 1;
        const rows = REVIEW_ROWS[table] ?? [];
        const answer = stopped
          ? { data: null, count: null, error: { code: "57014", message: "canceling statement due to statement timeout" } }
          : { data: rows, count: rows.length, error: null };
        return Promise.resolve(answer).then(resolve, reject);
      };
    },
  });
  return chain;
}
function withFaults<T>(client: T): T {
  return new Proxy(client as object, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (prop !== "from" || typeof value !== "function") return value;
      return (table: string) => {
        if (faults.reviewTimeouts !== null && table.startsWith("google_review")) return reviewRead(table);
        const builder = (value as (name: string) => Record<string, unknown>).call(target, table);
        /* `t.failDeletesOf` (PR 4, the owner's additions): a delete of this table's rows returns an error, as a failed database delete would. */
        if (faults.deleteTable === table) {
          return new Proxy(builder, {
            get(inner, key, innerReceiver) {
              if (key !== "delete") return Reflect.get(inner, key, innerReceiver);
              const failed = { data: null, error: { message: "replay fault" } };
              const chain: Record<string, unknown> = { eq: () => chain, in: () => chain, match: () => chain, then: (resolve: (value: typeof failed) => unknown) => Promise.resolve(failed).then(resolve) };
              return () => chain;
            },
          });
        }
        if (table !== "form_instance_values" || !faults.field) return builder;
        const upsert = builder.upsert as ((rows: unknown, options?: unknown) => unknown) | undefined;
        if (typeof upsert !== "function") return builder;
        return new Proxy(builder, {
          get(inner, key, innerReceiver) {
            if (key !== "upsert") return Reflect.get(inner, key, innerReceiver);
            return (rows: unknown, options?: unknown) =>
              (Array.isArray(rows) ? rows : [rows]).some((row) => (row as { field_key?: string }).field_key === faults.field)
                ? Promise.resolve({ data: null, error: { message: "replay fault" } })
                : upsert.call(inner, rows, options);
          },
        });
      };
    },
  }) as T;
}
vi.mock("@/lib/supabase/server", () => ({ getSupabaseAdmin: () => withFaults(fakeSupabase(store)) }));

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
  // The ACTIVE matrix, as production's authorizeRequest reads it: the defaults plus what an administrator saved (23 Nov 2026).
  const { activePermissionMatrix, hasPermission } = await import("@/lib/permissions");
  const { AuthError } = await import("@/lib/auth/types");
  return {
    authorizeRequest: async (_request: Request, permission: string) => {
      const role = (state as { role?: string }).role ?? "district_manager";
      if (!hasPermission(activePermissionMatrix(), role as never, permission as never)) {
        throw new AuthError("forbidden", "Your role does not have permission to do that.");
      }
      return {
        identity: {
          subject: (state as { subject?: string }).subject ?? "qa-manager",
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
  closeTurn: async (turnId: string, outcome: Record<string, unknown>) => {
    (store as unknown as Record<string, unknown[]>).activity_events?.push({ id: turnId, ...outcome });
  },
  recordActivity: async () => {},
  recordActivityAsync: () => {},
}));

const ANSWER = "A grounded answer from the policy manual.";
/** What the answering model says this turn, when a case sets it. */
const said = { answer: null as string | null };
/** FORM_EDIT_TOOL_IN_STREAM_ENABLED: the edit_form call the answering model makes next, and the offers it saw. */
const editTool = { input: null as unknown, offered: 0, lastData: null as string | null };

vi.mock("@/lib/ai/call-claude", () => ({
  /*
   * The AI reader (AI_READS_CODE_CHECKS_ENABLED), as the live model reads a
   * lone first name: the name exactly as typed, with its sentence as evidence.
   */
  callClaudeToolTimed: async (input: { messages?: { content?: unknown }[] }) => {
    /* PR 6: a model call made inside a loop tool counts toward the step limit, as the real call notes itself. */
    (await import("@/lib/ai/model-call-scope")).noteModelCall();
    state.toolCalls += 1;
    const text = JSON.stringify(input.messages ?? []);
    const manager = (text.split("Manager: ").pop() ?? "").split("\n")[0]!.replace(/\\"/g, '"').replace(/"\}.*$/, "");
    const named = String(state.reading.employeeName ?? "");
    const asked = state.readerEmployee ?? named;
    const name = /\b(katrin)\b/i.exec(manager)?.[1] ?? (asked && manager.toLowerCase().includes(asked.toLowerCase()) ? asked : null);
    return {
      input: {
        employee: name ? { value: name, evidence: manager } : null,
        incident: /late/.test(manager) ? { value: "late", evidence: manager } : null,
        incidentDate: /10\/20/.test(manager) ? { value: "2026-10-20", evidence: "10/20" } : null,
      },
      usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 },
    };
  },
  callClaude: async (input?: { system?: string; grounding?: string; reportData?: string | null; formRecords?: string | null; attachments?: readonly unknown[]; formEditTool?: { data: string; onToolUse: (call: unknown) => void } | null }) => {
    /* PR 6: a model call made inside a loop tool counts toward the step limit, as the real call notes itself. */
    (await import("@/lib/ai/model-call-scope")).noteModelCall();
    state.chatModelCalls += 1;
    state.lastGrounding = String(input?.grounding ?? "");
    state.lastFormRecords = String(input?.formRecords ?? "");
    state.lastAttachments = [...(input?.attachments ?? [])];
    state.lastReportData = String(input?.reportData ?? "");
    state.lastSystem = String(input?.system ?? "");
    // REPLAY_RECORD (QA, 10 Nov 2026): the system prompt each answer was asked with, as a hash, so two versions of the
    // prompt's assembly can be compared case by case (the stage-timing split of buildSystemPrompt's awaits).
    systemPrompts.texts.push(String(input?.system ?? ""));
    if (process.env.REPLAY_RECORD) systemPrompts.hashes.push(createHash("sha256").update(String(input?.system ?? "")).digest("hex").slice(0, 16));
    if (input?.formEditTool) {
      editTool.offered += 1;
      editTool.lastData = input.formEditTool.data;
      if (editTool.input !== null) {
        const call = editTool.input;
        editTool.input = null;
        input.formEditTool.onToolUse(call);
      } else if (patchScript.calls < patchScript.outputs.length) {
        /*
         * FORM_EDIT_TOOL_IN_STREAM_ENABLED skips Step B's patch turn: the main
         * model reads the turn instead. A case's scripted patch reading is the
         * same decision made as an edit_form call — "this_form" with its sets
         * (add → append, replace → set) and clears, anything else no call — so
         * the Step B cases run on the tool path with the model's same choices.
         * The ops carry no evidence: the tool's words are the latest message's.
         */
        const output = patchScript.outputs[patchScript.calls] as
          | { turn?: string; set?: { field: string; value?: string; options?: string[]; how?: string }[]; clear?: { field: string }[] }
          | null
          | undefined;
        patchScript.calls += 1;
        const ops = [
          ...(output?.set ?? []).map((entry) => ({ op: entry.how === "replace" ? "set" : "append", field: entry.field, value: entry.options ?? entry.value ?? "" })),
          ...(output?.clear ?? []).map((entry) => ({ op: "clear", field: entry.field })),
        ];
        if (output?.turn === "this_form" && ops.length > 0) input.formEditTool.onToolUse({ ops });
      }
    }
    return said.answer ?? ANSWER;
  },
  callClaudeTool: async (input: { tool?: { name?: string }; messages?: { content?: unknown }[] }) => {
    /* PR 6: a model call made inside a loop tool counts toward the step limit, as the real call notes itself. */
    (await import("@/lib/ai/model-call-scope")).noteModelCall();
    state.toolCalls += 1;
    if (input.tool?.name === "store_summary") return summaries.reply === null ? null : { summary: summaries.reply };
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
    if (input.tool?.name === "normalize_message") {
      if (state.normalizerIntent === null) return null;
      const text = JSON.stringify(input.messages ?? []);
      const latest = (text.split("Latest message:\\n").pop() ?? "").replace(/"\}.*$/, "").replace(/\\"/g, '"');
      return { query: latest, intent: state.normalizerIntent };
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
      ...state.slotsRead,
      // slotsRead(…, { onlyIfSaid: true }): a call that was never shown the scripted employee does not read them.
      ...(state.slotsOnlyIfSaid &&
      typeof state.slotsRead.employee === "string" &&
      !JSON.stringify(input.messages ?? []).toLowerCase().includes(String(state.slotsRead.employee).toLowerCase())
        ? { employee: null }
        : {}),
    };
  },
}));

vi.mock("@/lib/ai/anthropic", () => ({
  getAnthropicClient: () => ({
    messages: {
      create: async (request: { tool_choice?: { name?: string } }) => {
        /* PR 6: a model call made inside a loop tool counts toward the step limit, as the real call notes itself. */
      (await import("@/lib/ai/model-call-scope")).noteModelCall();
        const revising = request.tool_choice?.name === "revise_form_fields";
        if (!revising) {
          state.draftCalls += 1;
          draftAsked.push(JSON.stringify((request as { messages?: unknown; system?: unknown }).messages ?? []));
          const system = (request as { system?: unknown }).system;
          draftSystemAsked.push(
            typeof system === "string"
              ? system
              : Array.isArray(system)
                ? system.map((block) => (block as { text?: string }).text ?? "").join("\n")
                : "",
          );
          draftToolsAsked.push(JSON.stringify((request as { tools?: unknown }).tools ?? []));
        }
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
    async match(query?: { query?: unknown }) {
      state.knowledgeQueries.push(String(query?.query ?? ""));
      return state.knowledgeRows;
    }
    async fetchRoleGrounding(role: { id: string }) {
      if (state.roleGrounding[role.id]) return state.roleGrounding[role.id];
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
    /* PR 6: the manual's document and version; the version changes whenever a case adds sections (`t.manualAlsoHas`), as a sync writes a new one. */
    async officialPolicyManualVersion() {
      state.manualVersionChecks += 1;
      return { documentId: "doc-manual", version: `v-${JSON.stringify(state.manualExtra).length}` };
    }
    async fetchOfficialPolicyManual() {
      state.manualReads += 1;
      return {
        ok: true,
        documentId: "doc-manual",
        documentTitle: "2025 JBA Policy Manual - Edited 5-2025",
        documentCategory: "policies_compliance",
        matchedBy: "tag",
        // REPLAY_FULL_POLICY_MANUAL=1 (QA, 20 Nov 2026): shadow and saved-form runs read the manual production reads.
        chunks: [
          ...(replayReadsFullPolicyManual() ? fullPolicyManualChunks() : JBA_MANUAL_CA_CHUNKS).filter(
            (chunk) => !state.manualExtraInPlace || !state.manualExtra.some((extra) => extra.chunkIndex === (chunk as { chunkIndex?: unknown }).chunkIndex),
          ),
          ...state.manualExtra,
        ],
      };
    }
  },
}));

/** A question that is not a form request searches the manual; nothing to embed offline. */
vi.mock("@/lib/knowledge/recall-match", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/knowledge/recall-match")>()),
  matchRecallKnowledge: async (input?: { query?: unknown }) => {
    state.knowledgeQueries.push(String(input?.query ?? ""));
    return state.knowledgeRows;
  },
}));

/* FULL_MANUAL_KEEPS_RETRIEVAL: the whole JBA Policy Manual (the production rows), when a case says it loads. */
vi.mock("@/lib/ai/full-manual-load", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/ai/full-manual-load")>();
  const { choosePolicyManuals } = await import("@/lib/ai/full-manual-context");
  const fixture = (await import("@/test/fixtures/jba-manual-production-151.json")).default;
  return {
    ...original,
    loadFullManualContext: async (input: { scopeId: string; question: string }) =>
      state.fullManualLoads
        ? choosePolicyManuals(input.question, [
            {
              id: fixture.document_ids["ask-sunny"],
              title: fixture.title,
              category: "policies_compliance",
              chunks: (fixture.chunks as import("@/lib/ai/full-manual-load").ChunkRow[]).map(original.manualChunkFromRow),
            },
          ])
        : original.loadFullManualContext(input),
  };
});

vi.mock("@/lib/knowledge", () => ({
  getKnowledgeProvider: () => {
    throw new Error("getKnowledgeProvider() is the browser knowledge client and must not be used on the server");
  },
}));

vi.mock("@/lib/reporting/read/report-briefing", () => ({ loadReportBriefing: async () => null }));

/*
 * THE GOOGLE REVIEWS PAGE'S READS (QA 18 Nov 2026, port from Ask Bubbles). Only for a case that calls
 * `t.reviewsOnFile()`: fixed figures for the reporting week of Sun 15 Nov 2026, every listing: 2 reviews this week (both
 * qualifying), 4 last week (3 qualifying), 6 qualifying month to date, average 4.6 of 40. Otherwise the real reads.
 */
vi.mock("@/lib/reviews/queries", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/reviews/queries")>();
  const { goalContext } = await import("@/lib/reviews/goal");
  const { currentWeekStart } = await import("@/lib/reviews/reporting-week");
  const { shiftDays } = await import("@/lib/business-date");
  const { GOOGLE_REVIEW_LOCATIONS } = await import("@/lib/reviews/store-codes");
  return {
    ...actual,
    loadReviewsSnapshot: async (...args: Parameters<typeof actual.loadReviewsSnapshot>) =>
      state.reviewsOnFile
        ? ({
            empty: false,
            lastSyncAt: new Date().toISOString(),
            goal: goalContext(state.reviewsOnFileData?.today ?? "2026-11-18", 10),
            currentWeek: state.reviewsOnFileData ? currentWeekStart(state.reviewsOnFileData.today) : "2026-11-15",
            previousWeek: state.reviewsOnFileData ? shiftDays(currentWeekStart(state.reviewsOnFileData.today), -7) : "2026-11-08",
            locations: GOOGLE_REVIEW_LOCATIONS.map((listing) => ({
              storeCode: listing.storeCode,
              locationName: listing.googleLabel,
              district: null,
              salonNumber: listing.salonNumber,
              listingState: "verified",
              anchorReviewId: `anchor-${listing.storeCode}`,
              anchorReviewer: null,
              historical: 0,
              reviewsThisWeek: 2,
              qualifyingThisWeek: 2,
              lastWeek: 4,
              qualifyingLastWeek: 3,
              qualifyingMonthToDate: 6,
              unanswered: 0,
              criticalOpen: 0,
              averageRating: 4.6,
              total: 40,
            })),
          } as unknown as Awaited<ReturnType<typeof actual.loadReviewsSnapshot>>)
        : actual.loadReviewsSnapshot(...args),
    loadReviewFeed: async (...args: Parameters<typeof actual.loadReviewFeed>) =>
      state.reviewsOnFile ? { reviews: [], total: 0, truncated: false } : actual.loadReviewFeed(...args),
    /* L3, L6 and YTD (19 Nov 2026): every listing counted 2 qualifying reviews in each of Aug, Sep and Oct and 1 so far in Nov. */
    loadMonthlyProgressRows: async (...args: Parameters<typeof actual.loadMonthlyProgressRows>) =>
      state.reviewsOnFile
        ? {
            counted: state.reviewsOnFileData?.counted ?? GOOGLE_REVIEW_LOCATIONS.flatMap((listing) =>
              ["2026-08-12", "2026-08-20", "2026-09-04", "2026-09-18", "2026-10-06", "2026-10-22", "2026-11-03"].map((day, index) => ({
                id: `${listing.storeCode}-${index}`,
                store_code: listing.storeCode,
                counted_at: `${day}T18:00:00Z`,
              })),
            ),
            posted: [],
            countingFrom: new Map<string, string | null>(),
          }
        : actual.loadMonthlyProgressRows(...args),
    /* GOOGLE_REVIEWS_CLOSED_MONTH_CHANGES_ENABLED (10 Dec 2026): the case's removed reviews (none unless it gives them). */
    loadRemovedAfterCloseRows: async (...args: Parameters<typeof actual.loadRemovedAfterCloseRows>) =>
      state.reviewsOnFile ? (state.reviewsOnFileData?.removed ?? []) : actual.loadRemovedAfterCloseRows(...args),
  };
});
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
      // `t.rosterFails()`: an outage, as production's reader has it (it never throws; it gives nothing).
      (loop.rosterFails ? [] : actual.scopeRoster(state.directory as never, scope)).map((person) => ({
        ...person,
        title: (state.directory as { id: string; positionName?: string | null }[]).find((row) => row.id === person.id)?.positionName ?? null,
        primaryLocationName: "Kearney",
        // Only a row that names Woven's primary salon carries one (the agent loop's employee_salon fact); others are as before.
        ...((state.directory as { id: string; primarySalonId?: string | null }[]).find((row) => row.id === person.id)?.primarySalonId
          ? { primarySalonId: (state.directory as { id: string; primarySalonId?: string | null }[]).find((row) => row.id === person.id)!.primarySalonId }
          : {}),
      })),
    // The turn's roster limit (`withRosterLimit`), as production's loadScopedRoster applies it.
    /*
     * `t.rosterFails()`: a directory outage, as production has it (ported from the sibling app's pack, its audit of 29 Nov
     * 2026, item 5). The never-throwing readers give an empty list, as production's do; this stand-in used to keep
     * returning the staff, so the outage's "I couldn't find anyone on the directory" reply was never seen here.
     */
    loadScopedRoster: async (scope: AccessScope | null) => (loop.rosterFails ? [] : actual.withinRosterLimit(actual.scopeRoster(state.directory as never, scope))),
    // AGENT_LOOP_ENABLED: find_staff's roster read, the same people (`t.rosterFails()` makes it fail, as a directory outage would).
    readScopedRoster: async (scope: AccessScope) => {
      if (loop.rosterFails) throw new Error("The employee directory could not be read.");
      return actual.withinRosterLimit(actual.scopeRoster(state.directory as never, scope));
    },
  };
});

vi.mock("@/lib/forms/prior-forms", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/forms/prior-forms")>()),
  priorFormsReadingForChat: async () => ({ attach: [], possible: [], identity: "none" }),
}));

process.env.NEXT_PUBLIC_DEMO_MODE = "false";

// AGENT_LOOP_LIVE (dev, opt-in): a live model turn takes longer than the stand-ins.
vi.setConfig({ hookTimeout: 30_000, testTimeout: process.env.AGENT_LOOP_LIVE === "1" ? 600_000 : 30_000 });

const { ensureTemplateLibrary } = await import("@/lib/forms/repository");
const { stillAsks } = await import("@/lib/forms/reply-guards");
const { createInlineForm } = await import("@/features/chat/create-inline-form");
const { foldName } = await import("@/lib/forms/fold-name");
const chatRoute = await import("../route");
const instancesRoute = await import("../../forms/instances/route");
const draftRoute = await import("../../forms/instances/[id]/draft/route");
const instanceRoute = await import("../../forms/instances/[id]/route");

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const request = new Request(`https://app.test${url}`, init);
  const draft = /^\/api\/forms\/instances\/([^/]+)\/draft$/.exec(url);
  const instance = /^\/api\/forms\/instances\/([^/]+)$/.exec(url);
  const response = draft
    ? await draftRoute.POST(request, { params: Promise.resolve({ id: draft[1]! }) })
    : instance && init?.method === "PATCH"
      ? await instanceRoute.PATCH(request, { params: Promise.resolve({ id: instance[1]! }) })
    : instance && init?.method === "POST"
      ? await instanceRoute.POST(request, { params: Promise.resolve({ id: instance[1]! }) })
    : url === "/api/forms/instances"
      ? await instancesRoute.POST(request)
      : null;
  if (!response) throw new Error(`no route for ${url}`);
  const body = (await response.json()) as T & { error?: string };
  // The draft route's replies, in order, as the browser receives them (`draftReplies`).
  if (draft) draftReplies.push(body as Record<string, unknown>);
  if (!response.ok) throw new Error(body.error ?? `HTTP ${response.status}`);
  return body;
}

/** The draft route's replies this case (DRAFT_WROTE_NOTHING_NOTICE_ENABLED reads its `notice`). */
const draftReplies: Record<string, unknown>[] = [];

/* AGENT_LOOP_LIVE (dev, opt-in; never in CI): the real model for the loop's cases. Unset, the stand-ins. */
const liveModel = process.env.AGENT_LOOP_LIVE === "1"
  ? (await import("@ai-sdk/anthropic")).createAnthropic({ apiKey: process.env.ANTHROPIC_API_KEY ?? "" })(process.env.ANTHROPIC_MODEL || "claude-opus-5")
  : null;
/* AGENT_LOOP_ENABLED (QA, 14 Nov 2026): the loop's stand-in model (`t.loopModel`), and its manual cache forgotten between cases. */
const agentLoopRun = await import("@/lib/ai/agent-loop/run");
const { __setAgentLoopModelForTests } = agentLoopRun;
const { forgetAgentLoopManualForTests, __setAgentLoopDirectoryForTests } = await import("@/lib/ai/agent-loop/tools");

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

/** Production's flags, from `src/config/production-flags.json`. */
const PRODUCTION = [...PRODUCTION_FLAGS.on, ...PRODUCTION_FLAGS.assumedOn];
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
  pendingCopy?: { fromInstanceId: string };
  citations?: { documentTitle?: string }[];
};

/** The thread as the browser holds it: a card the answer carried stays open. */
class Thread {
  readonly messages: ChatMessage[] = [];
  proposal: ChatFormProposal | null = null;
  instanceId: string | null = null;
  /** Every form created or opened in this thread, newest first, as the browser sends it (`openFormInstancesFor`). */
  openInstanceIds: string[] = [];
  private sequence = 0;
  private offeredCopy: OfferedCopy | undefined;
  // A well-formed client id, so the route keeps the intake state between turns (`isClientConversationId`).
  readonly conversationId: string;
  private readonly idPrefix: string;

  constructor(options: { readonly conversationId?: string; readonly idPrefix?: string } = {}) {
    this.conversationId = options.conversationId ?? createId("conv");
    this.idPrefix = options.idPrefix ?? "m";
  }
  /** PR 6 item 5: the thread asks for progress lines (`askProgress`); the last turn's statuses and stream version. */
  private progressAsked = false;
  lastProgress: string[] = [];
  lastStreamVersion: string | null = null;

  /** A form now open in this thread: first in the list, as the browser's newest form is. */
  private opened(id: string): string {
    this.openInstanceIds = [id, ...this.openInstanceIds.filter((other) => other !== id)];
    return id;
  }

  askProgress(): void {
    this.progressAsked = true;
  }

  async say(question: string, reading: Record<string, unknown> = {}, extra: Record<string, unknown> = {}): Promise<Answer> {
    state.reading = reading;
    const history = this.messages.map(({ id, role, content, formProposal }) => ({ id, role, content, ...(formProposal ? { formProposal } : {}) }));
    const id = `${this.idPrefix}${(this.sequence += 1)}`;
    const pendingCopy = offeredCopyForTurn(this.offeredCopy, this.messages);
    this.offeredCopy = undefined;
    const response = await chatRoute.POST(
      new Request("https://app.test/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json", ...(this.progressAsked ? { [PROGRESS_HEADER]: "1" } : {}) },
        body: JSON.stringify({
          question,
          mode: "standard",
          history,
          questionMessageId: id,
          conversationId: this.conversationId,
          // As the browser does: the card on screen, or the intake still asking (`continuationFor`).
          ...(!this.instanceId && continuationFor(this.messages) ? { continueProposalTemplateKey: continuationFor(this.messages)!.templateKey } : {}),
          ...(this.instanceId ? { activeFormInstanceId: this.instanceId } : {}),
          ...(this.openInstanceIds.length > 0 ? { openFormInstanceIds: this.openInstanceIds.slice(0, 6) } : {}),
          // As the browser does (`ClaudeProvider`): the copy the last answer offered (SAME_FORM_COPY_NEW_PERSON_ENABLED).
          ...(pendingCopy ? { pendingCopyFromInstanceId: pendingCopy } : {}),
          // Batch F5: other fields the browser can send (attachments, report context, answer mode), for one case each.
          ...extra,
        }),
      }),
    );
    /*
     * CHAT_RESPONSE_STREAM_ENABLED: an answer slower than START_AFTER_MS comes as one streamed envelope
     * {"status", "body"}; the browser (`ai/claude-provider.ts`) unwraps it, and so does the pack (ported from
     * the sibling app, 5 Nov 2026: a slow redraft was recorded there as an empty reply because the envelope
     * was read as the answer).
     */
    this.lastStreamVersion = response.headers.get(STREAM_HEADER);
    this.lastProgress = [];
    const streamed = this.lastStreamVersion === "1"
      ? unwrapStreamed(await response.text())
      : this.lastStreamVersion === PROGRESS_STREAM
        ? await readStreamedLines(response, (status) => this.lastProgress.push(status))
        : null;
    const payload = (streamed ? streamed.body : await response.json()) as Answer & { error?: string };
    expect(streamed?.status ?? response.status, JSON.stringify(payload)).toBe(200);
    /*
     * EVERY LOOP CARD REPLY (QA, 16 Nov 2026; Pau's first-name rule): a reply that shows a card calls its person by name,
     * never a pronoun (quoted words aside). The judge is the live-run checker (`reply-checks.ts`); the app's own pass is
     * `agent-loop/reply-pronouns.ts`.
     */
    /*
     * The loop's own cards only (production's flags turn the loop on for its users; the old path's replies quote accounts):
     * a card this turn, or (QA, Runner 2's 266 re-run) a loop card on screen from the last reply and none this turn. The
     * account line counts (Sunny's paraphrase); only the manager's quoted words and a message naming someone else don't.
     */
    const lastShown = [...this.messages].reverse().find((message) => message.role === "assistant")?.formProposal as { fromAgentLoop?: boolean; employeeName?: string | null } | undefined;
    const cardShown = (payload.formProposal as { fromAgentLoop?: boolean } | undefined)?.fromAgentLoop ? payload.formProposal : !payload.formProposal && lastShown?.fromAgentLoop ? lastShown : null;
    const othersNamed = extractEmployeeNames(question).some((named) => !samePerson(named, cardShown?.employeeName ?? "") && !(cardShown?.employeeName ?? "").toLowerCase().split(/\s+/).includes(named.toLowerCase()));
    if (cardShown?.employeeName && !othersNamed) {
      /*
       * As the app's rule (`reply-pronouns.ts`): a sentence that names another person before its pronoun is left as
       * written (G15: "<A> failed to have <C> complete … during her onboarding" — "her" is <C>'s).
       */
      const unquoted = (payload.content ?? "").replace(/"[^"\n]*"|“[^”\n]*”/g, "");
      const own = (cardShown.employeeName ?? "").toLowerCase().split(/\s+/);
      /*
       * Changed on purpose (22 Nov 2026, port of Ask Bubbles #1053, two people of one pronoun kind): the app now keeps a
       * pronoun whose nearest named person of its kind is someone else, named in an EARLIER sentence too ("… her coworker
       * <B>. She was giving her an attitude"). So a sentence is also left out of the judgement when an earlier sentence of
       * the reply names another person whom the manager's message names as well (never the card's person).
       */
      const isOther = (named: string) => !named.toLowerCase().split(/\s+/).every((word) => own.includes(word));
      const sentences = unquoted.split(/(?<=[.!?])\s+|\n+/);
      const managerNamed = (named: string) => question.toLowerCase().includes(named.toLowerCase());
      const judged = sentences
        .filter((sentence, index) => {
          const pronoun = /\b(?:he|him|his|she|her|hers|himself|herself|they|them|their)\b/i.exec(sentence);
          if (!pronoun) return true;
          const before = sentence.slice(0, pronoun.index).replace(/\*\*/g, "");
          if (extractEmployeeNames(before).some(isOther)) return false;
          const earlier = sentences.slice(0, index).join(" ").replace(/\*\*/g, "");
          const fullNames = [...earlier.matchAll(/\b\p{Lu}\p{Ll}+ \p{Lu}\p{Ll}+\b/gu)].map((match) => match[0]);
          return ![...extractEmployeeNames(earlier), ...fullNames].some((named) => isOther(named) && managerNamed(named));
        })
        .join("\n");
      expect(personPronoun(judged), `a pronoun for the card's person:\n${payload.content}`).toBeNull();
    }
    // EVERY REPLY (QA, 3 Nov 2026): "I still need …" is never said unless the reply asks who, which location or which date.
    if (/^I still need\b/m.test(payload.content ?? "")) {
      expect(stillAsks(payload.content), `"I still need" without a question:\n${payload.content}`).not.toBeNull();
    }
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
    if (payload.pendingCopy) this.offeredCopy = { fromInstanceId: payload.pendingCopy.fromInstanceId, answer: payload.content };
    if (payload.formProposal) this.proposal = payload.formProposal;
    if (payload.formOpened) this.instanceId = this.opened(toUuid(payload.formOpened.instanceId));
    record.turns.push({
      question,
      reply: payload.content ?? "",
      updated: payload.formUpdate?.updated ?? null,
      // Live loop runs (AGENT_LOOP_LIVE_ALL) or REPLAY_RECORD_CARDS=1: the card, for the outcome report. Absent otherwise, so other records are unchanged.
      ...((process.env.AGENT_LOOP_LIVE_ALL === "1" || process.env.REPLAY_RECORD_CARDS === "1") && payload.formProposal
        ? { card: { template: payload.formProposal.templateKey, employee: payload.formProposal.employeeName ?? null, level: payload.formProposal.warningLevel ?? null, payroll: (payload.formProposal as { payrollDeduct?: string | null }).payrollDeduct ?? null, issue: payload.formProposal.issue ?? null } }
        : {}),
    });
    return payload;
  }

  /** The card on screen reads this line (what the live model put on it that the stand-in cannot); a line with the same label is replaced. */
  cardReads(line: string): void {
    const card = [...this.messages].reverse().find((message) => message.role === "assistant" && message.formProposal);
    expect(card, "no card on screen").toBeTruthy();
    // A line the card already has ("**Policy:** …") is replaced; any other is added.
    const label = /^(\*\*[^*]+:\*\*)/.exec(line)?.[1];
    const existing = label ? new RegExp(`${label.replace(/[*]/g, "\\*")}[^\n]*`) : null;
    card!.content = existing && existing.test(card!.content) ? card!.content.replace(existing, line) : `${card!.content}\n\n${line}`;
  }

  /** The card's Create, as the browser does it. */
  /**
   * `salon`: the salon the manager picks on the card before Create, as the browser's salon picker does (port of Ask
   * Bubbles #1072, board f140: Create on a card that still asks which salon saves nothing, so a case that means to save
   * one picks it).
   */
  async create(salon?: string): Promise<string> {
    expect(this.proposal, "no card to create from").not.toBeNull();
    const result = await createInlineForm({ proposal: salon ? { ...this.proposal!, locationId: salon } : this.proposal!, messages: this.messages, call, onCreated: () => {} });
    this.instanceId = this.opened(toUuid(result.reference.instanceId));
    return this.instanceId;
  }

  /** Create from the latest card for this person, as pressing Create on that card does (an earlier card still on screen). */
  async createCard(employeeName: string): Promise<string> {
    const message = [...this.messages].reverse().find((entry) => entry.formProposal?.employeeName === employeeName);
    expect(message?.formProposal, `no card for ${employeeName} to create from`).toBeTruthy();
    const result = await createInlineForm({ proposal: message!.formProposal!, messages: this.messages, call, onCreated: () => {} });
    this.instanceId = this.opened(toUuid(result.reference.instanceId));
    return this.instanceId;
  }

  /** The chat as the browser holds it (for the browser's own readers). */
  get conversation() {
    return this.messages;
  }
}


const saved = new Map<string, string | undefined>();
function joinOverview() {
  for (const row of store.form_instances ?? []) {
    const template = store.form_templates!.find((entry) => entry.id === row.template_id);
    const version = store.form_template_versions.find((entry) => entry.id === row.template_version_id);
    // A row a case puts on file directly (no template in the store) keeps the form it names.
    if (!template && row.template_name) continue;
    // required_permission: the overview carries the template's permission (migration 20261123001000); it says which forms are coaching forms.
    Object.assign(row, { template_key: template?.key, template_name: template?.name, layout_family: template?.layout_family, template_version: version?.version, required_permission: template?.required_permission });
  }
  /* The overview's employee_name_folded, as migration 20261120002000 defines it (lower(unaccent(employee_name))): QA's f072. */
  for (const row of store.form_instances ?? []) {
    if (typeof row.employee_name === "string") Object.assign(row, { employee_name_folded: foldName(row.employee_name).toLowerCase() });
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
  state.slotsRead = {};
  // A case that pinned extra manual passages leaves the heading index with them; the next case starts without.
  if (state.manualExtra.length > 0) forgetManualIndexForTests();
  state.manualExtra = [];
  state.manualExtraInPlace = false;
  state.knowledgeRows = [];
  state.roleGrounding = {};
  state.knowledgeQueries = [];
  state.normalizerIntent = null;
  state.fullManualLoads = false;
  state.manualReads = 0;
  state.manualVersionChecks = 0;
  state.lastGrounding = "";
  state.lastFormRecords = "";
  state.lastAttachments = [];
  state.lastReportData = "";
  state.lastSystem = "";
  state.reviewsOnFile = false;
  state.reviewsOnFileData = null;
  state.readerEmployee = null;
  state.slotsOnlyIfSaid = false;
  state.remapObservation = null;
  state.reading = {};
  state.draft = { values: {} };
  state.revision = { values: {} };
  patchScript.outputs = [];
  patchScript.calls = 0;
  patchScript.byLatest = null;
  patchScript.checks = [];
  patchScript.checkCalls = 0;
  patchScript.cards = [];
  patchScript.cardCalls = 0;
  patchScript.delayMs = 0;
  faults.field = null;
  faults.deleteTable = null;
  faults.reviewTimeouts = null;
  faults.formsOnFile = false;
  summaries.reply = null;
  faults.strayDraftField = null;
  draftReplies.length = 0;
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






const KNOWN_OFF = PRODUCTION_FLAGS.off;

/*
 * `scripts/flag-classify.ts` only (dev, opt-in; nothing changes when unset):
 * FLAG_CLASSIFY_ON names flags turned on in every case on top of production's,
 * and REPLAY_RECORD a JSON-lines file each case appends its record to — the
 * replies, the keys each reply claimed, whether it held, and its ms — so a
 * behaviour change in a case that still passes is seen.
 */
const CLASSIFY_ON = (process.env.FLAG_CLASSIFY_ON ?? "").split(",").map((name) => name.trim()).filter((name) => name !== "");
/*
 * FLAG_CLASSIFY_OFF (coding 6, 13 Nov 2026; dev, opt-in; nothing changes when unset): flags turned OFF in every case,
 * after production's and FLAG_CLASSIFY_ON's — so a general check (CARD_CHECKED_AGAINST_WORDS) can be run against the
 * live failures with their targeted fixes off.
 */
const CLASSIFY_OFF = (process.env.FLAG_CLASSIFY_OFF ?? "").split(",").map((name) => name.trim()).filter((name) => name !== "");
const record: { turns: { question: string; reply: string; updated: string[] | null; card?: Record<string, unknown> }[] } = { turns: [] };
async function recorded(id: string, mode: string, run: () => Promise<void>) {
  record.turns = [];
  systemPrompts.hashes = [];
  systemPrompts.texts = [];
  const at = performance.now();
  let error: string | null = null;
  try {
    await run();
  } catch (thrown) {
    error = String((thrown as Error)?.message ?? thrown).split("\n")[0]!;
    throw thrown;
  } finally {
    if (process.env.REPLAY_RECORD) {
      // The rows the turn's writes left (QA, 9 Nov 2026: CHAT_PARALLEL_LOADS must write exactly as often as before).
      const tables = store as unknown as Record<string, unknown[] | undefined>;
      const rows = { user_memory: tables.user_memory?.length ?? 0, chat_context_summaries: tables.chat_context_summaries?.length ?? 0 };
      // AGENT_LOOP_ENABLED: the loop's model calls and tokens, only on a run the loop answered (absent otherwise, so a loop-off record is as before).
      const looped = ((tables.chat_traces ?? []) as { slots?: { agent_loop?: { model_calls?: number; model_steps?: Record<string, number>[] } } }[])
        .map((row) => row.slots?.agent_loop)
        .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));
      const loopRecord = looped.length > 0
        ? {
            loop: {
              turns: looped.length,
              model_calls: looped.reduce((sum, entry) => sum + (entry.model_calls ?? 0), 0),
              tokens: ["input_tokens", "output_tokens", "cache_read_input_tokens", "cache_creation_input_tokens"].map((key) =>
                looped.reduce((sum, entry) => sum + (entry.model_steps ?? []).reduce((inner, step) => inner + (step[key] ?? 0), 0), 0),
              ),
              /* Live runs only (AGENT_LOOP_LIVE_ALL): the tool results the model saw, cut short, to read why a turn went as it did. */
              ...(process.env.AGENT_LOOP_LIVE_ALL === "1" && loop.standIn
                ? { tools: loop.standIn.views.map((view) => view.results.map((result) => `${result.tool}: ${JSON.stringify(result.output).slice(0, 400)}`)) }
                : {}),
            },
          }
        : {};
      appendFileSync(process.env.REPLAY_RECORD, `${JSON.stringify({ id, mode, ok: error === null, error, ms: Math.round(performance.now() - at), turns: record.turns, rows, systems: systemPrompts.hashes, ...loopRecord })}\n`);
    }
  }
}

function production(extra: readonly string[] = []) {
  extra = [...extra, ...CLASSIFY_ON];
  for (const name of [...ALL_FLAGS, ...KNOWN_OFF, ...extra]) {
    if (!saved.has(name)) saved.set(name, process.env[name]);
    delete process.env[name];
  }
  for (const name of [...PRODUCTION, ...extra]) {
    if (!saved.has(name)) saved.set(name, process.env[name]);
    process.env[name] = "true";
  }
  for (const name of CLASSIFY_OFF) {
    if (!saved.has(name)) saved.set(name, process.env[name]);
    delete process.env[name];
  }
  /*
   * AGENT_LOOP_LIVE_ALL (dev, opt-in; nothing changes when unset): with AGENT_LOOP_ENABLED on in this run (e.g.
   * FLAG_CLASSIFY_ON=AGENT_LOOP_ENABLED) and AGENT_LOOP_LIVE=1, every case's turns go to the real model through the
   * loop, the signed-in manager listed, so any case is a live loop-on run. A case that sets its own stand-in replaces it.
   */
  if (process.env.AGENT_LOOP_LIVE_ALL === "1" && liveModel && process.env.AGENT_LOOP_ENABLED === "true") {
    const recorder = loopStandIn(() => {
      throw new Error("live: the real model answers");
    });
    loop.standIn = recorder;
    __setAgentLoopModelForTests(liveRecording(recorder, liveModel));
    if (!loop.listed) {
      loop.users = process.env.AGENT_LOOP_USERS;
      loop.listed = true;
    }
    process.env.AGENT_LOOP_USERS = "qa-manager@example.test";
  }
}

function setScope(scope: unknown) {
  (state as { scope?: unknown }).scope = scope;
}
function setRole(role: string | undefined) {
  (state as { role?: string }).role = role;
}
function setSubject(subject: string | undefined) {
  (state as { subject?: string }).subject = subject;
}
afterEach(() => {
  setScope(undefined);
  setRole(undefined);
  setSubject(undefined);
  loop.standIn = null;
  loop.rosterFails = false;
  __setAgentLoopModelForTests(null);
  __setAgentLoopDirectoryForTests(null);
  if (loop.listed) {
    if (loop.users === undefined) delete process.env.AGENT_LOOP_USERS;
    else process.env.AGENT_LOOP_USERS = loop.users;
    loop.listed = false;
  }
  forgetAgentLoopManualForTests();
  said.answer = null;
  editTool.input = null;
  editTool.offered = 0;
  editTool.lastData = null;
  draftAsked.length = 0;
  revisionAsked.length = 0;
  draftSystemAsked.length = 0;
  draftToolsAsked.length = 0;
});

function context(): ReplayContext {
  return {
    thread: (options) => new Thread(options),
    as: (role, scope, subject) => {
      setRole(role);
      setScope(scope);
      setSubject(subject);
    },
    directory: (rows) => {
      state.directory = rows as never;
    },
    knowledgeHas: (rows) => {
      state.knowledgeRows = [...rows];
    },
    roleDocumentHas: (roleId, grounding) => {
      state.roleGrounding = { ...state.roleGrounding, [roleId]: grounding };
    },
    searches: () => [...state.knowledgeQueries],
    normalizerReads: (intent) => {
      state.normalizerIntent = intent;
    },
    manualReads: () => state.manualReads,
    manualVersionChecks: () => state.manualVersionChecks,
    fullManualLoads: () => {
      state.fullManualLoads = true;
    },
    lastGrounding: () => state.lastGrounding,
    lastFormRecords: () => state.lastFormRecords,
    lastAttachments: () => state.lastAttachments,
    lastReportData: () => state.lastReportData,
    lastSystem: () => state.lastSystem,
    reviewsOnFile: (data) => {
      state.reviewsOnFile = true;
      state.reviewsOnFileData = data ? { today: data.today, counted: [...data.counted], removed: [...(data.removed ?? [])] } : null;
    },
    manualAlsoHas: (chunks, options = {}) => {
      state.manualExtra = [...chunks];
      state.manualExtraInPlace = options.inPlace === true;
      // The slot reader's heading index is cached per scope: an earlier case's index would not have these passages.
      forgetManualIndexForTests();
    },
    draftWrites: (values, checked, extra) => {
      state.draft = { values, ...(checked ? { checked } : {}), ...(extra ?? {}) };
    },
    revisionWrites: (values) => {
      state.revision = { values };
    },
    modelSays: (text) => {
      said.answer = text;
    },
    slotsRead: (slots, readerEmployee = null, options = {}) => {
      state.slotsRead = slots;
      state.readerEmployee = readerEmployee;
      state.slotsOnlyIfSaid = options.onlyIfSaid === true;
    },
    modelCallsEditTool: (input) => {
      editTool.input = input;
    },
    editToolOffers: () => ({ offered: editTool.offered, lastData: editTool.lastData }),
    patchWrites: (outputs) => {
      patchScript.outputs = [...outputs];
      patchScript.calls = 0;
      patchScript.byLatest = null;
    },
    patchReads: (byLatest) => {
      patchScript.outputs = [];
      patchScript.calls = 0;
      patchScript.byLatest = { ...byLatest };
    },
    patchChecks: (outputs) => {
      patchScript.checks = [...outputs];
      patchScript.checkCalls = 0;
    },
    patchCheckCalls: () => patchScript.checkCalls,
    patchTakes: (ms) => {
      patchScript.delayMs = ms;
    },
    cardChecks: (outputs) => {
      patchScript.cards = [...outputs];
      patchScript.cardCalls = 0;
    },
    cardCheckCalls: () => patchScript.cardCalls,
    failSavesOf: (field) => {
      faults.field = field;
    },
    failDeletesOf: (table) => {
      faults.deleteTable = table;
    },
    reviewsReadTimesOut: (times) => {
      faults.reviewTimeouts = times;
    },
    formsOnFileFail: (which = "all") => {
      faults.formsOnFile = which;
    },
    summaryWrites: (summary) => {
      summaries.reply = summary;
    },
    rows: (table) => [...(((store as unknown as Record<string, unknown[] | undefined>)[table] ?? []) as Record<string, unknown>[])],
    addRows: (table, rows) => {
      const tables = store as unknown as Record<string, Record<string, unknown>[] | undefined>;
      if (!tables[table]) throw new Error(`replay pack: no table "${table}" in the case database`);
      tables[table]!.push(...rows.map((row) => ({ ...row })));
    },
    draftWriteCarries: (field) => {
      faults.strayDraftField = field;
    },
    calls: () => ({ chat: state.chatModelCalls, draft: state.draftCalls, revision: state.revisionCalls, tool: state.toolCalls, patch: patchScript.calls }),
    forms: () => store.form_instances as never,
    draftPrompts: () => [...draftAsked],
    revisionPrompts: () => [...revisionAsked],
    draftSystems: () => [...draftSystemAsked],
    answerSystems: () => [...systemPrompts.texts],
    draftTools: () => [...draftToolsAsked],
    redraft: (instanceId, notes) =>
      call<Record<string, unknown>>(`/api/forms/instances/${instanceId}/draft`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ notes, keepManagerValues: true }),
      }),
    finalizeOnCard: (instanceId, body = {}) =>
      call<Record<string, unknown>>(`/api/forms/instances/${instanceId}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "finalize", acknowledgeUnverifiedPolicy: true, ...body }),
      }),
    saveOnCard: (instanceId, values) =>
      call<Record<string, unknown>>(`/api/forms/instances/${instanceId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ values, checked: {} }),
      }),
    typeOnForm: (instanceId, values) => {
      for (const [key, value] of Object.entries(values)) {
        const row = store.form_instance_values.find((entry) => entry.instance_id === instanceId && entry.field_key === key);
        if (row) Object.assign(row, { value, filled_by: "manager" });
        else store.form_instance_values.push({ id: `typed-${key}`, instance_id: instanceId, field_key: key, value, checked: [], filled_by: "manager", provenance: {}, updated_at: new Date().toISOString() } as never);
      }
    },
    templateIds: (key) => {
      const template = (store.form_templates ?? []).find((entry) => entry.key === key);
      if (!template) throw new Error(`no template ${key} in the store`);
      const versions = store.form_template_versions.filter((entry) => entry.template_id === template.id).sort((a, b) => Number(b.version) - Number(a.version));
      if (!versions[0]) throw new Error(`no version of ${key} in the store`);
      return { template_id: String(template.id), template_version_id: String(versions[0].id) };
    },
    checkOnForm: (instanceId, checked) => {
      for (const [key, options] of Object.entries(checked)) {
        const row = store.form_instance_values.find((entry) => entry.instance_id === instanceId && entry.field_key === key);
        if (row) Object.assign(row, { checked: [...options], filled_by: "manager" });
        else store.form_instance_values.push({ id: `checked-${instanceId}-${key}`, instance_id: instanceId, field_key: key, value: null, checked: [...options], filled_by: "manager", provenance: {}, updated_at: new Date().toISOString() } as never);
      }
    },
    values: (instanceId) =>
      Object.fromEntries(store.form_instance_values.filter((row) => row.instance_id === instanceId).map((row) => [String(row.field_key), String(row.value ?? "")])),
    checked: (instanceId) =>
      Object.fromEntries(
        store.form_instance_values
          .filter((row) => row.instance_id === instanceId && Array.isArray(row.checked) && (row.checked as unknown[]).length > 0)
          .map((row) => [String(row.field_key), (row.checked as unknown[]).map(String)]),
      ),
    draftReplies: () => [...draftReplies],
    loopOn: () => process.env.AGENT_LOOP_ENABLED === "true",
    loopModel: (standIn, options) => {
      loop.standIn = standIn;
      // The loop's inactive_in_woven fact reads the whole directory (terminated people too) through its own seam.
      __setAgentLoopDirectoryForTests(async () => state.directory as never);
      // AGENT_LOOP_LIVE (dev, opt-in): the real model, recorded into the case's stand-in (`liveRecording`).
      __setAgentLoopModelForTests(liveModel && !options?.scripted ? liveRecording(standIn, liveModel) : standIn.model);
      // The loop runs only for listed users (an empty list is nobody): this case's signed-in manager is listed.
      if (!loop.listed) {
        loop.users = process.env.AGENT_LOOP_USERS;
        loop.listed = true;
      }
      process.env.AGENT_LOOP_USERS = "qa-manager@example.test";
    },
    loopActive: () => process.env.AGENT_LOOP_ENABLED === "true" && loop.standIn !== null,
    rosterFails: () => {
      loop.rosterFails = true;
    },
    watchLoopEntries: () => {
      const spy = vi.spyOn(agentLoopRun, "runAgentTurn");
      return { entered: () => spy.mock.calls.length, stop: () => spy.mockRestore() };
    },
    draftNotYetSaved: (instanceId) => {
      store.form_instance_values = store.form_instance_values.filter((row) => !(row.instance_id === instanceId && row.filled_by === "ai"));
    },
  };
}

/*
 * EVERY NAME IN THE FLAG FILE IS A FLAG THIS APP READS. A typo, or a flag
 * since deleted, would otherwise be "on" in the pack and nowhere else, and the
 * pack would test a production that does not exist.
 */
function sourceText(dir: string): string {
  let out = "";
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) out += sourceText(path);
    else if (/\.tsx?$/.test(entry) && !/\.test\.tsx?$/.test(entry)) out += readFileSync(path, "utf8");
  }
  return out;
}

/*
 * EVERY FLAG THIS APP READS IS IN THE FLAG FILE (port of Ask Bubbles #985; QA's audit, P3, 20 Nov 2026). The check above
 * runs one way only, so 39 *_ENABLED flags the code reads were listed nowhere and the pack quietly ran them off, whatever
 * production had. A flag read in production code (`envFlag("…")` or `process.env.…`; tests, replay cases and src/test
 * are not production) must be in 'on', 'assumedOn', 'off' or 'unknown' ('unknown': never read from Vercel; QA records it).
 */
function productionFlagReads(dir: string, found = new Set<string>()): Set<string> {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) {
      if (entry !== "replay-pack" && path !== join("src", "test")) productionFlagReads(path, found);
    } else if (/\.tsx?$/.test(entry) && !/\.test\.tsx?$/.test(entry) && !entry.endsWith("-cases.ts")) {
      const text = readFileSync(path, "utf8");
      for (const match of text.matchAll(/envFlag\("([A-Z0-9_]+_ENABLED)"\)|process\.env\.([A-Z0-9_]+_ENABLED)\b|process\.env\["([A-Z0-9_]+_ENABLED)"\]/g)) {
        found.add(match[1] ?? match[2] ?? match[3]);
      }
    }
  }
  return found;
}

describe("src/config/production-flags.json", () => {
  const listed = [...PRODUCTION_FLAGS.on, ...PRODUCTION_FLAGS.assumedOn, ...PRODUCTION_FLAGS.off, ...PRODUCTION_FLAGS.unknown];

  it("names only flags this app reads, each once", () => {
    const source = sourceText("src");
    expect(listed.filter((name) => !source.includes(`"${name}"`) && !source.includes(`process.env.${name}`))).toEqual([]);
    expect(listed.filter((name, index) => listed.indexOf(name) !== index)).toEqual([]);
  });

  it("lists every *_ENABLED flag this app's code reads (on, assumedOn, off, or unknown until QA reads it)", () => {
    const unlisted = [...productionFlagReads("src")].filter((name) => !listed.includes(name)).sort();
    expect(unlisted, "add each to production-flags.json: its Vercel value in 'on' or 'off', or 'unknown' until read").toEqual([]);
  });
});

/*
 * REPLAY_PACK_PART (CI only; QA, 9 Nov 2026, in thirds since 12 Nov 2026): the flags-off parity run
 * (`src/lib/ai/flags-off-parity.test.ts`) runs the pack as several children, each with one part of the cases by id
 * ("0/4", "1/4", "2/4", "3/4"), so no child passes its time budget as the pack grows. The parts interleave by id (case i
 * of the sorted list goes to part i mod n: since 13 Nov 2026, as contiguous thirds were uneven — 486 s, 188 s, 365 s —
 * the heavy cases clustering by id) and together are every case, once. Unset (or not "i/n"), every case runs, as before.
 */
const PART = /^(\d+)\/(\d+)$/.exec(process.env.REPLAY_PACK_PART ?? "");
const BY_ID = [...CASES].sort((a, b) => a.id.localeCompare(b.id));
function casesOfPart(index: number, parts: number): typeof CASES {
  return BY_ID.filter((_entry, position) => position % parts === index);
}
const RUN = PART && Number(PART[1]) < Number(PART[2]) ? casesOfPart(Number(PART[1]), Number(PART[2])) : CASES;

describe("the replay pack", () => {
  for (const replay of RUN) {
    const title = `${replay.id}: ${replay.title}`;
    if (replay.status === "fixed") {
      it(`${title} — holds with production's flags`, async () => {
        production();
        await recorded(replay.id, "production", () => replay.run(context()));
      });
    } else {
      // Still broken in production: expected to fail. The day it passes, move it to "fixed".
      it.fails(`${title} — OPEN in production (${replay.status.open})`, async () => {
        production();
        await recorded(replay.id, "open", () => replay.run(context()));
      });
    }
    if (replay.fixFlags?.length && replay.fixStatus) {
      // A fix-flag run that fails today (`fixStatus`): expected to fail. The day it passes, drop fixStatus.
      it.fails(`${title} — OPEN with ${replay.fixFlags.join(", ")} on (${replay.fixStatus.open})`, async () => {
        production(replay.fixFlags);
        await recorded(replay.id, `fix-open:${replay.fixFlags!.join(",")}`, () => replay.run(context()));
      });
    } else if (replay.fixFlags?.length) {
      it(`${title} — holds with ${replay.fixFlags.join(", ")} on`, async () => {
        production(replay.fixFlags);
        await recorded(replay.id, `fix:${replay.fixFlags!.join(",")}`, () => replay.run(context()));
      });
    }
  }
});
