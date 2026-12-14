import { describe, expect, it } from "vitest";

import { followUpAnsweredFromContext, followUpDateFromQuote, monthDayKey } from "./follow-up-answer";

/**
 * The sibling app's manager chat, 10–11 Dec 2026 (FOLLOW_UP_ANSWER_KEEPS_CREATE_ENABLED). The card asked "Follow-up date: not set — enter
 * Tamsin's next scheduled shift." and she answered, on Thursday 10 Dec 2026, with her words as typed:
 */
const SAID = "her next shift is sunday  dec 13, payroll deduct does not apply";
const TODAY = "2026-12-10"; // a Thursday

describe("the answer to the card's follow-up question, from the context", () => {
  it(`"${SAID}" is Sun, Dec 13`, () => {
    expect(followUpAnsweredFromContext(SAID, TODAY)).toBe("2026-12-13");
    expect(followUpAnsweredFromContext("follow up date is 12/13/26", TODAY)).toBe("2026-12-13");
  });

  it("is no date when the answer names none, several, or a day that could be the incident's", () => {
    expect(followUpAnsweredFromContext("i'll check the schedule", TODAY)).toBeNull();
    expect(followUpAnsweredFromContext("she works 12/13 and 12/14", TODAY)).toBeNull();
    expect(followUpAnsweredFromContext("she was late again on 12/9", TODAY)).toBeNull();
    expect(followUpAnsweredFromContext("today", TODAY)).toBeNull();
  });
});

describe("the model's follow_up_date, checked against the manager's quoted words", () => {
  it("is kept when the words name that day, by its date or its weekday", () => {
    expect(followUpDateFromQuote("2026-12-13", SAID, TODAY)).toBe("2026-12-13");
    expect(followUpDateFromQuote("2026-12-13", "her next shift is sunday", TODAY)).toBe("2026-12-13");
    expect(followUpDateFromQuote("2026-12-10", "follow up today, she works tonight 12/10", TODAY)).toBe("2026-12-10");
  });

  it("is never a date the words do not give", () => {
    expect(followUpDateFromQuote("2026-12-14", SAID, TODAY)).toBeNull();
    expect(followUpDateFromQuote("2026-12-14", "i'll check the schedule", TODAY)).toBeNull();
    expect(followUpDateFromQuote("2026-12-20", "her next shift is sunday", TODAY)).toBeNull(); // Sunday is the 13th
    expect(followUpDateFromQuote("2026-12-05", "her shift was saturday 12/5", TODAY)).toBeNull(); // before today
    expect(followUpDateFromQuote("2026-12-13", "", TODAY)).toBeNull();
  });
});

describe("the incident-date reader's key for a day", () => {
  it("is month/day without leading zeros", () => {
    expect(monthDayKey("2026-12-13")).toBe("12/13");
    expect(monthDayKey("2027-01-02")).toBe("1/2");
  });
});
