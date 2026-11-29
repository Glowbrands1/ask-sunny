import "server-only";

import { createNotifications } from "@/lib/notifications/repository";
import type { NewNotification } from "@/lib/notifications/types";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * Where `notifyOps` (`alerts.ts`) finds the owner's account and its bell. Every read and write throws on an error, so
 * `notifyOps` can log it; nothing here falls back to another recipient.
 */
export interface OpsAlertStore {
  /** Of these addresses (lower case), the app accounts that are not disabled, as the bell addresses them. */
  accountEmails(named: readonly string[]): Promise<string[]>;
  /** Of these recipients, those who already have an ops alert with this body created at or after `sinceIso`. */
  alreadySent(recipients: readonly string[], body: string, sinceIso: string): Promise<Set<string>>;
  insert(rows: NewNotification[]): Promise<void>;
}

/** A LIKE pattern that matches only this exact text, ignoring case. */
const exactPattern = (text: string) => text.replace(/[\\%_]/g, (c) => `\\${c}`);
/** The bell kind. The `app_notifications.kind` check accepts any short lower-case word, so no migration is needed. */
export const OPS_ALERT_KIND = "ops_alert";

export const opsAlertStore: OpsAlertStore = {
  async accountEmails(named) {
    const db = getSupabaseAdmin();
    const found = await Promise.all(
      named.map(async (email) => {
        const { data, error } = await db.from("app_users").select("email, status").ilike("email", exactPattern(email)).limit(5);
        if (error) throw new Error(`Could not read the accounts: ${error.message}`);
        return ((data ?? []) as { email: unknown; status: unknown }[])
          .filter((row) => row.status !== "disabled" && typeof row.email === "string")
          .map((row) => (row.email as string).trim().toLowerCase())
          // The pattern is exact already; this keeps a wildcard the database reads differently from ever widening it.
          .filter((address) => address === email);
      }),
    );
    return [...new Set(found.flat())];
  },

  async alreadySent(recipients, body, sinceIso) {
    if (recipients.length === 0) return new Set();
    const { data, error } = await getSupabaseAdmin()
      .from("app_notifications")
      .select("recipient_email")
      .eq("kind", OPS_ALERT_KIND)
      .eq("body", body)
      .gte("created_at", sinceIso)
      .in("recipient_email", [...recipients]);
    if (error) throw new Error(`Could not read the earlier alerts: ${error.message}`);
    return new Set(((data ?? []) as { recipient_email: string }[]).map((row) => row.recipient_email));
  },

  insert: (rows) => createNotifications(rows),
};
