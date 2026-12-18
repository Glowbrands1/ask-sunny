import { afterEach, describe, expect, it, vi } from "vitest";

import production from "@/test/fixtures/jba-manual-production-151.json";

import { accountPassage } from "./account-passage";
import type { ManualChunk } from "./official-policy-manual";
import { findManualSection, manualSectionHeadings } from "./official-policy-manual";
import { sectionWording } from "./policy-citation";
import { cardSectionQuote, SECTION_QUOTE_CHARS, sectionQuote, wholeSectionText } from "./section-quote";

/*
 * A Salon Director's note to HR on a Corrective Action (16 Dec 2026), word for word: "Policy was cut off by ask sunny, I
 * copy and pasted." Her chat (people invented): "Can you create a deep clean CA for Remy Calder", then "Policy would be
 * standards of conduct. On 12/01/2026 Salon Director, Dana Kessler, assigned Remy Calder room 14 for her deep clean. Remy
 * failed to complete the deep clean by 12/15/2026." The pinned manual is production's own rows (Standards of Conduct is
 * chunks 36-39 of `jba-manual-production-151.json`; its heading's chunk ends after the list's first item).
 */

type Row = (typeof production.chunks)[number];
const CHUNKS: ManualChunk[] = production.chunks.map((row: Row) => ({
  chunkIndex: row.chunk_index,
  page: row.page,
  printedPage: row.metadata.printedPage,
  section: row.section,
  sections: row.metadata.sections,
  content: row.content,
}));
const CONDUCT = { heading: "Standards of Conduct", page: 12, chunkIndex: 36, foundBy: "heading" } as const;
const ACCOUNT = "On 12/01/2026, Salon Director Dana Kessler assigned Remy room 14 for her deep clean. Remy failed to complete the deep clean by 12/15/2026.";
const NAME = "Remy Calder";

const OPENING = /^The Company expects Employees to follow rules of conduct/;
const CLOSING = /Employment with The Company is at the mutual consent of The Company and the employee,\s+and either party may terminate that relationship at any time, with or without cause\.$/;

afterEach(() => vi.unstubAllEnvs());

describe("Direct policy for the Standards of Conduct, flag off (the manager's report)", () => {
  it("sectionWording stops after the list's first item", () => {
    vi.stubEnv("POLICY_SECTION_WHOLE_ENABLED", "false");
    const quoted = sectionWording(CHUNKS, CONDUCT as never);
    expect(quoted).toMatch(/o Failing to follow the policies and procedures of The Company$/);
    expect(quoted).not.toMatch(CLOSING);
  });

  it("a loop card's Create quoted one bullet and none of the rule", () => {
    expect(accountPassage(CHUNKS, CONDUCT, ACCOUNT, NAME)).toBe("o Insubordination -the refusal to follow the directions of the manager.");
  });
});

describe("POLICY_SECTION_WHOLE_ENABLED on", () => {
  it("reads the section through chunks 36-39, overlap removed, up to Disciplinary Action", () => {
    const text = wholeSectionText(CHUNKS, CONDUCT)!;
    expect(text).toMatch(OPENING);
    expect(text).toMatch(CLOSING);
    expect(text).not.toMatch(/Disciplinary Action|P a g e/);
    expect(text.match(/o Insubordination/g)).toHaveLength(1);
    expect(text.match(/o Fighting or threatening violence/g)).toHaveLength(1);
  });

  it("the loop card's Create quotes the whole section: opening rule, every item, closing sentence", () => {
    // Was "the items that fit" in 1,200 characters, with "…" between them. The cap is now above every section of the
    // manual (QA, 18 Dec 2026: "make sure policy doesnt get cut off"), so the 3,580-character Standards of Conduct is
    // quoted whole and the unrelated items are in it too.
    const quoted = cardSectionQuote(CHUNKS, CONDUCT, ACCOUNT, NAME)!;
    expect(quoted).toBe(wholeSectionText(CHUNKS, CONDUCT));
    expect(quoted).toMatch(OPENING);
    expect(quoted).toContain("o Failing to follow the policies and procedures of The Company");
    expect(quoted).toContain("o Insubordination -the refusal to follow the directions of the manager.");
    expect(quoted).toContain("o Fighting or threatening violence");
    expect(quoted).toMatch(CLOSING);
    expect(quoted).not.toContain("…");
  });

  it("sectionWording never ends inside the list", () => {
    vi.stubEnv("POLICY_SECTION_WHOLE_ENABLED", "true");
    const quoted = sectionWording(CHUNKS, CONDUCT as never);
    expect(quoted).toMatch(OPENING);
    expect(quoted).toContain("o Failing to follow the policies and procedures of The Company");
    expect(quoted).toMatch(CLOSING);
    expect(quoted.length).toBeLessThanOrEqual(SECTION_QUOTE_CHARS);
  });

  it("every word is the manual's: each quoted line is in the section", () => {
    const text = wholeSectionText(CHUNKS, CONDUCT)!.replace(/\s+/g, " ");
    for (const line of cardSectionQuote(CHUNKS, CONDUCT, ACCOUNT, NAME)!.split("\n")) {
      if (line === "…") continue;
      expect(text).toContain(line.replace(/\s+/g, " ").trim());
    }
  });

  it("control: a section that fits is quoted whole", () => {
    expect(sectionQuote("Keep a neat, clean, professional appearance.")).toBe("Keep a neat, clean, professional appearance.");
  });

  it("control: a heading printed as a list title keeps accountPassage", () => {
    const dress = CHUNKS.find((chunk) => /All Locations Dress Code:/.test(chunk.content))!;
    expect(cardSectionQuote(CHUNKS, { heading: "All Locations Dress Code", chunkIndex: dress.chunkIndex }, "wearing a mini skirt", NAME)).toBeNull();
  });
});

