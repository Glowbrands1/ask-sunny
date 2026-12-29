/**
 * Salons that changed district on a date.
 *
 * A move applies to reporting periods that END on or after `effective`; every earlier period keeps the district it had,
 * whatever the workbook says by then (the 28 Dec 2026 meeting: "only data moving forward"; the DM who is leaving a
 * salon stays accountable for it through December, and January is the first month under the new district). Corporate
 * renames districts in its workbook on its own day, so without the date a late December import would rewrite December
 * and an early January one could still carry the old district.
 *
 * `src/data/salons.ts` holds the districts as they stand AFTER every move here; `district-overrides.test.ts` keeps the
 * two in step.
 */
export interface DistrictMove {
  readonly salonNumber: string;
  /** The store name exactly as reporting carries it, for feeds that carry no number. */
  readonly storeName: string;
  readonly from: string;
  readonly to: string;
  /** First day of the new district, `YYYY-MM-DD`. */
  readonly effective: string;
  /**
   * The DM who no longer runs this salon, `"Last, First"`. Woven may go on listing the salon for them (Woven's setup is
   * not changed), so forms visibility stops counting that Woven listing from `effective`.
   */
  readonly formerManager?: string;
}

export const DISTRICT_MOVES: readonly DistrictMove[] = [
  // Madeline, 28 Dec 2026: "Sarah Cotton is no longer overseeing St Joseph in her district and needs the 3 Lincoln
  // stores added to her district." Pau, 29 Dec 2026: St Joseph goes to Madeline Patterson, so it is a district of its own and is
  // counted under no other DM.
  { salonNumber: "0495", storeName: "MO St Joseph", from: "Omaha NE", to: "St Joseph", effective: "2027-01-01", formerManager: "Cotton, Sarah" },
  { salonNumber: "0310", storeName: "NE Lincoln 27th Street", from: "NE Central", to: "Omaha NE", effective: "2027-01-01" },
  { salonNumber: "0311", storeName: "NE Lincoln O Street", from: "NE Central", to: "Omaha NE", effective: "2027-01-01" },
  { salonNumber: "0312", storeName: "NE Lincoln Pine Lake", from: "NE Central", to: "Omaha NE", effective: "2027-01-01" },
];
