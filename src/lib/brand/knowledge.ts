import type { ManualBrandScope } from "@/lib/knowledge/brand-sections";

/**
 * This company's knowledge settings that name brands. The mechanism that
 * reads them is generic (`lib/knowledge/excerpt-brand-filter.ts`); the names
 * are company content and live here, beside `ACTIVE_BRAND`.
 */

/**
 * The sibling company's brand, as a source excerpt must never show it
 * (EXCERPT_BRAND_FILTER_ENABLED). Regular expression SOURCES. Crunch is not
 * listed: it is a JB & Associates brand, and its sections are already left
 * out of the full manual.
 */
export const EXCERPT_HIDDEN_BRANDS: readonly string[] = [String.raw`Buff\s+City(?:\s+Soap)?`, String.raw`BCS`];

/*
 * ============================================================================
 * THE JBA POLICY MANUAL, READ AS SUN TAN CITY (K1, owner's review, 28 Nov 2026)
 * ============================================================================
 *
 * The manual covers every brand JB & Associates operates. Similarity retrieval
 * handed whole chunks to the answer, so another brand's labelled blocks
 * ("<Brand>:" holiday lists, dress code, IT contacts) and bullets reached
 * Sunny's answers. Retrieval now reads the company-wide sections, the corporate
 * office's, "All Locations" and Sun Tan City's; another brand's sections,
 * labelled blocks and bullets are left out (`lib/knowledge/brand-sections.ts`,
 * ported from the sibling app). What is kept is verbatim. Brand names are
 * regular-expression sources.
 */

/** Documents this scope applies to: the multi-brand JBA manual, by title. */
export const MULTI_BRAND_MANUAL_TITLES: readonly RegExp[] = [/\bJBA\s+Policy\s+Manual\b/i];

export const POLICY_MANUAL_BRAND_SCOPE: ManualBrandScope = {
  otherBrands: [String.raw`Buff\s+City(?:\s+Soap)?`, String.raw`BCS`, String.raw`Crunch(?:\s+Fitness)?`],
  keptLabels: [
    String.raw`Sun\s+Tan\s+City`,
    String.raw`STC`,
    String.raw`Corporate\s+Office`,
    String.raw`JB\s+&\s+Associates\s+Office`,
    String.raw`All\s+Locations(?:\s+Dress\s+Code)?`,
  ],
  /*
   * A section the manual marks for other brands only ("(… ONLY)" naming no Sun
   * Tan City). Today none: "Buddy Passes (Sun Tan City Employees ONLY)" and
   * "Client Tanning Policies and Regulations (STC & Crunch ONLY)" are this
   * company's.
   */
  excludedSections: [/\((?![^)]*\b(?:Sun\s+Tan\s+City|STC)\b)[^)]*\bONLY\)$/i],
  /*
   * The dress code's item headings INSIDE each brand's block ("<Brand>:" then
   * "Shirts", "Pants", "Tanning"): ingestion records them as section headings,
   * so without these a brand block would end at its first item.
   */
  subHeadings: [/^Tanning$/i, /^Shirts$/i, /^Pants$/i],
  otherBrandPassages: [],
  /*
   * "Additionally, the locations that are open for business on Memorial Day …"
   * follows the last brand's holiday list (another brand's, in this manual's
   * order) and is the holiday section's, not that brand's.
   */
  listEndsBlock: true,
};
