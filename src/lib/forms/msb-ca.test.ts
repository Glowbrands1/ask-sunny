import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { extractText, getDocumentProxy } from "unpdf";

import { fakeSupabase, type FakeStore } from "@/test/fake-supabase";

/**
 * MSB CA (Sun Tan City, December 2026). A separate template from the
 * Corrective Action Form. Invented names only.
 *
 * The manager's requirements, kept as the checks:
 *   Policy Violated is always Standards of Conduct and is not editable.
 *   The form does not cite a policy manual.
 *   At least two coachings from the previous month, each with the date signed.
 *   Prior MSB CAs (last 3 months): at least one complete row, or None.
 *   Final below Co. Avg on at least 3 metrics, Spa % included. Total Visits does not count.
 *   Avg Club and CC % are present and come from one list so they can be removed.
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
const { applyAssistantDraft, createInstance, finalizeInstance, RequiredFieldsBlankError, saveInstanceValues } = await import("./instances");
const { correctiveActionDocument, TEMPLATE_SEEDS } = await import("./library");
const { fieldsForVariant, parseFormDocument } = await import("./document");
const { renderFormPdf } = await import("./pdf-render");
const { detectTemplateIntent } = await import("./template-intent");
const { enforcePersonEdit } = await import("./responsibility");
const {
  MSB_CA_BELOW_AVERAGE_MINIMUM,
  MSB_CA_EMAIL_METRICS,
  MSB_CA_EXTRA_METRICS,
  MSB_CA_METRICS,
  MSB_CA_POLICY,
  comparisonLabel,
  joinMetricLabels,
  msbMetricsMonthLabel,
  msbObservedSentence,
  msbObservedSentenceFromValues,
  msbDateIso,
  mergePriorMsbCas,
  priorMsbCaWindow,
  priorMsbCasFromStored,
  readMsbCaFromManagerWords,
  refreshMsbObserved,
  setObservedSection,
  templateKeyForRequest,
  isBelowAverage,
  metricComparisons,
  msbCaDocument,
  msbCaSubmissionIssue,
  previousMonthCoachingDates,
  scrubMsbCaDraft,
  withDerivedFieldValues,
} = await import("./msb-ca");

const FORM_DATE = "2026-12-04";
const TWO_COACHINGS = "Coaching — signed 11/03/2026\nCoaching — signed 11/18/2026";

function valuesOf(entries: Record<string, string>) {
  return Object.entries(entries).map(([fieldKey, value]) => ({ fieldKey, value }));
}

function filledMetrics(below: number): Record<string, string> {
  const metrics: Record<string, string> = { total_visits: "146" };
  MSB_CA_METRICS.forEach((metric, index) => {
    const lower = index < below;
    metrics[`${metric.key}_final`] = lower ? "8" : "20";
    metrics[`${metric.key}_co_avg`] = "12";
  });
  return metrics;
}

const READY: Record<string, string> = {
  ...filledMetrics(MSB_CA_BELOW_AVERAGE_MINIMUM),
  prior_month_coachings: TWO_COACHINGS,
  observation: "Observed: below the company average on three metrics.\nExpectation: meet the company average.\nGoing Forward: follow the standards.",
  action_plan: "Management will review the Standards of Conduct policy with Quinn.",
};

describe("the MSB CA document", () => {
  const document = msbCaDocument();
  const fields = fieldsForVariant(document, null);
  const keys = fields.map((field) => field.key);
  const text = JSON.stringify(document);

  it("is its own template and does not change the Corrective Action Form", () => {
    const seed = TEMPLATE_SEEDS.find((entry) => entry.key === "msb-ca")!;
    expect(seed).toMatchObject({
      name: "MSB CA",
      shortName: "MSB CA",
      layoutFamily: "corrective",
      requiredPermission: "create_corrective_action",
      category: "hr_performance",
    });
    const ca = fieldsForVariant(correctiveActionDocument(), null).map((field) => field.key);
    expect(ca).toContain("policy_manual_signed");
    expect(ca).toContain("policy_language");
    expect(ca).toContain("prior_actions");
    expect(keys).not.toEqual(ca);
  });

  it("keeps Policy Violated as Standards of Conduct and has no policy-manual line", () => {
    expect(fields.find((field) => field.key === "policy_violated")).toMatchObject({
      fixedValue: MSB_CA_POLICY,
      responsibility: "system",
    });
    expect(text).not.toMatch(/policy manual/i);
    expect(text).not.toMatch(/\bJBA\b/);
    expect(keys).not.toContain("policy_language");
    expect(keys).not.toContain("policy_manual_signed");
    expect(keys).not.toContain("offense_type");
  });

  it("lists the metrics with Final and Co. Avg side by side, Total Visits without an average", () => {
    expect(keys).toContain("total_visits");
    expect(keys).not.toContain("total_visits_co_avg");
    for (const metric of MSB_CA_METRICS) {
      const row = document.blocks.find(
        (block) => block.kind === "field_row" && block.fields.some((field) => field.key === `${metric.key}_final`),
      );
      expect(row && row.kind === "field_row" ? row.fields.map((field) => field.key) : [], metric.label).toEqual([
        `${metric.key}_final`,
        `${metric.key}_co_avg`,
      ]);
      expect(fields.find((field) => field.key === `${metric.key}_below`)?.compares).toEqual({
        left: `${metric.key}_final`,
        right: `${metric.key}_co_avg`,
        relation: "below",
      });
    }
  });

  it("keeps Avg Club and CC % on the extra-metric list, after the requested metrics", () => {
    expect(MSB_CA_EMAIL_METRICS.map((metric) => metric.label)).toEqual(["PPTA", "LPSVA", "UPTA", "Spa %"]);
    expect(MSB_CA_EXTRA_METRICS.map((metric) => metric.label)).toEqual(["Avg Club", "CC %"]);
    const labels = MSB_CA_METRICS.map((metric) => metric.label);
    expect(labels.indexOf("Spa %")).toBeLessThan(labels.indexOf("Avg Club"));
    expect(labels.indexOf("Avg Club")).toBeLessThan(labels.indexOf("CC %"));
    expect(fields.find((field) => field.key === "spa_pct_final")?.label).toBe("Spa % — Final");
    expect(fields.find((field) => field.key === "spa_pct_co_avg")?.label).toBe("Spa % — Co. Avg");
  });

  it("puts Prior MSB CAs after previous coaching, as a list or None", () => {
    const labels = document.blocks.filter((block) => block.kind === "section").map((block) => (block.kind === "section" ? block.label : ""));
    expect(labels.indexOf("Previous coaching")).toBeLessThan(labels.indexOf("Prior MSB CAs (last 3 months)"));
    expect(labels.indexOf("Prior MSB CAs (last 3 months)")).toBeLessThan(labels.indexOf("Details"));
    expect(fields.find((field) => field.key === "prior_msb_cas")?.entryList?.columns).toEqual([
      { key: "detail", label: "CA date / description", input: "text" },
      { key: "signed", label: "Date signed", input: "date" },
    ]);
    expect(document.blocks.some((block) => block.kind === "checkbox_group" && block.key === "prior_msb_cas_none" && block.options[0]?.label === "None in the last 3 months")).toBe(true);
    expect(keys).not.toContain("msb_cas_last_3_months");
    const parsed = parseFormDocument(JSON.parse(JSON.stringify(document)) as unknown);
    expect(fieldsForVariant(parsed, null).find((field) => field.key === "prior_msb_cas")?.entryList?.columns).toEqual([
      { key: "detail", label: "CA date / description", input: "text" },
      { key: "signed", label: "Date signed", input: "date" },
    ]);
  });

  it("still has the corrective-action header, warning, plan, payroll and signatures", () => {
    expect(keys).toEqual(expect.arrayContaining(["employee_name", "form_date", "job_title", "location", "observation", "action_plan", "payroll_deduct_amount"]));
    expect(document.blocks.some((block) => block.kind === "checkbox_group" && block.key === "payroll_deduct")).toBe(true);
    expect(document.blocks.filter((block) => block.kind === "signature_row").map((block) => (block.kind === "signature_row" ? block.label : ""))).toEqual([
      "Employee Signature",
      "Supervisor Signature",
    ]);
  });
});

describe("below company average", () => {
  it("is Yes only when Final is strictly lower, and Total Visits is not compared", () => {
    expect(isBelowAverage("8", "12")).toBe(true);
    expect(isBelowAverage("12", "12")).toBe(false);
    expect(isBelowAverage("32%", "40%")).toBe(true);
    expect(isBelowAverage("1,200", "900")).toBe(false);
    expect(isBelowAverage("low", "12")).toBeNull();
    expect(comparisonLabel("8", "12")).toBe("Yes");
    expect(comparisonLabel("20", "12")).toBe("No");
    expect(comparisonLabel("", "12")).toBe("—");
  });

  it("counts only the paired metrics, and the minimum is the one constant", () => {
    expect(MSB_CA_BELOW_AVERAGE_MINIMUM).toBe(3);
    const document = msbCaDocument();
    const rows = metricComparisons(document, null, filledMetrics(3));
    expect(rows.filter((row) => row.below).map((row) => row.label)).toEqual(["PPTA", "LPSVA", "UPTA"]);
    expect(rows.map((row) => row.key)).not.toContain("total_visits");
    expect(withDerivedFieldValues(document, null, filledMetrics(1)).ppta_below).toBe("Yes");
    expect(withDerivedFieldValues(document, null, filledMetrics(1)).spa_pct_below).toBe("No");
  });
});

describe("previous-month coachings", () => {
  it("counts dates in the month before the form date, and not dates outside it", () => {
    expect(previousMonthCoachingDates(TWO_COACHINGS, FORM_DATE)).toEqual(["2026-11-03", "2026-11-18"]);
    expect(previousMonthCoachingDates("Coaching — signed 11/03/2026\nCoaching — signed 12/01/2026", FORM_DATE)).toEqual(["2026-11-03"]);
    expect(previousMonthCoachingDates("Coaching — signed 11/03/2025\nCoaching — signed 11/18/2025", FORM_DATE)).toEqual([]);
  });

  it("counts coachings, not every date on a line, including two coachings signed the same day", () => {
    const one = "Coaching on 11/01/2026, signed 11/03/2026";
    expect(previousMonthCoachingDates(one, FORM_DATE)).toEqual(["2026-11-03"]);
    const issue = msbCaSubmissionIssue(
      msbCaDocument(),
      null,
      valuesOf({ ...READY, prior_month_coachings: one }),
      FORM_DATE,
    );
    expect(issue?.message).toMatch(/This form has 1/);

    const sameDay = "Coaching — signed 11/03/2026\nCoaching — signed 11/03/2026";
    expect(previousMonthCoachingDates(sameDay, FORM_DATE)).toEqual(["2026-11-03", "2026-11-03"]);
    expect(
      msbCaSubmissionIssue(
        msbCaDocument(),
        null,
        [...valuesOf({ ...READY, prior_month_coachings: sameDay }), { fieldKey: "prior_msb_cas_none", value: null, checked: ["none"] }],
        FORM_DATE,
      ),
    ).toBeNull();
  });

  it("reads a yearless December coaching on a January CA as the previous year", () => {
    const january = "2027-01-15";
    expect(msbDateIso("12/28", january)).toBe("2026-12-28");
    expect(msbDateIso("Dec 28", january)).toBe("2026-12-28");
    expect(msbDateIso("1/5", january)).toBe("2027-01-05");
    expect(msbDateIso("Jan 5", january)).toBe("2027-01-05");
    expect(msbDateIso("12/28/2027", january)).toBe("2027-12-28");
    expect(previousMonthCoachingDates("Coaching — signed 12/28\nCoaching — signed Jan 5", january)).toEqual(["2026-12-28"]);
    expect(previousMonthCoachingDates("Coaching — signed 12/28\nCoaching — signed 12/2", january)).toEqual([
      "2026-12-28",
      "2026-12-02",
    ]);
  });
});

describe("submission", () => {
  const document = msbCaDocument();

  it("blocks fewer than 2 previous-month coachings and fewer than 3 metrics below average", () => {
    const oneCoaching = msbCaSubmissionIssue(
      document,
      null,
      valuesOf({ ...READY, prior_month_coachings: "Coaching — signed 11/03/2026" }),
      FORM_DATE,
    );
    expect(oneCoaching?.message).toMatch(/At least 2 coachings from the previous month \(November 2026\)/);
    expect(oneCoaching?.message).toMatch(/This form has 1/);

    const twoBelow = msbCaSubmissionIssue(document, null, valuesOf({ ...READY, ...filledMetrics(2) }), FORM_DATE);
    expect(twoBelow?.message).toMatch(/at least 3 metrics/);
    expect(twoBelow?.message).toMatch(/This form has 2: PPTA, LPSVA/);
    expect(twoBelow?.message).toMatch(/Total Visits is not one of the metrics/);

    expect(
      msbCaSubmissionIssue(document, null, [...valuesOf(READY), { fieldKey: "prior_msb_cas_none", value: null, checked: ["none"] }], FORM_DATE),
    ).toBeNull();
    expect(msbCaSubmissionIssue(correctiveActionDocument(), null, valuesOf(READY), FORM_DATE)).toBeNull();
  });

  it("requires a complete prior MSB CA or None in the last 3 months", () => {
    const withNone = msbCaSubmissionIssue(
      document,
      null,
      [...valuesOf(READY), { fieldKey: "prior_msb_cas_none", value: null, checked: ["none"] }],
      FORM_DATE,
    );
    expect(withNone).toBeNull();

    const missing = msbCaSubmissionIssue(document, null, valuesOf(READY), FORM_DATE);
    expect(missing?.message).toMatch(/Prior MSB CAs \(last 3 months\) is required/);
    expect(missing?.message).toMatch(/None in the last 3 months/);

    const row = JSON.stringify([{ detail: "Verbal MSB CA, 09/02/2026", signed: "2026-09-04" }]);
    expect(msbCaSubmissionIssue(document, null, valuesOf({ ...READY, prior_msb_cas: row }), FORM_DATE)).toBeNull();

    const half = JSON.stringify([{ detail: "Verbal MSB CA", signed: "" }]);
    expect(msbCaSubmissionIssue(document, null, valuesOf({ ...READY, prior_msb_cas: half }), FORM_DATE)?.message).toMatch(
      /needs what it was and the date it was signed/,
    );
  });

  it("counts Spa % toward the three-below rule, with Avg Club and CC % still extra", () => {
    const spaBelow = {
      ...filledMetrics(0),
      ppta_final: "8",
      lpsva_final: "8",
      spa_pct_final: "8",
    };
    expect(metricComparisons(document, null, spaBelow).filter((row) => row.below).map((row) => row.label)).toEqual([
      "PPTA",
      "LPSVA",
      "Spa %",
    ]);
    const none = [{ fieldKey: "prior_msb_cas_none", value: null, checked: ["none"] }];
    expect(msbCaSubmissionIssue(document, null, [...valuesOf({ ...READY, ...spaBelow }), ...none], FORM_DATE)).toBeNull();
    const spaNot = { ...spaBelow, spa_pct_final: "20" };
    const short = msbCaSubmissionIssue(document, null, [...valuesOf({ ...READY, ...spaNot }), ...none], FORM_DATE);
    expect(short?.message).toMatch(/at least 3 metrics/);
    expect(short?.message).toMatch(/Spa %/);
  });
});

describe("a manager filling the form", () => {
  beforeEach(async () => {
    for (const rows of Object.values(store)) rows.length = 0;
    process.env.ALL_FIELDS_REQUIRED_ENABLED = "1";
    await ensureTemplateLibrary("system");
  });
  afterEach(() => {
    delete process.env.ALL_FIELDS_REQUIRED_ENABLED;
  });

  const ack = { acknowledgeUnverifiedPolicy: true };

  async function draft() {
    return createInstance({
      templateKey: "msb-ca",
      variantKey: null,
      employeeName: "Quinn Harlow",
      employeeRole: "Tanning Consultant",
      locationName: "North Salon",
      createdBy: "dana",
      source: "ask_sunny",
      formDate: FORM_DATE,
    });
  }

  it("seeds Standards of Conduct and refuses an edit of it", async () => {
    const instance = await draft();
    const loaded = store.form_instance_values!.find((row) => row.instance_id === instance.id && row.field_key === "policy_violated");
    expect(loaded?.value).toBe("Standards of Conduct");
    const edit = enforcePersonEdit(msbCaDocument(), null, { values: { policy_violated: "Attendance Policy" }, checked: {} });
    expect(edit.values.policy_violated).toBe("Standards of Conduct");
  });

  it("refuses submit with one coaching, then with only two metrics below, then files when both rules pass", async () => {
    const instance = await draft();
    await saveInstanceValues(
      instance.id,
      {
        values: { ...READY, prior_month_coachings: "Coaching — signed 11/03/2026" },
        checked: { warning_type: ["verbal"], payroll_deduct: ["no"], prior_msb_cas_none: ["none"] },
      },
      "dana",
    );
    const short = await finalizeInstance(instance.id, "dana", null, ack).catch((error: unknown) => error);
    expect(short).toBeInstanceOf(RequiredFieldsBlankError);
    expect((short as Error).message).toMatch(/At least 2 coachings/);

    await saveInstanceValues(instance.id, { values: { prior_month_coachings: TWO_COACHINGS, ...filledMetrics(2) }, checked: {} }, "dana");
    const metrics = await finalizeInstance(instance.id, "dana", null, ack).catch((error: unknown) => error);
    expect(metrics).toBeInstanceOf(RequiredFieldsBlankError);
    expect((metrics as Error).message).toMatch(/at least 3 metrics/);
    expect((metrics as Error).message).not.toMatch(/policy manual/i);

    await saveInstanceValues(instance.id, { values: filledMetrics(3), checked: {} }, "dana");
    expect((await finalizeInstance(instance.id, "dana", null, ack)).status).toBe("finalized");
    const below = store.form_instance_values!.filter((row) => row.instance_id === instance.id && String(row.field_key).endsWith("_below"));
    expect(below.filter((row) => row.value === "Yes")).toHaveLength(3);
  });

  it("refuses a blank required field, and accepts None or one signed prior MSB CA", async () => {
    const instance = await draft();
    await saveInstanceValues(
      instance.id,
      {
        values: { ...READY, observation: "" },
        checked: { warning_type: ["verbal"], payroll_deduct: ["no"], prior_msb_cas_none: ["none"] },
      },
      "dana",
    );
    const blank = await finalizeInstance(instance.id, "dana", null, ack).catch((error: unknown) => error);
    expect(blank).toBeInstanceOf(RequiredFieldsBlankError);
    expect((blank as InstanceType<typeof RequiredFieldsBlankError>).fields.map((field) => field.key)).toContain("observation");

    await saveInstanceValues(instance.id, { values: { observation: READY.observation }, checked: {} }, "dana");
    expect((await finalizeInstance(instance.id, "dana", null, ack)).status).toBe("finalized");

    const withRow = await draft();
    const row = JSON.stringify([{ detail: "Verbal MSB CA, 09/02/2026", signed: "2026-09-04" }]);
    await saveInstanceValues(
      withRow.id,
      {
        values: { ...READY, prior_msb_cas: row },
        checked: { warning_type: ["verbal"], payroll_deduct: ["no"] },
      },
      "dana",
    );
    expect((await finalizeInstance(withRow.id, "dana", null, ack)).status).toBe("finalized");

    const neither = await draft();
    await saveInstanceValues(
      neither.id,
      {
        values: READY,
        checked: { warning_type: ["verbal"], payroll_deduct: ["no"] },
      },
      "dana",
    );
    const missing = await finalizeInstance(neither.id, "dana", null, ack).catch((error: unknown) => error);
    expect(missing).toBeInstanceOf(RequiredFieldsBlankError);
    expect((missing as Error).message).toMatch(/Prior MSB CAs \(last 3 months\) is required/);
  });

  it("drops a policy-manual citation the draft tries to write", async () => {
    const instance = await draft();
    const result = await applyAssistantDraft(
      instance.id,
      {
        values: {
          observation: "Observed: missed the standard.\nSee the JBA Policy Manual p.12.\nExpectation: meet it.",
          policy_violated: "Attendance Policy",
          policy_language: "Standards of Conduct, JBA Policy Manual p.12",
        },
        checked: {},
      },
      "sunny",
    );
    expect(result.rejected.map((entry) => entry.key)).toEqual(expect.arrayContaining(["policy_violated", "policy_language"]));
    const saved = store.form_instance_values!.filter((row) => row.instance_id === instance.id);
    expect(saved.find((row) => row.field_key === "observation")?.value).not.toMatch(/policy manual/i);
    expect(saved.find((row) => row.field_key === "policy_violated")?.value).toBe("Standards of Conduct");
    expect(saved.find((row) => row.field_key === "policy_language")).toBeUndefined();
    const document = msbCaDocument();
    expect(scrubMsbCaDraft(document, null, { observation: "Policy manual p.12." }).observation).toBe("");
  });
});

describe("print", () => {
  it("prints Final and Co. Avg side by side and the below-average answer, with no policy manual", async () => {
    const values = withDerivedFieldValues(msbCaDocument(), null, {
      ...READY,
      employee_name: "Quinn Harlow",
      policy_violated: MSB_CA_POLICY,
      prior_msb_cas: JSON.stringify([{ detail: "Verbal MSB CA, 09/02/2026", signed: "2026-09-04" }]),
    });
    const bytes = renderFormPdf(msbCaDocument(), null, { values, checked: { warning_type: ["verbal"], payroll_deduct: ["no"] } }, {
      templateName: "MSB CA",
      templateVersion: 1,
      employeeName: "Quinn Harlow",
      formDate: FORM_DATE,
      reference: "preview",
      status: "draft",
    });
    const text = (await extractText(await getDocumentProxy(bytes), { mergePages: true })).text.replace(/\s+/g, " ");
    expect(text).toContain("MSB CA");
    expect(text).toMatch(/PPTA\s+[-—]\s+Final/);
    expect(text).toMatch(/PPTA\s+[-—]\s+Co\. Avg/);
    expect(text).toContain("below company average");
    expect(text).toContain("Total Visits for Month");
    expect(text).toContain("Standards of Conduct");
    expect(text).toContain("Prior MSB CAs");
    expect(text).toContain("None in the last 3 months");
    expect(text).toContain("CA date / description");
    expect(text).toContain("Date signed");
    expect(text).toContain("Verbal MSB CA, 09/02/2026");
    expect(text).toContain("2026-09-04");
    expect(text).toMatch(/Spa %\s+[-—]\s+Final/);
    expect(text).toMatch(/Spa %\s+[-—]\s+Co\. Avg/);
    expect(text).toContain("Yes");
    expect(text).not.toMatch(/policy manual/i);
    expect(text).not.toMatch(/\bJBA\b/);
  });

  it("prints None ticked and no blank prior-CA row", async () => {
    const values = withDerivedFieldValues(msbCaDocument(), null, {
      ...READY,
      employee_name: "Quinn Harlow",
      policy_violated: MSB_CA_POLICY,
      prior_msb_cas: "",
    });
    const meta = {
      templateName: "MSB CA",
      templateVersion: 1,
      employeeName: "Quinn Harlow",
      formDate: FORM_DATE,
      reference: "preview",
      status: "draft" as const,
    };
    const blank = renderFormPdf(msbCaDocument(), null, { values, checked: { warning_type: ["verbal"], payroll_deduct: ["no"] } }, meta);
    const none = renderFormPdf(
      msbCaDocument(),
      null,
      { values, checked: { warning_type: ["verbal"], payroll_deduct: ["no"], prior_msb_cas_none: ["none"] } },
      meta,
    );
    /*
     * The tick is an X drawn in the content stream (`1.3 w`), not text, so the
     * extractor cannot see it. Count it before unpdf reads the buffer: that
     * read detaches the bytes. None adds exactly one of those marks.
     */
    const marks = (bytes: Uint8Array) => new TextDecoder("latin1").decode(bytes).split("1.3 w").length - 1;
    expect(marks(none.slice())).toBe(marks(blank.slice()) + 1);
    const blankText = (await extractText(await getDocumentProxy(blank), { mergePages: true })).text;
    const noneText = (await extractText(await getDocumentProxy(none), { mergePages: true })).text.replace(/\s+/g, " ");
    expect(blankText).toContain("CA date / description");
    expect(noneText).toContain("None in the last 3 months");
    expect(noneText).toContain("Prior MSB CAs");
    expect(noneText).not.toContain("CA date / description");
  });
});

