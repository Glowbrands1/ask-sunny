import {
  BarChart3,
  BookOpenCheck,
  CalendarCheck,
  FileStack,
  Gauge,
  GraduationCap,
  LayoutDashboard,
  LayoutTemplate,
  Library,
  LineChart,
  MessageCircle,
  PlugZap,
  Sparkles,
  Star,
  Users,
  Video,
  Wrench,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

import {
  REPORTS_DEFAULT_PATH,
  REPORTS_SECTION_PATH,
} from "@/features/reports/reports-routes";
import { MANAGER_RESOURCES_ENABLED } from "@/config/manager-resources";
import type { Permission } from "@/types";

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  /** Item is hidden unless the active role holds this permission. */
  permission?: Permission;
  /**
   * Item is ALSO hidden unless the role administers the platform.
   *
   * For an entry that sits in an ordinary section but opens an administrative
   * screen. Knowledge Base is the case: it lives under Knowledge, next to
   * Videos, because that is what it is ABOUT — but the screen behind it is the
   * corpus's management console (inventory, counts, processing and failure
   * states, upload, delete, re-index), and `ADMIN_CONSOLE_ROLES` is who
   * administers this app.
   *
   * It does not replace `permission`; both must pass. Reading one cited
   * document is a separate, ungated-by-this route — see
   * `/knowledge/document/[id]`, which every role holding `view_knowledge` may
   * open so Sunny's citations stay clickable.
   */
  adminOnly?: boolean;
  /**
   * The path that marks this item active, when it differs from where the item
   * NAVIGATES to.
   *
   * Needed wherever a sidebar entry names a SECTION but opens that section's
   * default page. "Reports & Analytics" opens Salon Performance directly — a
   * manager should not have to pick a report before seeing one — but it must
   * stay highlighted across every reporting route, including the drill-down and
   * the reports added later. Keying the highlight on `href` would light up on
   * Salon Performance and go dark on Sales Totals, which reads as having left
   * the section.
   *
   * Matched as a prefix, exactly as `href` is.
   */
  activePrefix?: string;
  /**
   * What's New's entry: shown only to the people the server says see it (`whatsNewVisibleFor`, handed down by the
   * layout as `useWhatsNewVisible()`): everyone once NEXT_PUBLIC_WHATS_NEW_ENABLED is on, else WHATS_NEW_USERS only.
   */
  whatsNew?: true;
}

export interface NavSection {
  id: string;
  label: string;
  items: NavItem[];
  /** Administrative sections are visually marked and permission-gated. */
  admin?: boolean;
}

