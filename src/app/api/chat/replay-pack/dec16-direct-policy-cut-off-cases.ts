import { expect, vi } from "vitest";

import production from "@/test/fixtures/jba-manual-production-151.json";

import { KEARNEY, STAFF, type ReplayCase, type ReplayContext } from "./cases";
import { evidenceFrom, lastResult, loopStandIn, type LoopDecision } from "./loop-stand-in";

/**
 * ============================================================================
 * DIRECT POLICY IS NOT CUT OFF (a Salon Director's note to HR, 16 Dec 2026)
 * ============================================================================
 *
 * Her note on the Corrective Action in HR's approval queue, word for word: "Policy was cut off by ask sunny, I copy and
 * pasted." Her chat, word for word with the people invented: "Can you create a deep clean CA for Remy Calder", then
 * "Policy would be standards of conduct. On 12/01/2026 Salon Director, Dana Kessler, assigned Remy Calder room 14 for
 * her deep clean. Remy failed to complete the deep clean by 12/15/2026." The card cited "Standards of Conduct Policy,
 * JBA Policy Manual p.12"; on Create, Direct policy quoted one bullet of the manual's list ("o Insubordination -the
 * refusal to follow the directions of the manager.") and none of the rule. The Standards of Conduct is chunks 36-39 of
 * the pinned manual (`jba-manual-production-151.json`, production's rows) and was read from one of them.
 *
 * Real Create path (createInlineForm → POST /api/forms/instances → POST …/draft); the drafting model is a stand-in.
 */

const FLAG = "POLICY_SECTION_WHOLE_ENABLED";
const REPORT = 'A Salon Director\'s note to HR (16 Dec 2026): "Policy was cut off by ask sunny, I copy and pasted."';
const offline = process.env.AGENT_LOOP_LIVE !== "1";

type Row = (typeof production.chunks)[number];
const CONDUCT_ROWS = production.chunks
  .filter((row: Row) => row.chunk_index >= 35 && row.chunk_index <= 41)
  .map((row: Row) => ({
    chunkIndex: row.chunk_index,
    chunkId: `jba-${row.chunk_index}`,
    locator: row.locator,
    page: row.page,
    printedPage: row.metadata.printedPage,
    section: row.section,
    sections: row.metadata.sections,
    content: row.content,
  }));

const FIRST = "Can you create a deep clean CA for Remy Calder";
const SECOND =
  "Policy would be standards of conduct. On 12/01/2026 Salon Director, Dana Kessler, assigned Remy Calder room 14 for her deep clean. Remy failed to complete the deep clean by 12/15/2026.";
const ACCOUNT = "On 12/01/2026, Salon Director Dana Kessler assigned Remy room 14 for her deep clean. Remy failed to complete the deep clean by 12/15/2026.";

async function directPolicy(t: ReplayContext): Promise<string> {
  vi.setSystemTime(new Date("2026-12-16T16:01:00Z"));
  t.directory([...STAFF]);
  t.as("salon_director", KEARNEY);
  // In place: the pack's own Standards of Conduct rows would otherwise sit beside production's, a manual with two.
  t.manualAlsoHas?.(CONDUCT_ROWS, { inPlace: true });
  let turn = 0;
  t.loopModel!(
    loopStandIn((view): LoopDecision => {
      if (lastResult(view, "propose_form")) return { text: "Here's the Corrective Action Form for **Remy**." };
      return {
        tool: "propose_form",
        input: {
          template_key: "dpoa",
          employee_name: "Remy Calder",
          person_evidence: evidenceFrom(view, "Remy Calder"),
          ...(turn === 0 ? { policy: "Other — Deep Clean" } : { policy: "Standards of Conduct", what_happened: ACCOUNT, incident_date: "2026-12-15" }),
        },
      };
    }),
  );
  t.draftWrites({ observation: `Observed:\n${ACCOUNT}` });
  const thread = t.thread();
  await thread.say(FIRST);
  turn = 1;
  await thread.say(SECOND);
  const id = await thread.create();
  return t.values(id).policy_language ?? "";
}

export const DEC16_DIRECT_POLICY_CUT_OFF_CASES: ReplayCase[] = [
  {
    id: "dec16-direct-policy-standards-of-conduct-not-cut-off",
    title: `"${SECOND}": Direct policy quotes the Standards of Conduct's rule and closing, not one bullet of its list`,
    report: REPORT,
    status: { open: `${FLAG} is off in production` },
    fixFlags: [FLAG],
    async run(t) {
      if (!t.loopOn?.() || !offline) return;
      const quoted = await directPolicy(t);
      expect(quoted, "no Direct policy was saved (the case proves nothing)").not.toBe("");
      expect(quoted, `Direct policy has no opening rule:\n${quoted}`).toMatch(/The Company expects Employees to follow rules of conduct/);
      expect(quoted, `Direct policy has no closing sentence:\n${quoted}`).toMatch(/with or without cause\./);
      expect(quoted).toMatch(/Insubordination -the refusal to follow the directions of the manager/);
      // QA, 18 Dec 2026, "make sure policy doesnt get cut off": the whole section, every item, nothing left out.
      expect(quoted, `Direct policy left items out:\n${quoted}`).toMatch(/o Fighting or threatening violence/);
      expect(quoted, `Direct policy left items out:\n${quoted}`).not.toMatch(/^…$/m);
      expect(quoted).toMatch(/Source: .*Standards of Conduct/);
    },
  },
];
