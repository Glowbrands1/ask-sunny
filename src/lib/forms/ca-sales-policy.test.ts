import { execFileSync } from "node:child_process";

import { afterEach, describe, expect, it } from "vitest";

import { caSalesPolicyPeople } from "@/app/api/chat/replay-pack/nov4-ca-sales-policy-cases";

import { caPolicyProposalLine, readCaPolicy, statedOffenseKeys } from "./ca-policy";
import { CA_SALES_POLICY_RULE, withSalesOffense } from "./ca-sales-policy";

/**
 * CA_SALES_POLICY_ENABLED (client request relayed by Pau, 4 Nov 2026; ported
 * from Ask Bubbles #422): sales and MSB corrective actions cite the Standards
 * of Conduct. Every name here is invented (the repository is public).
 */

const FLAG = "CA_SALES_POLICY_ENABLED";
const saved = process.env[FLAG];
afterEach(() => {
  if (saved === undefined) delete process.env[FLAG];
  else process.env[FLAG] = saved;
});
const on = () => (process.env[FLAG] = "true");
const off = () => delete process.env[FLAG];

const MSB = "I need a corrective action for Saffira Tolleston for MSB";
const LOW_SALES = "write a corrective action for Garrick Wendlemoor, his sales are low and he is not hitting his goals";
const NAMED_UNDER_PERFORMANCE = "the policy is under performance";
const ATTENDANCE = "I need a corrective action for Bettina Crossfield, she was late to her shift three times this week";
const CLEANING = "make a corrective action for Anselm Fenwright, the tanning beds were left dirty at close";
const ALL = [MSB, LOW_SALES, NAMED_UNDER_PERFORMANCE, ATTENDANCE, CLEANING];

describe("CA_SALES_POLICY_ENABLED off: the reading and the card line are as on main", () => {
  it.each(ALL)("%s", (text) => {
    off();
    const reading = readCaPolicy(text);
    expect(reading.source === "sales_performance" || reading.source === "msb").toBe(false);
    expect(caPolicyProposalLine(reading) ?? "").not.toMatch(/Must See Behaviors|sales performance against goals/);
  });

  it("the MSB request suggests no policy (fails before the fix with the flag on, see below)", () => {
    off();
    expect(readCaPolicy(MSB).suggestion).toBeNull();
    expect(statedOffenseKeys(readCaPolicy(MSB), MSB)).toBeNull();
  });

  it("the low-sales request suggests no policy (fails before the fix with the flag on, see below)", () => {
    off();
    expect(readCaPolicy(LOW_SALES).suggestion).toBeNull();
    expect(statedOffenseKeys(readCaPolicy(LOW_SALES), LOW_SALES)).toBeNull();
  });
});

describe("CA_SALES_POLICY_ENABLED on", () => {
  it("(a) MSB, a chat glossary term, reads as the Standards of Conduct", () => {
    on();
    const reading = readCaPolicy(MSB);
    expect(reading).toMatchObject({ stated: null, suggestion: "standards_of_conduct", source: "msb", ambiguous: null });
    expect(statedOffenseKeys(reading, MSB)).toEqual(["standards_of_conduct"]);
    expect(caPolicyProposalLine(reading)).toMatch(/^\*\*Policy:\*\* Standards of Conduct — Must See Behaviors \(MSB\)/);
  });

  it("(b) low sales / not hitting goals (the Under Performance reading) reads as the Standards of Conduct", () => {
    on();
    const reading = readCaPolicy(LOW_SALES);
    expect(reading).toMatchObject({ stated: null, suggestion: "standards_of_conduct", source: "sales_performance" });
    expect(statedOffenseKeys(reading, LOW_SALES)).toEqual(["standards_of_conduct"]);
    expect(caPolicyProposalLine(reading)).toMatch(/Standards of Conduct — sales performance against goals/);
  });

  it("Under Performance named by the manager is the Standards of Conduct", () => {
    on();
    expect(readCaPolicy(NAMED_UNDER_PERFORMANCE)).toMatchObject({ stated: null, suggestion: "standards_of_conduct" });
  });

  it("negative control: attendance is untouched (Attendance, tardiness)", () => {
    on();
    const reading = readCaPolicy(ATTENDANCE);
    off();
    expect(reading).toEqual(readCaPolicy(ATTENDANCE));
  });

  it("negative control: cleaning is untouched and does not suggest the Standards of Conduct", () => {
    on();
    const reading = readCaPolicy(CLEANING);
    expect(reading.suggestion).toBeNull();
    off();
    expect(reading).toEqual(readCaPolicy(CLEANING));
  });

  it("(c) the drafting model's Under Performance tick becomes the Standards of Conduct; other ticks stay", () => {
    const offered = ["tardiness", "absenteeism", "standards_of_conduct", "under_performance", "dress_code", "company_policies"];
    expect(withSalesOffense({ checked: { offense_type: ["under_performance"] }, values: {}, offered })?.checked.offense_type).toEqual([
      "standards_of_conduct",
    ]);
    expect(
      withSalesOffense({ checked: { offense_type: ["under_performance", "dress_code"] }, values: {}, offered })?.checked.offense_type,
    ).toEqual(["standards_of_conduct", "dress_code"]);
    expect(withSalesOffense({ checked: { offense_type: ["tardiness"] }, values: {}, offered })).toBeNull();
    expect(withSalesOffense({ checked: { offense_type: ["under_performance"] }, values: {}, offered: ["under_performance"] })).toBeNull();
  });

  it("the added prompt line names the Standards of Conduct box by key", () => {
    expect(CA_SALES_POLICY_RULE).toContain("standards_of_conduct");
  });
});