describe("POLICY_SECTION_WHOLE_ENABLED on: a list with no closing sentence", () => {
  it("Attendance's last item, wrapped onto \"Seminar/Webinar Attendance section)\", is not read as a closing sentence", () => {
    const attendance = CHUNKS.find((chunk) => /^Attendance\n/.test(chunk.content))!;
    const quoted = cardSectionQuote(CHUNKS, { heading: "Attendance", chunkIndex: attendance.chunkIndex }, "Remy was 30 minutes late for her shift", NAME)!;
    expect(quoted).toMatch(/^It is the responsibility of each employee to know his or her work schedule/);
    expect(quoted).toMatch(/o If an employee is going to be tardy or absent/);
    expect(quoted).not.toMatch(/\n…\nSeminar\/Webinar Attendance section\)$/);
    expect(quoted.length).toBeLessThanOrEqual(SECTION_QUOTE_CHARS);
  });
});

describe("POLICY_SECTION_WHOLE_ENABLED on: an older indexed manual with only each chunk's `section` label", () => {
  /* Codex review (18 Dec 2026): with no `sections` list, Late Opening ran on into Texting and the Dress Code. */
  const LABELLED_ONLY: ManualChunk[] = CHUNKS.map((chunk) => ({ ...chunk, sections: undefined }));

  it("Late Opening stops where Texting as General Work communications starts", () => {
    const lateOpening = LABELLED_ONLY.find((chunk) => chunk.section === "Late Opening")!;
    const text = wholeSectionText(LABELLED_ONLY, { heading: "Late Opening", chunkIndex: lateOpening.chunkIndex })!;
    expect(text).toMatch(/^When an employee assigned to open a location is unable to open/);
    expect(text).not.toMatch(/Texting|Dress Code/);
  });

  it("the Standards of Conduct still runs through its labelled continuation chunks", () => {
    const text = wholeSectionText(LABELLED_ONLY, CONDUCT)!;
    expect(text).toMatch(OPENING);
    expect(text).toMatch(CLOSING);
    expect(text).not.toMatch(/Disciplinary Action/);
  });
});

describe("POLICY_SECTION_WHOLE_ENABLED on: Codex review (18 Dec 2026)", () => {
  it("a chunk with neither a `sections` list nor a `section` label ends the section (Attendance never runs into Late Opening)", () => {
    const BARE: ManualChunk[] = CHUNKS.map((chunk) => ({ ...chunk, sections: undefined, section: null }));
    const attendance = BARE.find((chunk) => /^Attendance\n/.test(chunk.content))!;
    const text = wholeSectionText(BARE, { heading: "Attendance", chunkIndex: attendance.chunkIndex })!;
    expect(text).toMatch(/^It is the responsibility of each employee/);
    expect(text).not.toMatch(/reimburse|Late Opening/);
  });

  it("Harassment, the manual's longest section, is quoted whole on a loop card", () => {
    // Was null (left to accountPassage) when the cap was 1,200: the list did not fit. At 3,790 characters it now fits.
    const harassment = CHUNKS.find((chunk) => /^Sexual and Other Forms of Harassment\n/.test(chunk.content))!;
    const section = { heading: "Sexual and Other Forms of Harassment", chunkIndex: harassment.chunkIndex };
    const quoted = cardSectionQuote(CHUNKS, section, "Remy engaged in hostile physical conduct", NAME)!;
    expect(quoted).toBe(wholeSectionText(CHUNKS, section));
    expect(quoted.length).toBeGreaterThan(3500);
  });
});

describe("POLICY_SECTION_WHOLE_ENABLED on: no section of production's manual is cut off (QA, 18 Dec 2026)", () => {
  /* QA, after the merge: "go ahead and test it make sure policy doesnt get cut off". Every heading of the manual. */
  const SECTIONS = manualSectionHeadings(CHUNKS)
    .map((heading) => findManualSection(CHUNKS, [heading]))
    .filter((section): section is NonNullable<typeof section> => section !== null)
    .filter((section) => (wholeSectionText(CHUNKS, section) ?? "").length > 0);

  it("reads dozens of sections, the long ones among them", () => {
    expect(SECTIONS.length).toBeGreaterThan(100);
    expect(SECTIONS.some((section) => wholeSectionText(CHUNKS, section)!.length > 3000)).toBe(true);
  });

  it("sectionWording quotes every section whole", () => {
    vi.stubEnv("POLICY_SECTION_WHOLE_ENABLED", "true");
    const cut = SECTIONS.filter((section) => sectionWording(CHUNKS, section).replace(/\s+/g, " ").trim() !== wholeSectionText(CHUNKS, section)!.replace(/\s+/g, " ").trim());
    expect(cut.map((section) => section.heading)).toEqual([]);
  });

  it("a loop card's Create quotes every section it answers whole", () => {
    const cut = SECTIONS.filter((section) => {
      const quoted = cardSectionQuote(CHUNKS, section, ACCOUNT, NAME);
      return quoted !== null && quoted !== wholeSectionText(CHUNKS, section);
    });
    expect(cut.map((section) => section.heading)).toEqual([]);
  });

  it("flag off, as before: long sections are still cut (what the flag fixes)", () => {
    vi.stubEnv("POLICY_SECTION_WHOLE_ENABLED", "false");
    const cut = SECTIONS.filter((section) => sectionWording(CHUNKS, section).replace(/\s+/g, " ").trim() !== wholeSectionText(CHUNKS, section)!.replace(/\s+/g, " ").trim());
    expect(cut.map((section) => section.heading)).toContain("Standards of Conduct");
  });
});
