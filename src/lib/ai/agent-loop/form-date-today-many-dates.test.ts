import { afterEach, describe, expect, it, vi } from "vitest";

import { appConfig } from "./app-config";
import { agentLoopRules } from "./prompt";
import { rulesBookText } from "./rules-book";
import { formDatedTodayLine } from "./tools";

/*
 * Pau, 29 Nov 2026, answering QA's silent-failure scan: "Yes form is today, make sure ai not get confuse whe manager
 * mention alot of dates". With FORM_DATE_IS_TODAY_ENABLED the rules book still told the model to ask "Which date goes
 * on the form?" whenever two or more dates were given. On, it says the form is dated today and keeps every date in the
 * account; off, the book is as before (the prompt fixtures in app-config.test.ts hold that).
 */
describe("FORM_DATE_IS_TODAY: many dates are never a question", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("with the flag on, the rules book never asks which date goes on the form", () => {
    vi.stubEnv("FORM_DATE_IS_TODAY_ENABLED", "true");
    const book = rulesBookText(appConfig());
    expect(book).not.toMatch(/Which date goes on the form/);
    expect(book).not.toMatch(/Ask which date at most ONCE/);
    expect(book).toMatch(/The form is dated today, the day it is written, however many dates the manager gives/);
    expect(book).toMatch(/closing duties 11\/24 and late 11\/7/);
    expect(agentLoopRules()).not.toMatch(/Which date goes on the form/);
  });

  it("with the flag off, the rules book still asks once, as before", () => {
    vi.stubEnv("FORM_DATE_IS_TODAY_ENABLED", "false");
    expect(rulesBookText(appConfig())).toMatch(/Which date goes on the form/);
    expect(agentLoopRules()).toMatch(/Which date goes on the form/);
  });

  it("the line the reply says about the form's date", () => {
    expect(formDatedTodayLine(0)).toBe("The form is dated today, the day it's written.");
    expect(formDatedTodayLine(1)).toBe("The form is dated today, the day it's written; the date you gave stays in what happened.");
    expect(formDatedTodayLine(3)).toBe("The form is dated today, the day it's written; the dates you gave stay in what happened.");
  });
});
