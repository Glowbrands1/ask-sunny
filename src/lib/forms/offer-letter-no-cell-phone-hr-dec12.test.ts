import { extractText, getDocumentProxy } from "unpdf";
import { describe, expect, it } from "vitest";

import { fieldsForVariant, parseFormDocument } from "./document";
import { assistantSalonDirectorOfferDocument, salonDirectorInTrainingOfferDocument } from "./offer-letter-library";
import { renderFormPdf } from "./pdf-render";

/**
 * HR, 12 Dec 2026 (exact words): "Assistant Salon Directors for STC and Assistant Store Managers for BCS are NOT
 * entitled to cell phone reimbursements so please update the offer letters accordingly."
 *
 * The Assistant Salon Director letter has never had a cell phone line (only the Salon Director In Training letter
 * does). This keeps it that way: no field, and nothing printed even if a value is stored under the SDIT key. The
 * sibling app's Assistant Manager letter did ask for one and was fixed there. Every person here is invented.
 */
const HR = "Assistant Salon Directors for STC and Assistant Store Managers for BCS are NOT entitled to cell phone reimbursements so please update the offer letters accordingly.";

describe(`HR, 12 Dec 2026: "${HR}"`, () => {
  it("the Assistant Salon Director letter has no cell phone allowance, on screen or on paper", async () => {
    const raw = assistantSalonDirectorOfferDocument();
    expect(JSON.stringify(raw)).not.toMatch(/cell[- ]phone|cell_line/i);
    const document = parseFormDocument(raw);
    expect(fieldsForVariant(document, null).map((field) => field.key)).not.toContain("cell_line");
    const bytes = renderFormPdf(
      document,
      null,
      { values: { employee_name: "Quinn Adler", position: "Full-Time Assistant Salon Director", cell_line: "$30 monthly cell phone allowance" }, checked: {} },
      { templateName: "Assistant Salon Director Offer Letter", templateVersion: 3, employeeName: "Quinn Adler", formDate: "2026-12-12", status: "draft" },
    );
    const text = String((await extractText(await getDocumentProxy(bytes.slice()), { mergePages: true })).text);
    expect(text).toContain("Assistant Salon Director");
    expect(text).not.toMatch(/cell phone/i);
  });

  it("the Salon Director In Training letter keeps its allowance", () => {
    const keys = fieldsForVariant(parseFormDocument(salonDirectorInTrainingOfferDocument()), null).map((field) => field.key);
    expect(keys).toContain("cell_line");
  });
});
