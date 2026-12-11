import { afterEach, describe, expect, it, vi } from "vitest";

import { createNotOfferedLine, incidentDates } from "@/lib/ai/agent-loop/tools";

import { followUpForCard, nextShiftDate, statedFollowUpDate } from "./follow-up-default";

/**
 * NEXT_SHIFT_IS_FOLLOW_UP_ENABLED (port from the sibling app; its silent-failure scan, 11 Dec 2026). The card asked "Follow-up date: not set — enter
 * <first name>'s next scheduled shift." and the manager answered, on Thursday 10 Dec 2026:
 * "her next shift is sunday  dec 13, payroll deduct does not apply". Her words, as typed.
 */
const SAID = "her next shift is sunday  dec 13, payroll deduct does not apply";
const TODAY = "2026-12-10"; // a Thursday
const FLAG = "NEXT_SHIFT_IS_FOLLOW_UP_ENABLED";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("her next shift is the follow-up date", () => {
  it("is no follow-up date with the flag off (production today: the card asked again)", () => {
    expect(statedFollowUpDate(SAID, TODAY)).toBeNull();
  });

  it(`"${SAID}" is Sun, Dec 13`, () => {
    vi.stubEnv(FLAG, "true");
    expect(statedFollowUpDate(SAID, TODAY)).toBe("2026-12-13");
    expect(
      followUpForCard({ corrective: true, formDate: "2026-12-09", managerWords: `make me a corrective action for Tamsin Vale …\n${SAID}`, today: TODAY, managerSetsDate: { required: "corrective", employeeName: "Tamsin Vale" } }),
    ).toEqual({ date: "2026-12-13", line: "Follow-up: Sun, Dec 13 (as you said; change it on the form)" });
  });

  it("reads a weekday, today or tomorrow, and a written date with its year", () => {
    expect(nextShiftDate("her next shift is sunday", TODAY)).toBe("2026-12-13");
    expect(nextShiftDate("his next scheduled shift is thursday", TODAY)).toBe("2026-12-10");
    expect(nextShiftDate("next shift: tomorrow", TODAY)).toBe("2026-12-11");
    expect(nextShiftDate("her next shift is 12/13/26", TODAY)).toBe("2026-12-13");
  });

  it("is never a day before today, nor two different days", () => {
    expect(nextShiftDate("her next shift was 12/5 and she did not come in", TODAY)).toBeNull();
    expect(nextShiftDate("her next shift is 12/13 or 12/14", TODAY)).toBeNull();
    expect(nextShiftDate("she was late to her shift on 12/9", TODAY)).toBeNull();
  });
});

describe("a follow-up or next-shift date is not an incident date", () => {
  it("counts it today, with the flag off (the card lost its date and its Create button)", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-10T17:19:00Z"));
    expect(incidentDates(SAID, null)).toEqual(["12/13"]);
  });

  it("leaves it out with the flag on, and keeps the incident's own dates", () => {
    vi.stubEnv(FLAG, "true");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-10T17:19:00Z"));
    expect(incidentDates(SAID, null)).toEqual([]);
    expect(incidentDates("follow up date is 12/13/26", null)).toEqual([]);
    expect(incidentDates("late on 12/9, her next scheduled shift is 12/13", null)).toEqual(["12/9"]);
    /* A past day after "next shift" is the incident: she missed it. */
    expect(incidentDates("she did not show for her next shift on 12/6", null)).toEqual(["12/6"]);
  });
});

describe("a card with no Create button says what it waits for", () => {
  it("names the dates to choose from, or what happened", () => {
    expect(createNotOfferedLine("form_date", ["12/5", "12/9"])).toBe("There's no Create button on this card yet: tell me the date it happened: 12/5 or 12/9, and I'll add it.");
    expect(createNotOfferedLine("form_date", ["12/13"])).toBe("There's no Create button on this card yet: tell me the date it happened, and I'll add it.");
    expect(createNotOfferedLine("account")).toBe("There's no Create button on this card yet: tell me what happened, and I'll add it.");
  });
});
