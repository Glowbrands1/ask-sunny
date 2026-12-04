import "server-only";

import { after } from "next/server";

import { getSupabaseAdmin } from "@/lib/supabase/server";

import {
  CLASS_INBOX_SECRET_HEADER,
  CLASS_INBOX_TIMEOUT_MS,
  classInboxEnabled,
  classInboxPayload,
  readClassInboxConfig,
  type ClassInboxBell,
  type ClassInboxPayload,
} from "./class-inbox";

/**
 * Posts one saved bell to that recipient's own class webhook. Called only from
 * `createNotifications`, which is the only insert into `app_notifications`, so
 * every bell kind is covered without a migration.
 *
 * Production also has a database trigger, `notify_n8n_on_new_app_notification`,
 * that is not in this repo (PR #1442). That trigger posts every new row to one
 * n8n workflow. It cannot read these env vars, so it cannot route each student
 * to their own URL or skip a disabled account. This path does that, and only
 * that: four fields, to the recipient's own https URL.
 *
 * The post is not awaited by the save. `after` asks the runtime to finish it
 * once the response is sent; outside a request the post still runs. Either
 * way a failure is logged and swallowed. The log line never includes the
 * secret, a URL, an email, or the title (the title can name a person).
 */

const inflight = new Set<Promise<void>>();

/** Keeps the post alive after the response, without making the save wait for it. No-op outside a request. */
function holdUntilResponse(task: Promise<void>): void {
  try {
    after(() => task);
  } catch {
    // No request scope (a script, or a test). The post is already running.
  }
}

export function flushClassInboxDeliveries(): Promise<void> {
  return Promise.all([...inflight]).then(() => undefined);
}

export function scheduleClassInboxDelivery(bells: readonly ClassInboxBell[]): void {
  if (!classInboxEnabled() || bells.length === 0) return;
  const task = deliverClassInboxes(bells);
  inflight.add(task);
  void task.finally(() => inflight.delete(task));
  holdUntilResponse(task);
}

interface LogLine {
  reason: string;
  kind?: string;
  status?: number;
  count?: number;
  errorClass?: string;
}

function logClassInbox(line: LogLine): void {
  console.error(JSON.stringify({ event: "class_inbox.delivery_failed", ...line }));
}

type AccountLookup = { ok: true; statusByEmail: Map<string, string> } | { ok: false };

/** A LIKE pattern that matches only this exact text, ignoring case. */
const exactPattern = (text: string) => text.replace(/[\\%_]/g, (c) => `\\${c}`);

/** Of these lower-cased addresses, each account's status. One failed read fails the whole lookup. */
export async function classInboxAccountStatuses(emails: readonly string[]): Promise<AccountLookup> {
  const statusByEmail = new Map<string, string>();
  try {
    const db = getSupabaseAdmin();
    const found = await Promise.all(
      emails.map(async (email) => {
        const { data, error } = await db.from("app_users").select("email, status").ilike("email", exactPattern(email)).limit(5);
        if (error) throw new Error("lookup_failed");
        return (data ?? []) as { email: unknown; status: unknown }[];
      }),
    );
    for (const rows of found) {
      for (const row of rows) {
        if (typeof row.email !== "string" || typeof row.status !== "string") continue;
        const address = row.email.trim().toLowerCase();
        if (!emails.includes(address)) continue;
        statusByEmail.set(address, row.status);
      }
    }
    return { ok: true, statusByEmail };
  } catch {
    return { ok: false };
  }
}

type PostResult = { ok: true } | { ok: false; reason: "timeout" | "http" | "request_failed"; status?: number };

export async function postClassInbox(
  url: string,
  secret: string,
  payload: ClassInboxPayload,
  timeoutMs = CLASS_INBOX_TIMEOUT_MS,
): Promise<PostResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", [CLASS_INBOX_SECRET_HEADER]: secret },
      body: JSON.stringify(payload),
      signal: controller.signal,
      cache: "no-store",
      redirect: "manual",
    });
    if (response.status >= 200 && response.status < 300) return { ok: true };
    return { ok: false, reason: "http", status: response.status };
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    if (name === "AbortError" || name === "TimeoutError") return { ok: false, reason: "timeout" };
    return { ok: false, reason: "request_failed" };
  } finally {
    clearTimeout(timer);
  }
}

export async function deliverClassInboxes(bells: readonly ClassInboxBell[], env: Record<string, string | undefined> = process.env): Promise<void> {
  try {
    const config = readClassInboxConfig(env);
    if (!config.enabled) return;
    if (config.mapUnreadable) {
      logClassInbox({ reason: "bad_mapping" });
      return;
    }
    const targets = bells.filter((bell) => config.webhooks.has(bell.recipientEmail.trim().toLowerCase()));
    if (targets.length === 0) return;
    const secret = config.secret;
    if (!secret) {
      logClassInbox({ reason: "missing_secret", count: targets.length });
      return;
    }
    // The map key is app_users.email. The bell stores that same address; a row whose email does not match, or a disabled account, is not posted.
    const emails = [...new Set(targets.map((bell) => bell.recipientEmail.trim().toLowerCase()))];
    const lookup = await classInboxAccountStatuses(emails);
    if (!lookup.ok) {
      logClassInbox({ reason: "lookup_failed", count: targets.length });
      return;
    }
    await Promise.all(
      targets.map(async (bell) => {
        const email = bell.recipientEmail.trim().toLowerCase();
        const status = lookup.statusByEmail.get(email);
        if (status === undefined || status === "disabled") return;
        const url = config.webhooks.get(email);
        if (!url) return;
        const result = await postClassInbox(url, secret, classInboxPayload(bell));
        if (result.ok) return;
        logClassInbox({ reason: result.reason, kind: bell.kind, ...(result.status !== undefined ? { status: result.status } : {}) });
      }),
    );
  } catch (error) {
    logClassInbox({ reason: "unexpected", errorClass: error instanceof Error ? error.name : "Error" });
  }
}
