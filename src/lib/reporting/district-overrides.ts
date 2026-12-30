import { DISTRICT_MOVES, type DistrictMove } from "@/data/district-moves";
import { PRODUCTION_SALONS } from "@/data/salons";
import { inOrder } from "@/lib/districts/changes";
import { activeDistrictChanges, BASE_STATE } from "@/lib/districts/roster";

/**
 * District corrections applied while a workbook is ingested.
 *
 * The reporting workbook names each salon's district by its manager, and it
 * still lists KS Manhattan (0462) under Patterson, Madeline. Tamsin Pryor runs
 * Manhattan, so every import would write `Patterson, Madeline` back over a
 * corrected `salon_period_attributes.district_label`. This table is applied on
 * the way in so the correction survives the next import.
 *
 * Each entry is a CORRECTION, not a rename: it applies only when the workbook
 * still carries the value in `reportedLabel`. Once the workbook is fixed at the
 * source the entry stops matching, changes nothing, and can be deleted.
 */

interface DistrictOverride {
  readonly salonNumber: string;
  readonly storeName: string;
  /** What the workbook says today, which is wrong. */
  readonly reportedLabel: string;
  /** What reporting should say. */
  readonly correctLabel: string;
}

export const DISTRICT_OVERRIDES: readonly DistrictOverride[] = [
  {
    salonNumber: "0462",
    storeName: "KS Manhattan",
    reportedLabel: "Patterson, Madeline",
    correctLabel: "NE Central",
  },
  // The DM L10 run-through (17 Nov 2026) and the owner, 18 Nov 2026: Liberty and Wornall are in the Omaha NE district;
  // Lawrence, Overland Park and Shawnee in the Kansas City district. The workbook still lists all five under Patterson.
  { salonNumber: "0394", storeName: "MO Kansas City Liberty", reportedLabel: "Patterson, Madeline", correctLabel: "Omaha NE" },
  { salonNumber: "0306", storeName: "MO Kansas City Wornall", reportedLabel: "Patterson, Madeline", correctLabel: "Omaha NE" },
  { salonNumber: "0468", storeName: "KS Lawrence", reportedLabel: "Patterson, Madeline", correctLabel: "Kansas City" },
  { salonNumber: "0476", storeName: "KS Overland Park", reportedLabel: "Patterson, Madeline", correctLabel: "Kansas City" },
  { salonNumber: "0463", storeName: "KS Shawnee Mission Pkwy", reportedLabel: "Patterson, Madeline", correctLabel: "Kansas City" },
];

/**
 * Districts named by area instead of by their manager. The workbook names a district after the DM who runs it; when
 * a DM leaves, the district keeps its salons and takes the area's name; every STC district is now named by area (Pau, 7 Dec 2026: "instead of district called
 * duga, racahel, just call it what district it is"). Applied to every district label on the way in, after the
 * per-salon corrections above, so an import never writes the old name back. Each key is the workbook's label.
 */
export const DISTRICT_RENAMES: Readonly<Record<string, string>> = {
  "dugan, rachael": "NE Central",
  // Pau, 7 Dec 2026: the other two STC districts take their area names too, as the Leadership Hub's SD L10s do.
  "cotton, sarah": "Omaha NE",
  "harrison, shelley": "Kansas City",
};

function sameLabel(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/** A district label with its area name, when the district is named by area (DISTRICT_RENAMES). */
export function renamedDistrictLabel(label: string | null): string | null {
  if (label === null) return label;
  return DISTRICT_RENAMES[label.trim().toLowerCase()] ?? label;
}

/**
 * The district a salon that changed district had in the period ending `periodEnd`, or null when no move names it. The
 * date decides, not the workbook: see DISTRICT_MOVES. Moves saved on the Leadership Hub's People page count the same way
 * and win on the same day. Before the first of them it is the checked-in district, not the one a saved change noted: that
 * one may come from a change cancelled since. Whoever ingests loads them first (`loadDistrictsForIngest`).
 */
function movedDistrict(matches: (move: DistrictMove) => boolean, periodEnd: string): string | null {
  const saved = inOrder(activeDistrictChanges()).flatMap((change): DistrictMove[] => {
    const salon = change.kind === "move" ? PRODUCTION_SALONS.find((entry) => entry.id === change.locationId) : undefined;
    return salon ? [{ salonNumber: salon.salonNumber, storeName: salon.name, from: BASE_STATE.locations[salon.id] ?? salon.districtName, to: change.district, effective: change.effective }] : [];
  });
  const moves = [...DISTRICT_MOVES, ...saved].filter(matches).sort((a, b) => a.effective.localeCompare(b.effective));
  if (moves.length === 0) return null;
  const latest = moves.filter((move) => periodEnd >= move.effective).at(-1);
  return latest ? latest.to : moves[0]!.from;
}

/** The district to store for a salon, identified by its number, in the period ending `periodEnd` (`YYYY-MM-DD`). */
export function correctedDistrictLabel(
  salonNumber: string | null | undefined,
  label: string | null,
  periodEnd: string,
): string | null {
  if (!salonNumber || label === null) return renamedDistrictLabel(label);
  const number = salonNumber.trim();
  const moved = movedDistrict((move) => move.salonNumber === number, periodEnd);
  if (moved) return moved;
  const override = DISTRICT_OVERRIDES.find((entry) => entry.salonNumber === number);
  return renamedDistrictLabel(override && sameLabel(label, override.reportedLabel) ? override.correctLabel : label);
}

/** Same correction for a feed that identifies the salon by store name only. */
export function correctedDistrictLabelByStoreName(
  storeName: string | null | undefined,
  label: string | null,
  periodEnd: string,
): string | null {
  if (!storeName || label === null) return renamedDistrictLabel(label);
  const moved = movedDistrict((move) => sameLabel(move.storeName, storeName), periodEnd);
  if (moved) return moved;
  const override = DISTRICT_OVERRIDES.find((entry) => sameLabel(entry.storeName, storeName));
  return renamedDistrictLabel(override && sameLabel(label, override.reportedLabel) ? override.correctLabel : label);
}
