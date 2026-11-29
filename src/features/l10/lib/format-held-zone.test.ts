import { describe, expect, it } from "vitest";

import { formatHeld } from "./doc";

/*
 * Silent-failure audit (29 Nov 2026): "The L10 recap date is in UTC on the page and in Central for the AI ... A meeting
 * held after about 6 PM Central shows the next day on the page, and the AI gives a different date."
 */
describe("a recap's held date is the business zone's (Central), as the AI's read_meeting gives it", () => {
  it("a meeting held at 7:30 PM Central on 26 Nov is Nov 26, never Nov 27", () => {
    expect(formatHeld("2026-11-27T01:30:00Z")).toBe("Nov 26, 2026");
  });

  it("control: a meeting held in the morning is the same day either way", () => {
    expect(formatHeld("2026-10-26T16:23:24Z")).toBe("Oct 26, 2026");
  });
});
