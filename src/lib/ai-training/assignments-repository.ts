import "server-only";

import { businessToday } from "@/lib/business-date";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { MAX_SUBMITTERS, fetchRemoteSubmitters, type Submitter, type SubmitterStatus } from "./assignment-sources";
import { REVIEW_BRIDGE_APP } from "./review-bridge";
import { HUB_APP_NAME } from "./sync";
import { NEW_SUBMITTER_GROUP, TRACKER_START_MONTH, newSubmitters, type AssignmentMark, type AssignmentPerson, type AssignmentSubmission, type AssignmentTracker, type Half, type MarkState } from "./assignments";

/**
 * AI TRAINING -> ASSIGNMENTS, SERVER-SIDE. `ai_assignment_people` and `ai_assignment_marks` have RLS forced with no
 * policies (`20261123001000_ai_assignment_tracker.sql`): every read and write is here, under the secret key, AFTER
 * the caller was checked against the tracker's named list (`canSeeAssignmentTracker`) by the page, the Server Function
 * or the AI's reader that calls in.
 */

interface PersonDb {
  id: string;
  name: string;
  group_name: string | null;
  start_date: string | null;
  sort_order: number | null;
}
interface MarkDb {
  person_id: string;
  month: string;
  half: number;
  state: MarkState;
}

function fail(what: string, error: { message: string } | null): never {
  throw new Error(`AI assignments: could not ${what}${error ? ` (${error.message})` : ""}.`);
}

/** The day before the tracker's first month, so no zone can push a first-day submission out. */
export const SUBMITTERS_SINCE = (() => {
  const [y, m] = TRACKER_START_MONTH.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, 0)).toISOString().slice(0, 10);
})();

/**
 * Who sent AI Training work in THIS app since `since` (YYYY-MM-DD): name, review status, when and the submission's id. Read by
 * the tracker here, and by the sibling app and the Leadership Hub through the review bridge's "submitters".
 */
export async function listSubmittersSince(since: string): Promise<Submitter[]> {
  const { data, error } = await getSupabaseAdmin()
    .from("ai_training_submissions")
    .select("id, user_name, status, created_at")
    .gte("created_at", `${since}T00:00:00Z`)
    .order("created_at", { ascending: true })
    .limit(MAX_SUBMITTERS);
  if (error) fail("read who submitted", error);
  return ((data ?? []) as { id: string; user_name: string | null; status: SubmitterStatus; created_at: string }[])
    .filter((r) => r.user_name && r.created_at)
    .map((r) => ({ id: r.id, userName: r.user_name!, status: r.status, createdAt: r.created_at }));
}

const toSubmission = (row: Submitter, app: string): AssignmentSubmission => ({
  name: row.userName,
  day: businessToday(new Date(row.createdAt)),
  status: row.status === "approved" || row.status === "changes_requested" ? row.status : "pending",
  app,
  ...(row.id ? { id: row.id } : {}),
});

/** The Hub keeps the tracker and could not be read. This app's own rows are old, so they are not shown instead. */
export class TrackerHubUnreachable extends Error {}

/**
 * The roster, the editors' marks, and who submitted in this app, the sibling app and the Leadership Hub (Pau,
 * 15 Dec 2026), which the grid lays over the marks (`trackerMarks`). The other apps are read live; one that cannot be
 * read is named in `unreachable`.
 *
 * ONE LIST FOR ALL THREE APPS (Pau, 28 Dec 2026, "its not syncing i think": marks set in one app never reached the
 * others). When the Hub sends its roster, that roster, its marks and the periods its reviewers chose are shown here, and
 * changed only there (`managedIn`). A Hub too old to send one, or none connected: this app's own rows, as before.
 */
