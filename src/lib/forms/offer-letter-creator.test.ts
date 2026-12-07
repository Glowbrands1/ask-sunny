import { beforeEach, describe, expect, it, vi } from "vitest";
import { extractText, getDocumentProxy } from "unpdf";

import { fakeSupabase, type FakeStore } from "@/test/fake-supabase";

/**
 * The letter is signed by the person who starts it. Invented names only.
 */

const store: FakeStore = {
  form_instances: [],
  form_instance_values: [],
  form_instance_events: [],
  form_template_versions: [],
  form_templates: [],
  form_template_current: [],
  form_template_assets: [],
};

vi.mock("@/lib/supabase/server", () => ({
  getSupabaseAdmin: () => fakeSupabase(store),
}));

const { ensureTemplateLibrary } = await import("./repository");
const { createInstance } = await import("./instances");
const { parseFormDocument } = await import("./document");
const { renderFormPdf } = await import("./pdf-render");

interface Requester {
  id: string;
  name: string;
  role: "regional_manager" | "salon_director";
  title: string;
}

const USER_A: Requester = { id: "user-a", name: "Casey Quinn", role: "regional_manager", title: "Regional Manager" };
const USER_B: Requester = { id: "user-b", name: "Rowan Pell", role: "salon_director", title: "Salon Director" };

function storedValues(instanceId: string): Record<string, string> {
  return Object.fromEntries(
    store.form_instance_values
      .filter((row) => row.instance_id === instanceId && typeof row.value === "string")
      .map((row) => [String(row.field_key), String(row.value)]),
  );
}

async function letter(templateKey: "asd-offer-letter" | "sdit-offer-letter", user: Requester) {
  const instance = await createInstance({
    templateKey,
    variantKey: null,
    employeeName: "Quinn Adler",
    locationName: "Kearney",
    createdBy: user.id,
    createdByName: user.name,
    createdByRole: user.role,
    source: "manual",
    formDate: "2026-06-30",
  });
  const loaded = store.form_template_versions.find((row) => row.id === instance.templateVersionId);
  const document = parseFormDocument(loaded?.document ?? {});
  const values = storedValues(instance.id);
  const bytes = renderFormPdf(
    document,
    null,
    { values, checked: {} },
    {
      templateName: templateKey,
      templateVersion: 3,
      employeeName: "Quinn Adler",
      formDate: "2026-06-30",
      status: "finalized",
    },
  );
  const text = String((await extractText(await getDocumentProxy(bytes.slice()), { mergePages: true })).text).replace(/\s+/g, " ");
  return { values, text };
}

describe("an offer letter is signed by the person who starts it", () => {
  beforeEach(async () => {
    for (const rows of Object.values(store)) rows.length = 0;
    await ensureTemplateLibrary("system");
  });

  it("a letter created by user A renders user A's name and title, on both letters", async () => {
    for (const templateKey of ["asd-offer-letter", "sdit-offer-letter"] as const) {
      const { values, text } = await letter(templateKey, USER_A);
      expect(values.signer_name, templateKey).toBe(USER_A.name);
      expect(values.signer_title, templateKey).toBe(USER_A.title);
      expect(text, templateKey).toContain("Casey Quinn");
      expect(text, templateKey).toContain("Regional Manager");
      expect(text, templateKey).not.toContain("Avery Quinn");
      expect(text, templateKey).not.toContain("Rowan Pell");
    }
  });

  it("a letter created by someone else renders that person, not user A", async () => {
    const { values, text } = await letter("asd-offer-letter", USER_B);
    expect(values.signer_name).toBe("Rowan Pell");
    expect(values.signer_title).toBe("Salon Director");
    expect(text).toContain("Sincerely, Rowan Pell Salon Director");
    expect(text).not.toContain("Casey Quinn");
  });
});
