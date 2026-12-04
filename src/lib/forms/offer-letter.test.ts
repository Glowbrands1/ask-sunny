import { describe, expect, it } from "vitest";

import { blankBeforeSubmission } from "./required-fields";
import { canPersonEdit } from "./responsibility";
import { detectTemplateIntent, formRequestPhrase } from "./template-intent";
import { parseFormDocument, fieldsForVariant, mergeFieldText } from "./document";
import { renderFormPdf } from "./pdf-render";
import { hiddenUnsubmittedOfferLetter, OFFER_LETTER_FOOTER, OFFER_LETTER_TEMPLATE_SEEDS, assistantSalonDirectorOfferDocument, salonDirectorInTrainingOfferDocument } from "./offer-letter-library";

/**
 * The two offer letters. Invented values only: the sample letters' people are
 * not in the templates, the seeds or this file.
 */

const FILLED = {
  employee_name: "Quinn Adler",
  form_date: "2026-06-30",
  position: "Full-Time Assistant Salon Director",
  entity_line: "JB & Associates, Inc. dba Sun Tan City",
  location: "NE Lincoln South",
  supervisor_title: "Salon Director",
  supervisor_name: "Jordan Hale",
  start_date: "2026-07-13",
  pay_line: "Hourly pay of $17.50.",
  bonus_line: "Participation in the Assistant Salon Director bonus program",
  bonus_effective: "August 1st, 2026",
  sales_line: "Full commission for sales attained.",
  tanning_line: "Monthly unlimited UV and sunless tanning package.",
  discount_line: "Exclusive employee product discounts within JB & Associates locations.",
  min_weekly_hours: "32",
  peak_weekly_hours: "36",
  peak_season_start: "February 1",
  peak_season_end: "May 31",
  signer_name: "Avery Quinn",
  signer_title: "Regional Director of Operations",
  signer_phone: "402.555.0148",
};

function rows(values: Record<string, string>) {
  return Object.entries(values).map(([fieldKey, value]) => ({ fieldKey, value }));
}

