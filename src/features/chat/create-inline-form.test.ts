import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

import {
  CREATED_FACTS_NOT_ADDED,
  DRAFT_FAILED_WARNING,
  REUSED_FACTS_NOT_ADDED,
  NO_NOTES_WARNING,
  SALON_NEEDED_MESSAGE,
  createInlineForm,
} from "./create-inline-form";
import type { ChatFormInstanceRef, ChatFormProposal, ChatMessage } from "@/types";

/**
 * ============================================================================
 * REQUIREMENTS 11-14, 19, 24-25, 34 — PROPOSAL BECOMES A CANONICAL FORM
 * ============================================================================
 *
 * The order of the two requests is the design, and it is irreversible: once the
 * create returns, a real HR record exists in Postgres. Everything after that
 * point must be survivable — a drafting failure warns, it does not unwind.
 */

let counter = 0;
function userTurn(content: string): ChatMessage {
  counter += 1;
  return {
    id: `msg-${counter}`,
    role: "user",
    content,
    createdAt: "2026-01-05T10:00:00.000Z",
  };
}

const ACCOUNT = userTurn(
  "Sarah has been late three times this week. I spoke with her this morning and explained she needs to arrive on time for every scheduled shift.",
);

function proposal(overrides: Partial<ChatFormProposal> = {}): ChatFormProposal {
  return {
    proposalId: "prop-1",
    templateKey: "coaching",
    templateName: "Coaching Form",
    supportsInlineDraft: true,
    variantKey: null,
    employeeRole: null,
    employeeName: "Sarah Jones",
    locationId: "loc-0101",
    locationName: null,
    locationResolution: "resolved",
    authorizedLocationIds: [],
    status: "ready",
    sourceMessageIds: [ACCOUNT.id],
    ...overrides,
  };
}

interface Call {
  url: string;
  method: string;
  body: Record<string, unknown>;
}

/** Records the order of `onCreated` against the requests, for finding 1. */
function watcher() {
  const seen: string[] = [];
  const onCreated = vi.fn<(reference: ChatFormInstanceRef) => void>(() => {
    seen.push("onCreated");
  });
  return { seen, onCreated };
}

function recorder(options: { draftFails?: boolean; createFails?: boolean } = {}) {
  const calls: Call[] = [];
  const call = vi.fn().mockImplementation(async (url: string, init: RequestInit = {}) => {
    calls.push({
      url,
      method: String(init.method ?? "GET"),
      body: init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {},
    });
    if (url.endsWith("/draft")) {
      if (options.draftFails) throw new Error("Ask Sunny could not be reached.");
      return { values: {}, checked: {}, withheld: [] };
    }
    if (options.createFails) throw new Error("That salon is not one you are assigned to.");
    return { instance: { id: "inst-42" } };
  });
  return { calls, call };
}

describe("11-12. the canonical endpoint is called, with source ask_sunny", () => {
  it("posts to /api/forms/instances", async () => {
    const { calls, call } = recorder();
    await createInlineForm({ proposal: proposal(), messages: [ACCOUNT], call, onCreated: () => {} });

    expect(calls[0]!.url).toBe("/api/forms/instances");
    expect(calls[0]!.method).toBe("POST");
    expect(calls[0]!.body.source).toBe("ask_sunny");
  });

  it("does not invent a chat-specific form endpoint", async () => {
    const { calls, call } = recorder();
    await createInlineForm({ proposal: proposal(), messages: [ACCOUNT], call, onCreated: () => {} });

    for (const made of calls) {
      expect(made.url.startsWith("/api/forms/")).toBe(true);
      expect(made.url).not.toMatch(/chat/);
    }
  });
});

