import { expect, vi } from "vitest";

import type { ReplayCase, ReplayContext } from "./cases";
import { lastResult, loopStandIn, type LoopDecision, type LoopView } from "./loop-stand-in";

/**
 * ============================================================================
 * AI TRAINING -> ASSIGNMENTS FOLLOWS WHO ACTUALLY SUBMITTED (Pau, 15 Dec 2026)
 * ============================================================================
 *
 * The grid read only the editors' clicks, so people who had sent their AI Training work still read Due or Missing.
 * Now a submission fills the box: approved reads Done, sent and not approved yet reads Submitted, in this app, its
 * sibling app or the Leadership Hub. The AI reads the same tracker (CLAUDE.md §5). The people are invented.
 */
const REPORT = "Pau, 15 Dec 2026: \"canu make sure this syncs to those who actually submitted\" / \"and if approved make sure it also syncs here\" / \"in all apps\"";
const FLAG = "AGENT_LOOP_ENABLED";
const GLOBAL = { level: "global", primaryAreaId: null, alsoCoversAreaIds: [] };
const ASKED = "who still hasn't submitted their AI assignment this half?";
/** The replay harness signs every case in as this address. */
const SIGNED_IN = "qa-manager@example.test";

function tracker(t: ReplayContext): void {
  vi.setSystemTime(new Date("2026-12-15T18:00:00Z"));
  t.addRows!("ai_assignment_people", [
    { id: "bbbbbbbb-0000-4000-8000-000000000001", name: "Wren", group_name: "STC", start_date: null, sort_order: null },
    { id: "bbbbbbbb-0000-4000-8000-000000000002", name: "Oskar Penhallow", group_name: "STC", start_date: null, sort_order: null },
    { id: "bbbbbbbb-0000-4000-8000-000000000003", name: "Tilda Marsh", group_name: "Support staff", start_date: null, sort_order: null },
  ]);
  // Their earlier halves are done, so December's work counts for December (AI Training reviewer, 29 Dec 2026: a missed half is filled first).
  t.addRows!(
    "ai_assignment_marks",
    ["1", "2", "3"].flatMap((n) =>
      ["2026-10", "2026-11"].flatMap((month) => [0, 1].map((half) => ({ person_id: `bbbbbbbb-0000-4000-8000-00000000000${n}`, month, half, state: "done" }))),
    ),
  );
  t.addRows!("ai_training_submissions", [
    { id: "cccccccc-0000-4000-8000-000000000001", user_name: "Oskar Penhallow", status: "approved", created_at: "2026-12-04T16:00:00Z" },
    { id: "cccccccc-0000-4000-8000-000000000002", user_name: "Tilda R. Marsh", status: "pending", created_at: "2026-12-10T16:00:00Z" },
  ]);
}

async function withList<T>(emails: string, work: () => Promise<T>): Promise<T> {
  const before = process.env.AI_ASSIGNMENT_TRACKER_EMAILS;
  process.env.AI_ASSIGNMENT_TRACKER_EMAILS = emails;
  try {
    return await work();
  } finally {
    if (before === undefined) delete process.env.AI_ASSIGNMENT_TRACKER_EMAILS;
    else process.env.AI_ASSIGNMENT_TRACKER_EMAILS = before;
  }
}

