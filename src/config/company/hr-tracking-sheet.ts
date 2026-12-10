import type { HrTrackingCompany } from "@/lib/forms/hr-tracking-sheet";

/**
 * Which rows of HR's tracking spreadsheet are this company's (`src/lib/forms/hr-tracking-sheet.ts`). The shared tabs
 * (CAs, offers, transfers) have a Brand column: this company's rows say "stc". Its terminations have a tab of their
 * own, named for the brand. The sibling app has its own version of this file.
 */
export const HR_TRACKING_COMPANY: HrTrackingCompany = {
  brand: "stc",
  ownTabs: /^STC\b.*\bterms?\b/i,
};
