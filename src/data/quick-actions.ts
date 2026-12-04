/**
 * ============================================================================
 * THE OVERVIEW'S QUICK ACTIONS — NAVIGATION, NOT SEEDED CONTENT
 * ============================================================================
 *
 * Four destinations the app shell offers on every page. Three are internal
 * routes and one is an external tool the team uses. They describe where a
 * manager can go, not what happened at a salon, so they are production
 * configuration.
 *
 * THE ONE UNVERIFIED DESTINATION IS NOT HERE. L10 Meetings points at a
 * Lovable PREVIEW host that could not be reached to confirm, so it lives
 * behind the demo boundary (`lib/demo/runtime.ts`) rather than being filtered
 * out at render — a runtime filter still ships the URL, and the requirement is
 * that unverified links are absent from production assets, not merely hidden.
 * Confirm the real destination and it moves back into this list.
 *
 * WHY THEY MOVED OUT OF `data/demo/dashboard.ts`. That file also holds
 * `DEMO_RECENT_ACTIVITY` — six fabricated actions attributed to named people.
 * `jump-to-row.tsx` renders on every page and imported the quick actions from
 * there, so the invented activity shipped in the bundle behind a row of
 * navigation buttons.
 */

import type { Permission } from "@/types";

/** The Daily Stats shortcut's question: one read_stats answers (Daily Stats, and what to focus on). */
export const DAILY_STATS_QUESTION = "Show me the most recent Daily Stats and what I need to focus on today";

/** One role under a shortcut that has to ask before it opens a template. */
export interface QuickActionChoice {
  label: string;
  /** Opens Ask Sunny with this request already sent, the same way a form shortcut does. */
  href: string;
}

/** Quick actions on the Overview screen. */
export interface QuickAction {
  id: string;
  label: string;
  /**
   * Where the shortcut goes. Absent when the shortcut first asks a question
   * and the answers are `choices`.
   */
  href?: string;
  /**
   * Shown after the shortcut is pressed, instead of leaving the page. Offer
   * letter asks which role, and each choice opens that role's template.
   */
  choices?: readonly QuickActionChoice[];
  iconKey: string;
  external?: boolean;
  /**
   * A permission this shortcut requires, where it is not simply navigation.
   *
   * Absent for the three above: they lead to internal routes that already guard
   * themselves with `requirePagePermission`, so a shortcut to one is at worst a
   * link to a refusal. It is set on the L10 shortcut, which leads OUT of the
   * app — see `lib/config/l10-link.ts` for why that link is resolved behind an
   * authorized route rather than rendered with its address.
   */
  permission?: Permission;
}

export const DASHBOARD_QUICK_ACTIONS: QuickAction[] = [
  { id: "qa-ask", label: "Ask Sunny a question", href: "/chat", iconKey: "message-circle" },
  {
    id: "qa-coaching",
    label: "Create a coaching form",
    /*
     * INTO THE CHAT, not onto a form screen. Forms are only created by talking
     * to Ask Sunny; this opens the conversation with the request already sent.
     */
    href: `/chat?q=${encodeURIComponent("Create a coaching form.")}`,
    iconKey: "file-plus",
  },
  {
    id: "qa-msb-ca",
    label: "Create an MSB CA",
    /*
     * Beside the coaching shortcut, the same way. "Create an MSB CA." is read
     * as the MSB CA template (`msb-ca`), not the regular Corrective Action Form.
     * Hidden from anyone who cannot create a corrective action.
     */
    href: `/chat?q=${encodeURIComponent("Create an MSB CA.")}`,
    iconKey: "file-plus",
    permission: "create_corrective_action",
  },
  {
    id: "qa-offer-letter",
    label: "Offer letter",
    /*
     * THE ROLE FIRST. There are two letters, and the shortcut must not pick
     * one. Pressing it asks Assistant Salon Director or Salon Director In
     * Training; each answer is the same kind of chat request as the coaching
     * shortcut, and that sentence names one template.
     */
    iconKey: "file-plus",
    permission: "create_hiring_form",
    choices: [
      {
        label: "Assistant Salon Director",
        href: `/chat?q=${encodeURIComponent("Create an assistant salon director offer letter")}`,
      },
      {
        label: "Salon Director In Training",
        href: `/chat?q=${encodeURIComponent("Create a salon director in training offer letter")}`,
      },
    ],
  },
  {
    id: "qa-stats",
    label: "Review Daily Stats",
    /*
     * INTO THE CHAT, as the coaching shortcut (QA, 24 Nov 2026): this went to `/reports`, which redirects to Salon
     * Performance. There is no Daily Stats page; Daily Stats is read by the assistant (the agent loop's read_stats).
     * The question is Pau's own, the one the replay pack proves reaches read_stats
     * (`nov15-agent-loop-daily-stats-own-salons`).
     */
    href: `/chat?q=${encodeURIComponent(DAILY_STATS_QUESTION)}`,
    iconKey: "line-chart",
  },
];
