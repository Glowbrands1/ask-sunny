import { afterEach, describe, expect, it, vi } from "vitest";

import { seedTemplates } from "@/lib/forms/forms-guide-answer";
import { blankFormPhrase, describeBlankForm, resolveBlankForm } from "@/lib/forms/forms-guide";

import { __setFormsGuideTemplatesForTests, readFormsGuide } from "./forms-guide-tool";
import { agentLoopRules } from "./prompt";
import { rulesBookText } from "./rules-book";
import { agentLoopTools } from "./run";
import { blankTemplateAsked } from "./tools";

/**
 * BLANK_TEMPLATE_PREVIEW_ENABLED (Pau, 7 Dec 2026): "'Show a blank <form>' must show the template without asking for an
 * employee." The wording is the report's: "show me a blank policy review", "show a blank exit form", "can I see a blank
 * coaching form". Off (production today), read_forms_guide has no blank input and gives no form's lines, so the model
 * starts a card and is asked who it is for; on, the form's sections and lines come back from its published template.
 */

afterEach(() => {
  vi.unstubAllEnvs();
  __setFormsGuideTemplatesForTests(null);
});

const WORDINGS: readonly [string, string][] = [
  ["show me a blank policy review", "policy-review"],
  ["show a blank exit form", "stc-exit"],
  ["can I see a blank coaching form", "coaching"],
];

type Blank = { reason_code?: string; blank_forms?: { form: string; template_key: string; sections: { section?: { untrusted_text: string }; fields: { untrusted_text: string } }[]; link?: string }[]; note?: string };

const guideSpec = () => (agentLoopTools() as ReadonlyArray<{ name: string; description: string; input_schema: { properties: Record<string, unknown> } }>).find((tool) => tool.name === "read_forms_guide");

async function readBlank(role: "salon_director" | "district_manager", words: string): Promise<Blank> {
  __setFormsGuideTemplatesForTests(async () => seedTemplates());
  return (await readFormsGuide({ actor: { role }, question: words }, { question: words, blank: true })) as Blank;
}

describe("the manager's words name the form", () => {
  for (const [words, key] of WORDINGS) {
    it(`"${words}" reads as a blank ${key}, naming nobody`, () => {
      const phrase = blankFormPhrase(words);
      expect(phrase).not.toBeNull();
      expect(resolveBlankForm(phrase!, seedTemplates()).map((template) => template.key)).toContain(key);
      expect(blankTemplateAsked(words, {})).toBe(true);
    });
  }

  it("a form for a person is never a blank one", () => {
    expect(blankTemplateAsked("policy review for Morgan Vale", {})).toBe(false);
    expect(blankTemplateAsked("show me a blank policy review for Morgan Vale", {})).toBe(false);
    expect(blankTemplateAsked("show me a blank policy review", { employee_name: "Morgan Vale" })).toBe(false);
    expect(blankTemplateAsked("coaching form for Morgan", {})).toBe(false);
    // "template" alone, with no word asking to see it, is not a blank-form request.
    expect(blankTemplateAsked("use the coaching template", {})).toBe(false);
  });
});

describe("flag off: as before", () => {
  it("read_forms_guide has no blank input, the prompt and rules book say nothing of it, and blank: true gives no form's lines", async () => {
    vi.stubEnv("FORMS_GUIDE_ENABLED", "true");
    vi.stubEnv("BLANK_TEMPLATE_PREVIEW_ENABLED", "false");
    expect(guideSpec()!.input_schema.properties).not.toHaveProperty("blank");
    expect(agentLoopRules()).not.toContain("blank true");
    expect(rulesBookText()).not.toContain("blank_template_asked");
    for (const [words] of WORDINGS) expect((await readBlank("salon_director", words)).blank_forms).toBeUndefined();
  });
});

describe("BLANK_TEMPLATE_PREVIEW_ENABLED on", () => {
  it("the tool, the prompt line and the rules book name a blank form", () => {
    vi.stubEnv("FORMS_GUIDE_ENABLED", "true");
    vi.stubEnv("BLANK_TEMPLATE_PREVIEW_ENABLED", "true");
    expect(guideSpec()!.input_schema.properties).toHaveProperty("blank");
    expect(guideSpec()!.description).toContain("never propose_form for it and never ask who it is for");
    expect(agentLoopRules()).toContain("blank true, for nobody");
    expect(rulesBookText()).toContain("propose_form refuses it: blank_template_asked");
  });

  for (const [words, key] of WORDINGS) {
    it(`"${words}": the form's sections and lines from its template, never a who-question`, async () => {
      vi.stubEnv("FORMS_GUIDE_ENABLED", "true");
      vi.stubEnv("BLANK_TEMPLATE_PREVIEW_ENABLED", "true");
      const read = await readBlank("salon_director", words);
      const form = read.blank_forms?.find((entry) => entry.template_key === key);
      expect(form, JSON.stringify(read)).toBeDefined();
      const template = seedTemplates().find((entry) => entry.key === key)!;
      const expected = describeBlankForm(template);
      expect(expected.flatMap((entry) => entry.fields).length).toBeGreaterThan(2);
      const sent = JSON.stringify(form!.sections);
      for (const label of expected.flatMap((entry) => entry.fields).slice(0, 5)) expect(sent).toContain(JSON.stringify(label).slice(1, -1));
      expect(read.note).toContain("never ask who the form is for");
      // The template page is the template editor (manage_form_templates): a Salon Director gets no link to it.
      expect(form!.link).toBeUndefined();
    });
  }

  it("a District Manager, who may open the template page, gets its link", async () => {
    vi.stubEnv("BLANK_TEMPLATE_PREVIEW_ENABLED", "true");
    const read = await readBlank("district_manager", "show me a blank policy review");
    expect(read.blank_forms?.[0]?.link).toBe("/forms/templates/policy-review");
  });

  it("a form the library does not hold is said, never invented", async () => {
    vi.stubEnv("BLANK_TEMPLATE_PREVIEW_ENABLED", "true");
    const read = await readBlank("salon_director", "show me a blank spaceship form");
    expect(read.reason_code).toBe("blank_form_not_found");
  });
});
