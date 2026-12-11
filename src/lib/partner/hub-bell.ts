import "server-only";

import { ACTIVE_BRAND } from "@/lib/brand";
import { markNotificationsRead } from "@/lib/notifications/repository";
import { safeNotificationHref, type AppNotification, type BellData } from "@/lib/notifications/types";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * ============================================================================
 * THIS APP'S BELL, AS THE LEADERSHIP HUB SHOWS IT (Pau, 11 Dec 2026)
 * ============================================================================
 *
 * "she gets notified in 1 app and syncs": the Hub's bell lists the signed-in person's notifications from this app, and
 * opening one there, or "Mark all read", marks it read here too. Like HR's queue across the two apps
 * (`sibling-hr-queue.ts`): the Hub's server asks, signed (`hub-bell-signature.ts`); this app answers for one email.
 *
 * WHO IS ANSWERED. Only an email that is an ACTIVE account here. Anyone else gets `account: false` and nothing else.
 * The Hub sends only its own signed-in person's verified email.
 *
 * ONLY AI TRAINING (the AI Training reviewer, leadership meeting 11 Dec 2026): "I don't want all of the notifications. The only thing
 * that I was requesting was if somebody submitted their AI homework in Ask Sunny, I had to go into Ask Sunny to approve
 * it." Terminations, form requests and the rest stay in this app's own bell. So the Hub is sent, and can mark read,
 * only that person's AI Training notifications (`ai_training_*`: a submission or resubmission to review, a review
 * received or done). "Mark all read" in the Hub marks only those read here; every other notification is left alone.
 *
 * WHAT IS SENT. Of those, what this app's own bell shows that person: each notification's title, line, in-app path,
 * when, and whether it is read. Never an account id, never another person's notifications.
 *
 * WHAT IT CAN CHANGE. Only marking that person's own AI Training notifications read, through the same
 * `markNotificationsRead` the bell uses. It never removes one, never marks one unread, and never touches a form.
 */

export const HUB_BELL_LIMIT = 30;
/** The kinds the Hub is sent: AI Training's, all named `ai_training_…` (`lib/ai-training/notify.ts`). */
export const HUB_BELL_KIND_PREFIX = "ai_training_";
export const isHubBellKind = (kind: string): boolean => kind.startsWith(HUB_BELL_KIND_PREFIX);
const MAX_IDS = 200;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]{1,100}@[^\s@]{1,150}$/;

export interface HubBellItem {
  id: string;
  kind: string;
  title: string;
  body: string;
  /** The in-app path the bell opens here, or null. The Hub links to this app's own page. */
  path: string | null;
  createdAt: string;
  readAt: string | null;
  pinned: boolean;
}

export interface HubBellAnswer {
  /** This app's own name, so the Hub never has to spell it. */
  app: string;
  /** False: no active account here for that email; nothing else is said. */
  account: boolean;
  items: HubBellItem[];
  unread: number;
}

export type HubBellRequest = { email: string; action: "list" } | { email: string; action: "read"; ids: string[] } | { email: string; action: "read_all" };

/** The request body, checked field by field; null when anything is off. */
export function parseHubBellRequest(raw: unknown): HubBellRequest | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as { email?: unknown; action?: unknown; ids?: unknown };
  if (typeof o.email !== "string") return null;
  const email = o.email.trim().toLowerCase();
  if (!EMAIL.test(email)) return null;
  if (o.action === "list" || o.action === "read_all") return { email, action: o.action };
  if (o.action === "read") {
    if (!Array.isArray(o.ids) || o.ids.length === 0 || o.ids.length > MAX_IDS) return null;
    if (!o.ids.every((id) => typeof id === "string" && UUID.test(id))) return null;
    return { email, action: "read", ids: [...new Set(o.ids as string[])] };
  }
  return null;
}

