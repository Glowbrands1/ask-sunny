import "server-only";

import { envFlag } from "@/lib/config/chat-quality-flags";

import type { FormsActor } from "./access";
import type { InstanceRow } from "./instances";
import { judgeCaLevel, type CaLevelCheck, type EarlierStep, type StepLevel } from "./ca-level-judge";
import { mayUseHrTrackingSheet } from "./hr-tracking-viewers";

export type { CaLevelCheck, EarlierStep } from "./ca-level-judge";
export { judgeCaLevel } from "./ca-level-judge";

/**
 * ============================================================================
 * THE LEVEL CHECK ON A CORRECTIVE ACTION WITH HR (HR meeting, 9 Dec 2026; Pau, 11 Dec 2026)
 * ============================================================================
 *
 * HR, 9 Dec 2026: "I look for that employee's name in my spreadsheet to see, oh, did they have any other corrective
 * actions? … they had one 2 months ago, so what they're submitting as a verbal really should be a written." Pau, 11 Dec
 * 2026: "yes i want" (the AI flags it when HR reviews a CA), then "should always reference to the Sheet".
 *
 * CA_LEVEL_CHECK_ENABLED: a Corrective Action waiting for HR, or sent back, carries this check for a reader who may see
 * HR's tracking spreadsheet (`mayUseHrTrackingSheet`): the person's earlier steps on that spreadsheet AND on file in the
 * app, and a flag when the form's level is not above the latest of them (`ca-level-judge.ts`). It is shown on HR's
 * approval panel and given to the AI with the forms waiting for HR (read_hr_approvals), so HR never has to ask.
 *
 * ADVICE, NEVER A DECISION. Nothing on the form changes; HR decides the level. Beyond a Written Warning the check says
 * the next step goes through leadership, and never names a termination (`escalation-guard.ts`).
 */
export const CA_LEVEL_CHECK_FLAG = "CA_LEVEL_CHECK_ENABLED";

export function caLevelCheckEnabled(): boolean {
  return envFlag(CA_LEVEL_CHECK_FLAG);
}

/** The Corrective Action's template key in this app. */
const CORRECTIVE_KEY = "dpoa";

const FORM_LEVEL: Record<string, StepLevel> = { verbal: "verbal", written: "written", final_warning: "final" };

function isoFromUs(us: string | null): string | null {
  const match = us ? /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(us) : null;
  return match ? `${match[3]}-${match[1]}-${match[2]}` : null;
}

function sheetLevel(level: string | null): StepLevel | null {
  return level === "coaching" || level === "verbal" || level === "written" || level === "final" || level === "termination" ? level : null;
}

/** The form's own ticked level: a warning level, "other" for Termination or Demotion, null when none is ticked. */
async function formLevel(instanceId: string): Promise<StepLevel | "other" | null> {
  const { getSupabaseAdmin } = await import("@/lib/supabase/server");
  const { data, error } = await getSupabaseAdmin()
    .from("form_instance_values")
    .select("checked")
    .eq("instance_id", instanceId)
    .eq("field_key", "warning_type")
    .maybeSingle();
  if (error) throw new Error(error.message);
  const ticked = Array.isArray(data?.checked) ? (data.checked as string[]) : [];
  const level = ticked.map((key) => FORM_LEVEL[key]).find(Boolean);
  if (level) return level;
  return ticked.length > 0 ? "other" : null;
}

/** The corrective actions (and terminations) on HR's tracking sheet as earlier steps; lines with no level are left out. */
export function sheetSteps(entries: readonly import("./hr-tracking-read").HrTrackingEntry[]): EarlierStep[] {
  const steps: EarlierStep[] = [];
  for (const entry of entries) {
    if (entry.kind !== "corrective_action" && entry.kind !== "termination") continue;
    const stepLevel = sheetLevel(entry.level);
    if (!stepLevel) continue;
    steps.push({ date: isoFromUs(entry.date), level: stepLevel, source: "hr_sheet", what: entry.what, location: entry.location });
  }
  return steps;
}

/** "Verbal corrective action (Attendance) — signed 09/21/2026" → verbal. */
function onFileLevel(templateKey: string, line: string): StepLevel | null {
  if (templateKey === "coaching") return "coaching";
  if (/^verbal\b/i.test(line)) return "verbal";
  if (/^written\b/i.test(line)) return "written";
  if (/^final\b/i.test(line)) return "final";
  return null;
}

export interface CaLevelCheckDeps {
  readonly formLevel: (instanceId: string) => Promise<StepLevel | "other" | null>;
  readonly sheet: (actor: FormsActor, employee: string) => Promise<import("./hr-tracking-read").HrTrackingRead>;
  readonly onFile: (actor: FormsActor, instance: InstanceRow) => Promise<import("./prior-forms").PriorFormsReading>;
}

const DEFAULT_DEPS: CaLevelCheckDeps = {
  formLevel,
  sheet: async (actor, employee) => (await import("./hr-tracking-read")).readHrTrackingFor(actor, employee),
  onFile: async (actor, instance) =>
    (await import("./prior-forms")).readPriorFormsOnFile({
      actor,
      employeeName: instance.employeeName,
      excludeInstanceId: instance.id,
      locationId: instance.locationId,
      before: instance.formDate,
    }),
};

/**
 * The check for this Corrective Action and reader; null when it does not apply (the flag is off, the form is not a
 * Corrective Action, or the reader may not see HR's spreadsheet). Never throws: a source that cannot be read says so.
 */
export async function caLevelCheckFor(
  actor: FormsActor,
  instance: Pick<InstanceRow, "id" | "templateKey" | "employeeName" | "formDate" | "locationId">,
  deps: CaLevelCheckDeps = DEFAULT_DEPS,
): Promise<CaLevelCheck | null> {
  if (!caLevelCheckEnabled() || instance.templateKey !== CORRECTIVE_KEY || !mayUseHrTrackingSheet(actor)) return null;
  const employee = instance.employeeName.trim();
  if (employee === "") return null;

  const [level, sheet, onFile] = await Promise.all([
    deps.formLevel(instance.id).catch(() => null),
    deps.sheet(actor, employee).catch(() => ({ kind: "failed" }) as const),
    deps.onFile(actor, instance as InstanceRow).catch(() => null),
  ]);

  const earlier: EarlierStep[] = sheet.kind === "read" ? sheetSteps(sheet.entries) : [];
  const onFileRead = onFile !== null && onFile.unavailable !== true;
  if (onFile && onFileRead) {
    for (const form of [...onFile.attach, ...onFile.possible]) {
      const stepLevel = onFileLevel(form.templateKey, form.line);
      if (!stepLevel) continue;
      earlier.push({ date: form.formDate, level: stepLevel, source: "on_file", what: form.line, location: form.locationName });
    }
  }

  return judgeCaLevel({
    employee,
    level,
    formDate: instance.formDate,
    earlier,
    sheet: sheet.kind === "read" ? "read" : "failed",
    onFile: onFileRead ? "read" : "unavailable",
  });
}
