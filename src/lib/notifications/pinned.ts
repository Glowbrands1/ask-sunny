import "server-only";

import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * WHICH BELL ITEMS STAY UNTIL THEIR MATTER IS SETTLED (owner, 24 Nov 2026, with Curt, Madeline and Marissa all HR
 * approvers: "when one of us open this notification, it will not clear it for the other people. also do not remove the
 * unread if not solved yet keep it persistent unless [HR] or anyone sends it back to manager").
 *
 * Every approver already has their own row, so one opening it never touches another's. On top of that, HR's "A form is
 * waiting for your approval" is PINNED while the form it links to is still waiting for HR: it shows as unread, and
 * opening it, Mark all as read, the × and Clear all leave it alone. Once HR approves, rejects or sends it back (or the
 * form is deleted or archived), `clearRequestBells` marks every approver's copy read and the pin lifts, because the
 * form is no longer waiting. A form that no longer exists, or a link that is not a form, pins nothing.
 *
 * The kind and link are spelled here, not imported from forms, so the bell's store does not depend on the forms code;
 * `pinned.test.ts` checks they match `hr-approval-bells.ts`.
 */
export const PINNED_REQUEST_KIND = "form_hr_approval_request";
const FORM_HREF = /^\/forms\/hr-approval\/([0-9a-f-]{36})$/i;

export interface PinCandidate {
  id: string;
  kind: string;
  href: string | null;
}

/** How many form ids one read asks for: a long `.in()` list makes a URL the database API refuses (audit, 28 Nov 2026). */
const IDS_PER_READ = 100;

/**
 * The ids, among these rows, that are pinned now, or `ok: false` when the forms could not be read (audit, 28 Nov 2026,
 * finding 8): logged `notifications.pinned_read_failed`. The form ids are read in pages of `IDS_PER_READ`.
 */
export async function readPinnedIds(rows: readonly PinCandidate[]): Promise<{ ok: true; ids: Set<string> } | { ok: false }> {
  const formOf = new Map<string, string>();
  for (const row of rows) {
    if (row.kind !== PINNED_REQUEST_KIND || !row.href) continue;
    const match = FORM_HREF.exec(row.href);
    if (match) formOf.set(row.id, match[1].toLowerCase());
  }
  if (formOf.size === 0) return { ok: true, ids: new Set() };
  const forms = [...new Set(formOf.values())];
  const waiting = new Set<string>();
  for (let start = 0; start < forms.length; start += IDS_PER_READ) {
    const { data, error } = await getSupabaseAdmin()
      .from("form_instances")
      .select("id")
      .in("id", forms.slice(start, start + IDS_PER_READ))
      .eq("hr_approval_state", "pending");
    if (error) {
      console.warn(JSON.stringify({ event: "notifications.pinned_read_failed", error: error.message }));
      return { ok: false };
    }
    for (const form of (data ?? []) as { id: string }[]) waiting.add(String(form.id).toLowerCase());
  }
  return { ok: true, ids: new Set([...formOf].filter(([, form]) => waiting.has(form)).map(([id]) => id)) };
}

/**
 * The ids pinned now, for SHOWING the bell: if the forms cannot be read, nothing is shown as pinned (logged). Anything
 * that CHANGES the bell (mark read, ×, Clear all) uses `readPinnedIds` and changes nothing when the read failed.
 */
export async function pinnedIds(rows: readonly PinCandidate[]): Promise<Set<string>> {
  const read = await readPinnedIds(rows);
  return read.ok ? read.ids : new Set();
}
