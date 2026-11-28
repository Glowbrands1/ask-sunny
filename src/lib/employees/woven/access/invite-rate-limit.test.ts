import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/*
 * Pau, 28 Nov 2026: "our Supabase has a limit of 2 invites per hour. For example, we have multiple people onboarding
 * and we reach the limit. Make sure that the apps check if it was sent or not … the code or the app or the automation
 * will resend the link once the cooldown period is over."
 *
 * The hourly run stops at the first rate-limit answer and tries the next hour (apply.test.ts, "the mailer's limit stops
 * the hour"). What was missing: each refusal was one of the person's three automatic attempts, so three hours of
 * somebody else's sends handed the person to an admin without an email ever going out. The attempt count lives in the
 * database function, so this reads the migration that defines it last — the one production ends with.
 */

const MIGRATIONS = join(__dirname, "..", "..", "..", "..", "..", "supabase", "migrations");

function lastDefinition(fn: string): { file: string; body: string } {
  const files = readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort();
  let found: { file: string; body: string } | null = null;
  for (const file of files) {
    const sql = readFileSync(join(MIGRATIONS, file), "utf8").replace(/--.*$/gm, "");
    const at = sql.lastIndexOf(`create or replace function public.${fn}(`);
    if (at === -1) continue;
    const body = sql.slice(at);
    found = { file, body: body.slice(0, body.indexOf("$$;")) };
  }
  if (!found) throw new Error(`no migration defines ${fn}`);
  return found;
}

describe("a sign-in link refused for the mailer's hourly limit is not one of the person's attempts", () => {
  const { file, body } = lastDefinition("employee_access_record_invite");

  it("the function production ends with is the rate-limit one", () => {
    expect(file).toBe("20261128003000_woven_invite_rate_limit_not_an_attempt.sql");
  });

  it("an email_rate_limited failure adds nothing to invite_attempts; every other outcome adds one", () => {
    expect(body.replace(/\s+/g, " ")).toContain(
      "invite_attempts = invite_attempts + case when p_outcome = 'failed' and p_error_code = 'email_rate_limited' then 0 else 1 end",
    );
  });

  it("the refusal is still recorded: status failed, the error, the time, and the audit row", () => {
    const flat = body.replace(/\s+/g, " ");
    expect(flat).toContain("set invite_delivery_status = p_outcome");
    expect(flat).toContain("invite_error = case when p_outcome = 'failed' then coalesce(nullif(p_error_code, ''), 'unknown') else null end");
    expect(flat).toContain("last_invite_attempt_at = now()");
    expect(flat).toContain("insert into public.app_user_audit");
  });
});