describe("the replay cases' invented people are on no other fixture", () => {
  it.each(caSalesPolicyPeople().map((person) => `${person.firstName} ${person.lastName}`))("%s", (name) => {
    const last = name.split(" ").pop()!;
    let hits = "";
    try {
      hits = execFileSync("git", ["grep", "-l", "-w", last, "--", "src", "evals", "e2e"], { encoding: "utf8" });
    } catch {
      hits = "";
    }
    const elsewhere = hits
      .split("\n")
      .filter(Boolean)
      .filter((file) => !/nov4-ca-sales-policy-cases\.ts$|ca-sales-policy\.test\.ts$/.test(file));
    expect(elsewhere).toEqual([]);
  });
});

describe("CA_SALES_POLICY_ENABLED: a stated sales shortfall goes to the form (Pau, 4 Nov 2026; Ask Bubbles #426)", () => {
  it("off: a metric named and judged is the progression, as on main", async () => {
    off();
    const { correctiveActionBasis } = await import("./corrective-action-intake");
    expect(correctiveActionBasis(LOW_SALES)).toBe("metric_only");
  });

  it("on: the same request is the form", async () => {
    on();
    const { correctiveActionBasis } = await import("./corrective-action-intake");
    expect(correctiveActionBasis(LOW_SALES)).toBe("conduct");
  });

  it("on: a request with no reason is still unstated (the reason is asked for)", async () => {
    on();
    const { correctiveActionBasis } = await import("./corrective-action-intake");
    expect(correctiveActionBasis("make a CA for Garrick Wendlemoor")).toBe("unstated");
  });
});

describe("CA_SALES_POLICY_ENABLED: only a stated shortfall is sales performance", () => {
  it("\"on the sales floor\" is not a sales shortfall: the reading is as with the flag off (Ask Bubbles' classification run, 4 Nov 2026)", () => {
    const text = "on 10-20-26 she was scrolling social media on her phone on the sales floor";
    off();
    const before = readCaPolicy(text);
    on();
    expect(readCaPolicy(text)).toEqual(before);
  });
});

describe("Pau's five messages (4 Nov 2026), exact wording, names invented", () => {
  const P1 = "I need a corrective action verbal for Ysolde Marrowick. This is for Under Performance on PPTA, LPSVA, Club Average, Club Close %, and Spa %.";
  const P2 = "I need to make a corrective action for msb";
  const P3 = "CA for Briony Fellwater due to under performance in salon metrics";
  const P4 = "MSB CA for Osric Vantablade for underperformance in the month of October";
  const P5 = "Ysolde Marrowick did not follow must see behaviors which violates standards of conduct policy";

  it("#1 reads as a stated shortfall (the card loses it only because the name reader drops \"Club Close\" and \"Under\")", () => {
    on();
    expect(readCaPolicy(P1)).toMatchObject({ suggestion: "standards_of_conduct", source: "sales_performance" });
  });

  it("#2: MSB is the reason given, so \"what happened\" is not asked (flag on); off, as on main", async () => {
    const { describesIncident } = await import("./corrective-action-intake");
    off();
    expect(describesIncident(P2)).toBe(false);
    on();
    expect(describesIncident(P2)).toBe(true);
    expect(readCaPolicy(P2)).toMatchObject({ suggestion: "standards_of_conduct", source: "msb" });
  });

  it("#3 and #4 read as the Standards of Conduct", () => {
    on();
    expect(readCaPolicy(P3).suggestion).toBe("standards_of_conduct");
    expect(readCaPolicy(P4)).toMatchObject({ suggestion: "standards_of_conduct", source: "msb" });
  });

  it("#4: \"MSB CA for …\" is the MSB CA template, not the Corrective Action Form", async () => {
    // Changed on purpose (December 2026): "MSB CA" names its own template. A regular CA is still "CA" / "corrective action".
    const { detectTemplateIntent } = await import("./template-intent");
    off();
    expect(detectTemplateIntent(P4)).toEqual({ kind: "explicit", templateKey: "msb-ca" });
    on();
    expect(detectTemplateIntent(P4)).toEqual({ kind: "explicit", templateKey: "msb-ca" });
    expect(detectTemplateIntent("create a corrective action for Osric Vantablade")).not.toEqual({ kind: "explicit", templateKey: "msb-ca" });
  });

  it("#5 names the Standards of Conduct", () => {
    on();
    expect(readCaPolicy(P5)).toMatchObject({ stated: "standards_of_conduct", suggestion: "standards_of_conduct" });
  });
});

