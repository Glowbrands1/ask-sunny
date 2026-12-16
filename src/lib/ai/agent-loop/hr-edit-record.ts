/*
 * A CHAT EDIT OF A FORM WAITING FOR HR IS RECORDED (silent-failure fix, 15 Dec 2026). edit_form re-reads the form after
 * the edit and, when its values changed, records the edit in the approval history with HR told (`recordHrEdit`). That
 * re-read used to fail silently (`.catch(() => null)`), and HR was never told about an edit that was written. Now a failed
 * re-read is logged (`agent_loop.hr_edit_reread_failed`) and decided from what edit_form reports it wrote: its
 * `effects.formUpdate` for this form, changed by this call, or the result's own `updated` fields. Nothing reported, nothing
 * recorded: `recordHrEdit` is not a no-op on a repeat (it adds an "edited" event and rings HR's bell outside its 15-minute
 * coalescing of the same editor), so it is never called on a guess. A re-read that succeeds decides exactly as before.
 */

type Values = readonly { readonly fieldKey: string; readonly value?: unknown; readonly checked?: unknown }[];

/** The values compared before and after the edit, as edit_form has compared them. */
export function heldValuesKey(values: Values): string {
  return JSON.stringify(values.map((row) => [row.fieldKey, row.value, row.checked]));
}

export async function recordHrEditAfterChatEdit(input: {
  readonly instanceId: string;
  /** `heldValuesKey` of the form's values before the edit. */
  readonly valuesBefore: string;
  /** JSON of `effects.formUpdate` before the edit. */
  readonly formUpdateBefore: string;
  /** `effects.formUpdate` after the edit. */
  readonly formUpdate: { readonly instanceId: string; readonly updated: readonly string[] } | null | undefined;
  /** edit_form's result. */
  readonly result: unknown;
  readonly reread: () => Promise<{ readonly values: Values } | null>;
  readonly record: () => Promise<void>;
}): Promise<void> {
  let after: { readonly values: Values } | null;
  try {
    after = await input.reread();
  } catch (error) {
    const reportedUpdate = input.formUpdate?.instanceId === input.instanceId && input.formUpdate.updated.length > 0 && JSON.stringify(input.formUpdate) !== input.formUpdateBefore;
    const resultUpdated = (input.result as { updated?: unknown } | null)?.updated;
    const reportedResult = Array.isArray(resultUpdated) && resultUpdated.length > 0;
    const wrote = reportedUpdate || reportedResult;
    console.error(JSON.stringify({ event: "agent_loop.hr_edit_reread_failed", level: "error", reason: error instanceof Error ? error.message : String(error), recorded_from_report: wrote }));
    if (wrote) await input.record();
    return;
  }
  if (after && heldValuesKey(after.values) !== input.valuesBefore) await input.record();
}