describe("the chat loop reads the MSB CA from its own template", () => {
  const SAID = "write an MSB CA for Quinn Harlow, she missed spa and PPTA";

  it("opens the MSB CA for that sentence and leaves a generic CA on the Corrective Action Form", () => {
    expect(templateKeyForRequest(SAID, "dpoa")).toBe("msb-ca");
    expect(templateKeyForRequest("create a CA for Quinn Harlow, she was late", "msb-ca")).toBe("dpoa");
    expect(templateKeyForRequest("her PPTA final was 8", "msb-ca")).toBe("msb-ca");
  });

  it("fills the account and names the score rows, and does not invent numbers", () => {
    const read = readMsbCaFromManagerWords(msbCaDocument(), SAID, FORM_DATE, "Quinn Harlow");
    expect(read.values.observation).toBeUndefined();
    expect(read.values.observation ?? "").not.toMatch(/missed spa|MSB CA for/i);
    expect(read.values.ppta_final).toBeUndefined();
    expect(read.values.spa_pct_final).toBeUndefined();
    expect(read.scores.filter((row) => row.named).map((row) => row.label)).toEqual(["PPTA", "Spa %"]);
    expect(read.stillNeeded.map((row) => row.key)).toEqual(
      expect.arrayContaining(["prior_month_coachings", "prior_msb_cas", "ppta_final", "spa_pct_final"]),
    );
    expect(read.askExactly).toMatch(/^1\. At least 2 coachings from November 2026/);
    expect(read.askExactly).toMatch(/2\. Any MSB CAs for this employee in the last 3 months/);
    expect(read.askExactly).toMatch(/3\. Final and company average for PPTA, LPSVA, UPTA, Spa %, Avg Club and CC %\.$/);
    const order = read.askExactly ?? "";
    expect(order.indexOf("coachings")).toBeLessThan(order.indexOf("last 3 months"));
    expect(order.indexOf("last 3 months")).toBeLessThan(order.indexOf("Final and company average"));
  });

  it("writes the approved Observed sentence with the employee name, and leaves chat text out", () => {
    const junk = [
      "lol random notes from the huddle, please ignore this bit.",
      "PPTA final 8 co avg 12. LPSVA final 7 co avg 11. UPTA final 9 co avg 14. Spa final 6% company average 14%.",
    ].join(" ");
    const read = readMsbCaFromManagerWords(msbCaDocument(), junk, FORM_DATE, "Quinn Harlow");
    expect(read.values.observation).toBe(
      "Observed: For November 2026, Quinn Harlow was below the company average on PPTA, LPSVA, UPTA and Spa %.",
    );
    expect(read.values.observation).not.toMatch(/huddle|lol|random/i);
  });

  it("writes Final and Co. Avg only from numbers the manager typed, and a signed prior CA", () => {
    const said = [
      "write an MSB CA for Quinn Harlow, she missed spa and PPTA.",
      "PPTA final 8 co avg 12. Spa final 6% company average 14%.",
      "Coaching — signed 11/03/2026",
      "Coaching — signed 11/18/2026",
      "Verbal MSB CA signed 2026-09-04",
    ].join("\n");
    const read = readMsbCaFromManagerWords(msbCaDocument(), said, FORM_DATE);
    expect(read.values.ppta_final).toBe("8");
    expect(read.values.ppta_co_avg).toBe("12");
    expect(read.values.spa_pct_final).toBe("6%");
    expect(read.values.spa_pct_co_avg).toBe("14%");
    expect(read.values.prior_month_coachings).toMatch(/11\/03\/2026/);
    expect(read.values.prior_msb_cas).toMatch(/2026-09-04/);
    expect(read.stillNeeded.map((row) => row.key)).not.toContain("prior_month_coachings");
    expect(read.stillNeeded.map((row) => row.key)).not.toContain("ppta_final");
    expect(read.values.observation).toBe(
      "Observed: For November 2026, Quinn Harlow was below the company average on PPTA and Spa %.",
    );
  });
});

