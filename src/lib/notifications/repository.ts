import "server-only";

import { getSupabaseAdmin } from "@/lib/supabase/server";

import { classInboxEnabled, type ClassInboxBell } from "./class-inbox";
import { scheduleClassInboxDelivery } from "./class-inbox.server";
import { PINNED_REQUEST_KIND, pinnedIds, readPinnedIds } from "./pinned";
import { safeNotificationHref, type AppNotification, type BellData, type NewNotification } from "./types";

/**
 * THE BELL'S STORE — `app_notifications`, read and written on the server under
 * the secret key, always scoped to one recipient's email (RLS lets no browser
 * read it; see the migration).
 */

interface NotificationDb {
  id: string;
  kind: string;
  title: string;
  body: string;
  href: string | null;
  created_at: string;
  read_at: string | null;
}

const COLUMNS = "id, kind, title, body, href, created_at, read_at";
const normalise = (email: string) => email.trim().toLowerCase();

function row(r: NotificationDb, pinned: boolean): AppNotification {
  return {
    id: r.id,
    kind: r.kind,
    title: r.title,
    body: r.body,
    href: safeNotificationHref(r.href),
    createdAt: r.created_at,
    // A pinned item reads as unread until its matter is settled, even for someone who opened it before (pinned.ts).
    readAt: pinned ? null : r.read_at,
    ...(pinned ? { pinned: true } : {}),
  };
}

export async function createNotifications(rows: NewNotification[]): Promise<void> {
  if (!rows.length) return;
  const inserted = rows.map((n) => ({
    recipient_email: normalise(n.recipientEmail),
    kind: n.kind,
    title: n.title.slice(0, 300),
    body: n.body.slice(0, 2000),
    href: safeNotificationHref(n.href),
  }));
  const query = getSupabaseAdmin().from("app_notifications").insert(inserted);
  /*
   * CLASS INBOX, off unless CLASS_INBOX_WEBHOOKS_ENABLED. The post happens after this save and is not awaited, so a
   * slow or dead webhook cannot fail or delay the bell. While the switch is off the insert is unchanged.
   */
  if (!classInboxEnabled()) {
    const { error } = await query;
    if (error) throw new Error(`Could not save the notification: ${error.message}`);
    return;
  }
  const { data, error } = await query.select("recipient_email, kind, title, href, created_at");
  if (error) throw new Error(`Could not save the notification: ${error.message}`);
  const returned = (Array.isArray(data) ? data : data ? [data] : []) as { created_at?: unknown }[];
  const bells: ClassInboxBell[] = inserted.map((row, index) => {
    const createdAt = returned[index]?.created_at;
    return {
      recipientEmail: row.recipient_email,
      kind: row.kind,
      title: row.title,
      href: row.href,
      createdAt: typeof createdAt === "string" && createdAt ? createdAt : new Date().toISOString(),
    };
  });
  scheduleClassInboxDelivery(bells);
}

/** The newest notifications for one person, and how many are unread (pinned ones count as unread, see pinned.ts). */
export async function listNotifications(email: string, limit = 20): Promise<BellData> {
  const db = getSupabaseAdmin();
  const to = normalise(email);
  const [list, count, requests] = await Promise.all([
    db.from("app_notifications").select(COLUMNS).eq("recipient_email", to).order("created_at", { ascending: false }).limit(limit),
    db.from("app_notifications").select("id", { count: "exact", head: true }).eq("recipient_email", to).is("read_at", null),
    // Every one of this person's approval requests, beyond the list's limit too, so the count includes each pinned one.
    db.from("app_notifications").select("id, kind, href, read_at").eq("recipient_email", to).eq("kind", PINNED_REQUEST_KIND),
  ]);
  if (list.error) throw new Error(`Could not read notifications: ${list.error.message}`);
  if (count.error) throw new Error(`Could not count notifications: ${count.error.message}`);
  if (requests.error) throw new Error(`Could not read notifications: ${requests.error.message}`);
  const requestRows = (requests.data ?? []) as { id: string; kind: string; href: string | null; read_at: string | null }[];
  const pinned = await pinnedIds(requestRows);
  const pinnedButRead = requestRows.filter((r) => pinned.has(r.id) && r.read_at !== null).length;
  return {
    items: (list.data as NotificationDb[]).map((r) => row(r, pinned.has(r.id))),
    unread: (count.count ?? 0) + pinnedButRead,
  };
}

