// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

import { EMPTY_REVIEW_FILTERS } from "@/lib/reviews/filters";
import { monthlyProgress } from "@/lib/reviews/monthly-progress";
import type { LocationRollup } from "@/lib/reviews/types";

import { ReviewsMonthlyTable } from "./reviews-monthly-table";

/** "yeah per month pls last 3 mos last 6 mos and YTD" — Nov 19 2026. */
afterEach(cleanup);

const salon = (storeCode: string, name: string, counting = true) =>
  ({
    storeCode,
    locationName: name,
    anchorReviewId: counting ? "anchor" : null,
  }) as unknown as LocationRollup;

describe("the month-by-month table", () => {
  const monthly = monthlyProgress(
    [
      { id: "1", store_code: "TX001", counted_at: "2026-08-15T17:00:00Z" },
      { id: "2", store_code: "TX001", counted_at: "2026-10-15T17:00:00Z" },
      { id: "3", store_code: "TX001", counted_at: "2026-11-15T17:00:00Z" },
      { id: "4", store_code: "TX002", counted_at: "2026-10-15T17:00:00Z" },
    ],
    ["TX001", "TX002"],
    "2026-11-19",
  );

  it("shows each month, then L3, L6 and YTD totals that open their reviews", () => {
    render(
      <ReviewsMonthlyTable
        monthly={monthly}
        locations={[salon("TX001", "Lakeview Glow"), salon("TX002", "Brookside Sun")]}
        filters={EMPTY_REVIEW_FILTERS}
        target={10}
      />,
    );
    const table = screen.getByRole("table", { name: "Qualifying reviews by month" });
    const headers = within(table).getAllByRole("columnheader").map((th) => th.textContent);
    /* CHANGED ON PURPOSE (Pau, 18 Dec 2026: "can we do recent months first ... im looking at january 2026 and its december"): newest month first, the year on it. */
    expect(headers[1]).toBe("Nov 2026to date");
    expect(headers[2]).toBe("Oct");
    expect(headers.at(-4)).toBe("Jan");
    expect(headers.slice(-3)).toEqual(["L3Aug – Oct 2026", "L6May – Oct 2026", "YTDJan – Nov 2026, to date"]);

    const row = within(table).getByRole("row", { name: /Lakeview Glow/ });
    const links = within(row).getAllByRole("link");
    expect(links.map((link) => link.textContent)).toEqual(["2", "2", "3"]);
    expect(links[0].getAttribute("href")).toBe(
      "/reviews?tab=reviews&week=3months&store=TX001&qualifying=yes#review-feed",
    );
    expect(links[2].getAttribute("href")).toContain("week=ytd");

    const footer = within(table).getByRole("row", { name: /All salons shown/ });
    expect(within(footer).getAllByRole("link").map((link) => link.textContent)).toEqual(["3", "3", "4"]);
  });

  /*
   * CHANGED ON PURPOSE (Nov 19 2026, "its 0 … also backfill"): a salon that is
   * not counting used to show dashes. Its months now show the reviews Google
   * dates to them, underlined as before counting, and it is in the total.
   */
  it("a salon that is not counting shows the reviews Google dates to each month, marked as before counting", () => {
    const withBefore = monthlyProgress(
      [{ id: "1", store_code: "TX001", counted_at: "2026-10-15T17:00:00Z" }],
      ["TX001", "TX002"],
      "2026-11-19",
      {
        posted: [{ id: "9", store_code: "TX002", google_absolute_date: "2026-09-10T17:00:00Z", google_estimated_at: null }],
        countingFrom: new Map([["TX001", "2026-10-01T05:00:00Z"], ["TX002", null]]),
      },
    );
    render(
      <ReviewsMonthlyTable
        monthly={withBefore}
        locations={[salon("TX001", "Lakeview Glow"), salon("TX002", "Brookside Sun", false)]}
        filters={EMPTY_REVIEW_FILTERS}
        target={10}
      />,
    );
    const row = screen.getByRole("row", { name: /Brookside Sun/ });
    expect(row.textContent).toContain("not counting");
    expect(within(row).getAllByTitle(/before the salon started counting/)).toHaveLength(11);
    expect(within(row).getAllByRole("link").map((link) => link.textContent)).toEqual(["1", "1", "1"]);
    const footer = screen.getByRole("row", { name: /All salons shown/ });
    expect(within(footer).getAllByRole("link").map((link) => link.textContent)).toEqual(["2", "2", "2"]);
  });

  /*
   * "for sunny its not aligned pls fix" (Nov 19 2026): the salon names were row
   * headers and the total sat in a <tfoot>, neither of which the table's styles
   * pad, so the names hugged the edge and the total row's figures slid left of
   * their columns. Both are ordinary body cells now.
   */
  it("lines up: salon names and the total row are body cells, one per column", () => {
    render(
      <ReviewsMonthlyTable
        monthly={monthly}
        locations={[salon("TX001", "Lakeview Glow"), salon("TX002", "Brookside Sun")]}
        filters={EMPTY_REVIEW_FILTERS}
        target={10}
      />,
    );
    const table = screen.getByRole("table", { name: "Qualifying reviews by month" });
    expect(table.querySelector("tfoot")).toBeNull();
    expect(table.querySelectorAll("tbody th")).toHaveLength(0);
    const columns = table.querySelectorAll("thead th").length;
    for (const tr of table.querySelectorAll("tbody tr")) {
      expect(tr.querySelectorAll("td")).toHaveLength(columns);
    }
  });

  /*
   * GOOGLE_REVIEWS_CLOSED_MONTH_CHANGES_ENABLED (two District Managers and a Regional Director, 10 Dec 2026: "the Ask
   * Sunny screenshot showed all salons at 10+ November Google reviews, but several finished below the minimum"). A
   * closed month's figure says how many reviews counted in it Google removed after it ended, with a legend line. Off
   * (no removed rows), the table is as before.
   */
  it("a closed month shows what Google removed after it ended, next to the figure, with a legend line", () => {
    const counted = Array.from({ length: 6 }, (_, i) => ({ id: `n${i}`, store_code: "TX001", counted_at: `2026-11-0${i + 2}T18:00:00Z` }));
    const removed = Array.from({ length: 5 }, (_, i) => ({ id: `b${i}`, store_code: "TX001", counted_at: "2026-11-19T10:02:00Z", removed_from_google_at: "2026-12-05T12:10:00Z" }));
    const view = (progress: ReturnType<typeof monthlyProgress>) =>
      render(
        <ReviewsMonthlyTable
          monthly={progress}
          locations={[salon("TX001", "Lakeview Glow"), salon("TX002", "Brookside Sun")]}
          filters={EMPTY_REVIEW_FILTERS}
          target={10}
        />,
      );

    const off = view(monthlyProgress(counted, ["TX001", "TX002"], "2026-12-10"));
    expect(off.container.textContent).not.toMatch(/removed by Google/i);
    cleanup();

    view(monthlyProgress(counted, ["TX001", "TX002"], "2026-12-10", undefined, { removed }));
    const table = screen.getByRole("table", { name: "Qualifying reviews by month" });
    const nov = [...table.querySelectorAll("thead th")].findIndex((th) => th.textContent === "Nov");
    const row = within(table).getByRole("row", { name: /Lakeview Glow/ });
    /*
     * Changed on purpose (Pau, 18 Dec 2026: "make it easy in the eyes"): the removal is now a red "5 removed" beside the
     * figure, with the same words in its tooltip and for screen readers, instead of a line under it.
     */
    const cell = row.querySelectorAll("td")[nov]!;
    expect(cell.textContent).toBe("65 removed5 removed by Google after Nov 30");
    expect(cell.querySelector('[title="5 removed by Google after Nov 30"]')).toBeTruthy();
    const total = within(table).getByRole("row", { name: /All salons shown/ });
    expect(total.querySelectorAll("td")[nov]!.textContent).toBe("65 removed5 removed by Google after Nov 30");
    expect(screen.getByText(/Google took it down after the month closed. The number already leaves it out./)).toBeTruthy();
  });

  /*
   * GOOGLE_REVIEWS_CLOSE_BUFFER_ENABLED (managers, 11 and 18 Dec 2026: "a 1–2 day buffer / month-end close sync"). On
   * 2 Dec November is not final yet: its column says "Closing — final on Dec 3". Off, the header is as before.
   */
  it("inside the close buffer, the month before says it is closing and when it becomes final", () => {
    const counted = [{ id: "n1", store_code: "TX001", counted_at: "2026-11-10T18:00:00Z" }];
    const view = (progress: ReturnType<typeof monthlyProgress>) =>
      render(<ReviewsMonthlyTable monthly={progress} locations={[salon("TX001", "Lakeview Glow")]} filters={EMPTY_REVIEW_FILTERS} target={10} />);
    const headers = () => within(screen.getByRole("table", { name: "Qualifying reviews by month" })).getAllByRole("columnheader").map((th) => th.textContent);

    view(monthlyProgress(counted, ["TX001"], "2026-12-02"));
    expect(headers()[2]).toBe("Nov");
    cleanup();

    const closing = { month: "2026-11", finalOn: "2026-12-03", closesAt: "2026-12-03T06:00:00.000Z", state: "closing" as const };
    view(monthlyProgress(counted, ["TX001"], "2026-12-02", undefined, undefined, { days: 2, closing }));
    expect(headers()[2]).toBe("NovClosing — final on Dec 3");
    cleanup();

    view(monthlyProgress(counted, ["TX001"], "2026-12-04", undefined, undefined, { days: 2, closing: { ...closing, state: "awaiting_sync" } }));
    expect(headers()[2]).toBe("NovClosing — final once the closing sync runs");
  });

  it("one look: green at or over target, yellow when close, plain below, and a key that says so (Pau, 18 Dec 2026)", () => {
    const counted = [
      ...Array.from({ length: 10 }, (_, i) => ({ id: `a${i}`, store_code: "TX001", counted_at: `2026-11-${String(2 + i).padStart(2, "0")}T18:00:00Z` })),
      ...Array.from({ length: 8 }, (_, i) => ({ id: `b${i}`, store_code: "TX002", counted_at: `2026-11-${String(2 + i).padStart(2, "0")}T18:00:00Z` })),
    ];
    render(
      <ReviewsMonthlyTable
        monthly={monthlyProgress(counted, ["TX001", "TX002", "TX003"], "2026-12-10")}
        locations={[salon("TX001", "Lakeview Glow"), salon("TX002", "Brookside Sun"), salon("TX003", "Cedar Point")]}
        filters={EMPTY_REVIEW_FILTERS}
        target={10}
      />,
    );
    const table = screen.getByRole("table", { name: "Qualifying reviews by month" });
    const nov = [...table.querySelectorAll("thead th")].findIndex((th) => th.textContent === "Nov");
    const bandOf = (name: RegExp) => within(table).getByRole("row", { name }).querySelectorAll("td")[nov]!.querySelector("[data-band]")!.getAttribute("data-band");
    expect(bandOf(/Lakeview Glow/)).toBe("met");
    expect(bandOf(/Brookside Sun/)).toBe("close");
    expect(bandOf(/Cedar Point/)).toBe("below");
    expect(bandOf(/All salons shown/)).toBe("total");
    /* Pau, 18 Dec 2026: "green bubble looks weird can just the font number be green". Coloured figures, no fill. */
    const cellOf = (name: RegExp) => within(table).getByRole("row", { name }).querySelectorAll("td")[nov]!.querySelector("[data-band]")!;
    expect(cellOf(/Lakeview Glow/).className).toContain("text-status-outperforming");
    expect(cellOf(/Brookside Sun/).className).toContain("text-status-attention");
    for (const name of [/Lakeview Glow/, /Brookside Sun/]) expect(cellOf(name).className).not.toMatch(/\bbg-/);
    const key = screen.getByRole("list", { name: "Key" });
    expect(key.textContent).toContain("10+Target met");
    expect(key.textContent).toContain("7–9Close");
    expect(key.textContent).toContain("0–6Below");
  });

  it('Pau, 18 Dec 2026 ("i need to see totals for the week then the month … maybe a picklist"): a picklist switches to weekly totals', () => {
    const counted = [
      { id: "w1", store_code: "TX001", counted_at: "2026-12-14T18:00:00Z" },
      { id: "w2", store_code: "TX001", counted_at: "2026-12-15T18:00:00Z" },
      { id: "w3", store_code: "TX001", counted_at: "2026-12-08T18:00:00Z" },
      { id: "w4", store_code: "TX002", counted_at: "2026-12-16T18:00:00Z" },
    ];
    render(
      <ReviewsMonthlyTable
        monthly={monthlyProgress(counted, ["TX001", "TX002"], "2026-12-18")}
        locations={[salon("TX001", "Lakeview Glow"), salon("TX002", "Brookside Sun")]}
        filters={EMPTY_REVIEW_FILTERS}
        target={10}
      />,
    );
    expect(screen.getByRole("table", { name: "Qualifying reviews by month" })).toBeTruthy();
    fireEvent.change(screen.getByRole("combobox", { name: /Show totals/ }), { target: { value: "week" } });
    const table = screen.getByRole("table", { name: "Qualifying reviews by week" });
    const heads = [...table.querySelectorAll("thead th")].map((th) => th.textContent);
    /* Newest week first (Pau, 18 Dec 2026: "recent months first and the later just go inside"). */
    expect(heads[1]).toBe("Dec 13to date");
    expect(heads[2]).toBe("Dec 6");
    expect(heads.at(-1)).toBe("Total13 weeks");
    const cellsOf = (name: RegExp) => {
      const tds = [...within(table).getByRole("row", { name }).querySelectorAll("td")].map((td) => td.textContent);
      return [tds[1], tds[2], tds.at(-1)];
    };
    expect(cellsOf(/Lakeview Glow/)).toEqual(["2", "1", "3"]);
    expect(cellsOf(/Brookside Sun/)).toEqual(["1", "0", "1"]);
    expect(cellsOf(/All salons shown/)).toEqual(["3", "1", "4"]);
  });

  it('Pau, 18 Dec 2026 ("can we highlight the current to date?"): the current month and week are marked down their whole column', () => {
    render(
      <ReviewsMonthlyTable
        monthly={monthly}
        locations={[salon("TX001", "Lakeview Glow"), salon("TX002", "Brookside Sun")]}
        filters={EMPTY_REVIEW_FILTERS}
        target={10}
      />,
    );
    const table = screen.getByRole("table", { name: "Qualifying reviews by month" });
    const current = [...table.querySelectorAll("[data-current]")];
    /* The heading and one cell per salon and the total row: Nov, the month to date. */
    expect(current.map((node) => node.tagName)).toEqual(["TH", "TD", "TD", "TD"]);
    expect(current[0].textContent).toBe("Nov 2026to date");
    for (const node of current) expect(node.className).toContain("var(--selected)");

    fireEvent.change(screen.getByRole("combobox", { name: /Show totals/ }), { target: { value: "week" } });
    const weeks = screen.getByRole("table", { name: "Qualifying reviews by week" });
    const currentWeek = [...weeks.querySelectorAll("[data-current]")];
    expect(currentWeek).toHaveLength(4);
    expect(currentWeek[0].textContent).toContain("to date");
  });

  it("says so when the figures could not be loaded", () => {
    render(<ReviewsMonthlyTable monthly={null} locations={[]} filters={EMPTY_REVIEW_FILTERS} target={10} />);
    expect(screen.getByText(/could not be loaded/)).toBeTruthy();
  });
});
