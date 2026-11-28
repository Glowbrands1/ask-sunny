import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/server", () => ({
  getSupabaseAdmin: () => {
    throw new Error("offline");
  },
}));

import fixture from "@/test/fixtures/jba-manual-production-151.json";

import { brandReadingOf, readRowsForBrand } from "./brand-rows";

/* K1: retrieved rows of the shared manual reach an answer as Sun Tan City reads them. */
type Row = { chunk_index: number; content: string; section: string | null; page: number | null; locator: string; metadata?: { sections?: { heading: string }[] } | null };
const chunks = [...(fixture.chunks as Row[])].sort((a, b) => a.chunk_index - b.chunk_index);
const MANUAL = "JBA Policy Manual Edited 5.2025";
const asRow = (chunk: Row, title = MANUAL) => ({
  chunk_id: `c-${chunk.chunk_index}`,
  document_id: "doc-manual",
  document_title: title,
  category: "policies_compliance",
  locator: chunk.locator,
  page: chunk.page,
  section: chunk.section,
  content: chunk.content,
  similarity: 0.8,
});
const at = (index: number) => chunks.find((chunk) => chunk.chunk_index === index)!;
const reading = brandReadingOf(chunks.map((chunk) => ({ id: `c-${chunk.chunk_index}`, content: chunk.content, headings: (chunk.metadata?.sections ?? []).map((entry) => entry.heading) })));

describe("readRowsForBrand (K1)", () => {
  it("reads a manual row with the whole manual, and drops a row with nothing left", async () => {
    const rows = await readRowsForBrand([asRow(at(141)), asRow(at(48)), asRow(at(49))], async () => reading);
    // Chunk 49 opens inside the other brand's pants list ("Pants" is a dress-code item): only the whole manual knows it.
    expect(rows.map((row) => row.chunk_id)).toEqual(["c-141"]);
    expect(rows[0]!.content).toContain("Sun Tan City is closed on the below listed holidays.");
    expect(rows[0]!.content).not.toContain("Crunch Fitness is closed");
  });

  it("reads a row on its own when its manual cannot be read (never passed on unread)", async () => {
    const rows = await readRowsForBrand([asRow(at(142)), asRow(at(82))]);
    expect(rows.map((row) => row.content).join("\n")).not.toMatch(/Buff City Soap is closed|244-4848|abcfinancial/);
    expect(rows[0]!.content).toContain("1.5 times their regular wage");
    // Chunk 142's stored section is another brand's label; what is kept is the holiday section's, so it names no brand.
    expect(at(142).section).toBe("Buff City Soap");
    expect(rows[0]!.section).toBeNull();
    expect(rows[0]!.locator).toBe("Page 43");
  });

  it("reads on its own a row whose text is not the stored chunk's (a row a caller already cut)", async () => {
    const cut = { ...asRow(at(141)), content: "Crunch Fitness:\nCrunch Fitness is closed on the below listed holidays.\no Christmas Day" };
    expect(await readRowsForBrand([cut], async () => reading)).toEqual([]);
  });

  it("leaves another document's rows untouched", async () => {
    const other = { ...asRow(at(141), "ASK SUNNY Daily Stats Interpretation Framework"), document_id: "doc-other" };
    const load = vi.fn(async () => reading);
    expect(await readRowsForBrand([other], load)).toEqual([other]);
    expect(load).not.toHaveBeenCalled();
  });
});
