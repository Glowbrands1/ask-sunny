/*
 * A SAVE OR READ THAT FAILS ONCE IS TRIED AGAIN (Pau, 16 Dec 2026: "i want it to be saved as it should").
 *
 * The database is reached over the network, and a call can fail on a passing blip: a dropped connection, a timeout,
 * the database briefly busy. A blip like that clears within a moment, so the step is tried again, up to `attempts`
 * times in all, a short wait apart, before its failure is reported. Every step retried this way is safe to repeat
 * (an upsert of the same values, a read, a fill of what is still blank). Nothing changes when the first try works.
 */
export const SAVE_RETRY_DELAYS_MS = [150, 400] as const;

export async function withSaveRetry<T>(step: () => Promise<T>, delaysMs: readonly number[] = SAVE_RETRY_DELAYS_MS): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= delaysMs.length; attempt += 1) {
    try {
      return await step();
    } catch (error) {
      lastError = error;
      const wait = delaysMs[attempt];
      if (wait === undefined) break;
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
  throw lastError;
}
