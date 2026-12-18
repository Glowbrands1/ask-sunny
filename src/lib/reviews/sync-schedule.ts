/**
 * When the Google review figures update, in the words the Google Reviews page
 * shows and the chat is given (Pau, 18 Dec 2026: "can we put a red note on top
 * for that"). Keep in step with `vercel.json` (`/api/reviews/gbp/cron` at
 * "45 * * * *") and `FULL_READ_UTC_HOUR` in `gbp/config.ts`.
 *
 * Client-safe: plain text, no secret.
 */
export const REVIEWS_SYNC_SCHEDULE =
  "Reviews sync from Google every hour, at 45 minutes past the hour. A review posted on Google shows up here within about an hour. Once a day, at 3:45 AM Central (4:45 AM during daylight saving time), every salon’s full review list is re-checked against Google to catch edited and removed reviews.";
