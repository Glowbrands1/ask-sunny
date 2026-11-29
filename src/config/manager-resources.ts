/**
 * ============================================================================
 * MANAGER RESOURCES IS HIDDEN FROM EVERYONE (the owner, 28 Nov 2026)
 * ============================================================================
 *
 * "hide this to everyone since i think all inside are placeholders" — about the Manager Resources page. The live list
 * (`src/data/resources.ts`) is empty and the demo list (`src/data/demo/resources.ts`) is example.com placeholders, so
 * the page is hidden for every role, administrators included:
 *   - no sidebar entry (`components/shell/navigation.ts`) and no Overview "Open manager resources" action;
 *   - `/resources` is a 404 (`app/(app)/resources/page.tsx`), so a typed URL shows nothing;
 *   - the AI has no `read_manager_resources` tool, and the prompt, rules book and page registry don't name the page.
 *
 * TO TURN IT BACK ON, set this to true. Every gate reads this one constant; the screen, the demo data, the reader and
 * its replay case (`nov26-f039-manager-resources-reach-the-model`) are all still there.
 */
export const MANAGER_RESOURCES_ENABLED: boolean = false;

/** Why the page registry (`ai-readable-pages.ts`) lists it as not readable while it is hidden. */
export const MANAGER_RESOURCES_HIDDEN_REASON =
  "Hidden from everyone, administrators included (the owner, 28 Nov 2026: its links were placeholders): the page is a 404, it has no sidebar entry, and the AI has no reader for it until MANAGER_RESOURCES_ENABLED is turned back on.";