describe("Observed names the month before the form date and the metrics below average", () => {
  const document = msbCaDocument();
  const below = {
    employee_name: "Quinn Harlow",
    form_date: "2026-12-04",
    ppta_final: "8",
    ppta_co_avg: "12",
    lpsva_final: "7",
    lpsva_co_avg: "11",
    upta_final: "20",
    upta_co_avg: "12",
    spa_pct_final: "6",
    spa_pct_co_avg: "14",
  };

  it("reads December as November of the same year and January as December of the previous year", () => {
    expect(msbMetricsMonthLabel(document, null, {}, "2026-12-04")).toBe("November 2026");
    expect(msbMetricsMonthLabel(document, null, {}, "2026-01-04")).toBe("December 2025");
    expect(msbMetricsMonthLabel(document, null, { metrics_month: "October 2026" }, "2026-12-04")).toBe("November 2026");
  });

  it("uses a metrics month field when the form has one", () => {
    const withMonth = {
      ...document,
      blocks: [
        ...document.blocks,
        {
          kind: "field" as const,
          field: {
            key: "metrics_month",
            label: "Metrics month",
            input: "text" as const,
            responsibility: "manager" as const,
          },
        },
      ],
    };
    expect(msbMetricsMonthLabel(withMonth, null, { metrics_month: "October 2026" }, "2026-12-04")).toBe("October 2026");
  });

  it("joins the metrics with a comma and 'and'", () => {
    expect(joinMetricLabels(["PPTA"])).toBe("PPTA");
    expect(joinMetricLabels(["PPTA", "LPSVA"])).toBe("PPTA and LPSVA");
    expect(joinMetricLabels(["PPTA", "LPSVA", "Spa %"])).toBe("PPTA, LPSVA and Spa %");
    expect(msbObservedSentence("November 2026", "Quinn Harlow", ["PPTA", "LPSVA", "Spa %"])).toBe(
      "Observed: For November 2026, Quinn Harlow was below the company average on PPTA, LPSVA and Spa %.",
    );
    expect(msbObservedSentenceFromValues(document, null, below, "2026-12-04")).toBe(
      "Observed: For November 2026, Quinn Harlow was below the company average on PPTA, LPSVA and Spa %.",
    );
    expect(msbObservedSentenceFromValues(document, null, { ...below, form_date: "2026-01-04" }, "2026-01-04")).toBe(
      "Observed: For December 2025, Quinn Harlow was below the company average on PPTA, LPSVA and Spa %.",
    );
  });

  it("keeps Expectation and Going Forward, and a manager's own Observed line", () => {
    const kept = setObservedSection(
      "Observed: something else.\n\nExpectation: meet the company average.\n\nGoing Forward: follow the standards.",
      "Observed: For November 2026, Quinn Harlow was below the company average on PPTA, LPSVA and Spa %.",
    );
    expect(kept).toBe(
      [
        "Observed: For November 2026, Quinn Harlow was below the company average on PPTA, LPSVA and Spa %.",
        "Expectation: meet the company average.",
        "Going Forward: follow the standards.",
      ].join("\n\n"),
    );
    const previous = { values: { ...below, observation: "" } };
    const generated = refreshMsbObserved(document, null, previous, { values: { ...below, observation: "" } });
    expect(generated.values.observation).toMatch(/^Observed: For November 2026, Quinn Harlow was below/);
    const edited = "Observed: Quinn was under on spa for the fall.";
    const left = refreshMsbObserved(
      document,
      null,
      { values: { ...below, observation: edited } },
      { values: { ...below, spa_pct_final: "5", observation: edited } },
    );
    expect(left.values.observation).toBe(edited);
  });
});

