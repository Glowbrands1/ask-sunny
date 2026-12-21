"use client";

import Link from "next/link";
import { useState } from "react";

import { ScrollTable } from "@/components/ui/layout";
import { isCounting } from "@/lib/reviews/goal";
import {
  reviewsHref,
  WEEK_LAST_SIX_MONTHS,
  WEEK_LAST_THREE_MONTHS,
  WEEK_YEAR_TO_DATE,
  type ReviewFilters,
} from "@/lib/reviews/filters";
import { closingLabel } from "@/lib/reviews/close-buffer";
import { monthEndLabel } from "@/lib/reviews/closed-month-changes";
import {
  formatProgressMonth,
  type MonthlyProgress,
  type MonthlyProgressRow,
} from "@/lib/reviews/monthly-progress";
import { formatWeekRange } from "@/lib/reviews/reporting-week";
import type { LocationRollup } from "@/lib/reviews/types";
import { cn } from "@/lib/utils/cn";
import { formatNumber } from "@/lib/utils/format";

/**
 * ============================================================================
 * MONTH BY MONTH — QUALIFYING REVIEWS PER SALON, WITH L3, L6 AND YTD
 * ============================================================================
 *
 * A manager asked for "the last three full months so we can get a broader
 * overall understanding and see progress", then for it per month: L3, L6 and
 * YTD. One column per month, then the three totals. Every total links to the
 * reviews behind it, through the same Week filter (`3months`, `6months`,
 * `ytd`) the records view offers, so the number and the list agree.
 *
 * A month at or over the monthly target is green, close to it yellow; the
 * current month is marked "to date" because it is not finished. A month
 * before the salon started counting shows the reviews Google dates to it (see
 * `monthly-progress.ts`), rather than a 0; its tooltip says so.
 */
/**
 * Column positions, newest first (Pau, 18 Dec 2026: "can we do recent months
 * first and the later just go inside ... im looking at january 2026 and its
 * december"). The data stays oldest first; only the columns are reversed.
 */
/**
 * The current, partial month or week, highlighted down its whole column (Pau, 18 Dec 2026: "can we highlight the
 * current to date?"): a soft tint on every cell and the totals' top bar on its heading.
 */
const CURRENT_CELL = "bg-[color-mix(in_srgb,var(--selected)_9%,transparent)]";
const CURRENT_HEAD =
  "bg-[color-mix(in_srgb,var(--selected)_12%,transparent)] shadow-[inset_0_3px_0_var(--selected)]";

function newestFirst(length: number): number[] {
  return Array.from({ length }, (_, index) => length - 1 - index);
}

