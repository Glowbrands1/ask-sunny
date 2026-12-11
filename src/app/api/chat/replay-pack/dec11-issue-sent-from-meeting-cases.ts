import { expect, vi } from "vitest";

import { KEARNEY, STAFF, type ReplayCase, type ReplayContext } from "./cases";
import { lastResult, loopStandIn, type LoopView } from "./loop-stand-in";

/**
 * ============================================================================
 * "SEND TO MEETING" ON IDS: THE AI READS WHERE AN ISSUE CAME FROM (the owner, 10 Dec 2026)
 * ============================================================================
 *
 * Port from Ask Bubbles (the same report, 10 Dec 2026). The owner: "if I had something on like the DM L10, I could send it to another meeting … send it over
 * to the store-level calls … then the DMs could talk about it there." Pau: the copy "should have a note 'sent from DM
 * L10'". An issue sent to the meeting carries `sentFrom`; the one sent away carries `sentTo`. read_meeting (for-model.ts)
 * says both, so a manager who asks what was sent over gets it. Through the real chat route with production's flags, Hub
 * stubbed by op. Invented people and issues only.
 */
const REPORT = "The owner, 10 Dec 2026: \"if I had something on like the DM L10, I could send it to another meeting\"; Pau: \"should have a note 'sent from DM L10'\"";
const FLAG = "AGENT_LOOP_ENABLED";

const STC_DM = { key: "stc-dm", name: "STC DM L10", team: "STC District Managers", weekday: 1, startTime: "10:00", minutes: 90, leader: "Robin Example", attendees: ["Robin Example", "Pat Sample"] };
const DOC = {
  issues: [
    { id: "g1", title: "Invented binder pages", notes: "", resolved: false, owner: "Robin Example", sentFrom: { meetingKey: "leadership", meetingName: "Leadership L10", issueId: "d1", by: "Robin", at: "2026-12-10T16:00:00Z" } },
    { id: "g2", title: "Invented lotion display", notes: "", resolved: false, sentTo: [{ meetingKey: "stc-sd-one", meetingName: "STC SD L10", by: "Pat", at: "2026-12-10T17:00:00Z" }] },
    { id: "g3", title: "Invented salon issue", notes: "", resolved: false },
  ],
};

type MeetingOutput = { meeting?: string; issues?: { untrusted_text: string } | "none"; error?: string };

async function withHub(body: () => Promise<void>) {
  const secret = process.env.HUB_PARTNER_SECRET;
  process.env.HUB_PARTNER_SECRET = "replay-hub-secret-0123456789abcdef0123";
  vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => {
    const { op, key } = JSON.parse(init.body) as { op: string; key?: string };
    if (op === "meeting-schedules") return new Response(JSON.stringify({ ok: true, meetings: [STC_DM] }), { status: 200 });
    if (key !== "stc-dm") return new Response(JSON.stringify({ error: "not_found" }), { status: 404 });
    if (op === "load") return new Response(JSON.stringify({ loaded: { version: 4, updatedAt: "2026-12-10T17:00:00Z", doc: DOC } }), { status: 200 });
    if (op === "recaps") return new Response(JSON.stringify({ recaps: [] }), { status: 200 });
    return new Response("{}", { status: 500 });
  });
  try {
    await body();
  } finally {
    vi.unstubAllGlobals();
    if (secret === undefined) delete process.env.HUB_PARTNER_SECRET;
    else process.env.HUB_PARTNER_SECRET = secret;
  }
}

async function ask(t: ReplayContext, words: string) {
  const model = loopStandIn((view: LoopView) => (lastResult(view, "read_meeting") ? { text: "Done." } : { tool: "read_meeting", input: { meeting: "DM L10" } }));
  t.loopModel!(model);
  await t.thread().say(words);
  return model.views.flatMap((view) => view.results.filter((result) => result.tool === "read_meeting")).at(-1)?.output as MeetingOutput | undefined;
}

export const DEC11_ISSUE_SENT_FROM_MEETING_CASES: ReplayCase[] = [
  {
    id: "dec11-issue-sent-from-meeting",
    title: `"which issues on the DM L10 were sent from the Leadership L10?" — each issue says the meeting it was sent from, or sent to`,
    report: REPORT,
    status: "fixed",
    fixFlags: [FLAG],
    async run(t) {
      if (!t.loopOn?.()) return;
      t.directory(STAFF);
      t.as("district_manager", KEARNEY);
      vi.setSystemTime(new Date("2026-12-11T16:00:00Z"));
      await withHub(async () => {
        const output = await ask(t, "which issues on the DM L10 were sent from the Leadership L10?");
        expect(output?.error, JSON.stringify(output)).toBeUndefined();
        const issues = output?.issues && typeof output.issues === "object" ? output.issues.untrusted_text : String(output?.issues);
        expect(issues).toContain("Invented binder pages (owner Robin Example) (sent from Leadership L10)");
        expect(issues).toContain("Invented lotion display (sent to STC SD L10)");
        expect(issues).not.toMatch(/Invented salon issue \(sent/);
      });
    },
  },
];
