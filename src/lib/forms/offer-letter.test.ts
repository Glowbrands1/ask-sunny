import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { extractText, getDocumentProxy } from "unpdf";
import { describe, expect, it } from "vitest";

import { imageAssetBytes, resolveImageAsset } from "./assets";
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

  it("prints the letter like the Word original, and not the field editor", async () => {
    const document = parseFormDocument(assistantSalonDirectorOfferDocument());
    const meta = {
      templateName: "Assistant Salon Director Offer Letter",
      templateVersion: 1,
      employeeName: "Quinn Adler",
      formDate: "2026-06-30",
      status: "draft" as const,
    };
    const bytes = renderFormPdf(document, null, { values: FILLED, checked: {} }, meta);
    const raw = Buffer.from(bytes).toString("latin1");
    const pdf = await getDocumentProxy(bytes.slice());
    expect(pdf.numPages).toBe(2);
    const extracted = await extractText(pdf, { mergePages: false });
    const pages = Array.isArray(extracted.text) ? extracted.text : [extracted.text];
    const page1 = pages[0].replace(/\s+/g, " ");
    const page2 = pages[1].replace(/\s+/g, " ");

    expect(page1).toContain(OFFER_LETTER_FOOTER);
    expect(page2).toContain(OFFER_LETTER_FOOTER);
    expect(page1).toContain("June 30th, 2026");
    expect(page1).toContain("Quinn Adler,");
    expect(page1).toContain("Hourly pay of $17.50.");
    expect(page1).toContain("Jordan Hale");
    expect(page1).toContain("Compensation:");
    expect(page1).toContain("Benefits:");
    expect(page1).not.toContain("Sincerely");
    expect(page1).not.toContain("Offer Letter");
    expect(page1).not.toContain("SUN TAN CITY");

    expect(page2).toContain("minimum of 32 hours per week");
    expect(page2).toContain("402.555.0148");
    expect(page2).toContain("Sincerely,");
    expect(page2).toContain("Avery Quinn");
    expect(page2).toContain("Regional Director of Operations");
    expect(page2).toContain("employment offers as described in this letter");
    expect(page2).toContain("Signature");
    expect(page2).toContain("Date");
    expect(page2).not.toContain("Compensation:");

    expect(raw).toContain("/DCTDecode");
    expect(raw.split("/Im1 Do").length - 1).toBe(2);
    expect(raw).toContain("DRAFT");
    expect(raw).not.toContain("Template v1");
    expect(raw).not.toContain("Page 1 of");
    expect(raw).not.toContain("Offer details");
    expect(raw).not.toContain("{{");

    const finalized = Buffer.from(
      renderFormPdf(document, null, { values: FILLED, checked: {} }, { ...meta, status: "finalized" }),
    ).toString("latin1");
    expect(finalized).not.toContain("DRAFT");

    const blank = await extractText(
      await getDocumentProxy(
        renderFormPdf(document, null, { values: { ...FILLED, supervisor_name: "" }, checked: {} }, meta),
      ),
      { mergePages: true },
    );
    expect(String(blank.text)).toContain("________");

    const merged = mergeFieldText(
      "Hello {{employee_name}}",
      null,
      { employee_name: "Quinn Adler" },
      fieldsForVariant(document, null),
    );
    expect(merged).toBe("Hello Quinn Adler");

    const sdit = await getDocumentProxy(
      renderFormPdf(
        parseFormDocument(salonDirectorInTrainingOfferDocument()),
        null,
        {
          values: {
            ...FILLED,
            employee_name: "Riley Chen",
            position: "Salon Director In Training",
            pay_line: "Hourly pay of $18.00.",
            cell_line: "$30 monthly cell phone allowance",
            sales_line: "Full bonus for sales attained.",
          },
          checked: {},
        },
        { ...meta, status: "finalized", employeeName: "Riley Chen", templateName: "Salon Director In Training Offer Letter" },
      ).slice(),
    );
    expect(sdit.numPages).toBe(2);
  });

  it("uses the same letterhead bytes the page shows", () => {
    const asset = resolveImageAsset("stc-letterhead");
    expect(asset?.encoding).toBe("jpeg");
    const bundled = imageAssetBytes(asset!);
    const file = readFileSync("public/brand/stc-letterhead.jpg");
    expect(createHash("sha256").update(bundled).digest("hex")).toBe(asset!.sha256);
    expect(createHash("sha256").update(file).digest("hex")).toBe(asset!.sha256);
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
