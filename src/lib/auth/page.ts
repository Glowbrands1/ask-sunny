import "server-only";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";

import { isDemoMode } from "@/lib/config/runtime";
import {
  activePermissionMatrix,
  canAccessAdminConsole,
  hasPermission,
} from "@/lib/permissions";
import { ensureDistrictsLoaded } from "@/lib/districts/store";
import { ensurePermissionsLoaded } from "@/lib/permissions/store";
import type { Permission, Role } from "@/types";
import { getAuthProvider } from "./index";
import type { AuthenticatedIdentity } from "./types";

/**
 * ============================================================================
 * PAGE AUTHORIZATION. THE GUARD A SERVER COMPONENT CALLS FIRST.
 * ============================================================================
 *
 * The API routes have had `authorizeRequest()` all along. Pages had nothing —
 * `/`, `/knowledge`, `/resources` and `/forms/create` rendered for anybody who
 * knew the URL, and the sidebar's job was to not mention them. A hidden link is
 * not a boundary: typing the path was enough.
 *
 * These helpers are the page-side equivalent, and they run on the SERVER before
 * any data is read, so a refused page never fetches the rows it would have
 * shown. That ordering is the point — a client-side redirect after the render
 * has already put the data in the response.
 *
 * WHY THERE ARE TWO OF THEM
 *   `requireAuthenticatedPage()`  — must be signed in. Nothing more.
 *   `requirePagePermission(p)`    — signed in AND holds the permission.
 * A screen every authenticated person may open still needs the first, and
 * saying so explicitly is better than a page with no call at all, which reads
 * identically to a page somebody forgot to guard.
 */

/**
 * Whether page guards ENFORCE, or only resolve.
 *
 * They enforce exactly when a production-grade provider is in play. In demo
 * mode they deliberately do not, and this is the same decision the sidebar
 * already made for the same reason: the demo permission matrix is this app's
 * own guess, and enforcing a guess left Form Templates with no way in at all
 * ("I don't see it on the app"). A presenter switching to a narrow role must
 * also be able to switch back, which a redirect out of every screen would
 * prevent.
 *
 * Nothing is being loosened by this. Demo mode has no verified identity to
 * enforce against — `authorizeRequest` refuses every protected API call in live
 * mode without one, and the demo provider reports `verified: false` precisely
 * so it can never stand in for authentication.
 */
export function pageAuthorizationEnforced(): boolean {
  return getAuthProvider().isProductionGrade;
}

/**
 * WHERE A ROLE LANDS WHEN IT SIGNS IN, and where it is sent when it asks for a
 * screen it may not have.
 *
 * An Employee cannot see the Overview, so sending them to `/` after sign-in
 * would bounce them straight back out — and a redirect loop is the classic way
 * this goes wrong. Ask Sunny is the screen their role exists for, so that is
 * where they start.
 *
 * The rule is derived from the permission rather than listed by role, so a role
 * added later lands somewhere it can actually see without anyone remembering to
 * update this.
 */
export function defaultLandingForRole(role: Role): string {
  if (hasPermission(activePermissionMatrix(), role, "view_overview")) return "/";
  if (hasPermission(activePermissionMatrix(), role, "ask_questions")) return "/chat";
  /*
   * A role with neither is not something the matrix currently produces. Landing
   * on the login screen is the honest answer for it: there is no screen this
   * person can open, and pretending otherwise would be a loop.
   */
  return "/login";
}

/**
 * Resolves the caller for a page render, or null. Never throws, never redirects.
 *
 * ONCE PER REQUEST (audit, 28 Nov 2026). The root layout, the app layout (five
 * times: forms access, the rail, What's New, the bell, the shell) and the page's
 * own guard each asked, and every ask was a Supabase Auth `getUser()` round trip
 * plus an `app_users` read: seven per page load. On 27 Nov one `/chat` load hit
 * Supabase's auth rate limit six times over and the manager got an error page.
 * React's `cache()` shares one answer across a single server render; a route
 * handler or a new request still asks afresh, so a sign-out is seen at once.
 */
export const pageIdentity = cache(async function pageIdentity(): Promise<AuthenticatedIdentity | null> {
  /*
   * `headers()` rather than a Request, because a Server Component has no
   * Request object. `AuthProvider.identify()` is defined against a plain
   * `Headers` for exactly this reason — the interface stayed free of the web
   * framework, so pages and route handlers share one provider.
   */
  const store = await headers();
  return getAuthProvider().identify({ headers: new Headers(store) });
});

/**
 * The signed-in caller, or a redirect to the login screen.
 *
 * `redirect()` throws, so this never returns for an unauthenticated caller and
 * the calling page can use the result without a null check.
 */
