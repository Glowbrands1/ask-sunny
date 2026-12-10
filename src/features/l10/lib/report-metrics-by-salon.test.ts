import { describe, expect, it } from "vitest";
import { metricsSection } from "./report";
import type { ScorecardRow } from "./types";

// Port from the Leadership Hub. Pau, 7 Dec 2026: "these are set up by location, we wouldnt need the DM name". The
// printed report of an STC SD L10 was one table headed by the DM. Now one table per salon, District first, salons
// sorted by name, whatever the spacing or case (QA, 7 Dec 2026). Invented DM name.
const row = (metric: string, extra: Partial<ScorecardRow> = {}): ScorecardRow => ({ id: metric, metric, owner: "Bo Lark", goal: "≥ 1", goalValue: 1, higherIsBetter: true, format: "number", weeks: [2], ...extra });

describe("report metrics on a salon scorecard", () => {
  it("one table per salon, District first, salons sorted, the metric without the salon, never the DM's name", () => {
    const m = metricsSection(
      { weekEndings: ["11/01/2026"], scorecard: [row("Manhattan · PPTA"), row("District PTA"), row("lincoln o street ·PPTA"), row("Club Close", { salon: "Lincoln O Street" })] },
      13,
      ["Manhattan", "Lincoln O Street"],
    );
    expect(m.owners.map((o) => [o.owner, o.rows.map((r) => r.metric)])).toEqual([
      ["District", ["District PTA"]],
      ["Lincoln O Street", ["PPTA", "Club Close"]],
      ["Manhattan", ["PPTA"]],
    ]);
    expect(JSON.stringify(m)).not.toMatch(/Bo Lark/);
  });

  it("other meetings still have one table per owner", () => {
    expect(metricsSection({ weekEndings: ["11/01/2026"], scorecard: [row("Manhattan · PPTA")] }).owners.map((o) => o.owner)).toEqual(["Bo Lark"]);
  });
});
