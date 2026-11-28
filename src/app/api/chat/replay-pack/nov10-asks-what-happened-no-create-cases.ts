import { expect } from "vitest";

import { KEARNEY, STAFF, type ReplayCase } from "./cases";

/**
 * QA, live r19 (10 Nov 2026; COACHING_ASKS_WHAT_HAPPENED on in production): "create a coaching form for <T>" now asks
 * "You haven't told me what happened yet…", but the Coaching card beside it still offered an ACTIVE "Create draft"
 * (Employee only, no Details): the ask and the button contradict. The person here is invented (on the directory).
 */
const ASKS = /You haven't told me what happened yet/;

/** Whether the card offers Create (the card's `supportsInlineDraft`; the harness's proposal type does not list it). */
function createOffered(proposal: unknown): boolean | undefined {
  return (proposal as { supportsInlineDraft?: boolean } | null | undefined)?.supportsInlineDraft;
}

export const NOV10_ASKS_WHAT_HAPPENED_NO_CREATE_CASES: ReplayCase[] = [
  {
    id: "nov10-asks-what-happened-no-create",
    title: "\"create a coaching form for <name>\" asks what happened, and the card offers no Create until the account arrives",
    report: 'QA, live r19 (10 Nov 2026): "create a coaching form for <T>" — the ask shows, and so does an active "Create draft"',
    // Changed on purpose (10 Nov 2026): fixed in production by WHAT_HAPPENED_NO_CREATE_ENABLED, QA round 23.
    status: "fixed",
    fixFlags: ["COACHING_ASKS_WHAT_HAPPENED_ENABLED", "WHAT_HAPPENED_NO_CREATE_ENABLED"],
    async run(t) {
      t.directory(STAFF);
      t.as("salon_director", KEARNEY);
      const thread = t.thread();
      const asked = await thread.say("create a coaching form for Rowan Kestrel");
      expect(asked.content, `the reply does not ask what happened:\n${asked.content}`).toMatch(ASKS);
      expect(thread.proposal, "no Coaching Form card for Rowan Kestrel").toMatchObject({ templateKey: "coaching", employeeName: "Rowan Kestrel" });
      expect(createOffered(thread.proposal), "the card offers Create while the reply asks what happened").toBe(false);
      // The account arrives: the next card offers Create.
      await thread.say("she skipped the closing checklist on her shift last night");
      expect(thread.proposal, "no Coaching Form card for Rowan Kestrel after the account").toMatchObject({ templateKey: "coaching", employeeName: "Rowan Kestrel" });
      expect(createOffered(thread.proposal), "the card offers no Create once the account is given").toBe(true);
    },
  },
  {
    // The sibling app's gate (Gate-Bubbles-5, 13 Nov 2026): a naming turn with only a title, then the account in the
    // next turn. The card check read only the naming turn, so it blanked the Issue and asked "What happened?" right
    // after the answer. It now reads the turn after the naming turn, and "<title> Part Time" is the title.
    // Here the route's card for this shape carries no Issue, so this case already holds on main (28 Nov 2026): it pins
    // the end-to-end outcome; card-checked-against-words.test.ts shows the reader change itself failing before.
    id: "nov13-card-check-account-after-naming-turn",
    title: "\"create corrective action form for <name>, Tanning Consultant Part Time\" → \"she skipped the closing checklist on her shift last night\": the Issue is her account and nothing asks what happened",
    report: "The sibling app's gate (Gate-Bubbles-5, 13 Nov 2026), its nov13-ca-asks-what-happened-answer-to-the-ask shape, ported",
    status: "fixed",
    fixFlags: ["CARD_CHECKED_AGAINST_WORDS_ENABLED", "CA_ASKS_WHAT_HAPPENED_ENABLED", "WHAT_HAPPENED_NO_CREATE_ENABLED"],
    async run(t) {
      t.directory(STAFF);
      t.as("salon_director", KEARNEY);
      const thread = t.thread();
      await thread.say("create corrective action form for Rowan Kestrel, Tanning Consultant Part Time");
      const last = await thread.say("she skipped the closing checklist on her shift last night");
      expect(thread.proposal, `no card for Rowan Kestrel:\n${last.content}`).toMatchObject({ employeeName: "Rowan Kestrel" });
      expect(last.content, `asked what happened after an account:\n${last.content}`).not.toMatch(/What happened\?|You haven't told me what happened yet/);
      expect(createOffered(thread.proposal), `no Create after an account:\n${last.content}`).toBe(true);
    },
  },
];