export function ReviewsMonthlyTable({
  monthly,
  locations,
  filters,
  target,
}: {
  monthly: MonthlyProgress | null;
  locations: readonly LocationRollup[];
  filters: ReviewFilters;
  /** Qualifying reviews a salon is asked for each month. */
  target: number;
}) {
  const [view, setView] = useState<"month" | "week">("month");
  if (!monthly) {
    return (
      <p className="rounded-[var(--radius-lg)] border border-border bg-surface p-4 text-[12px] text-muted-foreground shadow-raised">
        The month-by-month figures could not be loaded just now. The rest of the
        page is unaffected; reload to try again.
      </p>
    );
  }

  const weekStarts = monthly.weekStarts ?? [];
  const byCode = new Map(
    locations.map((location) => [location.storeCode, location]),
  );
  const rows = monthly.rows.filter((row) => byCode.has(row.storeCode));
  /* GOOGLE_REVIEWS_CLOSED_MONTH_CHANGES_ENABLED only: the legend line, when a figure on screen carries a removal. */
  const removedShown = rows.some((row) =>
    row.removedAfterClose?.some((count) => count > 0),
  );
  const totals: {
    key: "l3" | "l6" | "ytd";
    label: string;
    detail: string;
    week: string;
    months: number;
  }[] = [
    {
      key: "l3",
      label: "L3",
      detail: span(monthly.l3Months),
      week: WEEK_LAST_THREE_MONTHS,
      months: monthly.l3Months.length,
    },
    {
      key: "l6",
      label: "L6",
      detail: span(monthly.l6Months),
      week: WEEK_LAST_SIX_MONTHS,
      months: monthly.l6Months.length,
    },
    {
      key: "ytd",
      label: "YTD",
      detail: `${span(monthly.ytdMonths)}, to date`,
      week: WEEK_YEAR_TO_DATE,
      months: monthly.ytdMonths.length,
    },
  ];

  /*
   * ONE LOOK (Pau, 18 Dec 2026: "its confusing, can you pls make it easy in the
   * eyes"). Every month cell is a coloured figure: green at or over target,
   * amber when close, plain below (no bubbles since 18 Dec 2026). A removal is a small red "3 removed" under the
   * figure (the words are in its tooltip and for screen readers), so every
   * month column keeps one width. The total row carries no colour: its target
   * is not one salon's.
   */
  const cells = (row: MonthlyProgressRow, storeCode: string | null) => (
    <>
      {newestFirst(row.months.length).map((position) => {
        const count = row.months[position];
        const removed = row.removedAfterClose?.[position] ?? 0;
        const removedWords = removed
          ? `${formatNumber(removed)} removed by Google after ${monthEndLabel(monthly.months[position])}`
          : "";
        return (
          <td
            key={monthly.months[position]}
            data-align="center"
            data-current={
              monthly.months[position] === monthly.currentMonth || undefined
            }
            className={cn(
              "tabular-nums",
              monthly.months[position] === monthly.currentMonth && CURRENT_CELL,
            )}
          >
            {/* Centred, the marker UNDER the figure (Pau, 18 Dec 2026: "the alignment is off"): beside it, it pushed the figure off its column's centre. */}
            <span className="inline-flex flex-col items-center gap-0.5">
              <span
                title={
                  row.beforeCounting[position]
                    ? "Reviews Google dates to this month, before the salon started counting toward its goal"
                    : undefined
                }
                data-band={storeCode === null ? "total" : band(count, target)}
                className={cn(
                  "inline-flex h-7 min-w-8 items-center justify-center px-1.5 text-[13px]",
                  storeCode === null
                    ? "font-black text-foreground"
                    : {
                        /* Coloured figures, no bubbles (Pau, 18 Dec 2026: "green bubble looks weird can just the font number be green"). */
                        met: "font-black text-status-outperforming",
                        close: "font-bold text-status-attention",
                        below:
                          count === 0
                            ? "text-muted-foreground"
                            : "text-foreground",
                      }[band(count, target)],
                )}
              >
                {formatNumber(count)}
              </span>
              {/* GOOGLE_REVIEWS_CLOSED_MONTH_CHANGES_ENABLED only: absent with it off. */}
              {removed ? (
                <span
                  title={removedWords}
                  className="whitespace-nowrap text-[10px] font-bold leading-none text-status-failed"
                >
                  {/* "1 removed", not "−1": Pau read "28 −1" as 27 (18 Dec 2026). The figure is already after it. */}
                  <span aria-hidden="true">
                    {formatNumber(removed)} removed
                  </span>
                  <span className="sr-only">{removedWords}</span>
                </span>
              ) : null}
            </span>
          </td>
        );
      })}
      {totals.map((total) => (
        <td key={total.key} data-align="right" className="tabular-nums">
          <Link
            href={reviewsHref({
              ...filters,
              tab: "reviews",
              storeCode: storeCode ?? filters.storeCode,
              week: total.week,
              qualifying: "yes",
            })}
            className="inline-flex min-h-6 min-w-6 items-center justify-end text-[13px] font-black text-foreground hover:underline"
          >
            {formatNumber(row[total.key])}
          </Link>
        </td>
      ))}
    </>
  );

  /* By week: plain counts, newest week last, then the weeks added up. There is no weekly target, so no colour. */
  const weekCells = (row: MonthlyProgressRow) => (
    <>
      {newestFirst(weekStarts.length).map((position) => {
        const week = weekStarts[position];
        const count = row.weeks?.[position] ?? 0;
        return (
          <td
            key={week}
            data-align="center"
            data-current={position === weekStarts.length - 1 || undefined}
            className={cn(
              "tabular-nums",
              position === weekStarts.length - 1 && CURRENT_CELL,
            )}
          >
            <span
              className={cn(
                "text-[13px]",
                row.storeCode === "all"
                  ? "font-black text-foreground"
                  : count === 0
                    ? "text-muted-foreground"
                    : "font-bold text-foreground",
              )}
            >
              {formatNumber(count)}
            </span>
          </td>
        );
      })}
      <td
        data-align="right"
        className="tabular-nums text-[13px] font-black text-foreground"
      >
        {formatNumber((row.weeks ?? []).reduce((sum, count) => sum + count, 0))}
      </td>
    </>
  );

  return (
    <section
      aria-labelledby="monthly-progress-heading"
      className="min-w-0 rounded-[var(--radius-lg)] border border-border bg-surface shadow-raised"
    >
      <div className="px-[18px] pt-4 pb-2">
        <div className="flex flex-wrap items-center gap-3">
          {weekStarts.length > 0 ? (
            <label className="inline-flex items-center gap-2 text-[11.5px] text-muted-foreground">
              Show totals
              <select
                value={view}
                onChange={(event) =>
                  setView(event.target.value === "week" ? "week" : "month")
                }
                className="h-8 rounded-[var(--radius-md)] border border-border bg-surface px-2 text-[12.5px] font-semibold text-foreground"
              >
                <option value="week">By week</option>
                <option value="month">By month</option>
              </select>
            </label>
          ) : null}
          <h3 id="monthly-progress-heading" className="eyebrow">
            {view === "month"
              ? "Month by month · L3, L6 and YTD"
              : `Week by week · last ${weekStarts.length} weeks`}
          </h3>
        </div>
        {view === "week" ? (
          <p className="mt-1 text-[11.5px] text-muted-foreground">
            Qualifying reviews (3–5★) each salon got each week, Sunday to
            Saturday, Central time. The first week is this week so far.
          </p>
        ) : (
          <>
            <p className="mt-1 text-[11.5px] text-muted-foreground">
              Qualifying reviews (3–5★) each salon got each month. Target{" "}
              {target} a month.
            </p>
            <ul
              aria-label="Key"
              className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11.5px] text-muted-foreground"
            >
              <li className="inline-flex items-center gap-1.5">
                <span className="inline-flex h-5 min-w-6 items-center justify-center px-1 text-[12px] font-black text-status-outperforming">
                  {target}+
                </span>
                Target met
              </li>
              <li className="inline-flex items-center gap-1.5">
                <span className="inline-flex h-5 min-w-6 items-center justify-center px-1 text-[12px] font-bold text-status-attention">
                  {closeFrom(target)}–{target - 1}
                </span>
                Close
              </li>
              <li className="inline-flex items-center gap-1.5">
                <span className="inline-flex h-5 min-w-6 items-center justify-center px-1 text-[11px] text-foreground">
                  0–{closeFrom(target) - 1}
                </span>
                Below
              </li>
              {removedShown ? (
                <li className="inline-flex items-center gap-1.5">
                  <span className="text-[11px] font-bold text-status-failed">
                    1 removed
                  </span>
                  Google took it down after the month closed. The number already
                  leaves it out.
                </li>
              ) : null}
            </ul>
            <p className="mt-1.5 text-[11px] text-muted-foreground">
              L3 and L6 are the last 3 and 6 full months ({target * 3} and{" "}
              {target * 6} to hit target); YTD is Jan 1 to today. Select a total
              to see its reviews.
            </p>
          </>
        )}
      </div>
      <ScrollTable>
        <table
          aria-label={
            view === "week"
              ? "Qualifying reviews by week"
              : "Qualifying reviews by month"
          }
          className="data-table min-w-[60rem]"
        >
          <thead>
            <tr>
              <th scope="col" className="min-w-[13rem]">
                Salon
              </th>
              {view === "week" ? (
                <>
                  {newestFirst(weekStarts.length)
                    .map((position) => weekStarts[position])
                    .map((week, shown) => (
                      <th
                        key={week}
                        scope="col"
                        data-align="center"
                        data-current={shown === 0 || undefined}
                        className={shown === 0 ? CURRENT_HEAD : undefined}
                        title={formatWeekRange(week)}
                      >
                        {formatWeekRange(week).split(" – ")[0]}
                        {shown === 0 ? (
                          <span className="block text-[10px] font-normal text-muted-foreground">
                            to date
                          </span>
                        ) : null}
                      </th>
                    ))}
                  <th
                    scope="col"
                    data-align="right"
                    className="shadow-[inset_0_3px_0_var(--selected)]"
                  >
                    Total
                    <span className="block text-[10px] font-normal text-muted-foreground">
                      {weekStarts.length} weeks
                    </span>
                  </th>
                </>
              ) : (
                <>
                  {[...monthly.months].reverse().map((month, shown, list) => (
                    <th
                      key={month}
                      scope="col"
                      data-align="center"
                      data-current={month === monthly.currentMonth || undefined}
                      className={
                        month === monthly.currentMonth
                          ? CURRENT_HEAD
                          : undefined
                      }
                    >
                      {formatProgressMonth(
                        month,
                        shown === 0 ||
                          month.slice(0, 4) !== list[shown - 1].slice(0, 4),
                      )}
                      {month === monthly.currentMonth ? (
                        <span className="block text-[10px] font-normal text-muted-foreground">
                          to date
                        </span>
                      ) : null}
                      {/* GOOGLE_REVIEWS_CLOSE_BUFFER_ENABLED only: absent with it off, and once the month is final. */}
                      {month === monthly.closing?.month ? (
                        <span
                          data-closing={monthly.closing.state}
                          title="This month is not final yet: Google can still remove a review counted in it until the closing sync has run."
                          className="block text-[10px] font-normal text-status-attention"
                        >
                          {closingLabel(monthly.closing)}
                        </span>
                      ) : null}
                    </th>
                  ))}
                  {totals.map((total) => (
                    <th
                      key={total.key}
                      scope="col"
                      data-align="right"
                      className="shadow-[inset_0_3px_0_var(--selected)]"
                    >
                      {total.label}
                      <span className="block text-[10px] font-normal text-muted-foreground">
                        {total.detail}
                      </span>
                    </th>
                  ))}
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const location = byCode.get(row.storeCode)!;
              return (
                <tr key={row.storeCode}>
                  {/* An ordinary cell, not a row header: the table's padding is set on body cells. */}
                  <td className="text-[12px] font-bold text-foreground">
                    {location.locationName}
                    <span className="block text-[10.5px] font-normal text-muted-foreground">
                      {row.storeCode}
                      {isCounting(location) ? "" : " · not counting"}
                    </span>
                  </td>
                  {view === "week" ? weekCells(row) : cells(row, row.storeCode)}
                </tr>
              );
            })}
            {/* The total is the last body row, so it takes the same padding and columns. */}
            {rows.length > 1 ? (
              <tr className="bg-surface-muted">
                <td className="text-[12px] font-black text-foreground">
                  All salons shown
                </td>
                {view === "week"
                  ? weekCells(sumRows(rows, monthly.months.length))
                  : cells(sumRows(rows, monthly.months.length), null)}
              </tr>
            ) : null}
          </tbody>
        </table>
      </ScrollTable>
    </section>
  );
}

