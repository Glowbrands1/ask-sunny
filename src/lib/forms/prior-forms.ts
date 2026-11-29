import "server-only";

import { getSupabaseAdmin } from "@/lib/supabase/server";

import type { FormsActor } from "./access";
import { chatFormsActor, type FormRecordsActor } from "./chat-form-records";
import { instanceListFilterFor, visibleInstances } from "./instance-scope";
import { listInstances } from "./instances";
import { privateAwareLimit } from "./private-creators";
import { amPriorWarningsEnabled, priorActionsPolicyEnabled } from "@/lib/config/chat-quality-flags";
import {
  classifyPriorForms,
  priorFormsFromRows,
  withHr,
  sameName,
  type PriorFormOnFile,
  type PriorFormsReading,
} from "./prior-forms-lines";

export type { PriorFormOnFile, PriorFormsReading } from "./prior-forms-lines";

/**
 * How many forms one read may return. A full page means older forms may be
 * missing, so the reading is "incomplete" and nothing is attached (QA F-11).
 */
const READ_LIMIT = 200;

const NOTHING: PriorFormsReading = { attach: [], possible: [], identity: "none" };

/**
 * THE FORMS ON FILE COULD NOT BE READ (audit, 28 Nov 2026). A failed read used to answer NOTHING, the same as "no
 * prior forms", so during a database blip a Corrective Action was drafted as the first, with Prior actions "N/A". Now
 * it is its own reading, `unavailable`, and logged; nothing is attached and nothing may say there is no history.
 */
const UNAVAILABLE: PriorFormsReading = { attach: [], possible: [], identity: "none", unavailable: true };

function readFailed(where: string, error: unknown): "failed" {
  console.warn(
    JSON.stringify({ event: "prior_forms.read_failed", where, error: error instanceof Error ? error.message : String(error) }),
  );
  return "failed";
}

/**
 * ============================================================================
 * THE COACHING AND CORRECTIVE ACTION FORMS ALREADY ON FILE FOR THIS EMPLOYEE
 * ============================================================================
 *
 * District Manager feedback, 21 Oct 2026: a Corrective Action's history line
 * was filled only from what the manager typed in chat, although the employee's
 * earlier Coaching Form and Verbal CA were sitting in Form Monitoring, filed
 * through this same app. So the record is read too, and each finalized step
 * becomes a line on the list — read back in chat before the form is created
 * and written onto it when it is drafted.
 *
 * THE SAME VISIBILITY AS FORM MONITORING, AND NOTHING WIDER: the read goes
 * through `instanceListFilterFor` and `visibleInstances`, so a manager sees on
 * the line exactly the forms they could open on the screen.
 *
 * A RECORD, NOT A GUESS. Only FINALIZED forms count — a draft was never
 * signed, and a revised one has been replaced by its revision — and only where
 * the employee's name matches word for word; see `prior-forms-lines.ts`.
 *
 * A NAME IS NOT AN IDENTITY (QA F-11, 22 Oct 2026). What comes back is split
 * by `classifyPriorForms`: `attach` only when the name can mean one person at
 * the form's own salon; everything else is `possible`, for the manager to
 * confirm, and is never written onto a form. Never throws: a failed read lists
 * nothing and says so (`unavailable`), and the manager's own account stands.
 * Nothing on file is changed.
 */
export async function readPriorFormsOnFile(input: {
  actor: FormsActor;
  employeeName: string;
  /** The form being drafted, which is never its own history. */
  excludeInstanceId?: string;
  /** The salon on the form being drafted; null when it has none. */
  locationId: string | null;
  /** The form being drafted's own date: anything dated after it is not "previous". */
  before?: string;
}): Promise<PriorFormsReading> {
  const found = await readOnFile(input);
  if (found === "failed") return UNAVAILABLE;
  return found ? classifyPriorForms({ ...found, employeeName: input.employeeName, locationId: input.locationId }) : NOTHING;
}

interface OnFile {
  forms: PriorFormOnFile[];
  sameNameLocations: (string | null)[];
  complete: boolean;
}