export const DEC15_AI_ASSIGNMENTS_FROM_SUBMISSIONS_CASES: ReplayCase[] = [
  {
    id: "dec15-ai-assignments-approved-submission-is-done-pending-is-submitted",
    title: `"${ASKED}": an approved submission reads done, one waiting for review reads submitted, only the person with nothing sent is still due`,
    report: REPORT,
    status: "fixed",
    fixFlags: [FLAG],
    async run(t) {
      if (!t.loopOn?.()) return;
      tracker(t);
      t.as("admin", GLOBAL);
      const model = loopStandIn((view: LoopView): LoopDecision =>
        lastResult(view, "read_ai_assignments") ? { text: "Here is the AI assignment tracker." } : { tool: "read_ai_assignments", input: {} },
      );
      t.loopModel!(model);
      await withList(SIGNED_IN, () => t.thread().say(ASKED));
      const output = (model.views.flatMap((view) => view.results.filter((r) => r.tool === "read_ai_assignments")).at(-1)?.output ?? {}) as Record<string, unknown>;
      const text = String((output.tracker as { untrusted_text?: string } | undefined)?.untrusted_text ?? "");
      expect(text, "the tracker did not reach the model").toContain("The current half is Dec 1–15, 2026.");
      expect(text, "an approved submission did not read done").toContain("Done this half: Oskar Penhallow.");
      expect(text, "a submission waiting for review did not read submitted").toContain("Submitted this half, waiting for approval: Tilda Marsh.");
      expect(text, "someone who submitted still reads due").toContain("Still due this half: Wren.");
    },
  },
  {
    id: "dec15-ai-assignments-new-submitter-joins-the-roster",
    title: `"${ASKED}": someone not on the roster who submitted joins it (New submitters) and the AI reads them as submitted`,
    report: "Pau, 15 Dec 2026: \"make sure you add those people synchronise in all 3 apps in the assignment ok\" / \"the ones who submitted\" / \"if new person submits, add them there\"",
    status: "fixed",
    fixFlags: [FLAG],
    async run(t) {
      if (!t.loopOn?.()) return;
      tracker(t);
      t.addRows!("ai_training_submissions", [
        { id: "cccccccc-0000-4000-8000-000000000003", user_name: "Juno Castellan", status: "pending", created_at: "2026-12-12T16:00:00Z" },
      ]);
      t.as("admin", GLOBAL);
      const model = loopStandIn((view: LoopView): LoopDecision =>
        lastResult(view, "read_ai_assignments") ? { text: "Here is the AI assignment tracker." } : { tool: "read_ai_assignments", input: {} },
      );
      t.loopModel!(model);
      await withList(SIGNED_IN, () => t.thread().say(ASKED));
      const output = (model.views.flatMap((view) => view.results.filter((r) => r.tool === "read_ai_assignments")).at(-1)?.output ?? {}) as Record<string, unknown>;
      const text = String((output.tracker as { untrusted_text?: string } | undefined)?.untrusted_text ?? "");
      expect(text, "the new submitter did not join the roster").toContain("Submitted this half, waiting for approval: Juno Castellan, Tilda Marsh.");
      expect(text, "the new submitter's earlier halves read Missing").toContain("- Juno Castellan (New submitters; started Dec 1, 2026): 0 done, 0 missing");
    },
  },
  {
    id: "dec28-ai-assignments-late-work-reads-late",
    title: "\"who sent their AI assignment late?\": work sent on the 16th for the 1st to 15th reaches the model as Submitted, late, not Missing",
    report: "Pau, 28 Dec 2026: \"can you check the problem in the AI assignment pls its not syncing i think\" / \"should be done (late)\"",
    status: "fixed",
    fixFlags: [FLAG],
    async run(t) {
      if (!t.loopOn?.()) return;
      tracker(t);
      vi.setSystemTime(new Date("2026-12-28T18:00:00Z"));
      t.addRows!("ai_training_submissions", [
        { id: "cccccccc-0000-4000-8000-000000000004", user_name: "Wren", status: "pending", created_at: "2026-12-16T16:00:00Z" },
      ]);
      t.as("admin", GLOBAL);
      const model = loopStandIn((view: LoopView): LoopDecision =>
        lastResult(view, "read_ai_assignments") ? { text: "Here is the AI assignment tracker." } : { tool: "read_ai_assignments", input: {} },
      );
      t.loopModel!(model);
      await withList(SIGNED_IN, () => t.thread().say("who sent their AI assignment late?"));
      const output = (model.views.flatMap((view) => view.results.filter((r) => r.tool === "read_ai_assignments")).at(-1)?.output ?? {}) as Record<string, unknown>;
      const text = String((output.tracker as { untrusted_text?: string } | undefined)?.untrusted_text ?? "");
      expect(text, "late work did not read late").toMatch(/- Wren \(STC\): .*1 late, .*Dec 1–15, 2026: Submitted, late \(sent Dec 16, 2026\)/);
    },
  },
  {
    id: "dec29-ai-assignments-missed-half-filled-first-and-done-late",
    title: "\"who still owes their AI assignment?\": work sent on the 16th fills the missed 1st to 15th as Done, late, and the 16th to 31st is still owed",
    report:
      "AI Training reviewer, 29 Dec 2026: \"It shows Done, but they still owe it. The work they submitted Dec 16 was for Dec 1–15.\" / \"If they have a missed half, their next submission fills that one first.\" / \"it should count as Done but be clearly flagged, with the date submitted\"",
    status: "fixed",
    fixFlags: [FLAG],
    async run(t) {
      if (!t.loopOn?.()) return;
      tracker(t);
      vi.setSystemTime(new Date("2026-12-29T18:00:00Z"));
      t.addRows!("ai_training_submissions", [
        { id: "cccccccc-0000-4000-8000-000000000005", user_name: "Wren", status: "approved", created_at: "2026-12-16T16:00:00Z" },
      ]);
      t.as("admin", GLOBAL);
      const model = loopStandIn((view: LoopView): LoopDecision =>
        lastResult(view, "read_ai_assignments") ? { text: "Here is the AI assignment tracker." } : { tool: "read_ai_assignments", input: {} },
      );
      t.loopModel!(model);
      await withList(SIGNED_IN, () => t.thread().say("who still owes their AI assignment?"));
      const output = (model.views.flatMap((view) => view.results.filter((r) => r.tool === "read_ai_assignments")).at(-1)?.output ?? {}) as Record<string, unknown>;
      const text = String((output.tracker as { untrusted_text?: string } | undefined)?.untrusted_text ?? "");
      expect(text, "late work did not fill the missed half").toMatch(/- Wren \(STC\): 5 done, 0 missing, 1 late, 0 extended\..*Dec 1–15, 2026: Done, late \(sent Dec 16, 2026\)/);
      expect(text, "the half still owed did not read due").toMatch(/Still due this half: .*Wren/);
    },
  },
  {
    id: "dec30-ai-assignments-every-day-work-was-sent",
    title: "\"when did they send their AI assignments?\": every day work was sent reaches the model, not only a late one",
    report: "Pau, 30 Dec 2026: \"add all submission date like sent dec 16 or something\"",
    status: "fixed",
    fixFlags: [FLAG],
    async run(t) {
      if (!t.loopOn?.()) return;
      tracker(t);
      vi.setSystemTime(new Date("2026-12-29T18:00:00Z"));
      t.addRows!("ai_training_submissions", [
        { id: "cccccccc-0000-4000-8000-000000000006", user_name: "Wren", status: "approved", created_at: "2026-12-02T16:00:00Z" },
        { id: "cccccccc-0000-4000-8000-000000000007", user_name: "Wren", status: "approved", created_at: "2026-12-10T16:00:00Z" },
      ]);
      t.as("admin", GLOBAL);
      const model = loopStandIn((view: LoopView): LoopDecision =>
        lastResult(view, "read_ai_assignments") ? { text: "Here is the AI assignment tracker." } : { tool: "read_ai_assignments", input: {} },
      );
      t.loopModel!(model);
      await withList(SIGNED_IN, () => t.thread().say("when did they send their AI assignments?"));
      const output = (model.views.flatMap((view) => view.results.filter((r) => r.tool === "read_ai_assignments")).at(-1)?.output ?? {}) as Record<string, unknown>;
      const text = String((output.tracker as { untrusted_text?: string } | undefined)?.untrusted_text ?? "");
      expect(text, "a day work was sent is missing").toMatch(/- Wren \(STC\): .*Dec 1–15, 2026: Done \(sent Dec 2, 2026 and Dec 10, 2026; 2 submissions\)/);
    },
  },
];
