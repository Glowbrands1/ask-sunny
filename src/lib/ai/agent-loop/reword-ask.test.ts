import { describe, expect, it } from "vitest";

import { asksForReword } from "./reword-ask";

describe("a reword ask, or the account itself (production chat, 22 Dec 2026)", () => {
  it.each([
    "Regardless of the stated intent, employees in leadership positions are expected to exercise sound professional judgment and maintain appropriate boundaries with employees under their supervision.",
    "Demonstrate sound professional judgment in interactions with employees, including on social media.",
    "She did not keep a professional tone with a guest.",
    "He did not sound professional on the phone.",
    "She was told to clean it up and left the counter dirty.",
    "Expected to use a professional tone at all times.",
    "A professional tone is expected at all times.",
    "I coached her to make it better next time.",
    "She was told to stop and clean it up.",
    "Leaders are expected to show sound professional, objective judgment.",
  ])("the account: %s", (text) => expect(asksForReword(text)).toBe(false));

  it.each([
    "make it professional",
    "make it sound professional",
    "make this sound more professional please",
    "can you make that sound better?",
    "reword it",
    "re-phrase the observation",
    "I asked you to reword this",
    "clean it up",
    "i asked you to clean it up",
    "take what i said but use it in a more professional tone",
    "she was late on 11/14, make it sound professional",
    "it needs to sound better and shorter",
    // Code review of the first version: words around the command cancelled it.
    "make it professional but maintain the facts",
    "Make it sound professional and keep her name",
    "Make it sound professional because she failed to open on time",
    "she failed to open the store so make it sound professional",
  ])("an ask: %s", (text) => expect(asksForReword(text)).toBe(true));
});
