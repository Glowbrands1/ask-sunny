import "server-only";

import { ACTIVE_BRAND } from "@/lib/brand";

/**
 * OPS ALERTS IN DISCORD (Pau, 22 Dec 2026: "why isnt this in discord alert", "can we add a discord alert to that").
 *
 * OPS_ALERT_DISCORD_WEBHOOK_URL is a Discord channel's webhook address. Whoever has it can post there, so it is a secret:
 * server-only, never logged, and only a real Discord webhook address is ever posted to. Unset: nothing is sent. The
 * message is the alert's title and detail, which are codes and counts only, and it can never ping anyone.
 */
export const OPS_ALERT_DISCORD_ENV = "OPS_ALERT_DISCORD_WEBHOOK_URL";
const TIMEOUT_MS = 5000;

export function discordWebhookUrl(env: Record<string, string | undefined> = process.env): string | null {
  const value = env[OPS_ALERT_DISCORD_ENV]?.trim();
  if (!value) return null;
  try {
    const url = new URL(value);
    const discord = /^(?:(?:ptb|canary)\.)?discord(?:app)?\.com$/.test(url.hostname);
    return url.protocol === "https:" && discord && url.pathname.startsWith("/api/webhooks/") ? url.href : null;
  } catch {
    return null;
  }
}

/** Posts one alert. Throws a short reason, never the address, when Discord did not take it. */
export async function postOpsAlertToDiscord(url: string, alert: { kind: string; title: string; detail: string }): Promise<void> {
  let status: number;
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        embeds: [{ title: `${ACTIVE_BRAND.productName}: ${alert.title}`.slice(0, 256), description: alert.detail.slice(0, 4000), color: 0xd64545, footer: { text: alert.kind } }],
        allowed_mentions: { parse: [] },
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    status = response.status;
  } catch {
    throw new Error("discord_unreachable");
  }
  if (status < 200 || status >= 300) throw new Error(`discord_answered_${status}`);
}
