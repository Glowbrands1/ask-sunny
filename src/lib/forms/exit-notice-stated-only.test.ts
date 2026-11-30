import { afterEach, describe, expect, it, vi } from "vitest";

import { exitFactValues, readExitFacts } from "./exit-facts";
import { EXIT_DATE_FIELDS } from "./exit-library";

/*
 * EXIT_NOTICE_STATED_ONLY_ENABLED (port from Ask Bubbles e5472d016; its QA's 17j live test, 12 Nov 2026): "exit form for
 * <A>, she resigned 11/8" filled "Date that notice was given: November 8" though the manager gave only the resignation
 * date. The tester's wording; the person is invented (the replay pack's Marnie Holloway).
 */
const TODAY = "2026-11-12";
const SAID = "exit form for Marnie Holloway, she resigned 11/8";

afterEach(() => vi.unstubAllEnvs());

describe("EXIT_NOTICE_STATED_ONLY_ENABLED", () => {
  it("off: as before — the resignation date also dates the notice", () => {
    vi.stubEnv("EXIT_NOTICE_STATED_ONLY_ENABLED", "false");
    const facts = readExitFacts(SAID, TODAY);
    expect(facts.noticeGiven).toBe("2026-11-08");
    expect(facts.resignationDate).toBe("2026-11-08");
  });

  it("on: \"she resigned 11/8\" is the Resignation Date only; the notice date stays blank", () => {
    vi.stubEnv("EXIT_NOTICE_STATED_ONLY_ENABLED", "true");
    const facts = readExitFacts(SAID, TODAY);
    expect(facts.noticeGiven).toBeNull();
    expect(facts.resignationDate).toBe("2026-11-08");
    // What Create saves (the draft reads the same facts): no notice date.
    expect(exitFactValues(facts).values[EXIT_DATE_FIELDS.noticeGiven] ?? "").toBe("");
  });

  it.each([
    "exit form for Marnie Holloway, she gave notice on 11/8",
    "exit form for Marnie Holloway, she gave her two weeks' notice on 11/8",
    "exit form for Marnie Holloway, she turned in her resignation letter on 11/8",
    "exit form for Marnie Holloway, she submitted her resignation on 11/8",
    "exit form for Marnie Holloway, she resigned 11/8 and gave two weeks notice",
  ])("on, notice stated: %s", (said) => {
    vi.stubEnv("EXIT_NOTICE_STATED_ONLY_ENABLED", "true");
    expect(readExitFacts(said, TODAY).noticeGiven).toBe("2026-11-08");
  });
});