export async function requireAuthenticatedPage(): Promise<AuthenticatedIdentity | null> {
  if (!pageAuthorizationEnforced()) return pageIdentity();

  const identity = await pageIdentity();
  if (!identity || !identity.verified) redirect("/login");
  return identity;
}

/**
 * The signed-in caller, having checked they hold `permission`.
 *
 * A caller who lacks it is sent to their OWN landing page rather than shown an
 * error, carrying `?denied=` so the shell can say what happened. Bouncing
 * somebody with no explanation is how a permission boundary gets reported as a
 * broken link.
 *
 * The permission is checked against the active matrix (defaults plus what an
 * administrator saved) on the server.
 * The browser's copy lives in IndexedDB and is editable in demo mode; a client
 * that edited it must not thereby open a screen.
 */
export async function requirePagePermission(
  permission: Permission,
): Promise<AuthenticatedIdentity | null> {
  if (!pageAuthorizationEnforced()) return pageIdentity();

  // The saved matrix first, so this check and every synchronous one the page runs after it use it.
  await Promise.all([ensurePermissionsLoaded(), ensureDistrictsLoaded()]);
  const identity = await requireAuthenticatedPage();
  // Unreachable when enforcing — requireAuthenticatedPage redirects — but the
  // types do not know that, and a null here must never read as "allowed".
  if (!identity) redirect("/login");

  if (!hasPermission(activePermissionMatrix(), identity.role, permission)) {
    const landing = defaultLandingForRole(identity.role);
    redirect(`${landing}${landing.includes("?") ? "&" : "?"}denied=${permission}`);
  }

  return identity;
}

/**
 * The signed-in caller, having checked they hold `permission` AND administer
 * the platform.
 *
 * The page-side counterpart of `authorizeAdminConsoleRequest`. Used by screens
 * that are administration of a resource rather than use of it — the Knowledge
 * Base MANAGEMENT screen is one: the inventory, the counts, the processing and
 * failure states, upload, delete and re-index.
 *
 * `canAccessAdminConsole` rather than a new permission, for the reason given on
 * `ADMIN_CONSOLE_ROLES`: it is already this app's single answer to who
 * administers it.
 *
 * Refusal is the SAME refusal `requirePagePermission` gives — the role's own
 * landing page carrying `?denied=` — so a non-administrator who types the URL
 * gets the behaviour the rest of the app already has rather than a second kind
 * of unauthorized screen.
 */
export async function requireAdminConsolePage(
  permission: Permission,
): Promise<AuthenticatedIdentity | null> {
  const identity = await requirePagePermission(permission);
  if (!pageAuthorizationEnforced()) return identity;

  // Unreachable when enforcing — requirePagePermission redirects — but a null
  // here must never read as "allowed".
  if (!identity) redirect("/login");

  if (!canAccessAdminConsole(identity.role)) {
    const landing = defaultLandingForRole(identity.role);
    redirect(`${landing}${landing.includes("?") ? "&" : "?"}denied=${permission}`);
  }

  return identity;
}

/**
 * True when demo mode is the reason a guard did not enforce.
 *
 * Used by the screens that carry the preview notice, so the sentence they show
 * is tied to the SAME condition the guard used rather than to a second,
 * separately-maintained check of the environment.
 */
export function pageGuardsAreAdvisoryOnly(): boolean {
  return isDemoMode() && !pageAuthorizationEnforced();
}

/**
 * Whether the caller holds `permission` — WITHOUT refusing them if they do not.
 *
 * `requirePagePermission` is the guard: it decides whether a screen renders at
 * all. This is the other question a screen sometimes has to ask: whether to
 * OFFER something. The Google Reviews dashboard is read by most of the org
 * chart, and its "no anchor" marker links to the baseline setup screen — which
 * is Administration-only. Offering that link to a District Manager would send
 * them to a page that bounces them straight back with `?denied=`, so the link
 * is only drawn for somebody who can follow it.
 *
 * IT IS NOT A BOUNDARY AND MUST NEVER BE USED AS ONE. Hiding a link is a
 * courtesy; the setup page's own `requirePagePermission` and the anchor route's
 * `authorizeRequest` are what actually stop anybody, and they run whether or
 * not this returned true.
 *
 * WHEN GUARDS DO NOT ENFORCE (demo mode) THIS RETURNS TRUE, matching what
 * `requirePagePermission` does in the same situation: the link leads somewhere
 * that will render, and `PermissionGate` decides there on the browser's own
 * role. Returning false instead would hide a screen from a presenter who had
 * just switched into the role that owns it.
 */
export async function pageCan(permission: Permission): Promise<boolean> {
  if (!pageAuthorizationEnforced()) return true;

  await Promise.all([ensurePermissionsLoaded(), ensureDistrictsLoaded()]);
  const identity = await pageIdentity();
  if (!identity || !identity.verified) return false;
  return hasPermission(activePermissionMatrix(), identity.role, permission);
}
