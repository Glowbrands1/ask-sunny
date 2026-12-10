import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { extractText, getDocumentProxy } from "unpdf";
import { describe, expect, it } from "vitest";

import { imageAssetBytes, resolveImageAsset } from "./assets";
import { blankBeforeSubmission } from "./required-fields";
import { canPersonEdit } from "./responsibility";
import { detectTemplateIntent, formRequestPhrase } from "./template-intent";
import { parseFormDocument, fieldsForVariant, mergeFieldText, type FormDocument } from "./document";
import {
  letterLocation,
  OFFER_LETTER_LOCATIONS,
  offerLetterLocationName,
  offerLetterLocationsMissingStateOrPlace,
} from "./offer-letter-locations";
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

function letterText(document: FormDocument, values: Record<string, string>): string {
  const fields = fieldsForVariant(document, null);
  return document.blocks
    .map((block) =>
      block.kind === "paragraph" || block.kind === "acknowledgement"
        ? mergeFieldText(block.text, null, values, fields)
        : "",
    )
    .join(" ");
}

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
    expect(value(asd, "supervisor_name")).toBeUndefined();
    expect(value(sdit, "supervisor_name")).toBeUndefined();
    for (const key of ["employee_name", "start_date", "bonus_effective", "signer_name", "signer_title", "signer_phone"]) {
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
      expect.arrayContaining(["start_date", "bonus_effective", "signer_name", "signer_phone"]),
    );
    expect(blank.map((part) => part.key)).not.toContain("supervisor_name");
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

    expect(page1).not.toContain("suntancity.com");
    expect(page2).not.toContain("suntancity.com");
    expect(OFFER_LETTER_FOOTER).toContain("121 Cherry Hill Blvd.");
    expect(page1).toContain("June 30th, 2026");
    expect(page1).toContain("Quinn Adler,");
    expect(page1).toContain("Hourly pay of $17.50.");
    expect(page1).toContain("under the direct supervision of the Salon Director");
    expect(page1).toContain("at our NE Lincoln South location");
    expect(page1).not.toContain("Jordan Hale");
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

    expect(raw.split("/Im1 Do").length - 1).toBe(2);
    expect(raw.split("/Im2 Do").length - 1).toBe(2);
    expect(raw).toContain("DRAFT");
    expect(raw).not.toContain("Template v1");
    expect(raw).not.toContain("Page 1 of");
    expect(raw).not.toContain("Offer details");
    expect(page1).not.toContain("{{");
    expect(page2).not.toContain("{{");

    const finalized = Buffer.from(
      renderFormPdf(document, null, { values: FILLED, checked: {} }, { ...meta, status: "finalized" }),
    ).toString("latin1");
    expect(finalized).not.toContain("DRAFT");

    const blank = await extractText(
      await getDocumentProxy(
        renderFormPdf(document, null, { values: { ...FILLED, signer_name: "" }, checked: {} }, meta),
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
            supervisor_title: "District Manager",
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
    const sditText = String((await extractText(sdit, { mergePages: true })).text).replace(/\s+/g, " ");
    expect(sditText).toContain("under the direct supervision of the District Manager");
    expect(sditText).toContain("for the NE Lincoln South salon");

    const kearney = await extractText(
      await getDocumentProxy(
        renderFormPdf(
          document,
          null,
          { values: { ...FILLED, location: "Kearney" }, checked: {} },
          { ...meta, status: "finalized" },
        ).slice(),
      ),
      { mergePages: true },
    );
    const kearneyText = String(kearney.text).replace(/\s+/g, " ");
    expect(kearneyText).toContain("at our NE Kearney location");
    expect(kearneyText).toContain("of the NE Kearney location");
    expect(kearneyText).not.toContain("at our Kearney location");
  });

  it("prints every store as its record's state and place, in the opening and the bonus line", () => {
    expect(offerLetterLocationsMissingStateOrPlace()).toEqual([]);
    const asd = assistantSalonDirectorOfferDocument();
    const sdit = salonDirectorInTrainingOfferDocument();
    for (const location of OFFER_LETTER_LOCATIONS) {
      const name = offerLetterLocationName(location);
      expect(letterLocation(location.place), location.salonNumber).toBe(name);
      expect(letterLocation(name), location.salonNumber).toBe(name);
      const asdText = letterText(asd, { ...FILLED, location: location.place });
      expect(asdText, location.salonNumber).toContain(`at our ${name} location`);
      expect(asdText, location.salonNumber).toContain(`of the ${name} location`);
      expect(asdText, location.salonNumber).not.toContain(`at our ${location.place} location`);
      const sditText = letterText(sdit, { ...FILLED, location: location.place });
      expect(sditText, location.salonNumber).toContain(`for the ${name} location`);
      expect(sditText, location.salonNumber).toContain(`for the ${name} salon`);
    }
    // "Lincoln" is three stores. The letter does not pick one.
    expect(letterLocation("Lincoln")).toBe("Lincoln");
  });

  it("prints a short store name with its state", () => {
    expect(letterLocation("Wornall")).toBe("MO Kansas City Wornall");
    expect(letterLocation("O Street")).toBe("NE Lincoln O Street");
    expect(letterLocation("O St")).toBe("NE Lincoln O Street");
    expect(letterLocation("27th Street")).toBe("NE Lincoln 27th Street");
    expect(letterLocation("Pine Lake")).toBe("NE Lincoln Pine Lake");
    expect(letterLocation("Pacific")).toBe("NE Omaha Pacific");
    expect(letterLocation("Merle Hay")).toBe("IA Des Moines Merle Hay");
    expect(letterLocation("Shawnee")).toBe("KS Shawnee Mission Pkwy");
    expect(letterLocation("St Joe")).toBe("MO St Joseph");
    const asd = assistantSalonDirectorOfferDocument();
    const text = letterText(asd, { ...FILLED, location: "O St" });
    expect(text).toContain("at our NE Lincoln O Street location");
    expect(text).toContain("of the NE Lincoln O Street location");
    expect(text).not.toContain("at our O St location");
  });

  it("names who the role reports to by that title, and not a person", () => {
    const asd = assistantSalonDirectorOfferDocument();
    const sdit = salonDirectorInTrainingOfferDocument();
    const sentence = (document: FormDocument) => {
      const block = document.blocks.find(
        (entry) => entry.kind === "paragraph" && entry.text.includes("direct supervision"),
      );
      if (!block || block.kind !== "paragraph") throw new Error("no supervision sentence");
      return block.text;
    };
    expect(sentence(asd)).toContain("the {{supervisor_title}}");
    expect(sentence(asd)).not.toContain("supervisor_name");
    expect(sentence(sdit)).toContain("the {{supervisor_title}}");
    expect(sentence(sdit)).not.toContain("supervisor_name");
    const fields = fieldsForVariant(asd, null);
    const asWritten = mergeFieldText(sentence(asd), null, { ...FILLED, supervisor_title: "Area Leader" }, fields);
    expect(asWritten).toContain("under the direct supervision of the Area Leader");
    expect(asWritten).not.toContain("under the direct supervision of the Salon Director");
    expect(asWritten).not.toContain("Quinn Adler");
    expect(asWritten).not.toContain("Avery Quinn");
    const sditFields = fieldsForVariant(sdit, null);
    const sditSentence = mergeFieldText(
      sentence(sdit),
      null,
      { ...FILLED, supervisor_title: "District Manager" },
      sditFields,
    );
    expect(sditSentence).toContain("under the direct supervision of the District Manager");
    expect(sditSentence).not.toContain("Quinn Adler");
    expect(fieldsForVariant(asd, null).some((field) => field.key === "supervisor_name")).toBe(false);
    expect(fieldsForVariant(sdit, null).some((field) => field.key === "supervisor_name")).toBe(false);
  });

  it("uses the same letterhead bytes the page shows", () => {
    for (const [key, file] of [
      ["jba-letterhead-header", "public/brand/jba-letterhead-header.png"],
      ["jba-letterhead-footer", "public/brand/jba-letterhead-footer.png"],
    ] as const) {
      const asset = resolveImageAsset(key);
      expect(asset?.encoding).toBe("png");
      const bundled = imageAssetBytes(asset!);
      expect(createHash("sha256").update(bundled).digest("hex")).toBe(asset!.sha256);
      expect(createHash("sha256").update(readFileSync(file)).digest("hex")).toBe(asset!.sha256);
    }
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
