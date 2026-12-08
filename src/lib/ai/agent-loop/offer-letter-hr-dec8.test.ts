import { describe, expect, it } from "vitest";

import { offerLetterDateFromWords, offerPayLine, offerPayQuestion, withOfferPayLine } from "@/lib/forms/offer-letter-library";
import type { AccessScope } from "@/types";

import { offerLetterTurn } from "./offer-letter-card";

/**
 * HR, 8 Dec 2026, found on Ask Bubbles and the same here (exact wording): "if you tell Bubbles 16 it doesnt add the $ or
 * per hour; when you enter the effective date (for compensation) it uses that date as the date of the letter".
 * Invented candidate.
 */
const GLOBAL: AccessScope = { level: "global", primaryAreaId: null, alsoCoversAreaIds: [] };
const ASD = { key: "asd-offer-letter", name: "Assistant Salon Director Offer Letter", document: null, variants: [] };

describe("HR, 8 Dec 2026: the compensation effective date is not the letter date", () => {
  it('"compensation effective 12/15/2026": the card is dated today', () => {
    const turn = offerLetterTurn({ askedKey: "asd-offer-letter", templates: [ASD], text: "ASD offer letter for Jory Vance, compensation effective 12/15/2026", scope: GLOBAL, today: "2026-12-08" });
    expect(turn?.kind).toBe("card");
    if (turn?.kind !== "card") return;
    expect(turn.card.formDate, "the letter is dated the compensation effective date").not.toBe("2026-12-15");
    expect(turn.card.formDate).toBe("2026-12-08");
  });

  it("a date the manager gives the letter itself is the letter date", () => {
    expect(offerLetterDateFromWords("compensation effective 12/15/2026, letter date 12/1/2026", "2026-12-08")).toBe("2026-12-01");
    expect(offerLetterDateFromWords("start date 12/15", "2026-12-08")).toBe("2026-12-08");
  });
});

describe("HR, 8 Dec 2026: the pay prints as $16.00 per hour", () => {
  it('"if you tell Bubbles 16 it doesnt add the $ or per hour": 16 is $16.00 per hour on both letters', () => {
    expect(withOfferPayLine("asd-offer-letter", { pay_line: "16" }).pay_line).toBe("$16.00 per hour");
    expect(withOfferPayLine("sdit-offer-letter", { pay_line: "$18" }).pay_line).toBe("$18.00 per hour");
    expect(withOfferPayLine("dpoa", { pay_line: "16" }).pay_line).toBe("16");
  });

  it("a typed unit decides; the letter's own wording is kept", () => {
    expect(offerPayLine("42,000 per year", "hourly")).toBe("$42,000 per year");
    expect(offerPayLine("16.5/hr", "hourly")).toBe("$16.50 per hour");
    expect(offerPayLine("Hourly pay of $16.00.", "hourly")).toBe("Hourly pay of $16.00.");
  });

  it("unclear (42000 on an hourly letter, no unit): kept as typed, and the chat asks", () => {
    expect(withOfferPayLine("asd-offer-letter", { pay_line: "42000" }).pay_line).toBe("42000");
    expect(offerPayQuestion("asd-offer-letter", { pay_line: "42000" })).toBe("Is $42000 per hour or per year?");
    expect(offerPayQuestion("asd-offer-letter", { pay_line: "16" })).toBeNull();
  });
});
