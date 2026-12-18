/**
 * The words two texts share, read from the texts themselves: words of four letters or more, by their first five letters,
 * English grammar words left out. Used to find the passage of a cited heading that fits a manager's account
 * (`account-passage.ts`, `section-quote.ts`). Moved here unchanged from `account-passage.ts`.
 */

/*
 * QA2 (21 Nov 2026, the second #1146 case): "on the phone while a guest waited" matched a Standards of Conduct list block on
 * "while" alone. Grammar words carry no subject, so they never make a block fit. English function words only, by their
 * first five letters as the stems are; no word about the offense or the manager's meaning is here.
 */
export const GRAMMAR = new Set(
  ["about", "after", "again", "also", "been", "before", "being", "both", "could", "does", "doing", "down", "during", "each", "even", "every", "from", "have", "having", "here", "into", "just", "like", "more", "most", "much", "must", "only", "other", "over", "same", "should", "some", "such", "than", "that", "their", "them", "then", "there", "these", "they", "this", "those", "through", "under", "until", "upon", "very", "were", "what", "when", "where", "which", "while", "will", "with", "within", "without", "would", "your"].map((word) => word.slice(0, 5)),
);

export function stems(text: string, skip: ReadonlySet<string>): Set<string> {
  return new Set(
    (text.toLowerCase().match(/[a-z]{4,}/g) ?? []).map((word) => word.slice(0, 5)).filter((stem) => !skip.has(stem) && !GRAMMAR.has(stem)),
  );
}
