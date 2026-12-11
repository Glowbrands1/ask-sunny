import { businessToday } from "@/lib/business-date";
import { appConfig } from "@/lib/ai/agent-loop/app-config";
import { followUpDateRequiredEnabled } from "@/lib/config/chat-quality-flags";
import { FollowUpError, setFollowUpDate } from "@/lib/forms/instances";
import { followUpDateForNewForm, followUpLine, planPromisesFollowUp } from "@/lib/forms/follow-up-default";
import { notifyOps } from "@/lib/ops/alerts";

/**
 * The write side of `follow-up-default.ts` (Pau, 20 Nov 2026): a form the agent loop creates gets its follow-up date
 * through `setFollowUpDate`, the form's own date control's path, so the history records `follow_up_started` and the
 * manager changes it the same way.
 *
 * WHEN. A Corrective Action, always (at Create, before any drafting); any other form only when its drafted plan, or
 * the manager's own words, promise a follow-up (after drafting). Never over a date the form already has.
 */
/** Where a form's plan is written: a Corrective Action's Action Plan, a Coaching Form's Details, other forms' Plan of Action. */
export const PLAN_FIELD_KEYS: ReadonlySet<string> = new Set(["action_plan", "plan_of_action", "coaching_details"]);

export interface DefaultedFollowUp {
  date: string;
  /** "Follow-up: Fri, Nov 27 (change it anytime)." */
  notice: string;
}

export async function applyLoopFollowUpDefault(input: {
  instance: { id: string; templateKey: string; formDate: string; followUpDate: string | null };
  managerWords: string;
  actorId: string;
  /** The drafted Action Plan, after drafting; absent at Create. */
  actionPlan?: string | null;
  today?: string;
  /** FOLLOW_UP_ANSWER_KEEPS_CREATE_ENABLED: the follow-up date the loop's card carried (the one the manager gave in chat). */
  onCard?: string | null;
}): Promise<DefaultedFollowUp | null> {
  const corrective = input.instance.templateKey === appConfig().formKeys.corrective;
  // The drafter keeps scheduling talk out of a plan the manager did not give it, so their own words count too.
  if (!corrective && !planPromisesFollowUp(input.actionPlan) && !planPromisesFollowUp(input.managerWords)) return null;
  const date = followUpDateForNewForm({
    formDate: input.instance.formDate,
    followUpDate: input.instance.followUpDate,
    managerWords: input.managerWords,
    today: input.today ?? businessToday(),
    // FOLLOW_UP_DATE_REQUIRED_ENABLED (HR, 9 Dec 2026): the manager puts in the date; only one they stated is set.
    managerSetsDate: followUpDateRequiredEnabled(),
    ...(input.onCard ? { onCard: input.onCard } : {}),
  });
  if (!date) return null;
  try {
    await setFollowUpDate(input.instance.id, date, input.actorId);
  } catch (error) {
    // A completed form keeps what it has; the form is created either way.
    if (error instanceof FollowUpError) return null;
    throw error;
  }
  return { date, notice: followUpLine(date) };
}

/**
 * THE FOLLOW-UP DATE COULD NOT BE SET (audit, 29 Nov 2026). Both callers used `.catch(() => null)`: the form was created
 * with no follow-up date, so the follow-up reminder never came, and nobody knew. The form is still created (a failure
 * here never fails Create or the draft), but the failure is logged and the owner is told: the step and the error's
 * class name only, never the form's content.
 */
export async function followUpDefaultFailed(step: "create" | "draft", error: unknown): Promise<null> {
  const name = error instanceof Error ? error.name || "Error" : typeof error;
  console.error(JSON.stringify({ event: "forms.follow_up_default_failed", level: "error", step, error: name }));
  await notifyOps({
    kind: "form_follow_up_date_not_set",
    title: "Follow-up date: a new form got none",
    detail: `A form the AI made (${step}) should have had a follow-up date, but saving it failed (${name}). That form will get no follow-up reminder until a date is set.`,
    href: "/forms/monitoring",
  });
  return null;
}
