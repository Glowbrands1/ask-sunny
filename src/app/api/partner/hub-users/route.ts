import { NextResponse } from "next/server";

import { implicitRedirectTarget } from "@/lib/admin/redirect-target";
import { DirectoryError } from "@/lib/admin/user-directory";
import { hubUsersForPartner, parseHubUsersRequest } from "@/lib/partner/hub-users";
import { HUB_USERS_HEADERS, verifyHubUsersRequest } from "@/lib/partner/hub-users-signature";

/**
 * POST /api/partner/hub-users — the Leadership Hub's People page lists, invites, edits and disables this app's accounts
 * (Madeline, 28 Dec 2026). See `lib/partner/hub-users.ts` for who may and what is answered.
 *
 * Only the Hub's SERVER may ask, signed with HUB_USERS_SECRET; nothing here trusts a cookie. Fails closed: without
 * HUB_USERS_SECRET every request is refused with 404, so the route does not exist until the secret is set. A bad
 * signature is 401, with no detail.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY = 12_000;

export async function POST(request: Request): Promise<Response> {
  const secret = process.env.HUB_USERS_SECRET?.trim();
  if (!secret) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const body = await request.text();
  if (body.length > MAX_BODY) return NextResponse.json({ error: "too_large" }, { status: 413 });
  const signed = verifyHubUsersRequest({
    secret,
    caller: request.headers.get(HUB_USERS_HEADERS.caller),
    timestamp: request.headers.get(HUB_USERS_HEADERS.timestamp),
    signature: request.headers.get(HUB_USERS_HEADERS.signature),
    body,
    now: Date.now(),
  });
  if (!signed) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  let parsed: ReturnType<typeof parseHubUsersRequest> = null;
  try {
    parsed = parseHubUsersRequest(JSON.parse(body));
  } catch {
    parsed = null;
  }
  if (!parsed) return NextResponse.json({ error: "bad_request" }, { status: 400 });

  try {
    return NextResponse.json(await hubUsersForPartner(parsed, implicitRedirectTarget(request)), { headers: { "cache-control": "no-store" } });
  } catch (error) {
    // A DirectoryError's sentence is written for an administrator to read; anything else says nothing.
    if (error instanceof DirectoryError) return NextResponse.json({ error: error.code, message: error.message }, { status: error.status });
    return NextResponse.json({ error: "unavailable" }, { status: 503 });
  }
}
