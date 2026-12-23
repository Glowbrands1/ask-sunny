import { expect, vi } from "vitest";

import { AI_READABLE_PAGES, readablePagesLine } from "@/config/ai-readable-pages";
import { MANAGER_RESOURCES_ENABLED } from "@/config/manager-resources";
import { __setDataToolDepsForTests } from "@/lib/ai/agent-loop/data-tools";
import type { TrainingCatalog } from "@/lib/ai-training/types";
import type { TrainingVideo } from "@/lib/videos/types";

import { KEARNEY, STAFF, type ReplayCase, type ReplayContext } from "./cases";
import { lastResult, loopStandIn, type LoopView } from "./loop-stand-in";

/**
 * ============================================================================
 * THE VIDEOS, MANAGER RESOURCES AND AI TRAINING PAGES REACH THE MODEL (board f039, part 2; CLAUDE.md §5)
 * ============================================================================
 *
 * The pages were `notReadable`. read_videos reads the Videos page's library as every viewer gets it (ready videos
 * only); read_manager_resources reads the Manager Resources page's live links, which are none yet; read_ai_training
 * reads AI Training's published lessons as a reader who is not an editor sees them. These cases ask in a manager's
 * words through the real chat route with production's flags and assert what the page shows reaches the model. The
 * video library and the lessons are tables the harness does not hold, so they are scripted.
 */
const REPORT = "Pau, 20 Nov 2026: \"how can we program this AI to read new things added to the app? i need to always say it?\" (board f039: Videos, Manager Resources, AI Training)";
const FLAG = "AGENT_LOOP_ENABLED";

const video = (title: string, category: string, keywords: string[], uploadedAt: string): TrainingVideo =>
  ({ id: title, title, description: `${title}, step by step.`, category, durationSeconds: 240, uploadedByName: "Invented Trainer", uploadedAt, equipment: [], keywords, tags: [], status: "ready" }) as unknown as TrainingVideo;
const LIBRARY = [video("Cleaning the beds between guests", "operations", ["sanitation"], "2026-11-20T10:00:00Z"), video("Greeting a guest at the desk", "customer_service", [], "2026-11-10T10:00:00Z")];

const CATALOG: TrainingCatalog = {
  tracks: [{ id: "t1", slug: "basics", title: "AI Basics", sortOrder: 1 }],
  modules: [
    { id: "m1", trackId: "t1", slug: "prompts", title: "Prompting", sortOrder: 1, adminOnly: false },
    { id: "m2", trackId: "t1", slug: "archive", title: "Archive", sortOrder: 2, adminOnly: true },
  ],
  lessons: [
    { id: "l1", trackId: "t1", moduleId: "m1", slug: "clear", title: "Writing a clear prompt", summary: "Say who, what and why.", weekNumber: 1, sortOrder: 1, status: "published", publishedAt: "2026-11-20T10:00:00Z" },
    { id: "l2", trackId: "t1", moduleId: "m1", slug: "draft", title: "Unfinished draft lesson", summary: null, weekNumber: 2, sortOrder: 2, status: "draft", publishedAt: null },
    { id: "l3", trackId: "t1", moduleId: "m2", slug: "old", title: "Old archived lesson", summary: null, weekNumber: null, sortOrder: 1, status: "published", publishedAt: "2026-01-02T10:00:00Z" },
  ],
};

async function ask(t: ReplayContext, tool: string, input: Record<string, unknown>, words: string) {
  vi.setSystemTime(new Date("2026-11-26T16:00:00Z"));
  t.directory(STAFF);
  t.as("salon_director", KEARNEY);
  const model = loopStandIn((view: LoopView) => (lastResult(view, tool) ? { text: "Here is what the page shows." } : { tool, input }));
  t.loopModel!(model);
  await t.thread().say(words);
  return { model, output: (model.views.flatMap((view) => view.results.filter((result) => result.tool === tool)).at(-1)?.output ?? {}) as Record<string, unknown> };
}

/** The Claude track is for named people (`track-access.ts`); the ChatGPT track is for everyone. */
const NAMED_TRACK_CATALOG: TrainingCatalog = {
  tracks: [
    { id: "g", slug: "chatgpt", title: "ChatGPT Training", sortOrder: 1 },
    { id: "c", slug: "claude", title: "Claude Training", sortOrder: 2 },
  ],
  modules: [],
  lessons: [
    { id: "g1", trackId: "g", moduleId: null, slug: "open", title: "Open ChatGPT lesson", summary: null, weekNumber: 1, sortOrder: 1, status: "published", publishedAt: "2026-11-20T10:00:00Z" },
    { id: "c1", trackId: "c", moduleId: null, slug: "named", title: "Named Claude lesson", summary: null, weekNumber: 1, sortOrder: 1, status: "published", publishedAt: "2026-11-20T10:00:00Z" },
  ],
};