describe("13. the proposal selects an intent and supplies nothing else", () => {
  it("sends only the values the server can re-derive or needs", async () => {
    const { calls, call } = recorder();
    await createInlineForm({ proposal: proposal(), messages: [ACCOUNT], call, onCreated: () => {} });

    /*
     * `variantKey` and `employeeRole` joined the four, and neither widens what
     * a browser can assert. The variant is revalidated against the version the
     * route pins; the job title is free text on the record, exactly as the
     * employee's name has always been, and it is null unless the MANAGER said
     * it — see `extractJobTitle`. `proposalId` is the card's own opaque id,
     * which the route only ever compares with one it recorded, so a second
     * press of the same card returns the draft it made (QA, 22 Oct 2026).
     */
    /*
     * `proposalId` names the card, so a repeated press returns the form it
     * already made (QA, 22 Oct 2026). It is compared for equality with an id
     * the server recorded itself, for the same manager, and asserts nothing.
     */
    expect(Object.keys(calls[0]!.body).sort()).toEqual([
      "conversation",
      "employeeName",
      "employeeRole",
      "locationId",
      "proposalId",
      "source",
      "templateKey",
      "variantKey",
    ]);
  });

  it("sends the conversation as it stands, so the server can refuse a superseded card", async () => {
    /*
     * Production QA, 30 September 2026: an older card survived a correction of
     * the employee. `conversation` widens nothing a browser can assert — it is
     * re-read by the route (`checkProposalIsCurrent`) and can only cause a
     * refusal — and a failed turn, which nobody said, is not sent.
     */
    const { calls, call } = recorder();
    const failed = { ...ACCOUNT, id: "failed", error: { kind: "model_failed" as const, message: "no", retryable: true, question: "x" } };
    await createInlineForm({ proposal: proposal(), messages: [ACCOUNT, failed], call, onCreated: () => {} });
    expect(calls[0]!.body.conversation).toEqual([{ id: ACCOUNT.id, role: ACCOUNT.role, content: ACCOUNT.content }]);
  });

  it("sends the form date only where the manager typed one", async () => {
    const dated = recorder();
    await createInlineForm({
      proposal: proposal({ formDate: "2026-09-11" }),
      messages: [ACCOUNT],
      call: dated.call,
      onCreated: () => {},
    });
    expect(dated.calls[0]!.body.formDate).toBe("2026-09-11");

    const undated = recorder();
    await createInlineForm({
      proposal: proposal({ formDate: null }),
      messages: [ACCOUNT],
      call: undated.call,
      onCreated: () => {},
    });
    expect(undated.calls[0]!.body).not.toHaveProperty("formDate");
  });

  it("sends the payroll-deduct answer only where the manager gave one", async () => {
    for (const answer of ["yes", "no"] as const) {
      const answered = recorder();
      await createInlineForm({
        proposal: proposal({ payrollDeduct: answer }),
        messages: [ACCOUNT],
        call: answered.call,
        onCreated: () => {},
      });
      expect(answered.calls[0]!.body.payrollDeduct).toBe(answer);
    }

    for (const unanswered of [null, undefined]) {
      const blank = recorder();
      await createInlineForm({
        proposal: proposal({ payrollDeduct: unanswered }),
        messages: [ACCOUNT],
        call: blank.call,
        onCreated: () => {},
      });
      expect(blank.calls[0]!.body).not.toHaveProperty("payrollDeduct");
    }
  });

  it("sends no template version, status, values or display name", async () => {
    /*
     * Every one of these would be a browser telling the server something the
     * server must decide: the version is pinned from the published current
     * version, status is always `draft`, and a salon display name would come
     * from `DEMO_LOCATIONS`.
     */
    const { calls, call } = recorder();
    await createInlineForm({ proposal: proposal(), messages: [ACCOUNT], call, onCreated: () => {} });

    const body = calls[0]!.body;
    for (const forbidden of [
      "templateVersionId",
      "templateVersion",
      "status",
      "values",
      "checked",
      "locationName",
      "templateName",
      "createdBy",
      "createdByRole",
    ]) {
      expect(body, forbidden).not.toHaveProperty(forbidden);
    }
  });
});