export const NAV_SECTIONS: NavSection[] = [
  {
    id: "home",
    label: "Home",
    items: [
      {
        label: "Overview",
        href: "/",
        icon: LayoutDashboard,
        /*
         * PREVIOUSLY UNGATED, along with Knowledge Base, Create a Form and
         * Manager Resources. All four rendered for anybody who typed the URL,
         * and this rail's silence was the only thing standing in front of them.
         * A hidden link is not a boundary; the page guard is, and this entry
         * now names the same permission the guard checks.
         */
        permission: "view_overview",
      },
      {
        /* Pau, 26 Nov 2026: one calendar with the Leadership Hub and Ask Bubbles (follow-ups, HR approvals, reviews, L10s, reminders). */
        label: "Calendar",
        href: "/calendar",
        icon: CalendarCheck,
        permission: "view_overview",
      },
      /*
       * WHAT'S NEW (Pau, 26 Nov 2026): recent updates to Sunny, from `src/config/whats-new.ts`. The managers' home, so
       * the Overview's permission; each entry about a page is shown only to a role that may open that page. Hidden for
       * everyone until rolled out (Pau, 27 Nov 2026), except the people on WHATS_NEW_USERS (the owner, 27 Nov 2026: "live
       * but on my own page only"): `whatsNew` below, decided on the server.
       */
      { label: "What's New", href: "/whats-new", icon: Sparkles, permission: "view_overview", whatsNew: true },
    ],
  },
  {
    id: "assistant",
    label: "Assistant",
    items: [
      {
        label: "Ask Sunny",
        href: "/chat",
        icon: MessageCircle,
        permission: "ask_questions",
      },
    ],
  },
  {
    id: "insights",
    label: "Insights",
    items: [
      {
        /*
         * Goes STRAIGHT to the dashboard. `/reports` used to render a separate
         * screen of seeded demo figures carrying this same title, so the only
         * way to reach the real thing was to know its URL. `/reports` now
         * redirects here, and this entry skips even that hop.
         */
        label: "Reports & Analytics",
        href: REPORTS_DEFAULT_PATH,
        activePrefix: REPORTS_SECTION_PATH,
        icon: BarChart3,
        permission: "view_reports",
      },
      {
        label: "Google Reviews",
        href: "/reviews",
        icon: Star,
        permission: "view_google_reviews",
      },
    ],
  },
  {
    id: "knowledge",
    label: "Knowledge",
    items: [
      {
        label: "Knowledge Base",
        href: "/knowledge",
        icon: Library,
        /*
         * THE MANAGEMENT CONSOLE FOR THE CORPUS, and administrators only.
         *
         * `view_knowledge` still guards the screen, because an administrator
         * who cannot read the knowledge base has no business managing it — but
         * it is no longer SUFFICIENT. What this entry opens is the document
         * inventory, the indexed/processing/failed counts, the failed-document
         * queue, upload, delete and re-index, and a Regional Manager seeing
         * every document the company holds is the thing being fixed.
         *
         * WHAT WAS NOT TAKEN AWAY. Sunny still answers from these documents for
         * every role, still cites them, and a citation still opens the document
         * it cites — at `/knowledge/document/[id]`, which asks for
         * `view_knowledge` alone. Reading the page you were shown a quote from
         * is use of the knowledge base; browsing everything else in it is not.
         */
        permission: "view_knowledge",
        adminOnly: true,
      },
      {
        label: "Videos",
        href: "/videos",
        icon: Video,
        permission: "view_videos",
      },
      {
        /*
         * THE JBA AI TRAINING PROGRAM, rebuilt here from its own app. The label
         * is the client's own wording, in capitals as they asked for it.
         */
        label: "AI TRAINING",
        href: "/ai-training",
        icon: GraduationCap,
        permission: "view_ai_training",
      },
    ],
  },
  {
    id: "forms",
    label: "Forms",
    items: [
      /*
       * CREATE A FORM HAS NO RAIL ENTRY, AND NO SCREEN. Forms are only created
       * by chatting with Ask Sunny. The `/forms/create` page was removed, not
       * just unlinked, and `next.config.ts` redirects the old path to `/chat`.
       */
      {
        label: "Form Monitoring",
        href: "/forms/monitoring",
        icon: FileStack,
        permission: "view_form_monitoring",
      },
      {
        label: "Form Templates",
        href: "/forms/templates",
        icon: LayoutTemplate,
        permission: "manage_form_templates",
      },
    ],
  },
  {
    id: "tools",
    label: "Tools",
    /*
     * HIDDEN FROM EVERYONE (the owner, 28 Nov 2026: "hide this to everyone since i think all inside are placeholders").
     * Its only entry is Manager Resources; with it off the section has no items, and the rail drops an empty section.
     * Turned back on by MANAGER_RESOURCES_ENABLED (`src/config/manager-resources.ts`).
     */
    items: MANAGER_RESOURCES_ENABLED
      ? [
          {
            label: "Manager Resources",
            href: "/resources",
            icon: Wrench,
            permission: "view_manager_resources",
          },
        ]
      : [],
  },
  {
    id: "admin",
    label: "Admin",
    admin: true,
    items: [
      {
        /*
         * ADOPTION, not spend — the two admin numbers people conflate. AI Usage
         * answers "what is this costing"; this answers "who is actually using
         * it, and which salons are not". They sit next to each other and are
         * deliberately separate entries under separate permissions.
         */
        label: "Analytics",
        href: "/admin/analytics",
        icon: LineChart,
        permission: "view_analytics",
      },
      {
        label: "AI Usage",
        href: "/admin/ai-usage",
        icon: Gauge,
        permission: "view_ai_usage",
      },
      {
        /* QA, 24 Nov 2026: the list of every page the AI can read, from the page registry. */
        label: "AI-readable pages",
        href: "/admin/ai-readable-pages",
        icon: BookOpenCheck,
        permission: "view_ai_usage",
        adminOnly: true,
      },
      {
        label: "User Management",
        href: "/admin/users",
        icon: Users,
        permission: "manage_users",
      },
      {
        label: "Integrations",
        href: "/admin/integrations",
        icon: PlugZap,
        permission: "manage_integrations",
      },
    ],
  },
];

export const ICONS = { Sparkles };

/** What decides which sidebar entries a person sees (the session's, and the server's yes/no for What's New). */
export interface NavVisibility {
  readonly can: (permission: Permission) => boolean;
  readonly isAdmin: boolean;
  readonly demoMode: boolean;
  readonly whatsNewVisible: boolean;
}

/**
 * The sidebar sections and entries this person sees. ONE RULE for the rail and for the pages Sunny's answers link to
 * (`src/lib/navigation/page-links.ts`), so an answer never links a page the person's own sidebar does not show.
 */
export function visibleNavSections({ can, isAdmin, demoMode, whatsNewVisible }: NavVisibility, sections: readonly NavSection[] = NAV_SECTIONS): NavSection[] {
  return sections
    .map((section) => ({
      ...section,
      items: section.items.filter((item) => {
        if (section.admin && !isAdmin) return false;
        // What's New: only for whom the server says (the owner, 27 Nov 2026: "live but on my own page only").
        if (item.whatsNew && !whatsNewVisible) return false;
        /*
         * Checked ALONGSIDE the section flag and BEFORE the demo bypass, for the
         * same reason: who administers the platform is a fixed decision rather
         * than a guess the preview is standing down on.
         */
        if (item.adminOnly && !isAdmin) return false;
        if (!item.permission) return true;
        if (demoMode) return true;
        return can(item.permission);
      }),
    }))
    .filter((section) => section.items.length > 0);
}

/**
 * Whether a sidebar item is the one the current route belongs to.
 *
 * Every item matches as a prefix, so a nested route keeps its section lit:
 * `/reports/salon-performance/0468` belongs to Reports & Analytics, and
 * `/forms/monitoring/abc` to Form Monitoring. `/` is the exception, because a
 * prefix match on it would mark Overview active everywhere.
 *
 * Items carrying `activePrefix` are matched on that instead of on `href` — see
 * the field's own note for why the two differ.
 *
 * (An earlier `matchPrefix` flag on NavItem is gone. Both of its branches were
 * the same expression, so items setting it and items not setting it behaved
 * identically; it described a distinction the function never made.)
 */
export function isActivePath(
  pathname: string,
  item: Pick<NavItem, "href" | "activePrefix">,
): boolean {
  const target = item.activePrefix ?? item.href;
  if (target === "/") return pathname === "/";
  return pathname === target || pathname.startsWith(`${target}/`);
}
