/**
 * When the Google review figures update, in the words the Google Reviews page
 * shows and the chat is given (Pau, 18 Dec 2026: "can we put a red note on top
 * for that"). Keep in step with `vercel.json` (`/api/reviews/gbp/cron` at
 * "45 * * * *") and `FULL_READ_UTC_HOUR` in `gbp/config.ts`.
 *
 * Client-safe: plain text, no secret.
 */
export const REVIEWS_SYNC_SCHEDULE = "Updates every hour at :45. New Google reviews show up here within an hour.";
