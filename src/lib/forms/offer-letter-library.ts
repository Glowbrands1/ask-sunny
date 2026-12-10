import { BRAND, field, type TemplateSeed } from "./catalog";
import type { FormBlock, FormDocument, FormField } from "./document";
import { datesInText } from "./form-date-answer";

/**
 * OFFER LETTERS — one template per role.
 *
 * The two letters the business issues (Assistant Salon Director, and Salon
 * Director In Training) share a shape and differ in the role's own lines:
 * who supervises, the bonus program, the sales line, whether a cell-phone
 * allowance is offered, and the weekly hours. Those differences are the
 * template. Choosing the role chooses the template.
 *
 * PERSON-SPECIFIC VALUES ARE FIELDS, NEVER SAMPLE TEXT. A letter starts with
 * the role's own wording (the position, the entity, the bonus program, the
 * hours, the allowances that role carries, and the title the role reports
 * to). The candidate, the salon, the dates and the pay start blank, or —
 * for the name, the letter date and the salon — from the record. The
 * sign-off is the person who starts the letter: their name and their role
 * title, not a name typed into the form. The letter names the supervisor
 * by that title only. Nothing in here is a person's name, a phone number,
 * or a salon from a sample letter.
 *
 * WHAT STAYS THE LETTER'S OWN WORDS. The benefits list, the duties sentence
 * around the hour fields, the at-will acceptance and the signature block.
 * Those are paragraphs, not fields.
 *
 * THE FILL SCREEN HOLDS THE FIELDS (`audience: "screen"`). The PDF prints
 * the letter (`audience: "print"`) with those fields filled in: the
 * JB & Associates letterhead and address band on every page, and no audit
 * line. The fill screen shows the letter too, so editing a number changes
 * the letter on the page.
 */

export const OFFER_LETTER_KEYS = ["asd-offer-letter", "sdit-offer-letter"] as const;

export type OfferLetterKey = (typeof OFFER_LETTER_KEYS)[number];

export function isOfferLetterTemplate(key: string | null | undefined): key is OfferLetterKey {
  return key === "asd-offer-letter" || key === "sdit-offer-letter";
}

/*
 * Port from Ask Bubbles (HR, 8 Dec 2026: "if you tell Bubbles 16 it doesnt add the $ or per hour"). A pay line that is
 * only an amount, with or without "$", "an hour", "/hr", "k" or "per year", is written out: hourly to the cent ("$18.00
 * per hour"), or a yearly salary with comma separators ("$45,000 per year"). A unit the manager typed decides; otherwise
 * the letter's own pay does (both of this company's letters are hourly) when the amount fits it (hourly under 1,000).
 * An amount that does not fit is unclear: it is kept as typed, and the chat asks which it is, never guesses. A line
 * with any other words ("Hourly pay of $16.00.") is the manager's own wording and is kept as typed.
 */
const HOURLY_UNIT = /^(?:\/\s*(?:hr|hour)|(?:per|an?)\s+(?:hr|hour)|hourly|hr|hour)$/i;
const YEARLY_UNIT = /^(?:\/\s*(?:yr|year)|(?:per|an?)\s+(?:yr|year)|annually|annual|yearly|salary|yr|year)$/i;
const AMOUNT_ONLY = /^\$?\s*(\d{1,3}(?:,\d{3})+|\d+)(\.\d{1,2})?\s*(k)?\s*(.*?)\.?$/i;

export type OfferPayReading =
  | { kind: "written"; line: string }
  | { kind: "as_typed" }
  | { kind: "unclear"; amount: string; ask: string };

export function readOfferPay(value: string, letterPay: "hourly" | "salary"): OfferPayReading {
  const found = AMOUNT_ONLY.exec(value.trim());
  if (!found) return { kind: "as_typed" };
  const unit = (found[4] ?? "").trim();
  const hourlySaid = HOURLY_UNIT.test(unit);
  const yearlySaid = YEARLY_UNIT.test(unit);
  if (unit !== "" && !hourlySaid && !yearlySaid) return { kind: "as_typed" };
  const amount = Number(`${found[1]!.replace(/,/g, "")}${found[2] ?? ""}`) * (found[3] ? 1000 : 1);
  if (!Number.isFinite(amount) || amount <= 0) return { kind: "as_typed" };
  const hourly = `$${amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} per hour`;
  const yearly = `$${Math.round(amount).toLocaleString("en-US")} per year`;
  if (hourlySaid) return { kind: "written", line: hourly };
  if (yearlySaid) return { kind: "written", line: yearly };
  if (letterPay === "hourly" && amount < 1000) return { kind: "written", line: hourly };
  if (letterPay === "salary" && amount >= 1000) return { kind: "written", line: yearly };
  const typed = value.trim();
  return { kind: "unclear", amount: typed, ask: `Is ${typed.startsWith("$") ? typed : `$${typed}`} per hour or per year?` };
}

