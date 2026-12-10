import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { extractText, getDocumentProxy } from "unpdf";

import { fakeSupabase, type FakeStore } from "@/test/fake-supabase";

/**
 * ============================================================================
 * HR, 9 Dec 2026 (exact words): TWO PAY BOXES ON EVERY OFFER LETTER
 * ============================================================================
 *
 * "if someone tells Bubbles in the offer letter that it's for a general manager and the pay is $45,000, Do they have to
 * be specific to say it's $45,000 per year? Because if they just— because obviously we're not paying $45 an hour. So
 * that's, that's where I think, I don't know if we give them boxes where they enter the hourly pay or an annual salary
 * so that it always transfers over to the letter correctly." Earlier: "if you just put in $16,000, then on the offer
 * letter it just says $16,000. There's no dollar sign in front of it. And it doesn't say per hour".
 *
 * OFFER_PAY_BOXES_ENABLED (`offer-pay-boxes.ts`). Every person here is invented.
 */

const store: FakeStore = {
  form_instances: [],
  form_instance_values: [],
  form_instance_events: [],
  form_template_versions: [],
  form_templates: [],
  form_template_current: [],
  form_template_assets: [],
};

vi.mock("@/lib/supabase/server", () => ({
  getSupabaseAdmin: () => fakeSupabase(store),
}));

const { ensureTemplateLibrary } = await import("./repository");
const { createInstance, saveInstanceValues, loadInstance, finalizePreflight, RequiredFieldsBlankError } = await import("./instances");
const { parseFormDocument, fieldsForVariant, mergeFieldText } = await import("./document");
const { renderFormPdf } = await import("./pdf-render");
const { assistantSalonDirectorOfferDocument, salonDirectorInTrainingOfferDocument } = await import("./offer-letter-library");
const pay = await import("./offer-pay-boxes");

const HR_GM = "if someone tells Bubbles in the offer letter that it's for a general manager and the pay is $45,000";
const HR_16000 = "if you just put in $16,000, then on the offer letter it just says $16,000. There's no dollar sign in front of it. And it doesn't say per hour";

const FILLED: Record<string, string> = {
  employee_name: "Quinn Adler",
  form_date: "2026-06-30",
  position: "Salon Director In Training",
  entity_line: "JB & Associates, Inc. dba Sun Tan City",
  location: "NE Lincoln South",
  supervisor_title: "District Manager",
  start_date: "2026-07-13",
  bonus_line: "Participation in the Salon Director Bonus Program",
  bonus_effective: "August 1st, 2026",
  sales_line: "Full bonus for sales attained.",
  cell_line: "$30 monthly cell phone allowance",
  tanning_line: "Monthly unlimited UV and sunless tanning package.",
  discount_line: "Exclusive employee discounts within JB & Associates locations.",
  min_weekly_hours: "40",
  peak_weekly_hours: "45",
  peak_season_start: "February 1",
  peak_season_end: "May 31",
  signer_name: "Avery Quinn",
  signer_title: "Regional Director of Operations",
  signer_phone: "402.555.0148",
};

async function pdfText(values: Record<string, string>, raw = salonDirectorInTrainingOfferDocument()): Promise<string> {
  const bytes = renderFormPdf(parseFormDocument(raw), null, { values, checked: {} }, {
    templateName: "Salon Director In Training Offer Letter",
    templateVersion: 3,
    employeeName: "Quinn Adler",
    formDate: "2026-06-30",
    status: "draft",
  });
  return String((await extractText(await getDocumentProxy(bytes.slice()), { mergePages: true })).text).replace(/\s+/g, " ");
}

