import { withoutAppLines } from "@/lib/ai/app-sentences";
import { placeFromCueEnabled, roleSlashSalonEnabled } from "@/lib/config/chat-quality-flags";

import { readSalonMentions, type SalonMention } from "./salon-mention";

/*
 * PLACE_FROM_CUE_ENABLED (QA's Sunny gate, 6 Nov 2026, sf-s28): "can you write me a ca for <name>
 * from o street" says which salon the employee is from, but "from" is no place cue for the salon
 * reader, so the salon was never read (and the intake then added the employee's own salon). With
 * the flag on, "for <one to three name words> from <word>" is read as "at <word>" — for the salon
 * readers only (`location-scope.ts`, `ai/intake-augment.ts`); nothing else sees the change. Only
 * that shape: "she transferred from …", "a call from the salon", "a complaint from a guest" and
 * "from 10/5" are left as they are. The salon still has to be one the roster names.
 */
const FOR_NAME_FROM = /(\bfor\s+(?:[\p{L}'’-]+\s+){1,3}?)from\s+(?=\p{L})/giu;

/*
 * ROLE_SLASH_SALON_ENABLED (HR's own chat, 7 Dec 2026, audited 8 Dec 2026): "create offer letter for <P> for asd / kearney
 * at 16/hr" made the offer letter with no location and asked "Location" — she had named it. "<role> / <place>" is the
 * paperwork's own shape, as "<role> <place>" is (`salon-mention.ts` ROLE_BEFORE), but that reads a name of two or more
 * words only. With the flag on, a role abbreviation followed by "/" reads as "<role> at": the place after it, of any
 * length, is the salon. Only after one of the roles the salon reader already knows; "8/12", "16/hr" and "and/or" are left
 * alone. The salon still has to be one the roster names.
 */
const ROLE_SLASH = /\b(sd|asd|tsd|sdit|dmit|fttc|pttc|tc|dm|rm|gm|mgr)\s*\/\s*(?=\p{L})/giu;

/** "asd / kearney" as "asd at kearney", with ROLE_SLASH_SALON_ENABLED on. */
function roleSlashText(text: string): string {
  return roleSlashSalonEnabled() ? text.replace(ROLE_SLASH, "$1 at ") : text;
}

/** The text the salon reader reads: "for <name> from <salon>" as "for <name> at <salon>" with the flag on. */
export function placeText(text: string): string {
  const slashed = roleSlashText(text);
  return placeFromCueEnabled() ? slashed.replace(FOR_NAME_FROM, "$1at ") : slashed;
}

/**
 * The salons the text names. With the flag on, the manager's own words come first: the lines the
 * app writes back onto a turn ("It happened at NE Kearney.", `ai/app-sentences.ts`) are the app's
 * earlier reading, so they count only when the manager's words name no salon. Off, as before.
 */
export function placeMentions(text: string): SalonMention[] {
  if (!placeFromCueEnabled()) return readSalonMentions(roleSlashText(text));
  const own = readSalonMentions(placeText(withoutAppLines(text)));
  return own.length > 0 ? own : readSalonMentions(placeText(text));
}
