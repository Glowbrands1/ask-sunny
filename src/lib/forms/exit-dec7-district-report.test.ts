import { afterEach, describe, expect, it, vi } from "vitest";

import { quoteNamesOption } from "@/lib/ai/agent-loop/tools";

import { readExitDetails } from "./exit-details";
import { exitRequestName, onlyAfterATitle, sameRequestedPerson } from "./exit-request-subject";
import { saysResignationWord, saysTerminationWord } from "./termination-word";

/*
 * A district manager's report (owner Pau, 7 Dec 2026): "Exit form: reason for resignation, how they resigned, address and
 * last day, once stated, must be written to the card. The employee must stay the person named in 'create exit for X',
 * never a manager or salon manager mentioned in the story." And: "term", "involuntary term", "immediate term" on an exit
 * request is a termination, or one plain question; never a resignation filed silently. Invented people (Dana Pruitt,
 * Lena Orr) and an invented address.
 */
const SAID = "create exit for Dana Pruitt. She told her salon manager Lena Orr she quits, texted me too, quit for better pay, last day 12/12/26, address 12 Elm St";
const TODAY = "2026-12-07";

afterEach(() => vi.unstubAllEnvs());

describe("the exit reader (EXIT_ADDRESS_BARE_LABEL / EXIT_METHOD_VERBAL_TOLD / EXIT_REASON_FOR_PHRASE)", () => {
  it("flags off: the address, the spoken resignation and the reason are not read (the report)", () => {
    vi.stubEnv("EXIT_INTAKE_FIX_ENABLED", "1");
    const read = readExitDetails(SAID, TODAY);
    expect(read.permanentAddress ?? null).toBeNull();
    expect(read.resignationMethod).toBe("Text message");
    expect(read.resignationReason).toBeNull();
  });

  it("flags on: address, how she resigned and why are written", () => {
    vi.stubEnv("EXIT_INTAKE_FIX_ENABLED", "1");
    vi.stubEnv("EXIT_ADDRESS_BARE_LABEL_ENABLED", "1");
    vi.stubEnv("EXIT_METHOD_VERBAL_TOLD_ENABLED", "1");
    vi.stubEnv("EXIT_REASON_FOR_PHRASE_ENABLED", "1");
    const read = readExitDetails(SAID, TODAY);
    expect(read.permanentAddress).toBe("12 Elm St");
    expect(read.resignationMethod).toMatch(/verbal/i);
    expect(read.resignationMethod).toMatch(/text message/i);
    expect(read.resignationReason).toBe("Better pay.");
  });

  it("flags on, never: an address that is no street, a reason that is a name, a told that went by text", () => {
    vi.stubEnv("EXIT_INTAKE_FIX_ENABLED", "1");
    vi.stubEnv("EXIT_ADDRESS_BARE_LABEL_ENABLED", "1");
    vi.stubEnv("EXIT_METHOD_VERBAL_TOLD_ENABLED", "1");
    vi.stubEnv("EXIT_REASON_FOR_PHRASE_ENABLED", "1");
    expect(readExitDetails("we need to address 2 complaints with her", TODAY).permanentAddress ?? null).toBeNull();
    expect(readExitDetails("she quit for Dana", TODAY).resignationReason).toBeNull();
    expect(readExitDetails("she told me in a text she quits", TODAY).resignationMethod).toBe("Text message");
    expect(readExitDetails("she said she quits and lives at 40 Birch Rd", TODAY)).toMatchObject({ resignationMethod: "Verbal", permanentAddress: "40 Birch Rd" });
  });
});

describe("the person the exit form is for (EXIT_REQUEST_NAME_IS_SUBJECT)", () => {
  it("reads the name the request asks for, never a title, pronoun or exit word", () => {
    expect(exitRequestName(SAID)).toBe("Dana Pruitt");
    expect(exitRequestName("exit form for Dana Pruitt - term")).toBe("Dana Pruitt");
    expect(exitRequestName("immediate term for Dana Pruitt exit form")).toBe("Dana Pruitt");
    expect(exitRequestName("Make me an exit form for immideate volunatary termination for Rowan Kestrel")).toBe("Rowan Kestrel");
    expect(exitRequestName("exit form for her please")).toBeNull();
    expect(exitRequestName("exit form for remy calder, she quit", ["Remy Calder"])).toBe("remy calder");
    expect(exitRequestName("exit form for remy calder, she quit")).toBeNull();
  });

  it("the same person by first name or a close spelling; another person is not", () => {
    expect(sameRequestedPerson("Dana Pruitt", "Dana Pruitt")).toBe(true);
    expect(sameRequestedPerson("Dana", "Dana Pruitt")).toBe(true);
    expect(sameRequestedPerson("Dana Pruit", "Dana Pruitt")).toBe(true);
    expect(sameRequestedPerson("Dana Pruitt", "Lena Orr")).toBe(false);
    // "I need a exit form for TC Remy Calder" (an existing replay case): a title abbreviation before the name.
    expect(sameRequestedPerson("TC Remy Calder", "Remy Calder")).toBe(true);
  });

  it("a person named only after a title is someone in the story", () => {
    expect(onlyAfterATitle(["Lena Orr", "Lena"], SAID)).toBe(true);
    expect(onlyAfterATitle(["Dana Pruitt", "Dana"], SAID)).toBe(false);
    expect(onlyAfterATitle(["Lena Orr"], "Lena Orr quit yesterday; her SM Lena Orr")).toBe(false);
  });
});

describe("term shorthand (EXIT_TERM_SHORTHAND_ASKS)", () => {
  it("the manager's shorthand carries a termination word and no resignation word", () => {
    for (const said of ["create exit for Dana Pruitt, involuntary term", "immediate term for Dana Pruitt exit form", "exit form for Dana Pruitt - term"]) {
      expect(saysTerminationWord(said), said).toBe(true);
      expect(saysResignationWord(said), said).toBe(false);
    }
    expect(saysResignationWord("Make me an exit form for immideate volunatary termination for Rowan Kestrel")).toBe(true);
    expect(saysResignationWord("she quit for better pay")).toBe(true);
  });

  it("\"involuntary\" names \"Immediate Voluntary Resignation\" with the flag off (the report), never with it on", () => {
    expect(quoteNamesOption("immediate involuntary term", "Immediate Voluntary Resignation")).toBe(true);
    vi.stubEnv("EXIT_TERM_SHORTHAND_ASKS_ENABLED", "1");
    expect(quoteNamesOption("immediate involuntary term", "Immediate Voluntary Resignation")).toBe(false);
    expect(quoteNamesOption("immideate volunatary termination", "Immediate Voluntary Resignation")).toBe(true);
    expect(quoteNamesOption("Immediate Vol Resignation", "Immediate Voluntary Resignation")).toBe(true);
  });
});