/** Whether this email is an active account here: matched exactly (case aside), never a search. */
export async function isActiveAccountEmail(email: string): Promise<boolean> {
  // ILIKE without wildcards: `%`, `_` and `\` in the address are escaped, so it matches that one address only.
  const exact = email.replace(/[\\%_]/g, (c) => `\\${c}`);
  const { data, error } = await getSupabaseAdmin().from("app_users").select("email, status").ilike("email", exact).limit(5);
  if (error) throw new Error(`Could not read accounts: ${error.message}`);
  return ((data ?? []) as { email: unknown; status: unknown }[]).some(
    (row) => row.status === "active" && typeof row.email === "string" && row.email.trim().toLowerCase() === email,
  );
}

export interface HubBellDeps {
  isActive: (email: string) => Promise<boolean>;
  list: (email: string, limit: number) => Promise<BellData>;
  markRead: (email: string, ids: string[] | null) => Promise<void>;
}

// `ai\_training\_%`: the underscores escaped, so LIKE matches the prefix exactly.
const KIND_LIKE = `${HUB_BELL_KIND_PREFIX.replace(/_/g, "\\_")}%`;
const COLUMNS = "id, kind, title, body, href, created_at, read_at";

/** That person's newest AI Training notifications and how many are unread. None of them is ever pinned. */
export async function listHubBellNotifications(email: string, limit: number): Promise<BellData> {
  const db = getSupabaseAdmin();
  const [list, count] = await Promise.all([
    db.from("app_notifications").select(COLUMNS).eq("recipient_email", email).like("kind", KIND_LIKE).order("created_at", { ascending: false }).limit(limit),
    db.from("app_notifications").select("id", { count: "exact", head: true }).eq("recipient_email", email).like("kind", KIND_LIKE).is("read_at", null),
  ]);
  if (list.error) throw new Error(`Could not read notifications: ${list.error.message}`);
  if (count.error) throw new Error(`Could not count notifications: ${count.error.message}`);
  const rows = (list.data ?? []) as { id: string; kind: string; title: string; body: string; href: string | null; created_at: string; read_at: string | null }[];
  return {
    items: rows
      .filter((r) => isHubBellKind(r.kind))
      .map((r) => ({ id: r.id, kind: r.kind, title: r.title, body: r.body, href: safeNotificationHref(r.href), createdAt: r.created_at, readAt: r.read_at })),
    unread: count.count ?? 0,
  };
}

/** Marks read that person's unread AI Training notifications among `ids` (all of them when null), and nothing else. */
export async function markHubBellRead(email: string, ids: string[] | null): Promise<void> {
  let query = getSupabaseAdmin().from("app_notifications").select("id, kind").eq("recipient_email", email).like("kind", KIND_LIKE).is("read_at", null);
  if (ids) query = query.in("id", ids);
  const { data, error } = await query.limit(1000);
  if (error) throw new Error(`Could not read notifications: ${error.message}`);
  const targets = ((data ?? []) as { id: string; kind: string }[]).filter((r) => isHubBellKind(r.kind)).map((r) => r.id);
  if (targets.length) await markNotificationsRead(email, targets);
}

const DEFAULT_DEPS: HubBellDeps = { isActive: isActiveAccountEmail, list: listHubBellNotifications, markRead: markHubBellRead };

function item(n: AppNotification): HubBellItem {
  return {
    id: n.id,
    kind: n.kind,
    title: n.title,
    body: n.body,
    path: n.href,
    createdAt: n.createdAt,
    readAt: n.readAt,
    pinned: n.pinned === true,
  };
}

/** What this app answers the Hub. After a read, the answer is the bell as it now stands, so the Hub shows the result. */
export async function hubBellForPartner(request: HubBellRequest, deps: HubBellDeps = DEFAULT_DEPS): Promise<HubBellAnswer> {
  const app = ACTIVE_BRAND.productName;
  if (!(await deps.isActive(request.email))) return { app, account: false, items: [], unread: 0 };
  if (request.action === "read") await deps.markRead(request.email, request.ids);
  if (request.action === "read_all") await deps.markRead(request.email, null);
  const bell = await deps.list(request.email, HUB_BELL_LIMIT);
  // Only AI Training, whatever the reader returned (the default one already asks for nothing else).
  const items = bell.items.filter((n) => isHubBellKind(n.kind));
  return { app, account: true, items: items.map(item), unread: bell.unread };
}
