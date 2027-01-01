import { formatBusinessTime } from "@/lib/business-date";

/** What somebody other than the creator changed on a Corrective Action before HR approved it (1 Jan 2027), newest first. */
export interface FormEditEntryView {
  by: string;
  at: string;
  changes: readonly { label: string; from: string; to: string }[];
}

export function FormEditHistory({ entries }: { entries: readonly FormEditEntryView[] }) {
  if (entries.length === 0) return null;
  return (
    <details data-testid="form-edit-history" className="rounded-[var(--radius-sm)] border border-border px-3 py-2 text-xs" open>
      <summary className="cursor-pointer font-semibold text-foreground">Edit history ({entries.length})</summary>
      <ol className="mt-2 space-y-3">
        {entries.map((entry, index) => (
          <li key={`${entry.at}-${index}`}>
            <p className="text-muted-foreground">
              <span className="font-medium text-foreground">{entry.by}</span> edited this form, {formatBusinessTime(entry.at) ?? entry.at}
            </p>
            <ul className="mt-1 space-y-1">
              {entry.changes.map((change) => (
                <li key={change.label} className="break-words text-foreground">
                  <span className="font-medium">{change.label}:</span>{" "}
                  {change.from ? <del className="text-muted-foreground">{change.from}</del> : <span className="text-muted-foreground">(blank)</span>}
                  {" → "}
                  {change.to || <span className="text-muted-foreground">(blank)</span>}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
    </details>
  );
}
