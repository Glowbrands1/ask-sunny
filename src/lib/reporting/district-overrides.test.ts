import { describe, expect, it } from "vitest";

import {
  correctedDistrictLabel,
  correctedDistrictLabelByStoreName,
  renamedDistrictLabel,
} from "./district-overrides";
import { buildIngestionPayload } from "./repository/supabase-reporting-repository";
import { DISTRICT_MOVES } from "@/data/district-moves";
import { PRODUCTION_SALONS, salonByNumber } from "@/data/salons";

/** A period before any move in district-moves.ts. */
const DEC = "2026-12-27";

describe("district overrides", () => {
  // Changed on purpose (Pau, 7 Dec 2026): the district Manhattan moved to is named by its area, NE Central.
  it("moves KS Manhattan from Patterson to NE Central", () => {
    expect(correctedDistrictLabel("0462", "Patterson, Madeline", DEC)).toBe("NE Central");
    expect(correctedDistrictLabelByStoreName("KS Manhattan", "Patterson, Madeline", DEC)).toBe("NE Central");
  });

  it("is idempotent and stops matching once the workbook is fixed", () => {
    expect(correctedDistrictLabel("0462", "NE Central", DEC)).toBe("NE Central");
  });

  // Pau, 7 Dec 2026: "instead of district called duga, racahel, just call it what district it is". The workbook still
  // names the district after the DM who left; every import stores it as NE Central, whatever the salon or feed.
  it("instead of district called duga, racahel, just call it what district it is", () => {
    const former = ["Dugan", "Rachael"].join(", ");
    for (const number of ["0307", "0309", "0310", "0311", "0312", "0462"]) {
      expect(correctedDistrictLabel(number, former, DEC)).toBe("NE Central");
    }
    expect(correctedDistrictLabelByStoreName("NE Kearney", former, DEC)).toBe("NE Central");
    expect(correctedDistrictLabel(null, former, DEC)).toBe("NE Central");
    expect(renamedDistrictLabel(`  ${former.toUpperCase()} `)).toBe("NE Central");
    // A label that is not a renamed district keeps its name.
    expect(renamedDistrictLabel("Patterson, Madeline")).toBe("Patterson, Madeline");
    expect(renamedDistrictLabel(null)).toBeNull();
  });

  // Pau, 7 Dec 2026 (asked whether the other two districts should be named by area too): "YES".
  it("names the other two STC districts by area too: Omaha NE and Kansas City", () => {
    const [omaha, kc] = [["Cotton", "Sarah"].join(", "), ["Harrison", "Shelley"].join(", ")];
    for (const number of ["0306", "0313", "0314", "0394", "0410", "0495"]) expect(correctedDistrictLabel(number, omaha, DEC)).toBe("Omaha NE");
    for (const number of ["0463", "0468", "0476"]) expect(correctedDistrictLabel(number, kc, DEC)).toBe("Kansas City");
    expect(correctedDistrictLabelByStoreName("MO St Joseph", omaha, DEC)).toBe("Omaha NE");
    expect(renamedDistrictLabel(kc.toLowerCase())).toBe("Kansas City");
    // Changed on purpose (Madeline, 28 Dec 2026): St Joseph leaves Omaha NE and is a district of its own from January.
    for (const salon of PRODUCTION_SALONS) expect(["NE Central", "Omaha NE", "Kansas City", "St Joseph"]).toContain(salon.districtName);
  });

  it("leaves an unexpected workbook value alone", () => {
    expect(correctedDistrictLabel("0462", "Omaha NE", DEC)).toBe("Omaha NE");
  });

  // Changed on purpose (Pau, 7 Dec 2026): the districts are named by area, Omaha NE and Kansas City.
  it("moves Liberty and Wornall to Omaha NE, and Lawrence, Overland Park and Shawnee to Kansas City (18 Nov 2026)", () => {
    for (const number of ["0394", "0306"]) expect(correctedDistrictLabel(number, "Patterson, Madeline", DEC)).toBe("Omaha NE");
    for (const number of ["0468", "0476", "0463"]) expect(correctedDistrictLabel(number, "Patterson, Madeline", DEC)).toBe("Kansas City");
    expect(correctedDistrictLabelByStoreName("KS Shawnee Mission Pkwy", "Patterson, Madeline", DEC)).toBe("Kansas City");
    // Asked of January (28 Dec 2026): the roster holds the districts after the moves in district-moves.ts.
    for (const salon of PRODUCTION_SALONS) {
      const corrected = correctedDistrictLabel(salon.salonNumber, "Patterson, Madeline", "2027-01-31");
      if (corrected !== "Patterson, Madeline") expect(corrected).toBe(salon.districtName);
    }
  });

  it("does not touch any other salon", () => {
    // The list lost the five salons moved on 18 Nov 2026 (above).
    // 0495 left the list on 28 Dec 2026: its district is decided by date (below).
    for (const number of ["0307"]) {
      expect(correctedDistrictLabel(number, "Patterson, Madeline", DEC)).toBe("Patterson, Madeline");
    }
    expect(correctedDistrictLabel("0462", null, DEC)).toBeNull();
  });

  it("applies to comp-sales ingestion payloads", () => {
    const attr = (salonNumber: string) => ({
      salonNumber,
      districtLabel: "Patterson, Madeline",
      regionLabel: "Patterson, Madeline",
    });
    const payload = buildIngestionPayload({
      period: { grain: "mtd", periodEnd: "2026-10-11", periodStart: "2026-10-01", fiscalYear: 2026, labelRaw: "MTD 10/11/2026" },
      salons: [],
      salonPeriodAttributes: [attr("0462"), attr("0468")],
      facts: [],
      warnings: [],
      sourceSheetNames: [],
    } as never);

    const byNumber = Object.fromEntries(payload.attributes.map((a) => [a.salon_number, a.district_label]));
    expect(byNumber["0462"]).toBe("NE Central");
    expect(byNumber["0468"]).toBe("Kansas City");
  });

  // Madeline, 28 Dec 2026: "Sarah Cotton is no longer overseeing St Joseph in her district and needs the 3 Lincoln stores
  // added to her district. This should be updated on reporting". The meeting that day: only data moving forward, January on.
  describe("Sarah Cotton is no longer overseeing St Joseph in her district and needs the 3 Lincoln stores added", () => {
    const labels = [["Cotton", "Sarah"].join(", "), ["Dugan", "Rachael"].join(", "), "Patterson, Madeline", "NE Central", "Omaha NE"];

    it("from January, whatever name the workbook carries", () => {
      for (const label of labels) {
        for (const number of ["0310", "0311", "0312"]) expect(correctedDistrictLabel(number, label, "2027-01-01")).toBe("Omaha NE");
        expect(correctedDistrictLabel("0495", label, "2027-01-01")).toBe("St Joseph");
        expect(correctedDistrictLabelByStoreName("NE Lincoln Pine Lake", label, "2027-01-03")).toBe("Omaha NE");
        expect(correctedDistrictLabelByStoreName("MO St Joseph", label, "2027-01-03")).toBe("St Joseph");
      }
    });

    it("December and earlier stay as they were, even when the workbook already shows the new districts", () => {
      for (const label of labels) {
        for (const end of ["2026-12-31", "2026-12-28", "2026-08-31"]) {
          for (const number of ["0310", "0311", "0312"]) expect(correctedDistrictLabel(number, label, end)).toBe("NE Central");
          expect(correctedDistrictLabel("0495", label, end)).toBe("Omaha NE");
        }
      }
    });

    it("the other NE Central salons stay", () => {
      for (const number of ["0307", "0309", "0462"]) expect(salonByNumber(number)?.districtName).toBe("NE Central");
    });

    it("the roster is where every move ended", () => {
      for (const move of DISTRICT_MOVES) {
        expect(salonByNumber(move.salonNumber)?.districtName).toBe(correctedDistrictLabel(move.salonNumber, "x", "2099-01-01"));
        expect(salonByNumber(move.salonNumber)?.name).toBe(move.storeName);
      }
    });
  });

  it("agrees with the roster", () => {
    expect(salonByNumber("0462")?.districtName).toBe("NE Central");
    expect(salonByNumber("0462")?.districtId).toBe("dist-ne-central");
  });
});