/** Of the caller's rows matching the query (`ids`, or all of them), the ids that are not pinned now. */
async function unpinned(to: string, ids: string[] | null, unreadOnly: boolean): Promise<string[]> {
  let query = getSupabaseAdmin().from("app_notifications").select("id, kind, href").eq("recipient_email", to);
  if (unreadOnly) query = query.is("read_at", null);
  if (ids) query = query.in("id", ids);
  const { data, error } = await query;
  if (error) throw new Error(`Could not read notifications: ${error.message}`);
  const rows = (data ?? []) as { id: string; kind: string; href: string | null }[];
  /*
   * FAILS CLOSED (audit, 28 Nov 2026, finding 8): if which forms still wait for HR cannot be read, nothing is marked read
   * or removed, so Mark all as read or Clear all never clears HR's pending requests during a blip.
   */
  const pinned = await readPinnedIds(rows);
  if (!pinned.ok) throw new Error("Could not check which notifications are still waiting for HR, so nothing was changed.");
  return rows.map((r) => r.id).filter((id) => !pinned.ids.has(id));
}

/**
 * Marks the caller's own notifications read: the given ids, or all of them. Only the caller's own rows: another
 * approver's copy of the same request is never touched. A pinned one (pinned.ts) is left unread.
 */
export async function markNotificationsRead(email: string, ids: string[] | null): Promise<void> {
  if (ids && !ids.length) return;
  const to = normalise(email);
  const targets = await unpinned(to, ids, true);
  if (!targets.length) return;
  const { error } = await getSupabaseAdmin()
    .from("app_notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("recipient_email", to)
    .is("read_at", null)
    .in("id", targets);
  if (error) throw new Error(`Could not mark notifications read: ${error.message}`);
}

/**
 * Marks the caller's own notifications UNREAD again (Pau, 24 Nov 2026: "have option to unread pls so notification stays
 * there"): the given ids only, there is no "all". A read one goes back to unread, bold and counted, and stays in the
 * list until they read, remove or clear it. Only the caller's own rows, like marking read. A pinned one (pinned.ts)
 * is already unread and is left alone.
 */
export async function markNotificationsUnread(email: string, ids: string[]): Promise<void> {
  if (!ids.length) return;
  const to = normalise(email);
  const targets = await unpinned(to, ids, false);
  if (!targets.length) return;
  const { error } = await getSupabaseAdmin().from("app_notifications").update({ read_at: null }).eq("recipient_email", to).in("id", targets);
  if (error) throw new Error(`Could not mark notifications unread: ${error.message}`);
}

/**
 * Removes the caller's OWN notifications from their bell (Pau, 23 Nov 2026: "delete notification all or clicking x by
 * removing 1"): the given ids, or all of them. Each row is one recipient's own copy (`recipient_email`), so deleting it
 * hides it for that person only; the recipient filter is always applied, so an id that belongs to someone else matches
 * no row and nothing of theirs is touched. Forms and approvals are other tables and are never read or changed here.
 * A pinned one (pinned.ts) stays. Returns how many rows were removed.
 */
export async function dismissNotifications(email: string, ids: string[] | null): Promise<number> {
  if (ids && !ids.length) return 0;
  const to = normalise(email);
  const targets = await unpinned(to, ids, false);
  if (!targets.length) return 0;
  const { error, count } = await getSupabaseAdmin()
    .from("app_notifications")
    .delete({ count: "exact" })
    .eq("recipient_email", to)
    .in("id", targets);
  if (error) throw new Error(`Could not remove notifications: ${error.message}`);
  return count ?? 0;
}