describe("19-20. the existing drafting endpoint is reused, with manager words only", () => {
  it("posts the retained manager turns to the instance's draft route", async () => {
    const { calls, call } = recorder();
    await createInlineForm({ proposal: proposal(), messages: [ACCOUNT], call, onCreated: () => {} });

    expect(calls[1]!.url).toBe("/api/forms/instances/inst-42/draft");
    expect(calls[1]!.method).toBe("POST");
    expect(calls[1]!.body.notes).toContain("late three times this week");
  });

  it("does not send an assistant turn as factual HR input", async () => {
    const sunny: ChatMessage = {
      id: "msg-sunny",
      role: "assistant",
      content: "Understood — was this Jane Kowalski, and was it three occasions?",
      createdAt: "2026-01-05T10:00:00.000Z",
    };

    const { calls, call } = recorder();
    await createInlineForm({
      proposal: proposal({ sourceMessageIds: [ACCOUNT.id, sunny.id] }),
      messages: [ACCOUNT, sunny],
      call,
      onCreated: () => {},
    });

    const notes = String(calls[1]!.body.notes);
    expect(notes).not.toContain("Jane Kowalski");
    expect(notes).not.toContain("was it three occasions");
  });

  it("does not send a turn the bounded window dropped", async () => {
    const older = userTurn("Marcus was late twice last month and I let it go.");
    const { calls, call } = recorder();

    await createInlineForm({
      // `sourceMessageIds` names only the retained turn.
      proposal: proposal({ sourceMessageIds: [ACCOUNT.id] }),
      messages: [older, ACCOUNT],
      call,
      onCreated: () => {},
    });

    expect(String(calls[1]!.body.notes)).not.toContain("Marcus");
  });

  it("sends the account and nothing invented alongside it", async () => {
    const { calls, call } = recorder();
    await createInlineForm({ proposal: proposal(), messages: [ACCOUNT], call, onCreated: () => {} });

    // Only `notes`. No topic it made up, no follow-up date, no employee role.
    expect(Object.keys(calls[1]!.body)).toEqual(["notes"]);
    const notes = String(calls[1]!.body.notes);
    for (const invented of ["Jane Kowalski", "Tanning Consultant", "follow", "14 days"]) {
      expect(notes, invented).not.toContain(invented);
    }
  });
});

/* ==================================================================== */
/*  REMEDIATION FINDING 1 — THE REFERENCE IS REPORTED BEFORE DRAFTING   */
/* ==================================================================== */

describe("F1. a real form is never live while chat still offers to create one", () => {
  it("calls onCreated BEFORE the drafting request is made", async () => {
    /*
     * The window this closes: the drafting route allows 120 seconds. Reporting
     * the reference only when the whole function resolved meant a real HR
     * record existed in Postgres — visible in Form Monitoring — while chat
     * still showed "Create draft". A second click, or a reload, filed a second
     * disciplinary record.
     */
    const order: string[] = [];
    const call = vi.fn().mockImplementation(async (url: string) => {
      order.push(url.endsWith("/draft") ? "draft-request" : "create-request");
      if (url.endsWith("/draft")) return { values: {}, checked: {} };
      return { instance: { id: "inst-42" } };
    });

    await createInlineForm({
      proposal: proposal(),
      messages: [ACCOUNT],
      call,
      onCreated: () => order.push("onCreated"),
    });

    expect(order).toEqual(["create-request", "onCreated", "draft-request"]);
  });

  it("reports it before a drafting request that never returns", async () => {
    // The realistic failure: the model hangs. The reference must already be
    // persisted by then, not waiting on a promise that will not settle.
    // Initialized to a no-op so TypeScript does not narrow it to `null`: the
    // assignment happens inside a callback it cannot follow.
    let release = () => {};
    const hanging = new Promise<{ values: Record<string, string> }>((resolve) => {
      release = () => resolve({ values: {} });
    });
    const call = vi.fn().mockImplementation(async (url: string) => {
      if (url.endsWith("/draft")) return hanging;
      return { instance: { id: "inst-42" } };
    });

    const { onCreated } = watcher();
    const pending = createInlineForm({
      proposal: proposal(),
      messages: [ACCOUNT],
      call,
      onCreated,
    });

    // Let the create resolve, but leave the draft hanging.
    await vi.waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
    expect(onCreated.mock.calls[0]![0].instanceId).toBe("inst-42");

    release();
    await pending;
  });

  it("reports it exactly once, whatever drafting does", async () => {
    const { call } = recorder({ draftFails: true });
    const { onCreated } = watcher();
    await createInlineForm({ proposal: proposal(), messages: [ACCOUNT], call, onCreated });

    expect(onCreated).toHaveBeenCalledTimes(1);
  });

  it("does not report one when the create itself failed", async () => {
    const { call } = recorder({ createFails: true });
    const { onCreated } = watcher();

    await expect(
      createInlineForm({ proposal: proposal(), messages: [ACCOUNT], call, onCreated }),
    ).rejects.toThrow();
    expect(onCreated).not.toHaveBeenCalled();
  });
});

