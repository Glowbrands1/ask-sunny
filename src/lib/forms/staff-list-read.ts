import type { RosterEmployee } from "@/lib/forms/employee-match";
import type { StaffPerson } from "@/lib/forms/staff-picker";
import type { AccessScope } from "@/types";

/**
 * ============================================================================
 * A STAFF LIST THAT COULD NOT BE READ IS NEVER "NOBODY AT THIS SALON"
 * ============================================================================
 *
 * Ported from the sibling app (its audit of 29 Nov 2026, item 5). Two chat paths read the roster before the agent loop
 * and with readers that never throw (`readDirectoryFacts`, `loadScopedRoster`: an outage gives an empty list):
 *
 *   "a coaching form for my whole staff"                 the staff picker (`staff-picker.ts`)
 *   "create this coaching form for everyone on my team"  one draft each (`coaching-for-everyone.ts`)
 *
 * so a directory outage read to the manager as "I couldn't find anyone on the directory for <salon>". They read here
 * instead: Woven's titles where the directory read gives them, as before; when it gives none, the scoped roster through
 * `readScopedRoster`, which THROWS on a failed read (the loop's find_staff reads it the same way). A throw, or no answer
 * within the budget, is a failed read; a roster that loads (even empty) is read.
 *
 * The roster module is imported when called, so tests' and the replay pack's stand-ins for it are the ones read, and the
 * wording below can be read where the server-only roster module cannot be loaded.
 */

/** A roster read gets this long; past it the staff list could not be checked. */
export const STAFF_LIST_READ_BUDGET_MS = 8_000;

export type StaffListPerson = RosterEmployee & StaffPerson;
export type StaffListRead = { readonly kind: "read"; readonly roster: StaffListPerson[] } | { readonly kind: "failed" };

async function read(scope: AccessScope): Promise<StaffListPerson[]> {
  const roster = await import("@/lib/forms/employee-roster");
  // Woven's title where the directory read gives it; the scoped roster otherwise (a failed read throws there).
  const facts = await roster.readDirectoryFacts(scope);
  if (facts.length > 0) return facts.map((person) => ({ ...person, positionName: person.title }));
  return roster.readScopedRoster(scope);
}

export async function readStaffList(scope: AccessScope | null, budgetMs = STAFF_LIST_READ_BUDGET_MS): Promise<StaffListRead> {
  if (!scope) return { kind: "read", roster: [] };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const people = await Promise.race([
      read(scope),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), budgetMs);
      }),
    ]);
    return people === null ? { kind: "failed" } : { kind: "read", roster: people };
  } catch {
    return { kind: "failed" };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/** What the manager is told when the staff list could not be read: checked, right now, try again in a moment. */
export function staffListUnavailable(place: string): string {
  return `The staff list couldn't be checked right now, so I can't tell who is at **${place}**. Please try again in a moment.`;
}