describe("prior MSB CAs in the last 3 months", () => {
  const january = "2027-01-15";

  it("keeps that employee's MSB CAs from the last 3 months, with the date signed", () => {
    expect(priorMsbCaWindow(january)).toEqual({ start: "2026-10-15", end: january });
    const rows = priorMsbCasFromStored(
      [
        { id: "a", employeeName: "Quinn Harlow", formDate: "2026-12-28", status: "finalized", warning: "verbal" },
        { id: "b", employeeName: "Quinn Harlow", formDate: "2026-10-15", status: "finalized", warning: "written" },
        { id: "old", employeeName: "Quinn Harlow", formDate: "2026-10-14", status: "finalized", warning: "verbal" },
        { id: "other", employeeName: "Riley Chen", formDate: "2026-12-01", status: "finalized", warning: "verbal" },
        { id: "draft", employeeName: "Quinn Harlow", formDate: "2026-11-02", status: "draft", hrApprovalState: null },
        { id: "waiting", employeeName: "Quinn Harlow", formDate: "2026-11-20", status: "draft", hrApprovalState: "pending" },
      ],
      { employeeName: "Quinn Harlow", formDate: january, excludeId: "this-form" },
    );
    expect(rows).toEqual([
      { detail: "Written MSB CA", signed: "2026-10-15" },
      { detail: "MSB CA", signed: "2026-11-20" },
      { detail: "Verbal MSB CA", signed: "2026-12-28" },
    ]);
  });

  it("fills the list from stored forms, and still lets a manager type one when there are none", () => {
    const document = msbCaDocument();
    const onFile = [{ detail: "Verbal MSB CA", signed: "2026-09-04" }];
    const filled = readMsbCaFromManagerWords(document, "MSB CA for Quinn Harlow", FORM_DATE, "Quinn Harlow", onFile);
    expect(filled.values.prior_msb_cas).toBe(JSON.stringify(onFile));
    expect(filled.stillNeeded.map((row) => row.key)).not.toContain("prior_msb_cas");
    expect(filled.checked.prior_msb_cas_none).toBeUndefined();

    const empty = readMsbCaFromManagerWords(document, "MSB CA for Quinn Harlow", FORM_DATE, "Quinn Harlow", []);
    expect(empty.values.prior_msb_cas).toBeUndefined();
    expect(empty.checked.prior_msb_cas_none).toBeUndefined();
    expect(empty.stillNeeded.map((row) => row.key)).toContain("prior_msb_cas");

    const typed = readMsbCaFromManagerWords(
      document,
      "MSB CA for Quinn Harlow\nVerbal MSB CA signed 12/28",
      "2027-01-15",
      "Quinn Harlow",
      [],
    );
    expect(typed.values.prior_msb_cas).toContain("2026-12-28");
    expect(mergePriorMsbCas(onFile, [{ detail: "Written MSB CA", signed: "2026-11-02" }])).toEqual([
      ...onFile,
      { detail: "Written MSB CA", signed: "2026-11-02" },
    ]);
  });
});

describe("asking for the form", () => {
  it("opens the MSB CA for \"MSB CA\" and leaves a regular corrective action alone", () => {
    expect(detectTemplateIntent("MSB CA for Quinn Harlow for underperformance in the month of October")).toEqual({
      kind: "explicit",
      templateKey: "msb-ca",
    });
    expect(detectTemplateIntent("I need an MSB corrective action for Quinn Harlow")).toEqual({
      kind: "explicit",
      templateKey: "msb-ca",
    });
    expect(detectTemplateIntent("create a corrective action for Quinn Harlow, she was late")).toEqual({
      kind: "explicit",
      templateKey: "dpoa",
    });
    expect(detectTemplateIntent("create a ca for must see behaviors for Quinn Harlow")).not.toEqual({
      kind: "explicit",
      templateKey: "msb-ca",
    });
  });
});