describe("34. the form survives a drafting failure", () => {
  it("keeps the created instance and warns, rather than unwinding", async () => {
    const { calls, call } = recorder({ draftFails: true });
    const result = await createInlineForm({
      proposal: proposal(),
      messages: [ACCOUNT],
      call,
      onCreated: () => {},
    });

    expect(result.reference.instanceId).toBe("inst-42");
    expect(result.draftWarning).toBe(DRAFT_FAILED_WARNING);
    // Exactly two requests: the create, and the draft that failed.
    expect(calls).toHaveLength(2);
  });

  it("never deletes the form, retries the create, or creates a second one", async () => {
    const { calls, call } = recorder({ draftFails: true });
    await createInlineForm({ proposal: proposal(), messages: [ACCOUNT], call, onCreated: () => {} });

    const creates = calls.filter((made) => made.url === "/api/forms/instances");
    expect(creates).toHaveLength(1);
    expect(calls.some((made) => made.method === "DELETE")).toBe(false);
  });

  it("skips drafting entirely when the conversation cannot support it", async () => {
    const thin = userTurn("ok");
    const { calls, call } = recorder();
    const result = await createInlineForm({
      proposal: proposal({ sourceMessageIds: [thin.id] }),
      messages: [thin],
      call,
      onCreated: () => {},
    });

    // The form still exists; nothing was sent to a model to write from "ok".
    expect(result.reference.instanceId).toBe("inst-42");
    expect(result.draftWarning).toBe(NO_NOTES_WARNING);
    expect(calls).toHaveLength(1);
  });
});

describe("a failed create produces no reference at all", () => {
  it("throws rather than reporting a form that does not exist", async () => {
    const { calls, call } = recorder({ createFails: true });
    await expect(
      createInlineForm({ proposal: proposal(), messages: [ACCOUNT], call, onCreated: () => {} }),
    ).rejects.toThrow(/not one you are assigned to/);

    // And no drafting call was made against an instance that was never created.
    expect(calls).toHaveLength(1);
  });
});

describe("29. the reference is a pointer, not a copy", () => {
  it("carries the id, the proposal it came from, and a label", async () => {
    const { call } = recorder();
    const result = await createInlineForm({
      proposal: proposal(),
      messages: [ACCOUNT],
      call,
      onCreated: () => {},
    });

    expect(Object.keys(result.reference).sort()).toEqual([
      "instanceId",
      "proposalId",
      "templateName",
    ]);
    expect(result.reference.instanceId).toBe("inst-42");
    expect(result.reference.proposalId).toBe("prop-1");
  });
});


/* ==================================================================== */
/*  REQUIREMENTS 27-28 — THE GUARDS THE INLINE PATH INHERITS            */
/* ==================================================================== */

/**
 * The inline flow builds NO SECOND DRAFTING PATH. It posts to the endpoint the
 * Create a Form workspace already uses, so every guard that endpoint applies
 * applies here unchanged — which is only worth anything while those guards are
 * still in it.
 *
 * Comments stripped, because the route documents its own rules at length and a
 * raw scan would match the explanation rather than the code.
 */
