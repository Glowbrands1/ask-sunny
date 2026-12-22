import { NextResponse } from "next/server";

import { authorizeCronRequest, CRON_SECRET_ENV } from "@/lib/api/cron-auth";
import { archiveInactiveChats } from "@/lib/chat/archive";
import { SUPABASE_URL_ENV, supabaseSecretKeyConfigured } from "@/lib/config/server-env";
import { notifyOps } from "@/lib/ops/alerts";
import { cronThrewAlert } from "@/lib/ops/cron-alerts";

/**
 * GET /api/chat/archive/cron — every night (`vercel.json`), chats with no activity for 90 days are archived, never
 * deleted (Pau, 22 Dec 2026; `lib/chat/archive.ts`). CRON_SECRET guards it like every scheduled route. The response is a
 * count, never a title or a person. A second run finds nothing left to do.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await authorizeCronRequest(request);
  if (auth === "unconfigured") {
    return NextResponse.json({ status: "not_configured", code: "cron_secret_missing", reason: `${CRON_SECRET_ENV} is not set, so the chat archive is closed.` }, { status: 503 });
  }
  if (auth === "unauthorized") {
    return NextResponse.json({ status: "unauthorized", code: "invalid_token", reason: "Not authorized." }, { status: 401 });
  }
  if (!process.env[SUPABASE_URL_ENV] || !supabaseSecretKeyConfigured()) {
    return NextResponse.json({ status: "not_configured", code: "supabase_missing", reason: "Supabase is not configured in this runtime." }, { status: 503 });
  }
  try {
    return NextResponse.json({ status: "archived", ...(await archiveInactiveChats()) });
  } catch (error) {
    await notifyOps(cronThrewAlert("chat_archive", error));
    throw error;
  }
}
