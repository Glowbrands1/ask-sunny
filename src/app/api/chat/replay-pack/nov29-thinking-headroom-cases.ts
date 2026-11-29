import { expect, vi } from "vitest";

import { STEP_LIMIT_REPLY } from "@/lib/ai/agent-loop/replies";
import { LOOP_THINKING_HEADROOM_TOKENS } from "@/lib/ai/agent-loop/thinking-headroom";
import { CLAUDE_MAX_TOKENS } from "@/lib/config/models";

import { KEARNEY, STAFF, type ReplayCase, type ReplayContext } from "./cases";
import { evidenceFrom, lastResult, loopStandIn, type LoopDecision, type LoopView } from "./loop-stand-in";

/**
 * ============================================================================
 * THINKING NEVER USES UP A STEP'S ANSWER ROOM (THINKING_HEADROOM_ENABLED; the owner, 29 Nov 2026)
 * ============================================================================
 *
 * The chat latency report (production traces, 22–29 Nov 2026): a loop step that spent its whole 2,048-token output
 * allowance thinking ended "length" with nothing written (2 steps here, 7 in the sibling app), and the step was asked
 * again (the cut-while-thinking retry, nov23-step-cut-while-thinking-*): about 25 s each, most of the 50 s+ tail.
 *
 * The same manager turns as that case (the sibling's QA's live set, the person invented). The stand-in plays the API's
 * rule: thinking counts toward the step's max output tokens, so a step whose thinking needs more than its ceiling ends
 * "length" with no text and no tool call. T5's card step needs THINKING_NEEDED tokens of thinking: more than the 2,048
 * the loop asks for on main, so main cuts it and asks again (three calls for T5); with the flag on the step asks for
 * its allowance plus the headroom and makes the card in one go (two calls). The card and the reply are the same both
 * ways. A cut at the output limit is an app condition a real model cannot be made to show, so the case does not run live.
 */

const FLAG = "THINKING_HEADROOM_ENABLED";
const REPORT = "The owner, 29 Nov 2026 (the chat latency report, production traces 22–29 Nov): steps cut at 2,048 output tokens while thinking (`stop=length`, ~25 s each) were asked again";
const T1 = "can you make me an exit form for Marnie she is in woven under Marnie Holloway. Her last day is nov 23 she is returning her key she gave 2 weeks notice and is fulfilling them. no deduction at this time";
const T5 = "last day worked will be nov 23, notice was given last Monday, eligible for rehire, notice will be attached, leave address blank I will fill it in";
/** T5's card step thinks this much: over main's 2,048, under main's retry (4,096) and the flag's ceiling. */
const THINKING_NEEDED = 3_000;
/** The card call and its quoted evidence, written after the thinking. */
const WRITING = 600;

const said = (view: LoopView) => view.turns.filter((turn) => turn.role === "user" && (turn.messageIds?.length ?? 0) > 0).at(-1)?.text ?? "";

const propose = (view: LoopView): LoopDecision => {
  const asks = view.turns.filter((turn) => turn.role === "user" && (turn.messageIds?.length ?? 0) > 0);
  const firstBack = asks.length - 1 - asks.findIndex((turn) => turn.text.startsWith("can you make me an exit form"));
  return {
    tool: "propose_form",
    input: {
      template_key: "stc-exit", employee_id: "e-1", exit_type: "resignation",
      exit_evidence: { ...evidenceFrom(view, "can you make me an exit form", firstBack), kind: "asks_for_exit_form" },
      what_happened: "Marnie gave 2 weeks notice and is fulfilling it.",
      payroll_deduct: "no", payroll_evidence: evidenceFrom(view, "no deduction at this time", firstBack),
    },
  };
};

function start(t: ReplayContext) {
  vi.setSystemTime(new Date("2026-11-21T18:00:00Z"));
  t.directory([...STAFF]);
  t.as("salon_director", KEARNEY);
}

export const NOV29_THINKING_HEADROOM_CASES: ReplayCase[] = [
  {
    id: "nov29-thinking-headroom-step-not-asked-again",
    title: "THINKING_HEADROOM: T5 \"last day worked will be nov 23, … eligible for rehire, …\" whose card step thinks past 2,048 tokens: on main the step is cut and asked again (three calls); with the flag on it asks for its allowance plus the headroom and makes the card first time (two calls)",
    report: REPORT,
    status: "fixed",
    fixFlags: [FLAG],
    async run(t) {
      if (!t.loopOn?.() || process.env.AGENT_LOOP_LIVE === "1") return;
      const headroom = process.env[FLAG] === "true";
      start(t);
      let cuts = 0;
      const ceilings: number[] = [];
      const model = loopStandIn((view): LoopDecision => {
        if (said(view) === T5) ceilings.push(view.maxOutputTokens ?? 0);
        if (lastResult(view, "propose_form")) return { text: "Here's the Resignation/Exit Form for **Marnie**." };
        /* The API's rule: thinking counts toward max_tokens; a step that cannot finish thinking and write is cut, empty. */
        if (said(view) === T5 && (view.maxOutputTokens ?? 0) < THINKING_NEEDED + WRITING) {
          cuts += 1;
          return { text: "", cut: true };
        }
        return propose(view);
      });
      t.loopModel!(model);
      const thread = t.thread();
      await thread.say(T1);
      const before = model.calls;
      const reply = await thread.say(T5);
      const callsForT5 = model.calls - before;
      // The same outcome both ways: the card is made, and the reply is never the step-limit reply.
      expect(reply.content, "T5 ended at the step limit").not.toBe(STEP_LIMIT_REPLY);
      expect(reply.content).toMatch(/^Here's the Resignation\/Exit Form for \*\*Marnie\*\*\./);
      expect(thread.proposal?.employeeName).toBe("Marnie Holloway");
      if (headroom) {
        expect(cuts, "with the flag on, the step was still cut while thinking").toBe(0);
        expect(callsForT5, "with the flag on, T5 took more than the card call and the reply").toBe(2);
        expect(ceilings.every((ceiling) => ceiling === CLAUDE_MAX_TOKENS.standard + LOOP_THINKING_HEADROOM_TOKENS), `ceilings asked: ${ceilings.join(", ")}`).toBe(true);
      } else {
        // Main, as production runs today: the step is cut at 2,048 and asked again with twice the allowance.
        expect(cuts, "on main the step was not cut (the case proves nothing)").toBe(1);
        expect(callsForT5).toBe(3);
        expect(ceilings).toEqual([CLAUDE_MAX_TOKENS.standard, CLAUDE_MAX_TOKENS.standard * 2, CLAUDE_MAX_TOKENS.standard * 2]);
      }
    },
  },
];