describe("27-28. the existing draft endpoint's guards are still the ones running", () => {
  const route = readFileSync("src/app/api/forms/instances/[id]/draft/route.ts", "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");

  it("reads the field list from the STORED VERSION, not from the request", () => {
    // A client cannot widen what may be written by sending a longer list. The
    // instance now arrives through `authorizeInstance`, which loads it, applies
    // the template's own permission and checks the form's salon — so the
    // stored-version guarantee is unchanged and the route is scoped too.
    expect(route).toContain('authorizeInstance(request, id, "edit")');
    expect(route).toContain("draftableFields(document, variantKey)");
    expect(route).not.toMatch(/body\.fields|body\.values|body\.checked/);
  });

  it("filters the model's output through the responsibility guard", () => {
    // Signature blocks carry no key at all, so a signature has nothing to
    // address — and `applyAssistantDraft` re-filters whatever comes back.
    expect(route).toContain("applyAssistantDraft");
  });

  it("still fails closed on a policy-grounded field with no approved policy", () => {
    expect(route).toContain("dropUngroundedPolicy");
    expect(route).toContain("APPROVED POLICY: none found. Leave every policy field empty.");
    // Retrieval runs on the MANAGER'S words, before the model, so the quotation
    // it may use cannot be steered by anything the model produced.
    expect(route.indexOf("groundPolicy")).toBeLessThan(route.indexOf("client.messages.create"));
  });

  it("refuses to draft a form that is no longer a draft", () => {
    expect(route).toContain('loaded.instance.status !== "draft"');
  });
});

