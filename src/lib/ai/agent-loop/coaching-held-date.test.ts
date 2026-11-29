import { describe, expect, it } from "vitest";

import { coachingHeldDates } from "./coaching-held-date";

/* The owner, 29 Nov 2026: on a Coaching Form the day the coaching was held dates it. QA's wording (invented person). */
const TODAY = "2026-11-29";

describe("coachingHeldDates: the day the manager held the coaching, read with the loop's date reader", () => {
  it.each([
    ["create a coaching form for Remy Calder at Kearney, she was late on 10-5 and 10-15, i coached her on 10-16.", ["2026-10-16"]],
    ["she was late on 10/5 and 10/15, I coached her on 10/16", ["2026-10-16"]],
    ["she was late on 11/10/2026 and I coached her on 11/12/2026", ["2026-11-12"]],
    ["late twice. We had a coaching session with her on October 16", ["2026-10-16"]],
    ["I met with him on 10-16 about it", ["2026-10-16"]],
  ])("%s", (text, expected) => {
    expect(coachingHeldDates(text, TODAY)).toEqual(expected);
  });

  it.each([
    ["she was late on 10-5 and 10-15", "no coaching said"],
    ["I already coached her on 9-1, and she was late on 10-5", "an earlier step"],
    ["she was previously coached on 9/1", "a past coaching, not one the manager says they held now"],
    ["I coached her on 12-20-2026", "after today"],
  ])("%s → none (%s)", (text) => {
    expect(coachingHeldDates(text, TODAY)).toEqual([]);
  });
});
