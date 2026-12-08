import { expect, vi } from "vitest";

import { KEARNEY, STAFF, type DirectoryRow, type ReplayCase, type ReplayContext } from "./cases";
import { lastResult, loopStandIn, type LoopDecision, type LoopView } from "./loop-stand-in";

/**
 * ============================================================================
 * HR'S OWN CHATS, AUDITED (8 Dec 2026)
 * ============================================================================
 *
 * Pau asked for an audit of how HR prompts Sunny and Bubbles and whether the agent loop answers her correctly. Her
 * chats on the loop (on for every manager since 16 Nov) still failed in these ways; her turns word for word, the
 * people invented.
 *
 * 1. "create a transfer form" (25 Nov, 13:51): "Who is the Position Transfer Form for? There's no transfer form in the
 *    forms library. The forms you can create are …". "create a transfer form for <P>" (25 Nov, 17:41): "There's no
 *    transfer form in the forms library …", and no card. The Position Transfer Form is in the library; its names were
 *    "Position Transfer Form", "Position Transfer" and "PT" only. (FORM_NAME_LAST_WORD_ENABLED.)
 */

const REPORT_TRANSFER = "HR's own chat, 25 Nov 2026 (audited 8 Dec 2026): \"create a transfer form for <P>\" — \"There's no transfer form in the forms library. The forms you can create are …\", and no card";

/* Invented; not on the directory. */
const WREN: DirectoryRow = { id: "e-wren-halloway", firstName: "Wren", lastName: "Halloway", preferredFirstName: null, employmentStatus: "active", salonIds: ["loc-0309"], positionName: "Tanning Consultant" };


const TRANSFER_BARE = "create a transfer form";
const TRANSFER_FOR = "create a transfer form for Wren Halloway";

type Result = { card?: unknown; reason_code?: string; ask_exactly?: string } | null;
const skip = (t: ReplayContext) => !t.loopOn?.() || process.env.AGENT_LOOP_LIVE === "1";
const lastId = (view: LoopView) => view.turns.filter((turn) => turn.role === "user").at(-1)?.messageIds?.at(-1) ?? "current";
const NO_TRANSFER = /no "?transfer form"? in the forms library/i;

export const DEC8_HR_OWN_CHATS_CASES: ReplayCase[] = [
  {
    id: "dec8-hr-transfer-form-for-p-is-the-position-transfer-form",
    title: "\"create a transfer form for <P>\": the Position Transfer Form's card, never \"There's no transfer form in the forms library\"",
    report: REPORT_TRANSFER,
    status: { open: "FORM_NAME_LAST_WORD_ENABLED is off in production: \"transfer form\" names no form, so the card is refused" },
    fixFlags: ["FORM_NAME_LAST_WORD_ENABLED"],
    async run(t) {
      if (skip(t)) return;
      vi.setSystemTime(new Date("2026-11-25T17:41:00Z"));
      t.directory([...STAFF, WREN]);
      t.as("salon_director", KEARNEY);
      t.loopModel!(loopStandIn((view): LoopDecision => {
        const result = lastResult(view, "propose_form") as Result;
        if (result?.card) return { text: "Here's the Position Transfer Form for **Wren**." };
        if (result) return { text: result.ask_exactly ?? `refused: ${result.reason_code}` };
        return { tool: "propose_form", input: { template_key: "position-transfer", employee_id: WREN.id, form_asked_evidence: { message_id: lastId(view), quote: "transfer form" } } };
      }));
      const thread = t.thread();
      const reply = await thread.say(TRANSFER_FOR);
      expect(reply.content, "the Position Transfer Form was read as no form").not.toMatch(NO_TRANSFER);
      expect(thread.proposal?.templateKey, reply.content).toBe("position-transfer");
    },
  },
  {
    id: "dec8-hr-transfer-form-bare-no-not-in-library-line",
    title: "\"create a transfer form\" answered \"Who is the Position Transfer Form for?\": no \"There's no transfer form in the forms library\" line added after it",
    report: REPORT_TRANSFER,
    status: { open: "FORM_NAME_LAST_WORD_ENABLED is off in production: the reply gains \"There's no transfer form in the forms library\"" },
    fixFlags: ["FORM_NAME_LAST_WORD_ENABLED"],
    async run(t) {
      if (skip(t)) return;
      vi.setSystemTime(new Date("2026-11-25T13:51:00Z"));
      t.directory([...STAFF, WREN]);
      t.as("salon_director", KEARNEY);
      t.loopModel!(loopStandIn((): LoopDecision => ({ text: "Who is the Position Transfer Form for?" })));
      const thread = t.thread();
      const reply = await thread.say(TRANSFER_BARE);
      expect(reply.content).not.toMatch(NO_TRANSFER);
      expect(reply.content).toMatch(/Who is the Position Transfer Form for\?/);
    },
  },
];