/** The colour a month cell takes: at or over target, within 30% of it, or below. */
function band(count: number, target: number): "met" | "close" | "below" {
  if (count >= target) return "met";
  return count >= closeFrom(target) ? "close" : "below";
}

/** The first figure counted as close to target: 7 of 10. */
function closeFrom(target: number): number {
  return Math.max(1, Math.ceil(target * 0.7));
}

/** "Aug – Oct" for a run of `yyyy-mm`, with years when it crosses one. */
function span(months: readonly string[]): string {
  if (months.length === 0) return "none yet";
  const first = months[0];
  const last = months[months.length - 1];
  const crosses = first.slice(0, 4) !== last.slice(0, 4);
  if (first === last) return formatProgressMonth(first, true);
  return `${formatProgressMonth(first, crosses)} – ${formatProgressMonth(last, true)}`;
}

/** The rows on screen added up: the total follows the table, not the estate. Every figure is a real count. */
function sumRows(
  rows: readonly MonthlyProgressRow[],
  length: number,
): MonthlyProgressRow {
  const add = (pick: (row: MonthlyProgressRow) => number) =>
    rows.reduce((total, row) => total + pick(row), 0);
  return {
    storeCode: "all",
    months: Array.from({ length }, (_, position) =>
      add((row) => row.months[position]),
    ),
    beforeCounting: Array.from({ length }, (_, position) =>
      rows.some((row) => row.beforeCounting[position]),
    ),
    l3: add((row) => row.l3),
    l6: add((row) => row.l6),
    ytd: add((row) => row.ytd),
    weeks: Array.from({ length: rows[0]?.weeks?.length ?? 0 }, (_, position) =>
      add((row) => row.weeks?.[position] ?? 0),
    ),
    ...(rows.some((row) => row.removedAfterClose)
      ? {
          removedAfterClose: Array.from({ length }, (_, position) =>
            add((row) => row.removedAfterClose?.[position] ?? 0),
          ),
        }
      : {}),
  };
}
