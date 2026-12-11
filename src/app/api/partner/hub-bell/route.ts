import { NextResponse } from "next/server";

import { hubBellForPartner, parseHubBellRequest } from "@/lib/partner/hub-bell";
import { HUB_BELL_HEADERS, verifyHubBellRequest } from "@/lib/partner/hub-bell-signature";

/**
 * POST /api/partner/hub-bell — the Leadership Hub's bell shows this app's notifications and marks them read (Pau,
 * 11 Dec 2026: "she gets notified in 1 app and syncs"). See `lib/partner/hub-bell.ts` for what is answered and changed.
 *
 * Only the Hub's SERVER may ask, signed with HUB_BELL_SECRET (`lib/partner/hub-bell-signature.ts`); nothing here trusts
 * a cookie, and the middleware does not run on `/api`. Fails closed: without HUB_BELL_SECRET every request is refused
 * with 404, so the route does not exist until the secret is set. A bad signature is 401, with no detail.
 */
export const dynamic = "force-dynamic";

const MAX_BODY = 12_000;

export async function POST(request: Request): Promise<Response> {
  const secret = process.env.HUB_BELL_SECRET?.trim();
  if (!secret) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const body = await request.text();
  if (body.length > MAX_BODY) return NextResponse.json({ error: "too_large" }, { status: 413 });
  const signed = verifyHubBellRequest({
    secret,
    caller: request.headers.get(HUB_BELL_HEADERS.caller),
    timestamp: request.headers.get(HUB_BELL_HEADERS.timestamp),
    signature: request.headers.get(HUB_BELL_HEADERS.signature),
    body,
    now: Date.now(),
  });
  if (!signed) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  let parsed: ReturnType<typeof parseHubBellRequest> = null;
  try {
    parsed = parseHubBellRequest(JSON.parse(body));
  } catch {
    parsed = null;
  }
  if (!parsed) return NextResponse.json({ error: "bad_request" }, { status: 400 });

  try {
    return NextResponse.json(await hubBellForPartner(parsed), { headers: { "cache-control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "unavailable" }, { status: 503 });
  }
}
