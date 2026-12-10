import { describe, expect, it } from "vitest";

import { asksToCreate, asksToReadNotCreate } from "./read-not-create";

/*
 * READ_VERB_NOT_CREATE_ENABLED (Pau, 7 Dec 2026; gap 5, a district manager): "look for the exit form for <P>" and
 * "recall <P>'s forms" must list the forms on file, never start a new card. The manager's wording, the person invented.
 */
describe("asksToReadNotCreate", () => {
  it.each([
    "look for the exit form for Dana Pruitt",
    "recall Dana Pruitt's forms",
    "pull up the CA for Dana Pruitt",
    "find Dana's exit form",
    "can you look up the corrective action for dana pruitt",
    "search for Dana Pruitt's write ups",
    "dig up the coaching form for Dana",
    "where is Dana Pruitt's exit form?",
    "do we have a termination on file for Dana Pruitt?",
    "any forms on file for Dana?",
  ])("a read ask: %s", (said) => {
    expect(asksToReadNotCreate(said)).toBe(true);
  });

  it.each([
    "create an exit form for Dana Pruitt",
    "I need a new CA for Dana, can you look for the policy",
    "make a CA for Dana Pruitt, look for the exit form too",
    "write up Dana Pruitt, she was late 12/3",
    "exit form for Dana Pruitt",
    "CA for Dana Pruitt, she didn't find the cash drawer key",
    "look for the policy on dress code",
    "draft another coaching form for Dana",
  ])("not a read ask: %s", (said) => {
    expect(asksToReadNotCreate(said)).toBe(false);
  });

  it("a quote asks to make a form only with a create word", () => {
    expect(asksToCreate("make me a new exit form for Dana")).toBe(true);
    expect(asksToCreate("look for the exit form for Dana Pruitt")).toBe(false);
    expect(asksToCreate("pull up Dana's write up")).toBe(false);
  });
});