/** The pay line as the letter prints it: written out when it reads clearly, else exactly as typed. */
export function offerPayLine(value: string, letterPay: "hourly" | "salary"): string {
  const read = readOfferPay(value, letterPay);
  return read.kind === "written" ? read.line : value;
}

/** Both of this company's offer letters pay by the hour. */
const OFFER_LETTER_PAY: Record<OfferLetterKey, "hourly" | "salary"> = { "asd-offer-letter": "hourly", "sdit-offer-letter": "hourly" };

/** An offer letter's values with the pay line written out (`offerPayLine`); any other form's values unchanged. */
export function withOfferPayLine(templateKey: string, values: Record<string, string>): Record<string, string> {
  if (!isOfferLetterTemplate(templateKey) || typeof values.pay_line !== "string") return values;
  const written = offerPayLine(values.pay_line, OFFER_LETTER_PAY[templateKey]);
  return written === values.pay_line ? values : { ...values, pay_line: written };
}

/** The question for a pay line the chat wrote that reads neither hourly nor yearly, or null. */
export function offerPayQuestion(templateKey: string, values: Record<string, string>): string | null {
  if (!isOfferLetterTemplate(templateKey) || typeof values.pay_line !== "string") return null;
  const read = readOfferPay(values.pay_line, OFFER_LETTER_PAY[templateKey]);
  return read.kind === "unclear" ? read.ask : null;
}

/*
 * Port from Ask Bubbles (HR, 8 Dec 2026: "when you enter the effective date (for compensation) it uses that date as the
 * date of the letter"). The letter date is the day the letter is written. Only a date the manager gives the letter
 * itself ("letter date 12/1", "date the letter 12/1", "date of the letter is 12/1") is the letter date; the start date,
 * the bonus effective date and every other date belong to those lines.
 */
const LETTER_DATE_BEFORE = /\b(?:letter\s+date|date\s+(?:of\s+)?the\s+letter|letter\s+(?:should\s+be\s+|is\s+)?dated)(?:\s+(?:is|as|to|of|should\s+be|will\s+be))?\s*[:=-]?\s*$/i;

export function offerLetterDateFromWords(text: string, today: string): string {
  const given = datesInText(text, today).filter((found) => LETTER_DATE_BEFORE.test(text.slice(Math.max(0, found.index - 40), found.index)));
  return given.at(-1)?.iso ?? today;
}

/**
 * A draft offer letter that has not been sent for approval exists only for
 * the person who started it. Once it is with HR, the approval rules decide
 * who sees it. An approved letter is a finalized form and is listed with
 * the rest.
 */
export function hiddenUnsubmittedOfferLetter(
  reader: { id: string },
  instance: {
    templateKey: string;
    status: string;
    createdBy: string;
    hrApprovalState?: string | null;
  },
): boolean {
  if (!isOfferLetterTemplate(instance.templateKey)) return false;
  if (instance.status !== "draft") return false;
  if (instance.hrApprovalState) return false;
  return reader.id !== instance.createdBy;
}

/**
 * The address printed in the JB & Associates footer band. The band is an
 * image, so this string is not drawn again as type.
 */
export const OFFER_LETTER_FOOTER = "121 Cherry Hill Blvd., Lincoln NE, 68510";

const ENTITY = "JB & Associates, Inc. dba Sun Tan City";

/* -------------------------------------------------------------- wording --- */

const ASD_ACCEPTANCE =
  "I hereby accept JB & Associates, Inc.'s employment offers as described in this letter. I understand that my acceptance of this offer does not constitute an employment contract and that my employment with JB & Associates, Inc. may be terminated, either by my employer or myself at any time, for any reason, with or without notice.";

