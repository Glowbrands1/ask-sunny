import { describe, expect, it } from "vitest";

import { assistantSalonDirectorOfferDocument } from "@/lib/forms/offer-letter-library";
import type { AccessScope } from "@/types";

import { offerLetterDecision, offerLetterStillNeeded, offerLetterTurn } from "./offer-letter-card";

const GLOBAL: AccessScope = { level: "global", primaryAreaId: null, alsoCoversAreaIds: [] };

const ASD = {
  key: "asd-offer-letter",
  name: "Assistant Salon Director Offer Letter",
  document: assistantSalonDirectorOfferDocument(),
  variants: [],
};
const SDIT = {
  key: "sdit-offer-letter",
  name: "Salon Director In Training Offer Letter",
  document: null,
  variants: [],
};

describe("the offer letter the manager's words name", () => {
  it("picks the ASD letter from the example, and does not ask the role again", () => {
    const text = "offer letter for Jane as ASD at O Street";
    expect(offerLetterDecision("coaching", text)).toBe("asd-offer-letter");
    const turn = offerLetterTurn({
      askedKey: "coaching",
      templates: [ASD, SDIT],
      text,
      scope: GLOBAL,
      today: "2026-12-04",
    });
    expect(turn?.kind).toBe("card");
    if (turn?.kind !== "card") return;
    expect(turn.card.templateKey).toBe("asd-offer-letter");
    expect(turn.card.employeeName?.toLowerCase()).toContain("jane");
    expect(turn.card.locationId).toBe("loc-0311");
    expect(turn.still_needed.map((field) => field.key)).not.toContain("employee_name");
    expect(turn.still_needed.map((field) => field.key)).not.toContain("location");
    expect(turn.still_needed.map((field) => field.key)).not.toContain("pay_line");
    expect(turn.still_needed.map((field) => field.key)).not.toContain("position");
    expect(turn.still_needed.map((field) => field.key)).toEqual(
      expect.arrayContaining(["start_date", "signer_phone"]),
    );
    expect(turn.still_needed.map((field) => field.key)).not.toContain("signer_name");
    expect(turn.still_needed.map((field) => field.key)).not.toContain("signer_title");
    expect(turn.still_needed.map((field) => field.key)).not.toContain("supervisor_name");
  });

  it("asks which role when the request names none, and makes no card", () => {
    const turn = offerLetterTurn({
      askedKey: "asd-offer-letter",
      templates: [ASD, SDIT],
      text: "create an offer letter",
      scope: GLOBAL,
      today: "2026-12-04",
    });
    expect(turn).toMatchObject({
      kind: "ask-role",
      ask_exactly: "Which role is this offer letter for, Assistant Salon Director or Salon Director In Training?",
    });
  });

  it("picks the SDIT letter when that is the role they said", () => {
    expect(offerLetterDecision("asd-offer-letter", "sdit offer letter for Riley Chen")).toBe("sdit-offer-letter");
  });
});

describe("blank lines are the form's own", () => {
  it("does not ask for a line the template already starts with", () => {
    const labels = offerLetterStillNeeded(assistantSalonDirectorOfferDocument(), { name: true, location: true });
    expect(labels.map((field) => field.key)).not.toContain("pay_line");
    expect(labels.map((field) => field.key)).toContain("bonus_effective");
  });
});

/*
 * HR's own chat (7 Dec 2026), audited 8 Dec 2026: "create offer letter for <P> for asd / kearney at 16/hr" made the ASD
 * letter with no location and asked "Location". Her exact words, the person invented. ROLE_SLASH_SALON_ENABLED.
 */
describe("\"<role> / <salon>\" names the salon (ROLE_SLASH_SALON_ENABLED)", () => {
  const HER_WORDS = "create offer letter for Marlo Dresner for asd / kearney at 16/hr";
  const turnFor = (text: string) => offerLetterTurn({ askedKey: "asd-offer-letter", templates: [ASD, SDIT], text, scope: GLOBAL, today: "2026-12-07" });
  const withFlag = (on: boolean, run: () => void) => {
    const before = process.env.ROLE_SLASH_SALON_ENABLED;
    process.env.ROLE_SLASH_SALON_ENABLED = on ? "1" : "0";
    try { run(); } finally { if (before === undefined) delete process.env.ROLE_SLASH_SALON_ENABLED; else process.env.ROLE_SLASH_SALON_ENABLED = before; }
  };

  it("her words, flag on: Kearney is on the card and Location is not asked", () => {
    withFlag(true, () => {
      const turn = turnFor(HER_WORDS);
      expect(turn?.kind).toBe("card");
      if (turn?.kind !== "card") return;
      expect(turn.card.templateKey).toBe("asd-offer-letter");
      expect(turn.card.locationId).toBe("loc-0309");
      expect(turn.still_needed.map((field) => field.key)).not.toContain("location");
    });
  });

  it("her words, flag off: no location, as before", () => {
    withFlag(false, () => {
      const turn = turnFor(HER_WORDS);
      expect(turn?.kind === "card" ? turn.card.locationId : "no card").toBeNull();
    });
  });

  it("a slash that is not after a role names no salon", () => {
    withFlag(true, () => {
      const turn = turnFor("create asd offer letter for Marlo Dresner at 16/hr, start 8/12");
      expect(turn?.kind === "card" ? turn.card.locationId : "no card").toBeNull();
    });
  });
});
