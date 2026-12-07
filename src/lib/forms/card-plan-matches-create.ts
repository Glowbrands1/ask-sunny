import { attendanceActionPlanEnabled, cardPlanMatchesCreateEnabled } from "@/lib/config/chat-quality-flags";

import { attendanceActionPlan, isAttendancePlan, missedMeetingNotLateness } from "./attendance-action-plan";
import { TERMINATION_APPROVAL_LINE, TERMINATION_SEND_TO_HR_LINE, withTerminationPlan } from "./termination-stated";

/*
 * ============================================================================
 * THE CARD SHOWS THE ACTION PLAN CREATE WILL SAVE (CARD_PLAN_MATCHES_CREATE_ENABLED)
 * ============================================================================
 *
 * Ported from the sibling app: QA's Bubbles 17l live test (12 Nov 2026), reproduced here: "create a written CA for <B>, she was 20 minutes late on 11/9/26, no action
 * plan". The card's plan read "Management will review the Attendance policy with <B first>. Future policy violations …";
 * Create saved Pau's attendance plan (ATTENDANCE_ACTION_PLAN, his approved wording: "<B> is expected to arrive on time for
 * all scheduled shifts moving forward. Leadership will monitor …"). QA's ruling (B): Pau's plan stays — it is the
 * company standard, not an invention, and "no action plan" keeps the template plan — but the card must show the plan
 * Create will save, so they never disagree. With the flag on, a Corrective Action card whose Policy line cites the
 * Attendance policy (never Late Opening), for an account that is not a missed meeting or shift without lateness, shows the attendance
 * plan, built by the same writer the draft route uses. Off, the card as built. Pure.
 */

/** The card's general plan line ("Management will review … with <first>. …"). */
const PLAN_LINE = /^(\*\*Action plan:\*\*)\s*Management will review [^\n]*$/im;
/** The policy the card cites: its Policy line's name, before the page, the source or "as you said". */
const POLICY_LINE = /^\*\*Policy:\*\*\s*([^(\n,—]+?)(?:\s*\(|\s*,|\s+—|\s*$)/im;

/** The card's stated termination ("**Type of Warning:** Termination, as you said …"). */
const TERMINATION_TYPE = /^\*\*Type of Warning:\*\*\s*Termination\b/im;

interface CardLike {
  readonly templateKey?: string;
  readonly employeeName?: string | null;
}

/** The card's Action Plan line as Create will save it: Pau's attendance plan for an Attendance CA. Off, unchanged. */
export function withCardPlanAsCreate<T extends { content: string; formProposal?: CardLike | null }>(answer: T, account: string): T {
  if (!cardPlanMatchesCreateEnabled() || !attendanceActionPlanEnabled()) return answer;
  const card = answer.formProposal;
  if (!card || card.templateKey !== "dpoa") return answer;
  const line = PLAN_LINE.exec(answer.content);
  const policy = POLICY_LINE.exec(answer.content)?.[1];
  if (!line || !policy) return answer;
  const citedPolicies = policy.split(/\s*(?:,|&|\band\b)\s*/).map((name) => name.trim()).filter(Boolean);
  const input = { citedPolicies, employeeName: card.employeeName ?? null, payroll: { answer: null, amount: null } };
  if (!isAttendancePlan(input) || missedMeetingNotLateness(account)) return answer;
  /*
   * Ported from the sibling app: Gate-Bubbles-4's NO-GO there (G4-824, 12 Nov 2026), reproduced here with S#869: on a "Type of Warning: Termination" card the plan lost its termination
   * sentence. Create runs its own closing step on whichever plan it built (`withTerminationPlan`, TERMINATION_STATED_TICKS),
   * so the card does too: Pau's plan ending with "Effective immediately, employment is terminated …", exactly as saved.
   */
  const termination = answer.content.includes(TERMINATION_APPROVAL_LINE) || answer.content.includes(TERMINATION_SEND_TO_HR_LINE) || TERMINATION_TYPE.test(answer.content);
  return { ...answer, content: answer.content.replace(line[0], `${line[1]} ${withTerminationPlan(attendanceActionPlan(input), termination)}`) };
}
