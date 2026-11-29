import { NextResponse } from "next/server";

import { notifyOps } from "@/lib/ops/alerts";
import { MAX_HUB_ALERT_BODY, handleHubOpsAlert } from "@/lib/ops/hub-alert";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * POST /api/partner/hub-ops-alert — the Leadership Hub's failures ring this app's owner bell (OPS_ALERT_EMAILS only).
 * `lib/ops/hub-alert.ts` says how it is signed and checked. Not behind the middleware (it skips /api); fails closed
 * with 404 without HUB_PARTNER_SECRET.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  const body = await request.text();
  if (body.length > MAX_HUB_ALERT_BODY) return NextResponse.json({ error: "too_large" }, { status: 413 });
  const answer = await handleHubOpsAlert(request.headers, body, {
    secret: process.env.HUB_PARTNER_SECRET,
    now: Date.now(),
    claimNonce: async (nonce) => {
      const supabase = getSupabaseAdmin();
      await supabase.from("calendar_partner_nonces").delete().lt("seen_at", new Date(Date.now() - 10 * 60_000).toISOString());
      const { error } = await supabase.from("calendar_partner_nonces").insert({ nonce });
      return !error;
    },
    notify: (event) => notifyOps(event),
  });
  return NextResponse.json(answer.body, { status: answer.status, headers: { "cache-control": "no-store" } });
}
