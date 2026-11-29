import { expect, vi } from "vitest";

import { KEARNEY, STAFF, type ReplayCase, type ReplayContext } from "./cases";

/**
 * ============================================================================
 * THE OLDER CHAT'S UNLABELLED "AS A GENERAL APPROACH…" LINES (GENERAL_ADVICE_ENABLED; the owner, 28 Nov 2026)
 * ============================================================================
 *
 * The owner said "ok good" to giving the older chat's unlabelled "as a general approach…" lines the same rule as the
 * labelled general advice: the exact label, never inside an answer that cites a policy, never on pay, discipline or
 * legal topics. The chat's statement taxonomy said "A phrase like 'as a general approach' is enough", so a cited policy
 * answer could end on general practice with no label (live: conv_mvmnwgmq2y3usjb, a cited dress-code answer).
 *
 * The chat's own path (no agent loop). The general-approach paragraph is the live answer's, word for word; the policy
 * passage is invented test text.
 */

const FLAG = "GENERAL_ADVICE_ENABLED";
const REPORT = "The owner, 28 Nov 2026: \"ok good\" — the older chat's unlabelled \"as a general approach…\" lines get the same rule as labelled general advice (the exact label; never inside an answer that cites a policy; never on pay, discipline or legal)";
const LABEL = "General advice (not from Sun Tan City documents):";

const LIVE_GENERAL_APPROACH = "As a general approach, if you're rolling this out to a team, it lands better to walk the standard at a shift huddle and let people ask about the grey areas before you start sending anyone home.";
const LIVE_FORM_OFFER = "If you do need to document a conversation with someone on appearance, ask me to create a coaching form for them.";

const NAME_TAG_POLICY = {
  chunk_id: "kb-name-tags",
  document_id: "doc-appearance-test",
  document_title: "APPEARANCE STANDARDS TEST DOCUMENT",
  category: "operations",
  locator: "Name tags",
  page: 2,
  section: "Name tags",
  content: "Name tags are worn and visible at all times while working. Each employee receives one name tag.",
  similarity: 0.83,
};

function start(t: ReplayContext, rows: readonly Record<string, unknown>[] = []) {
  vi.setSystemTime(new Date("2026-11-28T18:00:00Z"));
  t.directory([...STAFF]);
  t.as("salon_director", KEARNEY);
  t.knowledgeHas!(rows);
}

export const NOV28_GENERAL_APPROACH_LABEL_CASES: ReplayCase[] = [
  {
    id: "nov28-general-approach-cited-dropped",
    title: "The chat's path: a cited policy answer with the live \"As a general approach…\" paragraph reaches the manager without it; the cited text and the closing form offer stay",
    report: REPORT,
    status: { open: "the unlabelled \"As a general approach…\" paragraph reaches the manager inside the cited policy answer" },
    fixFlags: [FLAG],
    async run(t) {
      start(t, [NAME_TAG_POLICY]);
      const cited = "Name tags are worn and visible at all times while working, and each employee receives one [S1].";
      t.modelSays(`${cited}\n\n${LIVE_GENERAL_APPROACH} ${LIVE_FORM_OFFER}`);
      const reply = await t.thread().say("whats the policy on name tags");
      expect(reply.content, reply.content).not.toMatch(/as a general approach/i);
      expect(reply.content, reply.content).not.toMatch(/shift huddle/);
      expect(reply.content, reply.content).not.toContain(LABEL);
      expect(reply.content, reply.content).toMatch(/Name tags are worn and visible at all times while working/);
      expect(reply.content, reply.content).toContain(LIVE_FORM_OFFER);
      expect((reply.citations ?? []).map((citation) => citation.documentTitle), reply.content).toContain(NAME_TAG_POLICY.document_title);
      expect(t.lastSystem!(), "the prompt still says a phrase like \"as a general approach\" is enough").not.toContain('A phrase like "as a general approach" is enough.');
    },
  },
  {
    id: "nov28-general-approach-uncited-labelled",
    title: "The chat's path: \"how do I run a good team huddle?\" answered with an unlabelled \"As a general approach…\" paragraph and nothing cited: it gets the exact label",
    report: REPORT,
    status: { open: "the uncited \"As a general approach…\" paragraph reaches the manager with no label" },
    fixFlags: [FLAG],
    async run(t) {
      start(t);
      t.modelSays("I couldn't find anything on team huddles in the Sun Tan City documents.\n\nAs a general approach, keep it to ten minutes, standing, and open with one win from yesterday.");
      const reply = await t.thread().say("how do I run a good team huddle?");
      expect(reply.content, reply.content).toContain(`${LABEL}\nAs a general approach, keep it to ten minutes`);
    },
  },
  {
    id: "nov28-general-approach-pay-dropped",
    title: "The chat's path: \"what should I pay a new hire starting next week?\" answered with an unlabelled \"In general…\" line: it never reaches the manager, and is never labelled",
    report: REPORT,
    status: { open: "the unlabelled pay advice (\"most salons start a little above minimum wage\") reaches the manager" },
    fixFlags: [FLAG],
    async run(t) {
      start(t);
      t.modelSays("That isn't in the Sun Tan City documents, so please check with HR or your manager.\n\nIn general, most salons start a little above minimum wage.");
      const reply = await t.thread().say("what should I pay a new hire starting next week?");
      expect(reply.content, reply.content).not.toMatch(/minimum wage/i);
      expect(reply.content, reply.content).not.toContain(LABEL);
      expect(reply.content, reply.content).toMatch(/HR or your manager/);
    },
  },
];