describe("offer letter templates", () => {
  it("publishes one template per role, and the role is the template", () => {
    expect(OFFER_LETTER_TEMPLATE_SEEDS.map((seed) => seed.name)).toEqual([
      "Assistant Salon Director Offer Letter",
      "Salon Director In Training Offer Letter",
    ]);
    expect(OFFER_LETTER_TEMPLATE_SEEDS.map((seed) => seed.layoutFamily)).toEqual(["offer", "offer"]);
    expect(OFFER_LETTER_TEMPLATE_SEEDS.every((seed) => seed.requiredPermission === "create_hiring_form")).toBe(true);
    expect(detectTemplateIntent(formRequestPhrase("Assistant Salon Director Offer Letter"))).toEqual({
      kind: "explicit",
      templateKey: "asd-offer-letter",
    });
    expect(detectTemplateIntent("create an sdit offer letter")).toEqual({
      kind: "explicit",
      templateKey: "sdit-offer-letter",
    });
    expect(detectTemplateIntent("create an offer letter")).toEqual({ kind: "ambiguous", family: "offer" });
  });

  it("keeps the benefits list and the acceptance in each letter's own words", () => {
    const asd = JSON.stringify(assistantSalonDirectorOfferDocument());
    const sdit = JSON.stringify(salonDirectorInTrainingOfferDocument());
    expect(asd).toContain("Two-week paid time off – Accrual per corporate policies");
    expect(asd).toContain("Life Insurance provided by the company.");
    expect(asd).toContain("JB & Associates, Inc.'s employment offers as described in this letter.");
    expect(sdit).toContain("Two-Week paid time off - per corporate accrual policy.");
    expect(sdit).toContain("Life Insurance provided by company.");
    expect(sdit).toContain("JB & Associates, Inc.'s employment offer as described in this letter.");
    expect(asd).toContain("I understand that my acceptance of this offer does not constitute an employment contract");
    expect(sdit).toContain("may be terminated, either by my employer or myself at any time, for any reason, with or without notice.");
  });

  it("starts from the role's defaults and leaves the person, the signer and the dates blank", () => {
    const asd = fieldsForVariant(assistantSalonDirectorOfferDocument(), null);
    const sdit = fieldsForVariant(salonDirectorInTrainingOfferDocument(), null);
    const value = (fields: typeof asd, key: string) => fields.find((field) => field.key === key);
    expect(value(asd, "position")?.defaultValue).toBe("Full-Time Assistant Salon Director");
    expect(value(sdit, "position")?.defaultValue).toBe("Salon Director In Training");
    expect(value(asd, "supervisor_title")?.defaultValue).toBe("Salon Director");
    expect(value(sdit, "supervisor_title")?.defaultValue).toBe("District Manager");
    expect(value(asd, "pay_line")?.defaultValue).toBe("Hourly pay of $16.00.");
    expect(value(sdit, "pay_line")?.defaultValue).toBe("Hourly pay of $18.00.");
    expect(value(asd, "min_weekly_hours")?.defaultValue).toBe("30");
    expect(value(asd, "peak_weekly_hours")?.defaultValue).toBe("35+");
    expect(value(sdit, "min_weekly_hours")?.defaultValue).toBe("40");
    expect(value(sdit, "peak_weekly_hours")?.defaultValue).toBe("45");
    expect(value(sdit, "cell_line")?.defaultValue).toBe("$30 monthly cell phone allowance");
    expect(value(asd, "cell_line")).toBeUndefined();
    for (const key of ["employee_name", "supervisor_name", "start_date", "bonus_effective", "signer_name", "signer_title", "signer_phone"]) {
      expect(value(asd, key)?.defaultValue, key).toBeUndefined();
      expect(value(sdit, key)?.defaultValue, key).toBeUndefined();
    }
    for (const field of [...asd, ...sdit]) {
      expect(canPersonEdit(field.responsibility), field.key).toBe(true);
      expect(field.responsibility === "signature").toBe(false);
    }
  });

  it("refuses approval while a line is blank, and accepts the letter once every line is filled", () => {
    const document = assistantSalonDirectorOfferDocument();
    const defaults = Object.fromEntries(
      fieldsForVariant(document, null)
        .filter((field) => field.defaultValue)
        .map((field) => [field.key, field.defaultValue!]),
    );
    const blank = blankBeforeSubmission(document, null, rows(defaults));
    expect(blank.map((part) => part.key)).toEqual(
      expect.arrayContaining(["supervisor_name", "start_date", "bonus_effective", "signer_name", "signer_phone"]),
    );
    expect(blankBeforeSubmission(document, null, rows({ ...defaults, ...FILLED }))).toEqual([]);
  });

  it("prints the edited numbers and the brand footer, and not the field editor", () => {
    const document = parseFormDocument(assistantSalonDirectorOfferDocument());
    const bytes = renderFormPdf(
      document,
      null,
      { values: FILLED, checked: {} },
      {
        templateName: "Assistant Salon Director Offer Letter",
        templateVersion: 1,
        employeeName: "Quinn Adler",
        formDate: "2026-06-30",
        status: "draft",
      },
    );
    const text = new TextDecoder().decode(bytes);
    expect(text).toContain(OFFER_LETTER_FOOTER);
    expect(text).toContain("Hourly pay of $17.50.");
    expect(text).toContain("Quinn Adler");
    expect(text).toContain("Jordan Hale");
    expect(text).toContain("402.555.0148");
    expect(text).toContain("June 30th, 2026");
    expect(text).toContain("July 13th, 2026");
    expect(text).toContain("minimum of 32 hours per week");
    expect(text).not.toContain("Offer details");
    expect(text).not.toContain("{{");
    const merged = mergeFieldText(
      "Hello {{employee_name}}",
      null,
      { employee_name: "Quinn Adler" },
      fieldsForVariant(document, null),
    );
    expect(merged).toBe("Hello Quinn Adler");
  });

  it("keeps an unsent draft private to its creator, and a sent or approved letter on the ordinary rules", () => {
    const draft = { templateKey: "asd-offer-letter", status: "draft", createdBy: "creator", hrApprovalState: null };
    expect(hiddenUnsubmittedOfferLetter({ id: "creator" }, draft)).toBe(false);
    expect(hiddenUnsubmittedOfferLetter({ id: "someone-else" }, draft)).toBe(true);
    expect(hiddenUnsubmittedOfferLetter({ id: "hr" }, draft)).toBe(true);
    expect(
      hiddenUnsubmittedOfferLetter({ id: "someone-else" }, { ...draft, hrApprovalState: "pending" }),
    ).toBe(false);
    expect(
      hiddenUnsubmittedOfferLetter({ id: "someone-else" }, { ...draft, status: "finalized", hrApprovalState: "approved" }),
    ).toBe(false);
    expect(
      hiddenUnsubmittedOfferLetter({ id: "someone-else" }, { ...draft, templateKey: "coaching" }),
    ).toBe(false);
  });
});
