/**
 * ONE READ THE DATABASE STOPPED FOR TAKING TOO LONG IS ASKED ONCE MORE.
 *
 * 30 Dec 2026, 9:33 AM Central: "google reviews" was answered "The Google review figures couldn't be pulled just now"
 * because one read hit the statement limit (57014) while the database was slow; the same read worked a second later.
 *
 * FOR READS ONLY: pass a function that builds the query, since a query object is spent once sent. Only 57014 is asked
 * again, and only once: every other error, and a second timeout, comes back as it was.
 */
export const STATEMENT_TIMEOUT_CODE = "57014";
const WAIT_MS = 300;

export async function askAgainAfterTimeout<R extends { error: unknown }>(read: () => PromiseLike<R>): Promise<R> {
  const first = await read();
  if ((first.error as { code?: unknown } | null)?.code !== STATEMENT_TIMEOUT_CODE) return first;
  await new Promise((resolve) => setTimeout(resolve, WAIT_MS));
  return read();
}
