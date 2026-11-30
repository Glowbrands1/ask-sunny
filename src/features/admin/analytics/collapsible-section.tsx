import { ChevronDown } from "lucide-react";

/**
 * A SECTION THAT FOLDS AWAY (Pau, 30 Nov 2026: "make this collapsable", of the "Usage by person" table).
 *
 * A native <details>, so it opens and closes without any script and keeps working in a server render. The heading
 * looks like SectionHeader's; the chevron turns when it is open, and the summary says how many rows are inside, so a
 * folded section still says what it holds.
 */
export function CollapsibleSection({
  title,
  description,
  count,
  defaultOpen = false,
  children,
}: {
  title: string;
  description?: React.ReactNode;
  /** Shown beside the title, e.g. "39 people". */
  count?: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  return (
    <details className="group" open={defaultOpen}>
      <summary className="mb-4 flex cursor-pointer list-none items-start gap-3 rounded-[var(--radius-md)] [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-3">
            <h2 className="display shrink-0 text-[16px] tracking-[0.035em] text-foreground">{title}</h2>
            {count ? <span className="text-[12px] text-muted-foreground">{count}</span> : null}
          </span>
          {description ? (
            <span className="mt-1 block text-[13px] leading-relaxed text-muted-foreground">{description}</span>
          ) : null}
        </span>
        <span className="mt-0.5 inline-flex shrink-0 items-center gap-1 text-[11.5px] font-medium text-muted-foreground group-hover:text-foreground">
          <span className="group-open:hidden">Show</span>
          <span className="hidden group-open:inline">Hide</span>
          <ChevronDown aria-hidden className="size-4 transition-transform group-open:rotate-180" />
        </span>
      </summary>
      {children}
    </details>
  );
}