/** One bounded read under the actor's visibility; null when there is nothing to read, "failed" when the read failed. */
async function readOnFile(input: {
  actor: FormsActor;
  employeeName: string;
  excludeInstanceId?: string;
  before?: string;
}): Promise<OnFile | null | "failed"> {
  const words = input.employeeName
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((word) => word.length >= 2);
  if (words.length === 0) return null;

  try {
    // PRIVATE_CREATOR_FORMS: over-read, then trim to the page; off, READ_LIMIT itself.
    const read = await listInstances(privateAwareLimit(READ_LIMIT), {
      ...instanceListFilterFor(input.actor),
      employeeNameWords: words,
    });
    /*
     * AM_PRIOR_WARNINGS_ENABLED (Pau, 31 Oct 2026, "Yes option A"): an
     * Assistant Salon Director sees only their own forms, so their Corrective
     * Action counted only the warnings they had filed and could be drafted as a
     * first warning. The history is read without that one rule — salon scope
     * and every other privacy rule still apply — and a form they could not
     * open shows only its level and date: no salon, nothing else of it.
     */
    const ownOnly = visibleInstances(input.actor, read);
    const visible = amPriorWarningsEnabled() ? visibleInstances(input.actor, read, { assistantOwnFormsRule: false }) : ownOnly;
    const theirs = new Set(ownOnly.map((row) => row.id));
    const rows = visible
      .slice(0, READ_LIMIT)
      .map((row) => (theirs.has(row.id) ? row : { ...row, locationName: null }));

    const correctiveIds = rows
      // Forms still with HR are history too (Pau, 26 Nov 2026; `withHr`).
      .filter((row) => row.templateKey === "dpoa" && (row.status === "finalized" || withHr(row) !== null))
      .map((row) => row.id);
    const warningLevels = new Map<string, string[]>();
    if (correctiveIds.length > 0) {
      const { data, error } = await getSupabaseAdmin()
        .from("form_instance_values")
        .select("instance_id, checked")
        .eq("field_key", "warning_type")
        .in("instance_id", correctiveIds);
      if (error) throw new Error(error.message);
      for (const row of data ?? []) {
        warningLevels.set(
          String(row.instance_id),
          Array.isArray(row.checked) ? (row.checked as string[]) : [],
        );
      }
    }

    /*
     * PRIOR_ACTIONS_POLICY_ENABLED (Pau, 3 Nov 2026): each Corrective Action's
     * "Policy violated" is named on its line. Read only with the flag on; a
     * failed read names no policy and the lines read as before.
     */
    const policies = new Map<string, string>();
    if (priorActionsPolicyEnabled() && correctiveIds.length > 0) {
      const { data, error } = await getSupabaseAdmin()
        .from("form_instance_values")
        .select("instance_id, value")
        .eq("field_key", "policy_violated")
        .in("instance_id", correctiveIds);
      if (!error) {
        for (const row of data ?? []) {
          if (typeof row.value === "string" && row.value.trim()) policies.set(String(row.instance_id), row.value);
        }
      }
    }

    const forms = priorFormsFromRows({
      rows,
      employeeName: input.employeeName,
      excludeInstanceId: input.excludeInstanceId,
      before: input.before,
      warningLevels,
      policies,
    });
    return {
      forms,
      sameNameLocations: rows
        .filter((row) => row.id !== input.excludeInstanceId && sameName(row.employeeName, input.employeeName))
        .map((row) => row.locationId ?? null),
      /*
       * Complete only when every visible row was used (independent review, 31
       * Oct 2026, item 15b): with the private-creator over-read (4× while the
       * Assistant Manager rule is on) 201–799 matching rows read "complete"
       * though only the newest 200 were used. Off, the read is the page, so
       * this is the same test as before.
       */
      complete: visible.length <= READ_LIMIT && read.length < privateAwareLimit(READ_LIMIT),
    };
  } catch (error) {
    return readFailed("on_file", error);
  }
}

/**
 * The same reading for a chat turn, under the caller's Form Monitoring
 * visibility. Nothing when they may not read it; `unavailable` when the read
 * fails, so the reply says it could not check — the manager's own account
 * then stands alone.
 *
 * `locationId` is the salon on the proposal — the same input the draft route
 * classifies with, so the chat promises exactly the lines the draft will write
 * (QA F-11 follow-up). Without one, nothing is verified yet: every same-name
 * form is a possible match until the form has a salon.
 */
export async function priorFormsReadingForChat(
  actor: FormRecordsActor,
  employeeName: string,
  locationId?: string | null,
): Promise<PriorFormsReading> {
  try {
    const formsActor = await chatFormsActor(actor);
    if (!formsActor) return NOTHING;
    const found = await readOnFile({ actor: formsActor, employeeName });
    if (found === "failed") return UNAVAILABLE;
    if (!found) return NOTHING;
    return classifyPriorForms({ ...found, employeeName, locationId: locationId ?? null });
  } catch (error) {
    readFailed("chat", error);
    return UNAVAILABLE;
  }
}

/**
 * The lines the chat may promise to put on the form: only those whose identity
 * is established. Possible matches are not among them (QA F-11).
 */
export async function priorFormsForChat(
  actor: FormRecordsActor,
  employeeName: string,
  locationId: string | null = null,
): Promise<PriorFormOnFile[]> {
  return [...(await priorFormsReadingForChat(actor, employeeName, locationId)).attach];
}
