import { describe, expect, it } from "vitest";

import { withoutPersonPronouns } from "./reply-pronouns";

/*
 * Production chat, 24 Dec 2026: a training plan read "<P>'ll read/review the manual", "work side-by-side with <P>'s here"
 * and "let <P>'s build true independence". The model wrote "She'll", "with her here" and "let her build". The person is
 * the pack's invented Remy.
 */
const named = (text: string) => withoutPersonPronouns(text, "Remy").text;

describe("a training plan's pronouns become the name without broken grammar", () => {
  it.each([
    ["She'll read/review the manual and complete the activity book.", "Remy will read/review the manual and complete the activity book."],
    ["Once she’ll train alone, step back.", "Once Remy will train alone, step back."],
    ["The trainer should work side-by-side with her here.", "The trainer should work side-by-side with Remy here."],
    ["You may step back during this phase to let her build true independence.", "You may step back during this phase to let Remy build true independence."],
    ["Have her complete online modules first.", "Have Remy complete online modules first."],
    ["Meet with her today, then check on her once training ends.", "Meet with Remy today, then check on Remy once training ends."],
  ])("%s", (said, expected) => {
    expect(named(said)).toBe(expected);
  });

  it.each([
    ["Let her team know about the change.", "Let Remy's team know about the change."],
    ["Have her shift covered before Friday.", "Have Remy's shift covered before Friday."],
    ["Review her training plan.", "Review Remy's training plan."],
    ["This determines whether she's ready.", "This determines whether Remy's ready."],
  ])("still right: %s", (said, expected) => {
    expect(named(said)).toBe(expected);
  });
});
