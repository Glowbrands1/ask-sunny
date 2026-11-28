import { expect, vi } from "vitest";

import { KEARNEY, STAFF, type DirectoryRow, type ReplayCase } from "./cases";

/**
 * SURNAME_PARTICLES (QA's audit item 17b, 10 Nov 2026): a typed surname that opens with a particle was cut at it —
 * "maria de la cruz" became "maria de". With production's flags, "create a ca for marisol de la vega, she was late on
 * 11/3" (someone not on the roster) put **Marisol De** on the card. SURNAME_PARTICLES_ENABLED (default off) reads the
 * whole surname; its reader lines are in the protected forms/proposal.ts (Pau, "ok surname particles", 10 Nov 2026).
 * Invented person.
 */
const FIX = ["SURNAME_PARTICLES_ENABLED"];

/** The invented person, on the roster with the surname as typed ("de la Vega", "van der Vega"). */
function marisol(said: string): DirectoryRow {
  return {
    id: "e-sp-marisol",
    firstName: "Marisol",
    lastName: said.includes("van der") ? "van der Vega" : "de la Vega",
    preferredFirstName: null,
    employmentStatus: "active",
    salonIds: ["loc-0309"],
    positionName: "Tanning Consultant",
  };
}

export const NOV10_SURNAME_PARTICLES_CASES: ReplayCase[] = [
  ["de-la", "create a ca for marisol de la vega, she was late on 11/3", "marisol de la vega"],
  ["van-der", "create a coaching form for marisol van der vega, she was late on 11/3", "marisol van der vega"],
].map(
  ([id, said, answer]): ReplayCase => ({
    id: `nov10-surname-particles-${id}`,
    title: `"${said}", nobody of that name on the roster, then "${answer}" when asked who: the card's employee is never cut at the particle`,
    report: "QA's audit item 17b (10 Nov 2026): \"maria de la cruz\" → \"maria de\"",
    status: { open: "the card's employee stops at the particle (\"Marisol De\", \"Marisol Van\")" },
    fixFlags: FIX,
    // Pau's forms/proposal.ts lines are in ("ok surname particles", 10 Nov 2026): it holds with the fix flag, so the
    // fixStatus goes.
    async run(t) {
      vi.setSystemTime(new Date("2026-11-09T09:00:00Z"));
      // Changed on purpose (re-land on 28 Nov 2026 main): a name on no roster is now asked about before any card ("Who
      // is this form for?"), so the cut name reaches the card on the manager's answer, the second turn.
      t.directory([...STAFF]);
      t.as("salon_director", KEARNEY);
      const thread = t.thread();
      await thread.say(said);
      const reply = await thread.say(answer);
      expect(reply.formProposal?.employeeName ?? "", reply.content).not.toMatch(/^marisol (?:de|van)$/i);
      expect(reply.content).not.toMatch(/\*\*Marisol (?:De|Van)\*\*/i);
    },
  }),
);

/* On the roster: the person's whole name, read from the roster, both with the flag and without it. */
export const NOV10_SURNAME_PARTICLES_ON_ROSTER_CASES: ReplayCase[] = [
  ["de-la", "create a ca for marisol de la vega, she was late on 11/3", /^marisol de la vega$/i],
  ["van-der", "create a coaching form for marisol van der vega, she was late on 11/3", /^marisol van der vega$/i],
].map(
  ([id, said, name]): ReplayCase => ({
    id: `nov10-surname-particles-on-roster-${id as string}`,
    title: `"${said as string}", the person on the roster: the card's employee is the whole name`,
    report: "QA's audit item 17b (10 Nov 2026), guard for a roster person",
    status: "fixed",
    fixFlags: FIX,
    async run(t) {
      vi.setSystemTime(new Date("2026-11-09T09:00:00Z"));
      t.directory([...STAFF, marisol(said as string)]);
      t.as("salon_director", KEARNEY);
      const reply = await t.thread().say(said as string);
      expect(reply.formProposal?.employeeName ?? null, reply.content).toMatch(name as RegExp);
    },
  }),
);
