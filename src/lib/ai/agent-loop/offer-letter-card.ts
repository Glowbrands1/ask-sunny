import { randomUUID } from "node:crypto";

import { fieldsForVariant, type FormDocument, type FormVariant } from "@/lib/forms/document";
import { inlineDraftVariantKey, supportsInlineDraft } from "@/lib/forms/inline-draft";
import { isOfferLetterTemplate, offerLetterDateFromWords, type OfferLetterKey } from "@/lib/forms/offer-letter-library";
import { buildProposal, managerContext } from "@/lib/forms/proposal";
import { detectTemplateIntent, offerTemplateForRole } from "@/lib/forms/template-intent";
import type { AccessScope, ChatFormProposal } from "@/types";

/**
 * Which offer letter a manager's own words name.
 *
 * `null` — this turn is not an offer letter. `ask` — they asked for an offer
 * letter and did not name one role. A key — that role's letter, from the
 * words, which win over a template the model guessed.
 */
export function offerLetterDecision(askedKey: string, text: string): OfferLetterKey | "ask" | null {
  const intent = detectTemplateIntent(text);
  if (intent.kind === "explicit" && isOfferLetterTemplate(intent.templateKey)) return intent.templateKey;
  if (intent.kind === "ambiguous" && intent.family === "offer") return offerTemplateForRole(text) ?? "ask";
  if (isOfferLetterTemplate(askedKey)) return offerTemplateForRole(text) ?? askedKey;
  return null;
}

/**
 * Required lines the letter still does not have.
 *
 * A line the template starts with (the role's pay, the hours) is not asked
 * for. The candidate, the salon and the letter date are filled from the
 * record when the card has them; the date is today's when they named none,
 * which is how every form is dated. Everything else that the form itself
 * marks required and leaves blank is what the reply may ask.
 */
export function offerLetterStillNeeded(
  document: FormDocument,
  have: { name: boolean; location: boolean },
): { key: string; label: string }[] {
  return fieldsForVariant(document, null)
    .filter((field) => field.required === true)
    .filter((field) => {
      if (typeof field.defaultValue === "string" && field.defaultValue.trim() !== "") return false;
      if (field.key === "employee_name" && have.name) return false;
      if (field.key === "location" && have.location) return false;
      if (field.key === "form_date" || field.key === "date") return false;
      // The sign-off is the person who starts the letter, written when the
      // form is created. It is not something the reply asks for.
      if (field.key === "signer_name" || field.key === "signer_title") return false;
      return true;
    })
    .map((field) => ({ key: field.key, label: field.label }));
}

export interface OfferLetterTemplate {
  key: string;
  name: string;
  document: FormDocument | null;
  variants: FormVariant[];
}

export type OfferLetterTurn =
  | { kind: "ask-role"; ask_exactly: string; templates: { key: string; name: string }[] }
  | { kind: "ask-name"; ask_exactly: string; template_key: string }
  | {
      kind: "card";
      card: ChatFormProposal;
      still_needed: { key: string; label: string }[];
      note: string;
    };

/**
 * The offer-letter card, read off the form.
 *
 * The role comes from the manager's words. The candidate is the person they
 * named, staff list or not. The salon is a place they named. The questions
 * left are the form's own required lines that are still blank.
 */
export function offerLetterTurn(input: {
  askedKey: string;
  templates: readonly OfferLetterTemplate[];
  text: string;
  scope: AccessScope;
  today: string;
}): OfferLetterTurn | null {
  const decision = offerLetterDecision(input.askedKey, input.text);
  if (!decision) return null;

  const letters = input.templates.filter((row) => isOfferLetterTemplate(row.key));
  if (decision === "ask") {
    return {
      kind: "ask-role",
      ask_exactly: "Which role is this offer letter for, Assistant Salon Director or Salon Director In Training?",
      templates: letters.map((row) => ({ key: row.key, name: row.name })),
    };
  }

  const chosen = input.templates.find((row) => row.key === decision);
  if (!chosen) return null;

  const built = buildProposal({
    proposalId: randomUUID(),
    templateKey: chosen.key,
    templateName: chosen.name,
    context: managerContext([], { content: input.text }),
    scope: input.scope,
    inlineDraftSupported: supportsInlineDraft(chosen.key, chosen.variants),
    variantKey: inlineDraftVariantKey(chosen.variants),
    today: input.today,
  });
  /*
   * HR, 8 Dec 2026 (found on Ask Bubbles; the same reading here): the letter is dated the day it is written, or the date
   * the manager gives the letter itself, never the start date or a compensation effective date in their words.
   */
  const card = { ...built, formDate: offerLetterDateFromWords(input.text, input.today) };

  if (!card.employeeName) {
    return {
      kind: "ask-name",
      template_key: chosen.key,
      ask_exactly: `Who is this ${chosen.name} for?`,
    };
  }

  const still = chosen.document
    ? offerLetterStillNeeded(chosen.document, { name: true, location: Boolean(card.locationId) })
    : [];
  const note =
    card.status === "needs_location"
      ? "The card has no location yet. Ask which location, once. Do not ask the other letter fields until it is set."
      : still.length === 0
        ? "Every field the form requires is filled from what the manager said or from the form's own starting lines. Ask nothing else."
        : `Ask only for these blank fields, by their labels, in one question: ${still.map((field) => field.label).join("; ")}. Do not ask which role, and do not ask for a field that is not in this list.`;

  return { kind: "card", card, still_needed: still, note };
}
