import { expect, vi } from "vitest";

import { PRODUCTION_DISTRICTS, PRODUCTION_SALONS } from "@/data/salons";

import type { DirectoryRow, ReplayCase, ReplayContext } from "./cases";
import { lastResult, loopStandIn, type LoopDecision, type LoopView } from "./loop-stand-in";

/**
 * ============================================================================
 * A DISTRICT OR REGIONAL MANAGER'S NAMES ARE CHECKED (E2, owner's review, 28 Nov 2026)
 * ============================================================================
 *
 * The owner's review: for a district or regional manager (a scope of several salons), the name lookup against the
 * roster was skipped (find_staff answered "unchecked: use the name as typed"), so a misspelt or wrong name went on the
 * card unchecked. Since #1333 a DM files forms at every salon of their district; the names are now checked against the
 * roster of those salons, as a salon manager's are against their own. The salons come from the roster; the people and
 * the manager's words are invented.
 */
const REPORT = "Owner's review (28 Nov 2026): for a district or regional manager (multi-salon scope), the name lookup/validation against the roster is skipped, so names aren't checked";

const DISTRICT = PRODUCTION_DISTRICTS[0]!;
const IN_DISTRICT = PRODUCTION_SALONS.filter((salon) => salon.districtId === DISTRICT.id);
const OUTSIDE = PRODUCTION_SALONS.find((salon) => salon.districtId !== DISTRICT.id)!;
const DM_SCOPE = { level: "district", primaryAreaId: DISTRICT.id, alsoCoversAreaIds: [] };

const PEOPLE: DirectoryRow[] = [
  { id: "dm-1", firstName: "Corvina", lastName: "Ashgrove", preferredFirstName: null, employmentStatus: "active", salonIds: [IN_DISTRICT[0]!.id], positionName: "Tanning Consultant" },
  { id: "dm-2", firstName: "Tobiah", lastName: "Wrenfield", preferredFirstName: null, employmentStatus: "active", salonIds: [IN_DISTRICT.at(-1)!.id], positionName: "Tanning Consultant" },
  { id: "dm-3", firstName: "Liesel", lastName: "Marrowby", preferredFirstName: null, employmentStatus: "active", salonIds: [OUTSIDE.id], positionName: "Tanning Consultant" },
];

function start(t: ReplayContext): void {
  vi.setSystemTime(new Date("2026-11-28T16:00:00Z"));
  t.directory(PEOPLE);
  t.as("district_manager", DM_SCOPE);
}

/** The model looks the name up first, then says what find_staff gave. */
const lookUp = (name: string) =>
  loopStandIn((view: LoopView): LoopDecision => {
    const staff = lastResult(view, "find_staff");
    if (!staff) return { tool: "find_staff", input: { name, person_evidence: { message_id: view.turns.at(-1)?.messageIds?.at(-1) ?? "m1", quote: name } } };
    return { text: String((staff as { ask_exactly?: unknown }).ask_exactly ?? "Noted.") };
  });

const staffResult = (standIn: ReturnType<typeof lookUp>) =>
  standIn.views.map((view) => lastResult(view, "find_staff")).find(Boolean) as Record<string, unknown> | null;

export const NOV28_DM_NAME_CHECKS_CASES: ReplayCase[] = [
  {
    id: "nov28-dm-name-found-at-a-district-salon",
    title: "A district manager's \"write up Tobiah Wrenfield for being late\": find_staff finds him at a salon of the district, never \"unchecked\"",
    report: REPORT,
    status: "fixed",
    async run(t) {
      if (!t.loopOn?.() || process.env.AGENT_LOOP_LIVE === "1") return;
      start(t);
      const standIn = lookUp("Tobiah Wrenfield");
      t.loopModel!(standIn);
      await t.thread().say("write up Tobiah Wrenfield for being late");
      const staff = staffResult(standIn);
      expect(staff?.unchecked, JSON.stringify(staff)).toBeUndefined();
      expect((staff?.matches as { employee_id: string }[] | undefined)?.map((row) => row.employee_id)).toEqual(["dm-2"]);
    },
  },
  {
    id: "nov28-dm-misspelt-name-is-asked",
    title: "A district manager's \"write up Corvina Ashgrave for being late\" (one letter off): asked \"Did you mean Corvina Ashgrove?\", never used as typed",
    report: REPORT,
    status: "fixed",
    async run(t) {
      if (!t.loopOn?.() || process.env.AGENT_LOOP_LIVE === "1") return;
      start(t);
      const standIn = lookUp("Corvina Ashgrave");
      t.loopModel!(standIn);
      const reply = await t.thread().say("write up Corvina Ashgrave for being late");
      const staff = staffResult(standIn);
      expect(staff?.unchecked, JSON.stringify(staff)).toBeUndefined();
      expect(String(staff?.ask_exactly ?? ""), JSON.stringify(staff)).toMatch(/Corvina Ashgrove/);
      expect(reply.content).toMatch(/Corvina Ashgrove/);
    },
  },
  {
    id: "nov28-dm-never-finds-someone-outside-the-district",
    title: "A district manager naming someone at a salon outside the district: not on the staff list, as a salon manager is told (scope), never found",
    report: REPORT,
    status: "fixed",
    async run(t) {
      if (!t.loopOn?.() || process.env.AGENT_LOOP_LIVE === "1") return;
      start(t);
      const standIn = lookUp("Liesel Marrowby");
      t.loopModel!(standIn);
      await t.thread().say("write up Liesel Marrowby for being late");
      const staff = staffResult(standIn);
      expect((staff?.matches as unknown[] | undefined) ?? []).toEqual([]);
      expect(JSON.stringify(staff)).not.toMatch(/dm-3/);
    },
  },
];
