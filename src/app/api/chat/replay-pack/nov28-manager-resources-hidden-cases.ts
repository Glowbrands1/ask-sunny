import { expect, vi } from "vitest";

import { MANAGER_RESOURCES_ENABLED } from "@/config/manager-resources";

import { KEARNEY, STAFF, type ReplayCase } from "./cases";
import { loopStandIn } from "./loop-stand-in";

/**
 * ============================================================================
 * MANAGER RESOURCES IS HIDDEN FROM EVERYONE, AND THE AI DOES NOT POINT AT IT (the owner, 28 Nov 2026)
 * ============================================================================
 *
 * "hide this to everyone since i think all inside are placeholders". The page is a 404 and off the sidebar; through
 * the real chat route with production's flags, a manager asking for it must not be offered read_manager_resources,
 * and nothing the model is given (the system prompt, the rules book, the page registry's line) names the page or its
 * URL, so the model has nothing to send them to. Holds while MANAGER_RESOURCES_ENABLED is off.
 */
const REPORT = "The owner, 28 Nov 2026, about the Manager Resources page: \"hide this to everyone since i think all inside are placeholders\"";

export const NOV28_MANAGER_RESOURCES_HIDDEN_CASES: ReplayCase[] = [
  {
    id: "nov28-manager-resources-hidden-not-offered",
    title: "\"where are the manager resources?\": the model is given no read_manager_resources tool and no mention of the Manager Resources page",
    report: REPORT,
    status: "fixed",
    fixFlags: ["AGENT_LOOP_ENABLED"],
    async run(t) {
      if (MANAGER_RESOURCES_ENABLED || !t.loopOn?.() || process.env.AGENT_LOOP_LIVE === "1") return;
      vi.setSystemTime(new Date("2026-11-28T16:00:00Z"));
      t.directory(STAFF);
      t.as("salon_director", KEARNEY);
      const model = loopStandIn(() => ({ text: "I can't find that in Ask Sunny." }));
      t.loopModel!(model);
      await t.thread().say("where are the manager resources?");

      expect(model.views.length, "the model was never asked").toBeGreaterThan(0);
      for (const names of model.toolNames) {
        expect(names.length, "the loop offered no tools at all, so this case proves nothing").toBeGreaterThan(0);
        expect(names, "the model was offered the hidden page's reader").not.toContain("read_manager_resources");
      }
      for (const view of model.views) {
        expect(view.system, "the system prompt still names the hidden page").not.toMatch(/manager resources/i);
        expect(view.system, "the system prompt still names the hidden page's tool").not.toContain("read_manager_resources");
        expect(view.system, "the system prompt still gives the hidden page's URL").not.toMatch(/["'(\s]\/resources\b/);
      }
    },
  },
];