describe("no second drafting path was built", () => {
  it("chat posts to the canonical instance draft route and calls no model itself", () => {
    const chat = readFileSync("src/features/chat/create-inline-form.ts", "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/(^|[^:])\/\/.*$/gm, "$1");

    expect(chat).toContain("/draft");
    for (const forbidden of ["anthropic", "Anthropic", "messages.create", "CLAUDE_MODEL"]) {
      expect(chat, forbidden).not.toContain(forbidden);
    }
  });
});

/*
 * Port of Ask Bubbles #1072 (board f140, its QA's round 2, U06): a card "ready" while its salon is still open was created
 * with NO salon. Every Create (the agent loop's cards and the regular chat's) refuses it in one line, and nothing is posted.
 */
describe("f140. a card that still asks which salon is never created", () => {
  for (const open of [{ locationResolution: "needs_selection" as const }, { status: "needs_location" as const }]) {
    it(`${JSON.stringify(open)} and no salon: the card's question, in one line, and no request at all`, async () => {
      const { calls, call } = recorder();
      const onCreated = vi.fn();
      await expect(
        createInlineForm({ proposal: proposal({ locationId: null, authorizedLocationIds: ["loc-0309", "loc-0314"], ...open }), messages: [ACCOUNT], call, onCreated }),
      ).rejects.toThrow(SALON_NEEDED_MESSAGE);
      expect(SALON_NEEDED_MESSAGE).toBe("Which salon is this about? Choose the salon on the card, then press Create.");
      expect(calls).toHaveLength(0);
      expect(onCreated).not.toHaveBeenCalled();
    });
  }

  it("control: the same card with its salon chosen is created as before", async () => {
    const { calls, call } = recorder();
    await createInlineForm({ proposal: proposal({ locationId: "loc-0314", locationResolution: "needs_selection", authorizedLocationIds: ["loc-0309", "loc-0314"] }), messages: [ACCOUNT], call, onCreated: () => {} });
    expect(calls[0]?.body.locationId).toBe("loc-0314");
  });

  it("control: a card with no salon that is not asking for one (an admin's card) is created as before", async () => {
    const { calls, call } = recorder();
    await createInlineForm({ proposal: proposal({ locationId: null, locationResolution: "not_applicable" }), messages: [ACCOUNT], call, onCreated: () => {} });
    expect(calls[0]?.url).toBe("/api/forms/instances");
  });
});

describe("silent-failure check (15 Dec 2026): a create or reuse that did not save everything says so on the card", () => {
  const answering = (created: Record<string, unknown>) => {
    const urls: string[] = [];
    const call = vi.fn().mockImplementation(async (url: string) => {
      urls.push(url);
      return url.endsWith("/draft") ? { values: {}, checked: {}, withheld: [] } : { instance: { id: "inst-42" }, ...created };
    });
    return { urls, call };
  };

  it("a new draft with a detail that did not save: drafted as usual, and the card says to check the form", async () => {
    const { urls, call } = answering({ createdFactsNotAdded: true });
    const result = await createInlineForm({ proposal: proposal(), messages: [ACCOUNT], call, onCreated: () => {} });
    expect(urls).toEqual(["/api/forms/instances", "/api/forms/instances/inst-42/draft"]);
    expect(result.draftWarning).toBe(CREATED_FACTS_NOT_ADDED);
  });

  it("a reused draft that could not take what was said since: the card says so (port of Ask Bubbles' audit, 29 Nov 2026)", async () => {
    const { call } = answering({ reused: true, reusedFactsNotAdded: true });
    const result = await createInlineForm({ proposal: proposal(), messages: [ACCOUNT], call, onCreated: () => {} });
    expect(result.reused).toBe(true);
    expect(result.draftWarning).toBe(REUSED_FACTS_NOT_ADDED);
  });

  it("control: nothing failed — no warning, new or reused", async () => {
    expect((await createInlineForm({ proposal: proposal(), messages: [ACCOUNT], call: answering({}).call, onCreated: () => {} })).draftWarning).toBeNull();
    expect((await createInlineForm({ proposal: proposal(), messages: [ACCOUNT], call: answering({ reused: true }).call, onCreated: () => {} })).draftWarning).toBeNull();
  });
});

describe("silent-failure check (15 Dec 2026): a reused draft the server says was never filled", () => {
  it("is drafted, as the first press would have done", async () => {
    const urls: string[] = [];
    const call = vi.fn().mockImplementation(async (url: string) => {
      urls.push(url);
      return url.endsWith("/draft") ? { values: {}, checked: {}, withheld: [] } : { instance: { id: "inst-42" }, reused: true, neverDrafted: true };
    });
    await createInlineForm({ proposal: proposal(), messages: [ACCOUNT], call, onCreated: () => {} });
    expect(urls).toEqual(["/api/forms/instances", "/api/forms/instances/inst-42/draft"]);
  });

  it("control: a reused draft without the mark is opened as it is, never drafted again", async () => {
    const urls: string[] = [];
    const call = vi.fn().mockImplementation(async (url: string) => {
      urls.push(url);
      return { instance: { id: "inst-42" }, reused: true };
    });
    const result = await createInlineForm({ proposal: proposal(), messages: [ACCOUNT], call, onCreated: () => {} });
    expect(urls).toEqual(["/api/forms/instances"]);
    expect(result.reused).toBe(true);
  });
});

describe("silent-failure check (15 Dec 2026): the draft's own warning is shown on the card", () => {
  const drafting = (draft: Record<string, unknown>) =>
    vi.fn().mockImplementation(async (url: string) => (url.endsWith("/draft") ? { values: {}, checked: {}, withheld: [], ...draft } : { instance: { id: "inst-42" } }));

  it("a framework outage or a refused box comes back as the card's warning", async () => {
    const result = await createInlineForm({ proposal: proposal(), messages: [ACCOUNT], call: drafting({ notice: "The framework is unavailable.", warning: "The framework is unavailable." }), onCreated: () => {} });
    expect(result.draftWarning).toBe("The framework is unavailable.");
  });

  it("control: an ordinary notice stays off the card, as Pau asked (23 Nov 2026)", async () => {
    const result = await createInlineForm({ proposal: proposal(), messages: [ACCOUNT], call: drafting({ notice: "A policy claim was removed." }), onCreated: () => {} });
    expect(result.draftWarning).toBeNull();
  });
});
