import "server-only";

import { OPS_ALERT_KIND, opsAlertStore } from "./alerts-store";

export { OPS_ALERT_KIND };

/**
 * ============================================================================
 * OPS ALERTS — a background job that failed or half-failed, told to the OWNER
 * ============================================================================
 *
 * Owner, 29 Nov 2026: background jobs that fail must stop failing silently, and "failure notices go ONLY to the owner,
 * never to everyone's bell". The Woven knowledge sync read nothing of five content types for ten days while every run
 * said "succeeded with warnings"; nobody knew.
 *
 * `notifyOps(event)`:
 *   1. ALWAYS writes one structured log line, `{"event":"ops.alert","kind":…,"detail":…}` (Vercel's runtime logs).
 *   2. ALSO rings the bell (`app_notifications`, kind `ops_alert`) of exactly the accounts named in OPS_ALERT_EMAILS:
 *      comma-separated account emails, matched to app accounts ignoring case. Unset, empty, or matching no account:
 *      the log line only. It NEVER falls back to administrators or anyone else.
 *   3. DE-DUPLICATES: the same kind and detail rings each account at most once in 24 hours, so a job that runs twice a
 *      day (or hourly) and keeps failing the same way does not fill the bell.
 *
 * The detail is codes and counts only — never a person's name or email — because it is logged and stored. It never
 * throws: an alert that cannot be saved is logged too, and the job that raised it carries on.
 */

export const OPS_ALERT_EMAILS_ENV = "OPS_ALERT_EMAILS";
/** The same kind and detail ring an account at most once in this window. */
export const OPS_ALERT_DEDUPE_MS = 24 * 60 * 60 * 1000;

export interface OpsAlertEvent {
  /** What failed, as a short stable code, e.g. `woven_access_apply_aborted`. */
  kind: string;
  /** The bell's title, e.g. "Woven access: the apply run was stopped". */
  title: string;
  /** One or two sentences, codes and counts only. The same kind and detail are the same alert. */
  detail: string;
  /** Where the owner can look: an in-app path, or null. */
  href?: string | null;
}

export interface OpsAlertResult {
  /** How many bells were written (0 when only logged). */
  bells: number;
  /** Why no bell was written, when none was. */
  skipped?: "not_configured" | "no_account" | "already_sent" | "store_failed";
}

/** The addresses OPS_ALERT_EMAILS names, lower-cased, de-duplicated. Anything without an "@" is ignored. */
export function opsAlertEmails(env: Record<string, string | undefined> = process.env): string[] {
  return [
    ...new Set(
      (env[OPS_ALERT_EMAILS_ENV] ?? "")
        .split(",")
        .map((value) => value.trim().toLowerCase())
        .filter((value) => value.indexOf("@") > 0),
    ),
  ];
}

const KIND = /^[a-z][a-z0-9_]{0,59}$/;

/** The bell's body: the detail and its code. Same kind + detail → same body, which is what de-duplication compares. */
export function opsAlertBody(event: Pick<OpsAlertEvent, "kind" | "detail">): string {
  return `${event.detail.trim()} (${event.kind})`.slice(0, 2000);
}

function log(line: Record<string, unknown>): void {
  console.error(JSON.stringify(line));
}

export async function notifyOps(event: OpsAlertEvent, now: Date = new Date()): Promise<OpsAlertResult> {
  const kind = KIND.test(event.kind) ? event.kind : "unknown";
  log({ event: "ops.alert", kind, detail: event.detail });

  const named = opsAlertEmails();
  if (named.length === 0) return { bells: 0, skipped: "not_configured" };
  try {
    const recipients = await opsAlertStore.accountEmails(named);
    if (recipients.length === 0) return { bells: 0, skipped: "no_account" };
    const body = opsAlertBody({ kind, detail: event.detail });
    const since = new Date(now.getTime() - OPS_ALERT_DEDUPE_MS).toISOString();
    const sent = await opsAlertStore.alreadySent(recipients, body, since);
    const due = recipients.filter((email) => !sent.has(email));
    if (due.length === 0) return { bells: 0, skipped: "already_sent" };
    await opsAlertStore.insert(
      due.map((recipientEmail) => ({ recipientEmail, kind: OPS_ALERT_KIND, title: event.title, body, href: event.href ?? null })),
    );
    return { bells: due.length };
  } catch (error) {
    log({ event: "ops.alert_not_saved", kind, error: error instanceof Error ? error.message : String(error) });
    return { bells: 0, skipped: "store_failed" };
  }
}
