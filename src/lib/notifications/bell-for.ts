import "server-only";

import { listNotifications } from "./repository";
import type { BellData } from "./types";

/**
 * THE BELL — the signed-in person's own notifications (`app_notifications`), as the layout hands them to the rail.
 *
 * EVERYONE SIGNED IN HAS IT (owner, 24 Nov 2026: "i need a bell for all users/managers for when HR send back their
 * forms", then "and also when HR approved it, need notification", "should be all for users"). It used to show only to
 * someone who already had a notification, or was an HR approver or on the AI Training list, "rather than one that is always empty". But the people
 * HR writes to are managers who have never had one, and a manager who pressed Clear all has none again, so the "You
 * sent a form for HR approval" / "HR added a note" / "HR sent your form back" / "HR approved your form" items landed in
 * a bell nobody could open. An empty bell says "Nothing yet".
 *
 * `waitingHr` is the HR approver's count of forms still waiting (null for everyone else), kept on the bar's badge;
 * `waitingSiblingHr` the same in the sibling app (its approvals tab), added to it.
 * Still scoped to the caller's own email; no email (a preview with no account) means no bell. A failed read (the table
 * not yet migrated, say) never takes down a page: the bell says it could not load (`unavailable`).
 */
export async function bellFor(
  identity: { email?: string | null } | null,
  waitingHr: () => Promise<number | null> = async () => null,
  waitingSiblingHr: () => Promise<{ app: string; count: number } | null> = async () => null,
): Promise<BellData | null> {
  const email = identity?.email?.trim().toLowerCase();
  if (!email) return null;
  /*
   * A FAILED READ IS SAID, NOT HIDDEN (audit, 28 Nov 2026, finding 12): it used to return null, so the bell vanished
   * from every page with nothing logged. Now it is logged and the bell stays, saying it could not load. HR's waiting
   * count failing on its own no longer takes the notifications with it.
   */
  const [data, waiting, sibling] = await Promise.all([
    listNotifications(email).catch((error: unknown) => bellReadFailed("notifications", error)),
    waitingHr().catch((error: unknown) => bellReadFailed("waiting_hr", error)),
    waitingSiblingHr().catch(() => null),
  ]);
  if (!data) return { items: [], unread: 0, unavailable: true, ...(waiting ? { waitingHr: waiting } : {}) };
  return {
    ...data,
    ...(waiting ? { waitingHr: waiting } : {}),
    ...(sibling && sibling.count > 0 ? { waitingSiblingHr: sibling } : {}),
  };
}

function bellReadFailed(step: string, error: unknown): null {
  console.warn(JSON.stringify({ event: "notifications.bell_read_failed", step, error: error instanceof Error ? error.message : String(error) }));
  return null;
}