const SDIT_ACCEPTANCE =
  "I hereby accept JB & Associates, Inc.'s employment offer as described in this letter. I understand that my acceptance of this offer does not constitute an employment contract and that my employment with JB & Associates, Inc. may be terminated, either by my employer or myself at any time, for any reason, with or without notice.";

const ASD_BENEFITS = [
  "Health, Dental, and Vision Insurance - Per corporate insurance policies.",
  "Participation in a 401K - Per corporate policies.",
  "Two-week paid time off – Accrual per corporate policies",
  "Life Insurance provided by the company.",
] as const;

const SDIT_BENEFITS = [
  "Health, Dental, and Vision Insurance - Per corporate insurance policies.",
  "Participation in 401K - Per corporate policies.",
  "Two-Week paid time off - per corporate accrual policy.",
  "Life Insurance provided by company.",
] as const;

const ASD_DUTIES =
  "This compensation offer is based on the duties and responsibilities discussed along with all future job responsibilities for the position, including a minimum of {{min_weekly_hours}} hours per week and {{peak_weekly_hours}} hours during peak season ({{peak_season_start}} - {{peak_season_end}}) and whenever the time is needed to complete the responsibilities of the {{position}} position. We are pleased to offer you the above-mentioned position and hope that you will find your employment with us to be a rewarding experience. If you have any questions, please call me at {{signer_phone}}.";

const SDIT_DUTIES =
  "This compensation offer is based on the duties and responsibilities discussed along with all future job responsibilities for the position, including a minimum of {{min_weekly_hours}} hours of work per week and {{peak_weekly_hours}} hours per week during peak seasons ({{peak_season_start}} - {{peak_season_end}}) and when handling additional tasks assigned.";

const CLOSING_HOPE =
  "We are pleased to offer you the above-mentioned position and hope that you will find your employment with us to be a rewarding experience. If you have any questions, please call me at {{signer_phone}}.";

/* --------------------------------------------------------------- fields --- */

function offerField(
  key: string,
  label: string,
  responsibility: FormField["responsibility"],
  input: FormField["input"] = "text",
  extra: Partial<FormField> = {},
): FormBlock {
  return {
    kind: "field",
    audience: "screen",
    field: field(key, label, responsibility, input, { required: true, ...extra }),
  };
}

function bullet(text: string): FormBlock {
  return { kind: "paragraph", text, audience: "print", role: "bullet" };
}

function prose(text: string, role?: "heading" | "tight"): FormBlock {
  return { kind: "paragraph", text, audience: "print", ...(role ? { role } : {}) };
}

interface OfferRole {
  key: OfferLetterKey;
  name: string;
  shortName: string;
  description: string;
  displayOrder: number;
  position: string;
  supervisorTitle: string;
  payLine: string;
  /** Printed after the bonus-program field. The date field follows it. */
  bonusTail: string;
  bonusLine: string;
  /** Where the sales line sits relative to the bonus line. */
  salesBeforeBonus: boolean;
  salesLine: string;
  cellLine?: string;
  discountLine: string;
  minHours: string;
  peakHours: string;
  opening: string;
  compensationHeading: string;
  duties: string;
  /** SDIT splits the "we hope" sentence off the duties paragraph. */
  closingHope?: string;
  signerNameLine: string;
  benefits: readonly string[];
  acceptance: string;
}

