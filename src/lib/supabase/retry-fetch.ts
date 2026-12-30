/**
 * ============================================================================
 * ONE DATABASE REQUEST REFUSED BY MISTAKE IS ASKED AGAIN
 * ============================================================================
 *
 * 27–30 Dec 2026: of the seven or more reads a scheduled run sends together, Supabase now and then refused ONE with
 * 401 PGRST303 (a sign-in token claims check, though the key was right) and answered the rest. That one
 * refusal ended the whole hourly new-hire invitation run, 18 times in 72, and dropped single reads elsewhere.
 *
 * PostgREST refuses PGRST303 before it runs anything, so asking again can never write twice. Only that code is asked
 * again, only on `/rest/v1/`, and at most twice; every other answer, a wrong key included, comes back untouched.
 */
export const RETRIED_CODE = "PGRST303";
const WAITS_MS = [400, 1200] as const;

type Fetch = typeof fetch;

function isRestCall(input: Parameters<Fetch>[0]): boolean {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : null;
  // A Request object's body can be read once only, and supabase-js never sends one: it is passed straight through.
  return url !== null && url.includes("/rest/v1/");
}

/** A body that can be sent again: none, or text (what supabase-js sends to `/rest/v1/`). */
const replayable = (body: unknown) => body === undefined || body === null || typeof body === "string";

async function refusedByMistake(response: Response): Promise<boolean> {
  if (response.status !== 401) return false;
  if (response.headers.get("proxy-status")?.includes(RETRIED_CODE)) return true;
  const body = (await response.clone().json().catch(() => null)) as { code?: unknown } | null;
  return body?.code === RETRIED_CODE;
}

export function fetchWithRefusalRetry(
  send: Fetch = (input, init) => fetch(input, init),
  wait: (ms: number) => Promise<unknown> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
): Fetch {
  return async (input, init) => {
    let response = await send(input, init);
    if (!isRestCall(input) || !replayable(init?.body)) return response;
    for (const ms of WAITS_MS) {
      if (init?.signal?.aborted || !(await refusedByMistake(response))) return response;
      await wait(ms);
      response = await send(input, init);
    }
    return response;
  };
}
