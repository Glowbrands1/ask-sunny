import { afterEach, describe, expect, it, vi } from "vitest";

import { caPolicyProposalLine, readCaPolicy } from "./ca-policy";

/*
 * WORN_CLOTHING_IS_DRESS_CODE_ENABLED (port from Ask Bubbles cf9e1aa84 and 2c620bed5; its QA's 17i live test, 11 Nov
 * 2026, and its gate's negatives, 12 Nov 2026), the manager's words as typed (the employee invented):
 * "can you make a CA for <C> for wearing a hoodie to work?" made a card with no Policy line. The agent loop reads this
 * reading as a dress-code fit (`agent-loop/tools.ts` propose_form); the replay cases nov11-worn-clothing-* go through it.
 */
const HOODIE_CA = "can you make a CA for Marnie Holloway for wearing a hoodie to work?";

afterEach(() => vi.unstubAllEnvs());

describe("WORN_CLOTHING_IS_DRESS_CODE_ENABLED", () => {
  it("off (production today): \"for wearing a hoodie to work\" names no policy (the bug)", () => {
    vi.stubEnv("WORN_CLOTHING_IS_DRESS_CODE_ENABLED", "");
    const reading = readCaPolicy(HOODIE_CA);
    expect(reading.readFromApp).toBeUndefined();
    expect(caPolicyProposalLine(reading) ?? "").not.toMatch(/Dress Code/);
  });

  it("on: the hoodie is the Dress Code, read from the request (never \"as you said\")", () => {
    vi.stubEnv("WORN_CLOTHING_IS_DRESS_CODE_ENABLED", "true");
    const line = caPolicyProposalLine(readCaPolicy(HOODIE_CA)) ?? "";
    expect(line).toMatch(/\*\*Policy:\*\* Dress Code — read from this request/);
    expect(line).not.toMatch(/as you said/);
  });

  it.each(["she wore sweatpants on her shift", "he showed up in joggers again", "she came to work in pajamas"])("on: %s is the Dress Code", (text) => {
    vi.stubEnv("WORN_CLOTHING_IS_DRESS_CODE_ENABLED", "true");
    expect(readCaPolicy(`create a CA for Marnie Holloway, ${text}`).readFromApp).toBe("dress_code");
  });

  it.each([
    "she left the lost and found hoodies on the counter and missed her goal",
    "we ran out of hoodies so she restocked late",
    "she was wearing her uniform but was rude to a client",
  ])("on: %s is not read as the Dress Code", (text) => {
    vi.stubEnv("WORN_CLOTHING_IS_DRESS_CODE_ENABLED", "true");
    expect(readCaPolicy(`create a CA for Marnie Holloway, ${text}`).readFromApp).not.toBe("dress_code");
  });

  it("on: a policy the manager names still wins", () => {
    vi.stubEnv("WORN_CLOTHING_IS_DRESS_CODE_ENABLED", "true");
    const reading = readCaPolicy("create a CA for Marnie Holloway under the attendance policy, she was late again wearing a hoodie");
    expect(reading.readFromApp).toBeUndefined();
  });
});

// The sibling app's gate (12 Nov 2026): its QA's two negatives, word for word (the employee invented).
describe("WORN_CLOTHING_IS_DRESS_CODE_ENABLED: the gate's negatives", () => {
  it("a policy the account names, even one that is not a form box, wins: never the Dress Code", () => {
    vi.stubEnv("WORN_CLOTHING_IS_DRESS_CODE_ENABLED", "true");
    expect(readCaPolicy("CA for Marnie Holloway for wearing a hoodie, violating the cell phone policy").readFromApp).not.toBe("dress_code");
  });

  it("\"comes in\" with no person wearing it is not the Dress Code", () => {
    vi.stubEnv("WORN_CLOTHING_IS_DRESS_CODE_ENABLED", "true");
    expect(readCaPolicy("create a CA for Marnie Holloway, the order comes in hoodies and joggers and she stocked it late").readFromApp).not.toBe("dress_code");
  });

  it.each(["she keeps coming in hoodies", "he came to work in sweats", "she comes in to work in pajamas", "they showed up in joggers"])(
    "a person coming or showing up in the garment still is: %s",
    (text) => {
      vi.stubEnv("WORN_CLOTHING_IS_DRESS_CODE_ENABLED", "true");
      expect(readCaPolicy(`create a CA for Marnie Holloway, ${text}`).readFromApp).toBe("dress_code");
    },
  );
});