describe("CA_PERFORMANCE_REASON_ENABLED: \"for performance\" in the request is the sales reading (QA, coding-3 item 5, 5 Nov 2026)", () => {
  // The manager's exact wording; the name is invented (replay case nov5-coding3-ca-for-performance-is-an-account).
  const REQUEST = "can you write me a Ca for Oriel Marchbourne for performance for october";
  const REASON = "CA_PERFORMANCE_REASON_ENABLED";
  const savedReason = process.env[REASON];
  afterEach(() => {
    if (savedReason === undefined) delete process.env[REASON];
    else process.env[REASON] = savedReason;
  });
  const reasonOn = () => (process.env[REASON] = "true");

  it("off: the exact wording reads as before — no sales reading, \"what happened\" is asked", async () => {
    const { describesIncident } = await import("./corrective-action-intake");
    on();
    delete process.env[REASON];
    expect(readCaPolicy(REQUEST)).toMatchObject({ suggestion: null, source: null });
    expect(describesIncident(REQUEST)).toBe(false);
  });

  it("on: the exact wording is the sales-performance account, cites the Standards of Conduct, and is an account", async () => {
    const { describesIncident } = await import("./corrective-action-intake");
    on();
    reasonOn();
    const reading = readCaPolicy(REQUEST);
    expect(reading).toMatchObject({ stated: null, suggestion: "standards_of_conduct", source: "sales_performance", ambiguous: null });
    expect(caPolicyProposalLine(reading)).toMatch(/Standards of Conduct/);
    expect(describesIncident(REQUEST)).toBe(true);
  });

  it("on: \"sales performance\" in the request is the sales reading", () => {
    on();
    reasonOn();
    expect(readCaPolicy("write a CA for Oriel Marchbourne for sales performance")).toMatchObject({
      suggestion: "standards_of_conduct",
      source: "sales_performance",
    });
  });

  it("on: \"for closing duties\" stays non-sales (duties are not the performance pattern)", () => {
    const text = "write a CA for Oriel Marchbourne for closing duties";
    on();
    delete process.env[REASON];
    const before = readCaPolicy(text);
    reasonOn();
    const reading = readCaPolicy(text);
    expect(reading).toEqual(before);
    expect(reading.source === "sales_performance" || reading.source === "msb").toBe(false);
  });

  it("on: a sentence that asks for no form (\"her performance has been great\") stays non-sales", () => {
    const text = "her performance has been great";
    on();
    reasonOn();
    expect(readCaPolicy(text)).toMatchObject({ suggestion: null, source: null });
  });

  it("on: the performance plan's own name is not a CA reason (\"an employee performance plan for …\")", () => {
    const text = "i need an employee performance plan for Oriel Marchbourne";
    on();
    delete process.env[REASON];
    const before = readCaPolicy(text);
    reasonOn();
    expect(readCaPolicy(text)).toEqual(before);
  });

  it("on: an attendance account in the same request is left alone", () => {
    const text = "can you write me a CA for Oriel Marchbourne for performance, she was late to her shift three times this week";
    on();
    delete process.env[REASON];
    const before = readCaPolicy(text);
    reasonOn();
    expect(readCaPolicy(text)).toEqual(before);
  });

  it("CA_SALES_POLICY_ENABLED off: the performance-reason flag alone changes nothing", () => {
    off();
    delete process.env[REASON];
    const before = readCaPolicy(REQUEST);
    reasonOn();
    expect(readCaPolicy(REQUEST)).toEqual(before);
  });
});
