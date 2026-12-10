/**
 * ============================================================================
 * A FORM FOR SOMEONE WHO WORKS AT NO LOCATION (NON_SALON_EMPLOYEE_NO_LOCATION_ENABLED; Pau, 7 Dec 2026)
 * ============================================================================
 *
 * "A policy review for a non-store employee (corporate office) must not ask for a store." The manager's own words that say
 * the person works at no location of the app's kind: the corporate, home or head office, a support center, or "not at a
 * <place>". Read only from the manager's words of this request, as a fact; the staff list's own marker
 * (`RosterEmployee.nonLocation`) and the model's no_<place>_evidence are the other two ways. Mechanism only: the place
 * word is the app config's; no company's location names are written here.
 *
 * Narrow on purpose: "corporate" alone ("the corporate dress code", "corporate called me") is no statement about where
 * the person works, so only "works / is / based at the corporate office", "a corporate employee" and the like count.
 */
const OFFICE = String.raw`(?:corporate|home|head)\s+office|corporate|support\s+cent(?:er|re)|headquarters|hq`;

export function saysNoLocation(text: string, place: string): boolean {
  const said = text.toLowerCase().replace(/[‘’ʼ`]/g, "'");
  const placeWord = place.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const patterns = [
    new RegExp(String.raw`\b(?:works?|working|worked|is|she's|he's|they're|are|based|sits?|employed)\s+(?:at|in|out\s+of|for)\s+(?:the\s+|our\s+)?(?:${OFFICE})\b`),
    new RegExp(String.raw`\b(?:a|an|our|the)\s+(?:corporate|home\s+office|head\s+office|support\s+cent(?:er|re))\s+(?:employee|team\s+member|staff(?:\s+member)?)\b`),
    new RegExp(String.raw`\b(?:not|never)\s+(?:at|in|from|assigned\s+to)\s+(?:a|any)\s+${placeWord}\b`),
    new RegExp(String.raw`\b(?:doesn't|does\s+not|don't|do\s+not|isn't|is\s+not)\s+(?:work\s+)?(?:at|in|assigned\s+to)\s+(?:a|any)\s+${placeWord}\b`),
    new RegExp(String.raw`\bnon[-\s]?${placeWord}\s+(?:employee|team\s+member|staff)\b`),
  ];
  return patterns.some((pattern) => pattern.test(said));
}