function offerDocument(role: OfferRole): FormDocument {
  const compensation: FormBlock[] = [prose(role.compensationHeading, "heading")];
  const pay = bullet("- {{pay_line}}");
  const bonus = bullet(`- {{bonus_line}} ${role.bonusTail}`);
  const sales = bullet("- {{sales_line}}");
  compensation.push(pay);
  if (role.salesBeforeBonus) compensation.push(sales, bonus);
  else compensation.push(bonus, sales);
  if (role.cellLine) compensation.push(bullet("- {{cell_line}}"));
  compensation.push(bullet("- {{tanning_line}}"), bullet("- {{discount_line}}"));

  const details: FormBlock[] = [
    { kind: "section", label: "Offer details", audience: "screen" },
    {
      kind: "note",
      audience: "screen",
      text: "Edit every line. The letter below uses what you type, including the pay, the bullets and the dates. Nothing is sent for approval until every line is filled in. The signature is signed on paper.",
    },
    offerField("employee_name", "Candidate name", "system"),
    offerField("form_date", "Letter date", "system", "date"),
    offerField("position", "Position", "manager", "text", { defaultValue: role.position }),
    offerField("entity_line", "Entity line", "manager", "long_text", { defaultValue: ENTITY }),
    offerField("location", "Location", "system"),
    offerField("supervisor_title", "Reports to", "manager", "text", {
      defaultValue: role.supervisorTitle,
      help: "The position they report to. The letter names this title and not a person.",
    }),
    offerField("start_date", "Start date", "manager", "date"),
    offerField("pay_line", "Pay type and amount", "manager", "long_text", {
      defaultValue: role.payLine,
      help: "Hourly pay of a dollar amount, or an annual salary. Edit the whole line.",
    }),
    offerField("bonus_line", "Bonus program line", "manager", "long_text", {
      defaultValue: role.bonusLine,
      help: "The program wording. The letter adds the location and the effective date.",
    }),
    offerField("bonus_effective", "Bonus effective date", "manager", "text", {
      help: "The date the bonus program starts, as it should read in the letter.",
    }),
    offerField("sales_line", "Sales line", "manager", "long_text", { defaultValue: role.salesLine }),
    ...(role.cellLine
      ? [
          offerField("cell_line", "Cell phone allowance", "manager", "long_text", {
            defaultValue: role.cellLine,
          }),
        ]
      : []),
    offerField("tanning_line", "Tanning package", "manager", "long_text", {
      defaultValue: "Monthly unlimited UV and sunless tanning package.",
    }),
    offerField("discount_line", "Employee discount", "manager", "long_text", {
      defaultValue: role.discountLine,
    }),
    offerField("min_weekly_hours", "Minimum weekly hours", "manager", "text", {
      defaultValue: role.minHours,
    }),
    offerField("peak_weekly_hours", "Peak weekly hours", "manager", "text", {
      defaultValue: role.peakHours,
    }),
    offerField("peak_season_start", "Peak season starts", "manager", "text", {
      defaultValue: "February 1",
    }),
    offerField("peak_season_end", "Peak season ends", "manager", "text", {
      defaultValue: "May 31",
    }),
    offerField("signer_name", "Signer name", "system", "text", {
      help: "The person who starts this letter. Filled from who is signed in.",
    }),
    offerField("signer_title", "Signer title", "system", "text", {
      help: "That person's role. Filled from who is signed in.",
    }),
    offerField("signer_phone", "Signer phone", "manager"),
  ];

  return {
    paper: "letter",
    style: {
      letterhead: "banner",
      logo: { assetKey: "jba-letterhead-header", placement: "banner", widthPt: 612 },
      footerBanner: { assetKey: "jba-letterhead-footer" },
      bodyFace: "serif",
      dateFormat: "us",
      margins: "wide",
      signatureLayout: "labeled",
      auditFooter: "none",
      draftMark: "watermark",
    },
    blocks: [
      { kind: "letterhead", brand: BRAND, title: "Offer Letter" },
      ...details,
      prose("{{form_date}}"),
      prose("{{employee_name}},"),
      prose(role.opening),
      ...compensation,
      prose("Benefits:", "heading"),
      ...role.benefits.map((line) => bullet(`- ${line}`)),
      { kind: "page_break", audience: "print" },
      prose(role.duties),
      ...(role.closingHope ? [prose(role.closingHope)] : []),
      prose("Sincerely,"),
      prose(role.signerNameLine, "tight"),
      prose("{{signer_title}}"),
      { kind: "acknowledgement", text: role.acceptance, audience: "print" },
      { kind: "signature_row", label: "Signature", dateLabel: "Date" },
    ],
  };
}

const ASD_OPENING =
  "On behalf of {{entity_line}}, we are pleased to offer you the position of {{position}} at our {{location}} location, under the direct supervision of the {{supervisor_title}}. The compensation for this Full-time position and benefits are described below. The proposed start date for the following benefits and compensation is {{start_date}}.";

const SDIT_OPENING =
  "On behalf of {{entity_line}}, we are pleased to offer you the position of {{position}} for the {{location}} location. This position will be under the direct supervision of the {{supervisor_title}}. The compensation for this full-time position and benefits are described below. The proposed start date of the following benefits and compensation is {{start_date}}.";

