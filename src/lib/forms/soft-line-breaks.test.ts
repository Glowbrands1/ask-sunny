import { describe, expect, it } from "vitest";

import { joinSoftLineBreaks } from "./soft-line-breaks";

/** SOFT_LINE_BREAK_JOINED_ENABLED (Pau, 7 Dec 2026): the live card's "…; <P> posted in; …" (names invented). */
describe("joinSoftLineBreaks", () => {
  it("joins a sentence broken after \"in\" (the live message's shape)", () => {
    expect(joinSoftLineBreaks("Tamsin posted in\nWoven asking if anyone could cover her shift due to a family emergency.")).toBe(
      "Tamsin posted in Woven asking if anyone could cover her shift due to a family emergency.",
    );
  });
  it("joins a line that goes on in lower case", () => {
    expect(joinSoftLineBreaks("she sent a text message\nat 2:43 PM.")).toBe("she sent a text message at 2:43 PM.");
  });
  it("keeps real line ends and lists", () => {
    expect(joinSoftLineBreaks("She was late.\nShe left early.")).toBe("She was late.\nShe left early.");
    expect(joinSoftLineBreaks("Prior steps:\n- verbal 10/1\n- written 10/20")).toBe("Prior steps:\n- verbal 10/1\n- written 10/20");
    expect(joinSoftLineBreaks("late 11/17\nNo call no show 11/18")).toBe("late 11/17\nNo call no show 11/18");
  });
});