export async function loadAssignmentTracker(): Promise<AssignmentTracker> {
  const db = getSupabaseAdmin();
  const [people, marks, own, remote] = await Promise.all([
    db.from("ai_assignment_people").select("id, name, group_name, start_date, sort_order"),
    db.from("ai_assignment_marks").select("person_id, month, half, state"),
    listSubmittersSince(SUBMITTERS_SINCE).then(
      (rows) => ({ rows, failed: false }),
      (error: unknown) => {
        console.error("[ai-training] assignments: could not read this app's submissions:", error);
        return { rows: [] as Submitter[], failed: true };
      },
    ),
    fetchRemoteSubmitters(SUBMITTERS_SINCE),
  ]);
  const submissions = [...own.rows.map((r) => toSubmission(r, REVIEW_BRIDGE_APP.name)), ...remote.rows.map((r) => toSubmission(r, r.app))];
  const unreachable = [...(own.failed ? [REVIEW_BRIDGE_APP.name] : []), ...remote.unreachable];
  if (unreachable.includes(HUB_APP_NAME)) {
    throw new TrackerHubUnreachable(`The assignment tracker is kept in the ${HUB_APP_NAME}, which could not be reached just now. Try again in a minute.`);
  }
  if (remote.roster) {
    const { people, marks, periods } = remote.roster;
    return {
      people,
      marks,
      submissions: submissions.map((s) => (s.id && periods[s.id] ? { ...s, period: periods[s.id] } : s)),
      unreachable,
      managedIn: HUB_APP_NAME,
    };
  }
  if (people.error) fail("read the people", people.error);
  if (marks.error) fail("read the marks", marks.error);
  const toPerson = (r: PersonDb): AssignmentPerson => ({ id: r.id, name: r.name, group: r.group_name, startDate: r.start_date, sortOrder: r.sort_order });
  const tracker: AssignmentTracker = {
    submissions,
    unreachable,
    people: ((people.data ?? []) as PersonDb[]).map(toPerson),
    marks: ((marks.data ?? []) as MarkDb[]).map(
      (r): AssignmentMark => ({ personId: r.person_id, month: r.month, half: (r.half === 1 ? 1 : 0) as Half, state: r.state }),
    ),
  };
  // Pau, 15 Dec 2026: "if new person submits, add them there". Someone who submitted in any app and is not on the
  // roster joins it, under "New submitters", from the half of their first submission. A failed add is logged; the grid
  // still shows them under "not matched" until the next load.
  const newcomers = newSubmitters(tracker);
  if (!newcomers.length) return tracker;
  const { data: added, error } = await db
    .from("ai_assignment_people")
    // A plain insert: the roster's unique name index (lower(trim(name))) refuses a duplicate if two loads race, and
    // the next load sees the name already there.
    .insert(newcomers.map((n) => ({ name: n.name, group_name: NEW_SUBMITTER_GROUP, start_date: n.startDate, created_by: "AI Training submission" })))
    .select("id, name, group_name, start_date, sort_order");
  if (error) {
    console.error("[ai-training] assignments: could not add new submitters to the roster:", error.message);
    return tracker;
  }
  return { ...tracker, people: [...tracker.people, ...((added ?? []) as PersonDb[]).map(toPerson)] };
}

export async function addAssignmentPeople(input: {
  names: readonly string[];
  group: string | null;
  startDate: string | null;
  by: string;
}): Promise<void> {
  if (!input.names.length) return;
  const { error } = await getSupabaseAdmin()
    .from("ai_assignment_people")
    .insert(input.names.map((name) => ({ name, group_name: input.group, start_date: input.startDate, created_by: input.by })));
  if (error) fail("add the people", error);
}

/** Removes the person; their marks go with them (on delete cascade). */
export async function removeAssignmentPerson(id: string): Promise<void> {
  const db = getSupabaseAdmin();
  const marks = await db.from("ai_assignment_marks").delete().eq("person_id", id);
  if (marks.error) fail("clear the person's marks", marks.error);
  const { error } = await db.from("ai_assignment_people").delete().eq("id", id);
  if (error) fail("remove the person", error);
}

/** Sets a half's mark; `null` clears it (the half reads Due or Missing again). */
export async function setAssignmentMark(input: { personId: string; month: string; half: Half; state: MarkState | null; by: string }): Promise<void> {
  const db = getSupabaseAdmin();
  if (input.state === null) {
    const { error } = await db
      .from("ai_assignment_marks")
      .delete()
      .eq("person_id", input.personId)
      .eq("month", input.month)
      .eq("half", input.half);
    if (error) fail("clear the mark", error);
    return;
  }
  const { error } = await db.from("ai_assignment_marks").upsert(
    { person_id: input.personId, month: input.month, half: input.half, state: input.state, marked_by: input.by, marked_at: new Date().toISOString() },
    { onConflict: "person_id,month,half" },
  );
  if (error) fail("save the mark", error);
}