export function assistantSalonDirectorOfferDocument(): FormDocument {
  return offerDocument({
    key: "asd-offer-letter",
    name: "Assistant Salon Director Offer Letter",
    shortName: "ASD Offer",
    description:
      "The offer letter for a Full-Time Assistant Salon Director. Pay, bonus, hours and the signer are filled in on the letter.",
    displayOrder: 18,
    position: "Full-Time Assistant Salon Director",
    supervisorTitle: "Salon Director",
    payLine: "Hourly pay of $16.00.",
    bonusLine: "Participation in the Assistant Salon Director bonus program",
    bonusTail: "of the {{location}} location, effective {{bonus_effective}}.",
    salesBeforeBonus: false,
    salesLine: "Full commission for sales attained.",
    discountLine: "Exclusive employee product discounts within JB & Associates locations.",
    minHours: "30",
    peakHours: "35+",
    opening: ASD_OPENING,
    compensationHeading: "Compensation:",
    duties: ASD_DUTIES,
    signerNameLine: "{{signer_name}}",
    benefits: ASD_BENEFITS,
    acceptance: ASD_ACCEPTANCE,
  });
}

export function salonDirectorInTrainingOfferDocument(): FormDocument {
  return offerDocument({
    key: "sdit-offer-letter",
    name: "Salon Director In Training Offer Letter",
    shortName: "SDIT Offer",
    description:
      "The offer letter for a Salon Director In Training, including the cell-phone allowance. Pay, bonus, hours and the signer are filled in on the letter.",
    displayOrder: 19,
    position: "Salon Director In Training",
    supervisorTitle: "District Manager",
    payLine: "Hourly pay of $18.00.",
    bonusLine: "Participation in the Salon Director Bonus Program",
    bonusTail: "for the {{location}} salon beginning {{bonus_effective}}.",
    salesBeforeBonus: true,
    salesLine: "Full bonus for sales attained.",
    cellLine: "$30 monthly cell phone allowance",
    discountLine: "Exclusive employee discounts within JB & Associates locations.",
    minHours: "40",
    peakHours: "45",
    opening: SDIT_OPENING,
    compensationHeading: "Compensation",
    duties: SDIT_DUTIES,
    closingHope: CLOSING_HOPE,
    signerNameLine: "{{signer_name}},",
    benefits: SDIT_BENEFITS,
    acceptance: SDIT_ACCEPTANCE,
  });
}

/* ----------------------------------------------------------------- seeds --- */

function seed(
  document: FormDocument,
  role: Pick<OfferRole, "key" | "name" | "shortName" | "description" | "displayOrder">,
): TemplateSeed {
  return {
    key: role.key,
    name: role.name,
    shortName: role.shortName,
    description: role.description,
    category: "offer_letters",
    layoutFamily: "offer",
    requiredPermission: "create_hiring_form",
    displayOrder: role.displayOrder,
    document,
    variants: [],
    revision: 3,
    revisionNote:
      "Published from the Sun Tan City offer letters for this role. Person-specific values are fields with the role's own defaults. The benefits list, the at-will acceptance and the signature block are the letter's own wording. Revision 2 prints the two-page letter without the audit footer. Revision 3 uses the JB & Associates letterhead and address band on every page, names the supervisor by the role's title only, prints each store as its record's state and place, and signs the letter with the person who started it.",
    bundledPdfName: `${role.name}.pdf`,
  };
}

export const OFFER_LETTER_TEMPLATE_SEEDS: TemplateSeed[] = [
  seed(assistantSalonDirectorOfferDocument(), {
    key: "asd-offer-letter",
    name: "Assistant Salon Director Offer Letter",
    shortName: "ASD Offer",
    description:
      "The offer letter for a Full-Time Assistant Salon Director. Pay, bonus, hours and the signer are filled in on the letter.",
    displayOrder: 18,
  }),
  seed(salonDirectorInTrainingOfferDocument(), {
    key: "sdit-offer-letter",
    name: "Salon Director In Training Offer Letter",
    shortName: "SDIT Offer",
    description:
      "The offer letter for a Salon Director In Training, including the cell-phone allowance. Pay, bonus, hours and the signer are filled in on the letter.",
    displayOrder: 19,
  }),
];
