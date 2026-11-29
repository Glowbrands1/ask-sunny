import "server-only";

import type { FormsActor } from "@/lib/forms/access";
import { instanceListFilterFor, visibleInstances } from "@/lib/forms/instance-scope";
import { listInstances } from "@/lib/forms/instances";

/**
 * ============================================================================
 * THE SAME INCIDENT ALREADY ON FILE (port of Ask Bubbles #1123; Pau's review, 24 Nov 2026 PHT, via QA: an employee had two finalized Corrective
 * Actions for one no-show on 11/18 and a third draft, and the AI never said one already existed)
 * ============================================================================
 *
 * This person's forms of one kind dated one day, as find_past_forms reads forms on file (the forms this manager may open:
 * `visibleInstances`), drafts and finalized (no archived shelf since #1307), never revised, minus the ones given. The agent loop's
 * propose_form asks before a card is made (`same_incident_on_file`); Create, the last gate, holds a card the loop made
 * when its date was never checked (QA's live check of #1123: the copy's card had no date, so propose had nothing to
 * compare). The person is matched by the caller (the loop by roster id, Create by the card's name). Form data; no words.
 */
export interface SameDayOnFile {
  readonly id: string;
  readonly form: string;
  readonly status: "draft" | "finalized";
  readonly formDate: string;
  readonly finalizedAt: string | null;
}

/**
 * THE FORMS ON FILE COULD NOT BE READ (audit, 28 Nov 2026, finding 5): the read used to answer "none on file", so a
 * second form for the same incident was made with no question. Now it throws this (logged
 * `same_incident.read_failed`), and each caller says it could not check instead of going ahead.
 */
export class SameIncidentUncheckedError extends Error {
  constructor() {
    super("The forms on file could not be read, so the same incident could not be checked.");
    this.name = "SameIncidentUncheckedError";
  }
}

/** Create's refusal while the forms on file cannot be read: nothing is created, and the manager tries again. */
export function sameIncidentUncheckedMessage(name: string, formName: string, formDate: string): string {
  const found = /^\d{4}-(\d{2})-(\d{2})/.exec(formDate);
  const day = found ? `${found[1]}/${found[2]}` : formDate;
  return `I couldn't check whether ${name} already has a ${formName.replace(/\s+Form$/i, "")} for ${day}, so nothing was created. Please try again in a moment.`;
}

/** The chat's line for the same (the agent loop's propose_form): no card yet, and the manager asks again. */
export function sameIncidentUncheckedLine(name: string, formName: string, formDate: string): string {
  const found = /^\d{4}-(\d{2})-(\d{2})/.exec(formDate);
  const day = found ? `${found[1]}/${found[2]}` : formDate;
  return `I couldn't check whether ${name} already has a ${formName.replace(/\s+Form$/i, "")} for ${day}, so I haven't made the card yet. Please ask me again in a moment.`;
}

export async function formsOnFileSameDay(
  actor: FormsActor,
  input: { readonly nameWords: readonly string[]; readonly isPerson: (employeeName: string) => boolean; readonly templateKey: string; readonly formDate: string; readonly except?: readonly (string | null | undefined)[] },
): Promise<SameDayOnFile[]> {
  if (input.nameWords.length === 0 || !/^\d{4}-\d{2}-\d{2}$/.test(input.formDate)) return [];
  const rows = await listInstances(200, { ...instanceListFilterFor(actor), employeeNameWords: [...input.nameWords], formDateFrom: input.formDate, formDateTo: input.formDate }).catch((error: unknown) => {
    console.warn(JSON.stringify({ event: "same_incident.read_failed", error: error instanceof Error ? error.message : String(error) }));
    throw new SameIncidentUncheckedError();
  });
  return visibleInstances(actor, rows)
    .filter((row) => row.templateKey === input.templateKey && row.formDate === input.formDate && (row.status === "draft" || row.status === "finalized") && !(input.except ?? []).includes(row.id))
    .filter((row) => input.isPerson(row.employeeName ?? ""))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((row) => ({ id: row.id, form: row.templateName, status: row.status as "draft" | "finalized", formDate: row.formDate!, finalizedAt: row.finalizedAt ?? null }));
}

/** "<P> already has a Corrective Action for 11/18 (finalized 11/19). Do you want to open that one, or is this a separate incident?" */
/*
 * SAME_INCIDENT_CREATOR_READ_ENABLED (QA's silent-failure scan, 29 Nov 2026): `mayOpen` false (a manager whose role may
 * not open Form Monitoring, so nothing here can open the form for her) asks only "Is this a separate incident?", never
 * offers a form she cannot open. Omitted, the question is as before.
 */
export function sameDayOnFileQuestion(name: string, formName: string, onFile: readonly SameDayOnFile[], options: { readonly mayOpen?: boolean } = {}): string {
  const md = (iso: string | null) => {
    const found = /^\d{4}-(\d{2})-(\d{2})/.exec(iso ?? "");
    return found ? `${found[1]}/${found[2]}` : null;
  };
  const kind = formName.replace(/\s+Form$/i, "");
  const states = onFile.map((form) => (form.status === "finalized" ? (md(form.finalizedAt) ? `finalized ${md(form.finalizedAt)}` : "finalized") : "a draft"));
  const day = md(onFile[0]!.formDate);
  const which = onFile.length === 1 ? "that one" : "one of those";
  const has = onFile.length === 1 ? `a ${kind} for ${day} (${states[0]})` : `${onFile.length} ${kind}s for ${day} (${states.join("; ")})`;
  if (options.mayOpen === false) return `${name} already has ${has}. Is this a separate incident?`;
  return `${name} already has ${has}. Do you want to open ${which}, or is this a separate incident?`;
}
