import { expect, vi } from "vitest";

import { KEARNEY, STAFF, type DirectoryRow, type ReplayCase, type ReplayContext } from "./cases";
import { evidenceFrom, lastResult, loopStandIn, type LoopDecision, type LoopView } from "./loop-stand-in";

/**
 * ============================================================================
 * A REPLY THAT SAYS A CARD FIELD IS SET SAVES IT FIRST, HOWEVER THE FIELD IS WRITTEN (HR, 4 Dec 2026)
 * ============================================================================
 *
 * HR: "Yes, it came out blank. When [HR] pressed Create, the reason box was empty, so she had to type it herself. … whenever
 * Sunny's reply says a field is set, check that the card update actually went through on that same turn. If it didn't, make
 * Sunny save it before replying. That check should work no matter how the field name is written, not just when it's in bold."
 *
 * Production, 3 Dec 2026, the manager's turns word for word (names invented). T3 called no tool and replied
 *   Reason for Resignation: "Felt disrespected and unappreciated," as you said.
 * with no bold, so the claim check (bold labels only) never handed it back; Create saved the T2 card, with no reason.
 */

const REPORT = "HR, 4 Dec 2026: \"When [HR] pressed Create, the reason box was empty, so she had to type it herself\" — the reply said Reason for Resignation (no bold) on a turn that saved nothing";
/* Invented; not on the directory. */
const IMELDA: DirectoryRow = { id: "e-imelda-farquay", firstName: "Imelda", lastName: "Farquay", preferredFirstName: null, employmentStatus: "active", salonIds: ["loc-0309"], positionName: "Salon Director" };
const BEFORE = [
  "create exit for Imelda Farquay, last day worked 12-2-26. quit without notice. Imelda was salaried and will not be dropped to minimum wage but bonus is forfeited",
  "resigned via email on 12-3-26 to Regional Director of Operations, Corisande Vell",
] as const;
const T3 = "quit because it was an environment in which she felt disrespected and unappreciated.";
/* Production's reply to T3, word for word (name invented). */
const CLAIMED = "Here's the Resignation/Exit Form for **Imelda**.\n\nReason for Resignation: \"Felt disrespected and unappreciated,\" as you said.\n\nThe card above is still open; press Create when it looks right, or tell me what to change.";

type Out = { card?: { reads_back?: string[] } | null } | null;
const users = (view: LoopView) => view.turns.filter((turn) => turn.role === "user" && (turn.messageIds?.length ?? 0) > 0).length;
const handedBack = (view: LoopView) => view.turns.some((turn) => /^\[app check\]/.test(turn.text) && /exit field "Reason for Resignation"/.test(turn.text));

/** T1 and T2 make the exit card; on T3 the model claims the reason with no tool call, and, handed back, saves it (`saves`). */
function decide(saves: boolean) {
  return (view: LoopView): LoopDecision => {
    const result = lastResult(view, "propose_form") as Out;
    if (result) return { text: ["Here's the Resignation/Exit Form for **Imelda**.", ...(result.card?.reads_back ?? []), "The card above is still open; press Create when it looks right, or tell me what to change."].join("\n\n") };
    const turn = users(view);
    if (turn === BEFORE.length + 1 && (!saves || !handedBack(view))) return { text: CLAIMED };
    return {
      tool: "propose_form",
      input: {
        template_key: "stc-exit", employee_id: IMELDA.id, exit_type: "resignation",
        exit_evidence: { ...evidenceFrom(view, "create exit for Imelda Farquay", turn - 1), kind: "asks_for_exit_form" },
        payroll_deduct: "no", payroll_evidence: evidenceFrom(view, "will not be dropped to minimum wage", turn - 1),
        ...(turn === BEFORE.length + 1 ? { exit_reason: "Felt disrespected and unappreciated", exit_reason_evidence: evidenceFrom(view, "she felt disrespected and unappreciated", 0) } : {}),
      },
    };
  };
}

async function chat(t: ReplayContext, saves: boolean) {
  vi.setSystemTime(new Date("2026-12-03T17:41:00Z"));
  t.directory([...STAFF, IMELDA]);
  t.as("salon_director", KEARNEY);
  t.loopModel!(loopStandIn(decide(saves)));
  const thread = t.thread();
  for (const said of BEFORE) await thread.say(said);
  const reply = await thread.say(T3);
  expect(thread.proposal?.templateKey, `no exit card (the case proves nothing):\n${reply.content}`).toBe("stc-exit");
  const id = await thread.create();
  return { reply, saved: t.values(id) };
}

const loopCase = (id: string, title: string, run: (t: ReplayContext) => Promise<void>): ReplayCase => ({
  id,
  title,
  report: REPORT,
  status: "fixed",
  fixFlags: ["AGENT_LOOP_ENABLED"],
  async run(t) {
    /* Stand-ins replay the model's turns: they prove the check and Create, so they do not run against the live model. */
    if (!t.loopOn?.() || process.env.AGENT_LOOP_LIVE === "1") return;
    await run(t);
  },
});

export const DEC4_HR_REASON_BOX_BLANK_CASES: ReplayCase[] = [
  loopCase("dec4-hr-reason-box-blank-plain-label-saved", `HR verbatim T3 "${T3}": the reply's plain "Reason for Resignation:" goes back, the model saves it with propose_form, and Create saves the reason`, async (t) => {
    const { reply, saved } = await chat(t, true);
    expect(saved.resignation_reason ?? "", `Create saved no reason (the reason box was empty):\n${reply.content}\n${JSON.stringify(saved)}`).toMatch(/disrespected and unappreciated/i);
    expect(reply.content, reply.content).toMatch(/Reason for Resignation:?\**:? Felt disrespected and unappreciated/i);
  }),
  loopCase("dec4-hr-reason-box-blank-never-saved-is-told", "HR control: a model that still claims the reason and never saves it: the claim is left out and the manager is told it is not on the card", async (t) => {
    const { reply, saved } = await chat(t, false);
    expect(reply.content, reply.content).not.toMatch(/Reason for Resignation:\s*"?Felt/i);
    expect(reply.content, reply.content).toMatch(/isn't on the card yet: Reason for Resignation/);
    /* Nothing was saved, and the reply no longer says otherwise. */
    expect(saved.resignation_reason ?? "", JSON.stringify(saved)).toBe("");
  }),
];