export const NOV26_F039_VIDEOS_RESOURCES_CASES: ReplayCase[] = [
  {
    id: "nov26-f039-videos-reach-the-model",
    title: "\"is there a training video on cleaning the beds?\": read_videos gives the model the Videos page's matching video, and the rules name the page",
    report: REPORT,
    status: "fixed",
    fixFlags: [FLAG],
    async run(t) {
      if (!t.loopOn?.() || process.env.AGENT_LOOP_LIVE === "1") return;
      __setDataToolDepsForTests({ loadVideos: async () => LIBRARY });
      try {
        const { model, output } = await ask(t, "read_videos", { topic: "cleaning the beds" }, "is there a training video on cleaning the beds?");
        expect(model.views[0]?.system).toContain(readablePagesLine(AI_READABLE_PAGES)!);
        expect(model.views[0]?.system).toContain("Videos (read_videos)");
        expect(output.refused, JSON.stringify(output)).toBeUndefined();
        const titles = JSON.stringify(output.videos);
        expect(titles, "the matching video did not reach the model").toContain("Cleaning the beds between guests");
        expect(titles, "a video on another topic was listed").not.toContain("Greeting a guest");
        expect(output.total).toBe(2);
      } finally {
        __setDataToolDepsForTests(null);
      }
    },
  },
  {
    id: "nov26-f039-manager-resources-reach-the-model",
    title: "\"what manager resources do we have?\": read_manager_resources gives the model the page's list (none yet) and tells it to say so, never inventing a link",
    report: REPORT,
    status: "fixed",
    fixFlags: [FLAG],
    async run(t) {
      /* The owner hid Manager Resources from everyone on 28 Nov 2026; this case is for when it is turned back on, and
         `nov28-manager-resources-hidden-cases.ts` holds while it is off. */
      if (!MANAGER_RESOURCES_ENABLED) return;
      if (!t.loopOn?.() || process.env.AGENT_LOOP_LIVE === "1") return;
      const { model, output } = await ask(t, "read_manager_resources", {}, "what manager resources do we have?");
      expect(model.views[0]?.system).toContain("Manager resources (read_manager_resources)");
      expect(output.refused, JSON.stringify(output)).toBeUndefined();
      expect(output.resources).toEqual([]);
      expect(String(output.note)).toMatch(/no links yet.*never name or invent/);
    },
  },
  {
    id: "nov26-f039-ai-training-reaches-the-model",
    title: "\"what lessons are in AI Training?\": read_ai_training gives the model the published lessons only, never a draft or an archived lesson, and the rules name the page",
    report: REPORT,
    status: "fixed",
    fixFlags: [FLAG],
    async run(t) {
      if (!t.loopOn?.() || process.env.AGENT_LOOP_LIVE === "1") return;
      __setDataToolDepsForTests({ loadTrainingCatalog: async () => CATALOG });
      try {
        const { model, output } = await ask(t, "read_ai_training", {}, "what lessons are in AI Training?");
        expect(model.views[0]?.system).toContain("AI training (read_ai_training)");
        expect(output.refused, JSON.stringify(output)).toBeUndefined();
        const seen = JSON.stringify(output.lessons);
        expect(seen, "the published lesson did not reach the model").toContain("Writing a clear prompt");
        expect(seen, "a draft reached the model").not.toContain("Unfinished draft");
        expect(seen, "an admin-only module's lesson reached the model").not.toContain("Old archived lesson");
      } finally {
        __setDataToolDepsForTests(null);
      }
    },
  },
  {
    id: "dec23-claude-track-named-people-only",
    title: "\"what lessons are in the Claude training?\": a manager who is not on the named list is never given the Claude track's lessons, the ChatGPT track still reaches the model, and a listed person gets both",
    report: "Madeline, 23 Dec 2026: \"can you please ensure only [the people she named] have access to the Claude training in sunny/ bubbles/ leadership hub?\"",
    status: "fixed",
    fixFlags: [FLAG],
    async run(t) {
      if (!t.loopOn?.() || process.env.AGENT_LOOP_LIVE === "1") return;
      const saved = [process.env.AI_TRAINING_CLAUDE_VIEWER_EMAILS, process.env.AI_TRAINING_EDITOR_EMAILS];
      delete process.env.AI_TRAINING_EDITOR_EMAILS;
      __setDataToolDepsForTests({ loadTrainingCatalog: async () => NAMED_TRACK_CATALOG });
      try {
        // The replay harness signs everyone in as qa-manager@example.test.
        for (const [list, listed] of [["someone.else@example.test", false], ["QA-Manager@example.test", true]] as const) {
          process.env.AI_TRAINING_CLAUDE_VIEWER_EMAILS = list;
          const { output } = await ask(t, "read_ai_training", {}, "what lessons are in the Claude training?");
          expect(output.refused, JSON.stringify(output)).toBeUndefined();
          const seen = JSON.stringify(output);
          expect(seen, "the open track did not reach the model").toContain("Open ChatGPT lesson");
          expect(seen.includes("Named Claude lesson"), `Claude lesson in the model's view, listed=${listed}`).toBe(listed);
        }
      } finally {
        __setDataToolDepsForTests(null);
        for (const [i, name] of ["AI_TRAINING_CLAUDE_VIEWER_EMAILS", "AI_TRAINING_EDITOR_EMAILS"].entries()) {
          if (saved[i] === undefined) delete process.env[name];
          else process.env[name] = saved[i];
        }
      }
    },
  },
];
