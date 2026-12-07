/**
 * Where an offer letter's state and place come from.
 *
 * `public.salons` has no city column and no state column. The store record
 * is `store_name`, and every Sun Tan City row is the state abbreviation, a
 * space, and the place: "NE Kearney", "KS Manhattan", "IA Ankeny". These
 * rows are that table on Ask Sunny Dev (4 Dec 2026). The letter prints
 * `state` and `place` from the row the location names. It does not special-
 * case a city.
 *
 * The checked-in picker roster (`PRODUCTION_SALONS`) is a smaller set. A
 * letter still has to name a store that exists on the salon table, so this
 * list is the table, not the picker.
 */
export interface OfferLetterLocation {
  readonly salonNumber: string;
  /** Two-letter state, the first word of `store_name`. */
  readonly state: string;
  /** The rest of `store_name`. */
  readonly place: string;
}

export const OFFER_LETTER_LOCATIONS: readonly OfferLetterLocation[] = [
  { salonNumber: "0300", state: "IA", place: "Ankeny" },
  { salonNumber: "0302", state: "IA", place: "West Des Moines" },
  { salonNumber: "0306", state: "MO", place: "Kansas City Wornall" },
  { salonNumber: "0307", state: "NE", place: "Grand Island" },
  { salonNumber: "0309", state: "NE", place: "Kearney" },
  { salonNumber: "0310", state: "NE", place: "Lincoln 27th Street" },
  { salonNumber: "0311", state: "NE", place: "Lincoln O Street" },
  { salonNumber: "0312", state: "NE", place: "Lincoln Pine Lake" },
  { salonNumber: "0313", state: "NE", place: "Omaha 132nd and Maple" },
  { salonNumber: "0314", state: "NE", place: "Omaha 144th and Center" },
  { salonNumber: "0316", state: "NE", place: "Omaha 96th and Q Street" },
  { salonNumber: "0358", state: "IA", place: "Des Moines Merle Hay" },
  { salonNumber: "0363", state: "IA", place: "Clive" },
  { salonNumber: "0394", state: "MO", place: "Kansas City Liberty" },
  { salonNumber: "0410", state: "NE", place: "Omaha Pacific" },
  { salonNumber: "0422", state: "IA", place: "Altoona" },
  { salonNumber: "0442", state: "IA", place: "Urbandale" },
  { salonNumber: "0462", state: "KS", place: "Manhattan" },
  { salonNumber: "0463", state: "KS", place: "Shawnee Mission Pkwy" },
  { salonNumber: "0467", state: "IA", place: "Des Moines Fleur" },
  { salonNumber: "0468", state: "KS", place: "Lawrence" },
  { salonNumber: "0476", state: "KS", place: "Overland Park" },
  { salonNumber: "0477", state: "KS", place: "Olathe" },
  { salonNumber: "0494", state: "IA", place: "Johnston" },
  { salonNumber: "0495", state: "MO", place: "St Joseph" },
];

/** The store name the letter prints: state abbreviation, then the place. */
export function offerLetterLocationName(location: OfferLetterLocation): string {
  return `${location.state} ${location.place}`;
}

/** Rows whose store record has no state abbreviation or no place. */
export function offerLetterLocationsMissingStateOrPlace(): OfferLetterLocation[] {
  return OFFER_LETTER_LOCATIONS.filter(
    (location) => !/^[A-Z]{2}$/.test(location.state) || location.place.trim() === "",
  );
}

function fold(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[.]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * The location line as the letter prints it.
 *
 * A store name ("NE Kearney", "ks manhattan") prints that row's state and
 * place. A place on its own ("Kearney", "Manhattan", "Ankeny") prints the
 * one store with that place. Anything else, including a place that belongs
 * to more than one store ("Lincoln"), is left as written.
 */
export function letterLocation(value: string): string {
  const trimmed = value.trim().replace(/\s+/g, " ");
  if (!trimmed) return trimmed;
  const key = fold(trimmed);
  const named = OFFER_LETTER_LOCATIONS.find((location) => fold(offerLetterLocationName(location)) === key);
  if (named) return offerLetterLocationName(named);
  const placeKey = key.replace(/^(ia|ks|mo|ne)\s+/, "").replace(/\s+(ia|ks|mo|ne)$/, "");
  const places = OFFER_LETTER_LOCATIONS.filter((location) => fold(location.place) === placeKey);
  if (places.length === 1) return offerLetterLocationName(places[0]!);
  return trimmed;
}
