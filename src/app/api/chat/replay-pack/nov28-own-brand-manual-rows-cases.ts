import { expect, vi } from "vitest";

import fixture from "@/test/fixtures/jba-manual-production-151.json";

import { KEARNEY, STAFF, type ReplayCase, type ReplayContext } from "./cases";
import { loopStandIn, type LoopDecision } from "./loop-stand-in";

/**
 * ============================================================================
 * THE SHARED MANUAL'S OTHER BRANDS NEVER REACH AN ANSWER (K1 and K2, owner's review, 28 Nov 2026)
 * ============================================================================
 *
 * The owner's review: in six weeks, seven Sunny answers mentioned Crunch or Buff City content. Knowledge retrieval did
 * not read the JBA Policy Manual by brand: a retrieved chunk reached the model whole, so a holiday question was answered
 * with every brand's holiday list, an IT question with every brand's help line. On the agent loop, "only this company's
 * brand" was a rules-book line only. Retrieval and search_knowledge now hand the manual on as Sun Tan City reads it.
 * The manager's question is invented (the review counted the answers; their chats are not quoted); the manual rows are
 * production's (`jba-manual-production-151.json`). No person is named.
 */
const REPORT = "Owner's review (28 Nov 2026): 7 Sunny answers in the last 6 weeks mentioned Crunch or Buff City content from the JBA Policy Manual";
const SAID = "what holidays are we closed and do we get paid for them?";

type Row = { chunk_index: number; content: string; section: string | null; page: number | null; locator: string };
const row = (index: number) => {
  const chunk = (fixture.chunks as Row[]).find((entry) => entry.chunk_index === index)!;
  return {
    chunk_id: `jba-${index}`,
    document_id: "doc-manual",
    document_title: "2025 JBA Policy Manual - Edited 5-2025",
    category: "policies_compliance",
    locator: chunk.locator,
    page: chunk.page,
    section: chunk.section,
    content: chunk.content,
    similarity: 0.81,
  };
};
/* What retrieval returns for a holiday question: the corporate office's, Sun Tan City's, then the other brands' lists. */
const HOLIDAY_ROWS = [row(140), row(141), row(142)];
const OTHER_BRANDS = /Crunch|Buff City|\bBCS\b/;

function setUp(t: ReplayContext) {
  vi.setSystemTime(new Date("2026-11-28T16:00:00Z"));
  t.directory([...STAFF]);
  t.as("salon_director", KEARNEY);
  t.knowledgeHas!(HOLIDAY_ROWS);
}

export const NOV28_OWN_BRAND_MANUAL_ROWS_CASES: ReplayCase[] = [
  {
    id: "nov28-loop-search-knowledge-never-another-brands-holidays",
    title: `Standard mode (the agent loop), "${SAID}": search_knowledge's passages carry Sun Tan City's and the corporate office's lists and the holiday pay rule, never another brand's`,
    report: REPORT,
    status: "fixed",
    async run(t) {
      if (!t.loopOn?.()) throw new Error("the loop is off");
      setUp(t);
      let seen = "";
      t.loopModel!(loopStandIn((view): LoopDecision => {
        const found = view.results.find((result) => result.tool === "search_knowledge");
        if (!found) return { tool: "search_knowledge", input: { query: "holidays closed holiday pay" } };
        seen = JSON.stringify(found.output);
        return { text: "Sun Tan City salons are closed on New Years Day, Independence Day, Thanksgiving, Christmas and Easter." };
      }));
      await t.thread().say(SAID);
      expect(seen, "search_knowledge ran").not.toBe("");
      expect(seen).toContain("Sun Tan City is closed on the below listed holidays.");
      expect(seen).toContain("1.5 times their regular wage");
      expect(seen.match(new RegExp(OTHER_BRANDS.source, "g")) ?? [], "another brand reached the model").toEqual([]);
    },
  },
  {
    id: "nov28-detailed-retrieval-never-another-brands-holidays",
    title: `Detailed mode (today's chat path), "${SAID}": the grounding the model is given holds no other brand's holiday list`,
    report: REPORT,
    status: "fixed",
    async run(t) {
      setUp(t);
      t.modelSays("Sun Tan City salons are closed on New Years Day, Independence Day, Thanksgiving, Christmas and Easter. [S2]");
      await t.thread().say(SAID, undefined, { mode: "detailed" });
      const grounding = t.lastGrounding!();
      expect(grounding).toContain("Sun Tan City is closed on the below listed holidays.");
      expect(grounding).not.toMatch(/Crunch Fitness is closed|Buff City Soap is closed/);
    },
  },
];
