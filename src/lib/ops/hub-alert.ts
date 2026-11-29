import { z } from "zod";

import { PARTNER_HEADERS, verifyPartnerRequest } from "@/features/l10/partner/signature";

import type { OpsAlertEvent } from "./alerts";

/**
 * ============================================================================
 * POST /api/partner/hub-ops-alert — the Leadership Hub's ops alerts ring THIS app's owner bell
 * ============================================================================
 *
 * Owner, 29 Nov 2026: Hub alerts "will only alert developer … send to sunny alerts". The Hub has no bell of its own for
 * failures, so it forwards each one here and `notifyOps` (`./alerts.ts`) rings exactly the accounts in OPS_ALERT_EMAILS,
 * never administrators or anyone else, at most once a day for the same kind and detail.
 *
 * - Signed like every Hub-to-app call (`features/l10/partner/signature.ts`, partner id "leadership-hub", the shared
 *   HUB_PARTNER_SECRET). Unsigned, stale, replayed or unconfigured: 404, as the calendar answers.
 * - One-time nonce (the Hub's calendar nonce table is reused: a nonce is random and Hub-signed either way).
 * - The kind must start with `hub_`, so a Hub alert can never pass as one of this app's own. The title is prefixed
 *   "Leadership Hub:". Codes and counts only: the Hub never sends a name, an email or a figure.
 * Kept free of server-only imports so it is tested with fakes; the route passes the real nonce store and notifyOps.
 */
export const HUB_ALERT_CALLER_ID = "leadership-hub";
export const MAX_HUB_ALERT_BODY = 2_000;

const BODY = z.object({
  nonce: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/),
  kind: z.string().regex(/^hub_[a-z0-9_]{1,56}$/),
  title: z.string().trim().min(1).max(120),
  detail: z.string().trim().min(1).max(600),
});

export interface HubAlertDeps {
  secret: string | undefined;
  now: number;
  claimNonce: (nonce: string) => Promise<boolean>;
  notify: (event: OpsAlertEvent) => Promise<{ bells: number; skipped?: string }>;
}

export type HubAlertAnswer = { status: number; body: Record<string, unknown> };
const notFound: HubAlertAnswer = { status: 404, body: { error: "not_found" } };

export async function handleHubOpsAlert(headers: Headers, body: string, deps: HubAlertDeps): Promise<HubAlertAnswer> {
  const secret = deps.secret?.trim();
  if (!secret) return notFound;
  if (body.length > MAX_HUB_ALERT_BODY) return { status: 413, body: { error: "too_large" } };
  const signed = verifyPartnerRequest({
    secret,
    partnerId: headers.get(PARTNER_HEADERS.partner) === HUB_ALERT_CALLER_ID ? HUB_ALERT_CALLER_ID : null,
    timestamp: headers.get(PARTNER_HEADERS.timestamp),
    signature: headers.get(PARTNER_HEADERS.signature),
    body,
    now: deps.now,
  });
  if (!signed) return notFound;
  let parsed: z.infer<typeof BODY>;
  try {
    const result = BODY.safeParse(JSON.parse(body));
    if (!result.success) return { status: 400, body: { error: "invalid" } };
    parsed = result.data;
  } catch {
    return { status: 400, body: { error: "invalid" } };
  }
  if (!(await deps.claimNonce(parsed.nonce))) return notFound;
  const outcome = await deps.notify({ kind: parsed.kind, title: `Leadership Hub: ${parsed.title}`, detail: parsed.detail, href: null });
  return { status: 200, body: { ok: true, bells: outcome.bells, ...(outcome.skipped ? { skipped: outcome.skipped } : {}) } };
}
