import { afterEach, describe, expect, it, vi } from "vitest";

import { seedTemplates } from "@/lib/forms/forms-guide-answer";

import { __setFormsGuideTemplatesForTests, readFormsGuide } from "./forms-guide-tool";
import { progressStatus } from "./progress";
import { agentLoopRules } from "./prompt";
import { agentLoopTools } from "./run";

/**
 * Port of Ask Bubbles' forms guide into the agent loop (production's path here). FORMS_GUIDE_ENABLED adds read_forms_guide
 * (the tool, its prompt line, its handler). Off, the loop's tools and prompt are as before (the byte-identical fixture
 * test in `app-config.test.ts` holds them).
 */

afterEach(() => {
  vi.unstubAllEnvs();
  __setFormsGuideTemplatesForTests(null);
});

const names = () => (agentLoopTools() as ReadonlyArray<{ name: string }>).map((tool) => tool.name);

describe("flags off: the loop is as before", () => {
  it("no read_forms_guide and no prompt line", () => {
    vi.stubEnv("FORMS_GUIDE_ENABLED", "false");
    expect(names()).not.toContain("read_forms_guide");
    expect(agentLoopRules()).not.toContain("read_forms_guide");
  });
});

describe("FORMS_GUIDE_ENABLED: read_forms_guide", () => {
  it("is a loop tool with its own status, named in the prompt", () => {
    vi.stubEnv("FORMS_GUIDE_ENABLED", "true");
    expect(names()).toContain("read_forms_guide");
    expect(progressStatus("read_forms_guide", {})).toBe("Reading the forms library…");
    expect(agentLoopRules()).toContain("- read_forms_guide: the forms library explained from its own templates");
  });

  const CA = seedTemplates().find((entry) => entry.key === "dpoa")!;

  it("\"what is a CA?\": the Corrective Action Form's own description, and whether this manager may create it", async () => {
    __setFormsGuideTemplatesForTests(async () => seedTemplates());
    const read = (await readFormsGuide({ actor: { role: "salon_director" }, question: "What is a CA?" }, { question: "What is a CA?" })) as {
      guide_answer?: { untrusted_text: string };
      forms: { form: string; you_can_create: boolean; who_can_create: string[] }[];
    };
    expect(read.guide_answer?.untrusted_text).toContain(`**Corrective Action Form** — ${CA.description}`);
    expect(read.forms.find((entry) => entry.form === CA.name)).toMatchObject({ you_can_create: true });
    const employee = (await readFormsGuide({ actor: { role: "employee" }, question: "what is a ca" }, {})) as { forms: { form: string; you_can_create: boolean }[] };
    expect(employee.forms.every((entry) => !entry.you_can_create), "an Employee creates no forms").toBe(true);
  });

  it("the one form the model names stands in when the words are not a guide question", async () => {
    __setFormsGuideTemplatesForTests(async () => seedTemplates());
    const read = (await readFormsGuide({ actor: { role: "salon_director" }, question: "tell me more" }, { question: "tell me more", form: "the coaching form" })) as { guide_answer?: { untrusted_text: string } };
    expect(read.guide_answer?.untrusted_text).toContain("**Coaching Form** — ");
  });

  it("an unreadable library says so; it never describes a form from memory", async () => {
    __setFormsGuideTemplatesForTests(async () => []);
    expect(await readFormsGuide({ actor: { role: "salon_director" }, question: "what is a ca?" }, {})).toMatchObject({ reason_code: "forms_library_unread" });
  });
});