function letterText(values: Record<string, string>): string {
  const document = parseFormDocument(salonDirectorInTrainingOfferDocument());
  const fields = fieldsForVariant(document, null);
  return document.blocks.map((block) => (block.kind === "paragraph" ? mergeFieldText(block.text, null, values, fields) : "")).join(" ");
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("HR, 9 Dec 2026: the offer letter takes the pay in two boxes", () => {
  it("on: both letters show Hourly pay ($ per hour) and Annual salary ($ per year) in place of the typed pay line", () => {
    vi.stubEnv(pay.OFFER_PAY_BOXES_FLAG, "true");
    for (const raw of [assistantSalonDirectorOfferDocument(), salonDirectorInTrainingOfferDocument()]) {
      const fields = fieldsForVariant(parseFormDocument(raw), null);
      const keys = fields.map((field) => field.key);
      expect(keys).not.toContain("pay_line");
      const hourly = fields.find((field) => field.key === "pay_hourly");
      const annual = fields.find((field) => field.key === "pay_annual");
      expect(hourly?.label).toBe("Hourly pay ($ per hour)");
      expect(annual?.label).toBe("Annual salary ($ per year)");
      // Where the pay line stood: after the start date, before the bonus.
      expect(keys.indexOf("pay_hourly")).toBe(keys.indexOf("start_date") + 1);
      expect(keys.indexOf("pay_annual")).toBe(keys.indexOf("pay_hourly") + 1);
      // Neither starts with a sample amount: the manager enters one.
      expect(hourly?.defaultValue).toBeUndefined();
      expect(annual?.defaultValue).toBeUndefined();
    }
  });

  it("off: the letter is read as stored (the one pay line)", () => {
    const keys = fieldsForVariant(parseFormDocument(salonDirectorInTrainingOfferDocument()), null).map((field) => field.key);
    expect(keys).toContain("pay_line");
    expect(keys).not.toContain("pay_hourly");
  });

  it(`"${HR_16000}": 16 in Hourly pay prints "$16.00 per hour"`, async () => {
    vi.stubEnv(pay.OFFER_PAY_BOXES_FLAG, "true");
    const text = await pdfText({ ...FILLED, pay_hourly: "16" });
    expect(text).toContain("- $16.00 per hour");
    expect(letterText({ ...FILLED, pay_hourly: "16.5" })).toContain("- $16.50 per hour");
  });

  it(`"${HR_GM}": 45000 in Annual salary prints "$45,000 per year", never $45 an hour`, async () => {
    vi.stubEnv(pay.OFFER_PAY_BOXES_FLAG, "true");
    const text = await pdfText({ ...FILLED, pay_annual: "45000" });
    expect(text).toContain("- $45,000 per year");
    expect(text).not.toMatch(/\$45(?:\.00)? per hour/);
    expect(letterText({ ...FILLED, pay_annual: "$45,000" })).toContain("- $45,000 per year");
  });

  it("a letter saved before the boxes, its pay line filled and the boxes empty, prints exactly as before", async () => {
    const old = { ...FILLED, pay_line: "Hourly pay of $18.00." };
    const before = await pdfText(old);
    expect(before).toContain("- Hourly pay of $18.00.");
    vi.stubEnv(pay.OFFER_PAY_BOXES_FLAG, "true");
    expect(await pdfText(old)).toBe(before);
  });
});

describe("HR, 9 Dec 2026: a box takes an amount, and the letter has exactly one", () => {
  it(`"${HR_16000}": $16,000 is refused in Hourly pay with the reason, and a word is refused in either box`, () => {
    expect(pay.offerPayBoxRefusal("pay_hourly", "$16,000")).toBe('$16,000 is not an hourly rate. If it is a yearly salary, type it in "Annual salary ($ per year)".');
    expect(pay.offerPayBoxRefusal("pay_annual", "16")).toBe('$16.00 is not a yearly salary. If it is hourly pay, type it in "Hourly pay ($ per hour)".');
    expect(pay.offerPayBoxRefusal("pay_annual", "forty five thousand")).toBe('"forty five thousand" is not an amount. Type only the number in "Annual salary ($ per year)", for example 45000. The letter adds the $ and "per year".');
    expect(pay.offerPayBoxRefusal("pay_hourly", "16 per hour")).toMatch(/is not an amount/);
    for (const fine of ["16", "$16", "16.50", "$45,000", "45000", ""]) {
      const key = Number(fine.replace(/[$,]/g, "")) >= 1000 ? "pay_annual" : "pay_hourly";
      expect(pay.offerPayBoxRefusal(key, fine), fine).toBeNull();
    }
  });

  beforeEach(async () => {
    for (const rows of Object.values(store)) rows.length = 0;
  });

  async function newLetter() {
    await ensureTemplateLibrary("system");
    const instance = await createInstance({
      templateKey: "sdit-offer-letter",
      variantKey: null,
      employeeName: "Quinn Adler",
      locationName: "Kearney",
      createdBy: "user-a",
      createdByName: "Casey Quinn",
      createdByRole: "regional_manager",
      source: "manual",
      formDate: "2026-06-30",
    });
    return instance.id;
  }

  const issue = async (id: string) => {
    const loaded = await loadInstance(id);
    try {
      finalizePreflight(loaded!);
      return null;
    } catch (error) {
      if (error instanceof RequiredFieldsBlankError) return error.message;
      throw error;
    }
  };

  it("the save refuses a word in a box with the reason, and stores nothing for it", async () => {
    vi.stubEnv(pay.OFFER_PAY_BOXES_FLAG, "true");
    const id = await newLetter();
    const saved = await saveInstanceValues(id, { values: { ...FILLED, pay_hourly: "sixteen" }, checked: {} }, "user-a");
    expect(saved.rejected).toContainEqual({ key: "pay_hourly", reason: expect.stringContaining('"sixteen" is not an amount') });
    const stored = (await loadInstance(id))!.values.find((row) => row.fieldKey === "pay_hourly");
    expect(stored?.value ?? "").toBe("");
  });

  it("sending is refused with neither box, and with both, and allowed with one", async () => {
    vi.stubEnv(pay.OFFER_PAY_BOXES_FLAG, "true");
    const id = await newLetter();
    await saveInstanceValues(id, { values: FILLED, checked: {} }, "user-a");
    expect(await issue(id)).toBe('Enter the pay before this letter is sent: the amount in "Hourly pay ($ per hour)" or in "Annual salary ($ per year)".');
    await saveInstanceValues(id, { values: { pay_hourly: "18", pay_annual: "45000" }, checked: {} }, "user-a");
    expect(await issue(id)).toBe('Fill in only one pay box, "Hourly pay ($ per hour)" or "Annual salary ($ per year)". Clear the one that does not apply.');
    await saveInstanceValues(id, { values: { pay_hourly: "" }, checked: {} }, "user-a");
    expect(await issue(id)).toBeNull();
  });

  it("a letter started before the boxes (its pay line filled) is still sent with both boxes empty", async () => {
    // Created with the flag off: the stored pay line is the role's own, as on every letter already saved.
    const id = await newLetter();
    expect((await loadInstance(id))!.values.find((row) => row.fieldKey === "pay_line")?.value).toBe("Hourly pay of $18.00.");
    await saveInstanceValues(id, { values: FILLED, checked: {} }, "user-a");
    vi.stubEnv(pay.OFFER_PAY_BOXES_FLAG, "true");
    expect(await issue(id)).toBeNull();
  });
});

describe("HR, 9 Dec 2026: the chat writes the box the manager's words name, and asks when they name none", () => {
  it(`"${HR_GM}": no per hour or per year, so the chat asks, never guesses`, () => {
    expect(pay.offerPayFromWords(HR_GM)).toEqual({ kind: "unclear", amount: "45,000", ask: "Is $45,000 per hour or per year?" });
    expect(pay.offerPayFromWords("the pay is 45000")).toEqual({ kind: "unclear", amount: "45000", ask: "Is $45000 per hour or per year?" });
    // The size of the amount decides nothing.
    expect(pay.offerPayFromWords("pay is $16")?.kind).toBe("unclear");
  });

  it("the manager's unit decides the box", () => {
    expect(pay.offerPayFromWords("the pay is $45,000 per year")).toMatchObject({ kind: "stated", key: "pay_annual", amount: "45,000" });
    expect(pay.offerPayFromWords("salary of $45,000")).toMatchObject({ kind: "stated", key: "pay_annual" });
    expect(pay.offerPayFromWords("45k annual")).toMatchObject({ kind: "stated", key: "pay_annual", amount: "45000" });
    expect(pay.offerPayFromWords("$16 an hour")).toMatchObject({ kind: "stated", key: "pay_hourly", amount: "16" });
    expect(pay.offerPayFromWords("16.50/hr starting 12/15")).toMatchObject({ kind: "stated", key: "pay_hourly", amount: "16.50" });
    expect(pay.offerPayFromWords("hourly pay $17")).toMatchObject({ kind: "stated", key: "pay_hourly", amount: "17" });
    // The answer to the app's question, in the next message.
    expect(pay.offerPayFromWords(`${HR_GM}\nper year`, "per year")).toMatchObject({ kind: "stated", key: "pay_annual", amount: "45,000" });
    expect(pay.offerPayFromWords("pay is $16\nhourly", "hourly")).toMatchObject({ kind: "stated", key: "pay_hourly", amount: "16" });
  });

  it("a unit said about another amount in an earlier message decides nothing", () => {
    expect(pay.offerPayFromWords("SDIT offer letter for Quinn Adler, $45,000 per year\nmake it 18", "make it 18")).toEqual({ kind: "unclear", amount: "18", ask: "Is $18 per hour or per year?" });
  });

  it("hours, dates and counts are not pay", () => {
    expect(pay.offerPayFromWords("SDIT offer letter for Quinn Adler, 40 hours a week, start date 12/15/2026")).toBeNull();
  });

  it("the chat's write: into the named box, the other cleared; an amount not said, or no unit, writes nothing", () => {
    expect(pay.routeOfferPay({ pay_hourly: "45000" }, "pay is $45,000 a year")).toEqual({ values: { pay_annual: "45,000", pay_hourly: "" }, ask: null, refused: [] });
    expect(pay.routeOfferPay({ pay_line: "$16.00 per hour" }, "make the pay $16 an hour")).toEqual({ values: { pay_hourly: "16", pay_annual: "" }, ask: null, refused: [] });
    const unclear = pay.routeOfferPay({ pay_annual: "45000" }, HR_GM);
    expect(unclear.values).toEqual({});
    expect(unclear.ask).toBe("Is $45,000 per hour or per year?");
    const invented = pay.routeOfferPay({ pay_hourly: "18" }, "make the pay $16 an hour");
    expect(invented.values).toEqual({});
    expect(invented.refused[0]?.reason).toMatch(/is not a pay the manager said/);
  });
});

describe("HR, 9 Dec 2026: the chat's offer-letter card asks the unit, never guesses", async () => {
  const { offerLetterTurn } = await import("@/lib/ai/agent-loop/offer-letter-card");
  const GLOBAL: import("@/types").AccessScope = { level: "global", primaryAreaId: null, alsoCoversAreaIds: [] };
  const templates = () => [{ key: "sdit-offer-letter", name: "Salon Director In Training Offer Letter", document: parseFormDocument(salonDirectorInTrainingOfferDocument()), variants: [] }];
  const turn = (text: string, payWords?: { words: string; latest: string }) =>
    offerLetterTurn({ askedKey: "sdit-offer-letter", templates: templates(), text, scope: GLOBAL, today: "2026-12-09", ...(payWords ? { payWords } : {}) });

  it(`"the pay is $45,000" with no unit: the card asks "Is $45,000 per hour or per year?"`, () => {
    vi.stubEnv(pay.OFFER_PAY_BOXES_FLAG, "true");
    const card = turn("SDIT offer letter for Quinn Adler, the pay is $45,000");
    expect(card?.kind).toBe("card");
    if (card?.kind !== "card") return;
    expect(card.payAsk).toBe("Is $45,000 per hour or per year?");
    expect(card.note).toContain('"Is $45,000 per hour or per year?"');
    expect(card.payStated).toBeUndefined();
  });

  it("per year said: no question, and the card knows the letter reads $45,000 per year; no pay at all: the pay is asked for", () => {
    vi.stubEnv(pay.OFFER_PAY_BOXES_FLAG, "true");
    const said = turn("SDIT offer letter for Quinn Adler, $45,000 per year");
    expect(said?.kind === "card" && said.payAsk).toBeFalsy();
    expect(said?.kind === "card" && said.payStated).toBe("$45,000 per year");
    const none = turn("SDIT offer letter for Quinn Adler");
    expect(none?.kind === "card" && none.still_needed.map((field) => field.key)).toContain("pay");
  });

  it("off: the card is as before (no pay question)", () => {
    const card = turn("SDIT offer letter for Quinn Adler, the pay is $45,000");
    expect(card?.kind === "card" && card.payAsk).toBeFalsy();
    expect(card?.kind === "card" && card.still_needed.map((field) => field.key)).not.toContain("pay");
  });
});
