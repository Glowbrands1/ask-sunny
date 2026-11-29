/** One notification in the top bar's bell (`app_notifications`). */
export interface AppNotification {
  id: string;
  kind: string;
  title: string;
  body: string;
  /** An in-app path, or null when there is nowhere to go. */
  href: string | null;
  createdAt: string;
  readAt: string | null;
  /**
   * Stays unread and in the list until its matter is settled (owner, 24 Nov 2026: HR's "A form is waiting for your
   * approval" stays for every approver until someone approves, rejects or sends it back). Opening it, Mark all as read,
   * the × and Clear all leave it alone. Absent means no.
   */
  pinned?: boolean;
}

export interface NewNotification {
  recipientEmail: string;
  kind: string;
  title: string;
  body: string;
  href: string | null;
}

export interface BellData {
  items: AppNotification[];
  unread: number;
  /**
   * HR approvers only: how many forms in this app still need their decision (Form Monitoring's "Pending HR approval"
   * count). Pau, 24 Nov 2026: "can u please not remove the notification in the bar on the left side if there are still
   * pending inside". Reading or removing a notification does not decide the form, so the bar's badge stays while this is
   * above zero. Absent or 0 for everybody else.
   */
  waitingHr?: number;
  /**
   * HR approvers only: the forms still needing their decision in the SIBLING app (its approvals tab on Form Monitoring),
   * with the sibling's own name. Pau, 24 Nov 2026: "fix", of the bar counting only this app's forms. Added to the badge.
   */
  waitingSiblingHr?: { app: string; count: number };
  /**
   * The notifications could not be read (audit, 28 Nov 2026, finding 12): the bell still shows, and says so, instead of
   * disappearing from every page. Absent when the read worked.
   */
  unavailable?: true;
}

/** What the bell says when its notifications could not be read (`BellData.unavailable`). */
export const BELL_UNAVAILABLE_TEXT = "Couldn't load your notifications just now. Reload the page in a moment to try again.";

/**
 * The form a follow-up notice is about (Pau, 26 Nov 2026: "ability to click from notification that they have completed
 * it like COmpleted or extend"). The daily notice (`follow-up-notices.ts`) links to `...&form=<id>`; the bell offers
 * Completed and Extend on that form. Null for every other notification.
 */
export const FOLLOW_UP_NOTICE_KINDS: readonly string[] = ["form_follow_up_due", "form_follow_up_overdue"];
export function followUpFormId(notification: Pick<AppNotification, "kind" | "href">): string | null {
  if (!FOLLOW_UP_NOTICE_KINDS.includes(notification.kind) || !notification.href) return null;
  const match = /[?&]form=([0-9a-f-]{36})(?:&|$)/i.exec(notification.href);
  return match ? match[1] : null;
}

/** Only an in-app path ("/x", not "//host" or "https:") is kept as a link. */
export function safeNotificationHref(href: string | null | undefined): string | null {
  return href && /^\/[^/\\]/.test(href) ? href : null;
}
