import { safeNotificationHref } from "./types";

/**
 * ============================================================================
 * CLASS INBOX — a student's own n8n webhook for their bell
 * ============================================================================
 *
 * Sun Tan City managers learning n8n build a workflow ("Get Ask Sunny alerts
 * in your inbox") whose production webhook emails them only when the header
 * `x-class-secret` matches the class secret. The body they expect is exactly
 * four fields: title, link, kind, created_at. Title may be omitted on their
 * side and then defaults to "New notification".
 *
 * This app posts that body when a bell row is saved for an account listed
 * here. Off unless the switch is on. The secret and the webhook URLs stay in
 * environment variables (no table): adding a student is an env edit, and a
 * database trigger cannot read Vercel env. Nothing here is logged with the
 * secret or a URL in it.
 *
 *   CLASS_INBOX_WEBHOOKS_ENABLED   1, true, yes, or on. Anything else: off.
 *   CLASS_INBOX_WEBHOOK_SECRET     sent as `x-class-secret`. Never logged.
 *   CLASS_INBOX_WEBHOOKS           email=https://… pairs, comma or newline
 *                                  separated, or a JSON object
 *                                  {"email":"https://…"}. The email is the
 *                                  Ask Sunny account (app_users.email), the
 *                                  same address the bell is saved under — not
 *                                  the inbox the webhook sends mail to. Match
 *                                  ignores case. https only; a user:pass URL
 *                                  is dropped. The same email twice: the last
 *                                  one wins.
 */

export const CLASS_INBOX_WEBHOOKS_ENABLED_ENV = "CLASS_INBOX_WEBHOOKS_ENABLED";
export const CLASS_INBOX_WEBHOOK_SECRET_ENV = "CLASS_INBOX_WEBHOOK_SECRET";
export const CLASS_INBOX_WEBHOOKS_ENV = "CLASS_INBOX_WEBHOOKS";
export const CLASS_INBOX_SECRET_HEADER = "x-class-secret";
/** How long one post may take before it is given up. The bell is already saved. */
export const CLASS_INBOX_TIMEOUT_MS = 2500;
export const CLASS_INBOX_DEFAULT_TITLE = "New notification";
/** The link the class workflow opens. Production, not the deployment that happened to save the row. */
export const CLASS_INBOX_ORIGIN = "https://ask-sunny.vercel.app";

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const SWITCH_ON = new Set(["1", "true", "yes", "on"]);

export interface ClassInboxBell {
  recipientEmail: string;
  kind: string;
  title: string;
  href: string | null;
  /** ISO timestamp from the saved row, when the database returned one. */
  createdAt: string;
}

export interface ClassInboxPayload {
  title: string;
  link: string;
  kind: string;
  created_at: string;
}

export interface ClassInboxConfig {
  enabled: boolean;
  /** Null when missing, blank, or containing a line break (that would break the header). */
  secret: string | null;
  /** Lower-cased account email → https webhook. */
  webhooks: ReadonlyMap<string, string>;
  /** Pairs that were present but dropped. A count only — the text can hold URLs. */
  rejected: number;
  /** The value started with `{` and was not a JSON object of strings. */
  mapUnreadable: boolean;
}

export function classInboxEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return SWITCH_ON.has((env[CLASS_INBOX_WEBHOOKS_ENABLED_ENV] ?? "").trim().toLowerCase());
}

function httpsWebhookUrl(raw: string): string | null {
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== "https:") return null;
    if (url.username || url.password) return null;
    if (!url.hostname) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function acceptPair(webhooks: Map<string, string>, emailRaw: unknown, urlRaw: unknown): boolean {
  if (typeof emailRaw !== "string" || typeof urlRaw !== "string") return false;
  const email = emailRaw.trim().toLowerCase();
  const url = httpsWebhookUrl(urlRaw);
  if (!EMAIL.test(email) || !url) return false;
  webhooks.set(email, url);
  return true;
}

function parseMap(raw: string | undefined): Pick<ClassInboxConfig, "webhooks" | "rejected" | "mapUnreadable"> {
  const text = (raw ?? "").trim();
  const webhooks = new Map<string, string>();
  if (!text) return { webhooks, rejected: 0, mapUnreadable: false };
  if (text.startsWith("{")) {
    try {
      const parsed = JSON.parse(text) as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return { webhooks, rejected: 0, mapUnreadable: true };
      let rejected = 0;
      for (const [key, value] of Object.entries(parsed)) {
        if (!acceptPair(webhooks, key, value)) rejected += 1;
      }
      return { webhooks, rejected, mapUnreadable: false };
    } catch {
      return { webhooks, rejected: 0, mapUnreadable: true };
    }
  }
  let rejected = 0;
  for (const part of text.split(/[\n,]+/)) {
    const piece = part.trim();
    if (!piece) continue;
    const eq = piece.indexOf("=");
    if (eq <= 0) {
      rejected += 1;
      continue;
    }
    if (!acceptPair(webhooks, piece.slice(0, eq), piece.slice(eq + 1))) rejected += 1;
  }
  return { webhooks, rejected, mapUnreadable: false };
}

function cleanSecret(raw: string | undefined): string | null {
  const secret = (raw ?? "").trim();
  if (!secret || /[\r\n]/.test(secret)) return null;
  return secret;
}

export function readClassInboxConfig(env: Record<string, string | undefined> = process.env): ClassInboxConfig {
  return {
    enabled: classInboxEnabled(env),
    secret: cleanSecret(env[CLASS_INBOX_WEBHOOK_SECRET_ENV]),
    ...parseMap(env[CLASS_INBOX_WEBHOOKS_ENV]),
  };
}

/** An in-app path only, the same rule as the bell. Anything else opens the notifications list, still on this app. */
export function classInboxLink(href: string | null | undefined): string {
  const path = safeNotificationHref(href);
  return `${CLASS_INBOX_ORIGIN}${path ?? "/notifications"}`;
}

export function classInboxPayload(bell: Pick<ClassInboxBell, "title" | "href" | "kind" | "createdAt">): ClassInboxPayload {
  const parsed = Date.parse(bell.createdAt);
  return {
    title: bell.title.trim() || CLASS_INBOX_DEFAULT_TITLE,
    link: classInboxLink(bell.href),
    kind: bell.kind,
    created_at: Number.isFinite(parsed) ? new Date(parsed).toISOString() : new Date().toISOString(),
  };
}
