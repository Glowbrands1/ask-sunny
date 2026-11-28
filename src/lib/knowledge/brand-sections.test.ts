import { describe, expect, it } from "vitest";

import { MULTI_BRAND_MANUAL_TITLES, POLICY_MANUAL_BRAND_SCOPE } from "@/lib/brand/knowledge";
import fixture from "@/test/fixtures/jba-manual-production-151.json";

import { isMultiBrandManual, readManualForBrand } from "./brand-sections";

/*
 * K1 (owner's review, 28 Nov 2026): Sunny's answers quoted other brands' lines of the shared JBA Policy Manual. The
 * production manual (all 151 rows, `jba-manual-production-151.json`) read as Sun Tan City: the company-wide sections,
 * the corporate office, "All Locations" and Sun Tan City's blocks are kept verbatim; the other brands' labelled blocks
 * and bullets are left out. Each expectation is about a real passage.
 */
type Row = { chunk_index: number; content: string; metadata?: { sections?: { heading: string }[] } | null };
const ordered = [...(fixture.chunks as Row[])].sort((a, b) => a.chunk_index - b.chunk_index);
const read = readManualForBrand(
  ordered.map((chunk) => ({ content: chunk.content, headings: (chunk.metadata?.sections ?? []).map((entry) => entry.heading) })),
  POLICY_MANUAL_BRAND_SCOPE,
);
const byIndex = new Map(ordered.map((chunk, position) => [chunk.chunk_index, read[position]!]));
const original = new Map(ordered.map((chunk) => [chunk.chunk_index, chunk.content]));

const OTHER_BRAND = /Buff City|\bBCS\b|Crunch/;

describe("reading the JBA manual as Sun Tan City (K1)", () => {
  it("names the multi-brand manual by its titles, in either form", () => {
    expect(isMultiBrandManual("JBA Policy Manual Edited 5.2025", MULTI_BRAND_MANUAL_TITLES)).toBe(true);
    expect(isMultiBrandManual("2025 JBA Policy Manual - Edited 5-2025", MULTI_BRAND_MANUAL_TITLES)).toBe(true);
    expect(isMultiBrandManual("ASK SUNNY Daily Stats Interpretation Framework", MULTI_BRAND_MANUAL_TITLES)).toBe(false);
  });

  it("keeps the corporate office and Sun Tan City holiday lists, drops the other brands' lists, keeps the holiday pay rule after them", () => {
    expect(byIndex.get(140)).toContain("The Corporate Office is closed on the below listed holidays.");
    expect(byIndex.get(141)).toContain("Sun Tan City is closed on the below listed holidays.");
    expect(byIndex.get(141)).toContain("The salons will be open on Memorial Day.");
    expect(byIndex.get(141)).not.toContain("Crunch Fitness is closed");
    expect(byIndex.get(142)).not.toMatch(/Buff City Soap is closed|o Easter/);
    // The paragraph after the last brand's list is the holiday section's, not that brand's.
    expect(byIndex.get(142)).toContain("hourly Employees will be paid 1.5 times their regular wage");
  });

  it("drops the other brands' dress codes, across the chunk boundary, and keeps Sun Tan City's", () => {
    expect(byIndex.get(48)).toBe("");
    expect(original.get(49)).toContain("Front Desk and Management’s pants");
    expect(byIndex.get(49)).not.toMatch(/Front Desk and Management’s pants|Any BCS Employee/);
    expect(byIndex.get(50)).not.toContain("Full length black or blue jean-colored pants are acceptable.");
    const all = read.join("\n");
    expect(all).toContain("Any STC Employee can wear any Branded top");
    expect(all).toContain("Any JBA franchise Branded top");
  });

  it("drops the other brands' IT contacts and bullets, and keeps the rest of each list", () => {
    expect(byIndex.get(82)).not.toMatch(/833\) 244-4848|buffcitysoap|888-622-6290|abcfinancial/);
    expect(byIndex.get(139)).toContain("Sun Tan City – February 1 and June 1");
    expect(byIndex.get(139)).not.toMatch(/November 1 and December 31|January 1 and February 28/);
    expect(byIndex.get(143)).toContain("Sun Tan City: Unlimited all access tanning");
    expect(byIndex.get(143)).not.toMatch(/bath bomb|gym membership/);
  });

  it("keeps the sections the manual marks for Sun Tan City (Buddy Passes, client tanning)", () => {
    const all = read.join("\n");
    expect(all).toContain("Buddy Passes (Sun Tan City Employees ONLY)");
    expect(byIndex.get(158)).toContain("Protecting the Client from Overexposing");
  });

  it("leaves no other brand's rule anywhere; only company-wide lines that list every brand may name them", () => {
    for (const line of read.join("\n").split("\n")) {
      if (!OTHER_BRAND.test(line)) continue;
      expect(line).toMatch(/City, Crunch Fitness, and Buff City Soap|STC & Crunch ONLY|City or Crunch Fitness’s locations/);
    }
  });

  it("a chunk read on its own starts in the brand block its stored section names", () => {
    const [alone] = readManualForBrand(
      [{ content: "o Thanksgiving Day\no Christmas Day", headings: [] }],
      POLICY_MANUAL_BRAND_SCOPE,
      { startsInSection: "Crunch Fitness" },
    );
    expect(alone).toBe("");
  });
});
