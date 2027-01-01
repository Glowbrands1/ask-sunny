import { AsyncLocalStorage } from "node:async_hooks";

/** One field as a writer wrote it: the same shape a saved value row has. */
export type WrittenFields = Map<string, { value: string | null; checked: string[] }>;

/**
 * THE FIELDS ONE SAVE WROTE (1 Jan 2027). The edit history says who changed what, so it is taken from what this save
 * wrote, never from two reads around it: somebody else saving at the same moment is not recorded under this person.
 * The writer (`writeValues`, `instances.ts`) notes each field here; outside a recording it notes nothing.
 */
const recording = new AsyncLocalStorage<{ instanceId: string; written: WrittenFields }>();

export function recordingWrites<T>(instanceId: string, written: WrittenFields, run: () => Promise<T>): Promise<T> {
  return recording.run({ instanceId, written }, run);
}

export function noteWritten(instanceId: string, rows: readonly { field_key: string; value: string | null; checked: string[] }[]): void {
  const store = recording.getStore();
  if (store?.instanceId !== instanceId) return;
  for (const row of rows) store.written.set(row.field_key, { value: row.value, checked: row.checked });
}
