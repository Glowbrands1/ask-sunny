/**
 * SUPABASE SOMETIMES REFUSES A GOOD KEY FOR A MOMENT (Pau, 22 Dec 2026: the new-hire invitation alert).
 *
 * With an `sb_secret_` key Supabase's gateway makes a short-lived token for each request, and now and then the database's
 * API answers one request 401 (PGRST303, the token's times are not accepted yet) while the nine sent beside it, with the
 * same key, are answered. One refusal was enough to end an hourly job. It is safe to ask again, for a write too: the
 * request was refused before anything ran. Only the database API (`/rest/v1/`) is asked again; a 401 from sign-in
 * (`/auth/v1/`) is a real answer about a person's session. A key that is really wrong still fails, 1.5 seconds later.
 */
export const REFUSED_RETRY_MS: readonly number[] = [300, 1200];

type Fetch = typeof fetch;
const urlOf = (input: Parameters<Fetch>[0]) => (typeof input === "string" ? input : input instanceof URL ? input.href : input.url);

export function retryRefusedFetch(
  send: Fetch = (input, init) => fetch(input, init),
  wait: (ms: number) => Promise<void> = (ms) => new Promise((done) => setTimeout(done, ms)),
): Fetch {
  return async (input, init) => {
    let response = await send(input, init);
    // A Request object or a stream can be read once only, so neither is sent twice.
    const repeatable = !(input instanceof Request) && !(init?.body instanceof ReadableStream);
    if (!repeatable || !urlOf(input).includes("/rest/v1/")) return response;
    for (const ms of REFUSED_RETRY_MS) {
      if (response.status !== 401 || init?.signal?.aborted) break;
      await wait(ms);
      response = await send(input, init);
    }
    return response;
  };
}
