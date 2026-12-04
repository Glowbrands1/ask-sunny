import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

import { detectTemplateIntent } from "@/lib/forms/template-intent";

import { DAILY_STATS_QUESTION, DASHBOARD_QUICK_ACTIONS } from "./quick-actions";

/*
 * FORMS ARE ONLY CREATED BY CHATTING WITH ASK SUNNY. The Create a Form screen
 * was removed, and the Overview's coaching shortcut used to deep-link into it.
 */
describe("the coaching quick action", () => {
  it("points at no form screen", () => {
    for (const action of DASHBOARD_QUICK_ACTIONS) {
      for (const href of [action.href, ...(action.choices ?? []).map((choice) => choice.href)]) {
        if (href) expect(href, action.id).not.toContain("/forms/create");
      }
    }
  });

  it("opens Ask Sunny with a request Sunny reads as a coaching form", () => {
    const action = DASHBOARD_QUICK_ACTIONS.find((entry) => entry.id === "qa-coaching")!;
    const url = new URL(action.href!, "https://ask-sunny.test");

    expect(url.pathname).toBe("/chat");
    expect(detectTemplateIntent(url.searchParams.get("q")!)).toEqual({
      kind: "explicit",
      templateKey: "coaching",
    });
  });
});

describe("the MSB CA quick action", () => {
  const action = DASHBOARD_QUICK_ACTIONS.find((entry) => entry.id === "qa-msb-ca")!;

  it("sits in the shortcut row as its own pill, after coaching", () => {
    const labels = DASHBOARD_QUICK_ACTIONS.map((entry) => entry.label);
    expect(action.label).toBe("Create an MSB CA");
    expect(labels.indexOf("Create a coaching form")).toBe(labels.indexOf("Create an MSB CA") - 1);
  });

  it("opens Ask Sunny with a request Sunny reads as the MSB CA template", () => {
    const url = new URL(action.href!, "https://ask-sunny.test");
    expect(url.pathname).toBe("/chat");
    expect(url.searchParams.get("q")).toBe("Create an MSB CA.");
    expect(detectTemplateIntent(url.searchParams.get("q")!)).toEqual({
      kind: "explicit",
      templateKey: "msb-ca",
    });
  });

  it("is shown only to someone who can create a corrective action", () => {
    expect(action.permission).toBe("create_corrective_action");
  });
});

/*
 * QA, 24 Nov 2026 (Ask Sunny, live): the home quick action "Review Daily Stats" linked to /reports, which redirects to
 * Salon Performance. No Daily Stats page exists; only the AI's read_stats reads Daily Stats.
 */
describe("the Review Daily Stats quick action", () => {
  const action = DASHBOARD_QUICK_ACTIONS.find((entry) => entry.id === "qa-stats")!;

  it("QA: \"Review Daily Stats\" no longer links to /reports (Salon Performance)", () => {
    expect(action.label).toBe("Review Daily Stats");
    expect(action.href).not.toMatch(/^\/reports/);
  });

  it("opens the chat with a Daily Stats question", () => {
    const url = new URL(action.href!, "https://ask-sunny.test");
    expect(url.pathname).toBe("/chat");
    expect(url.searchParams.get("q")).toBe(DAILY_STATS_QUESTION);
    expect(DAILY_STATS_QUESTION).toMatch(/\bDaily Stats\b/);
  });

  it("asks the question the replay pack proves reaches read_stats", () => {
    const pack = readFileSync("src/app/api/chat/replay-pack/nov15-agent-loop-data-tools-cases.ts", "utf8");
    expect(pack).toContain(`"${DAILY_STATS_QUESTION}"`);
    expect(pack).toContain('"nov15-agent-loop-daily-stats-own-salons"');
  });
});

describe("the Offer letter quick action", () => {
  const action = DASHBOARD_QUICK_ACTIONS.find((entry) => entry.id === "qa-offer-letter")!;

  it("asks for the role instead of opening a letter on its own", () => {
    expect(action.label).toBe("Offer letter");
    expect(action.href).toBeUndefined();
    expect(action.permission).toBe("create_hiring_form");
    expect(action.choices?.map((choice) => choice.label)).toEqual([
      "Assistant Salon Director",
      "Salon Director In Training",
    ]);
  });

  it("each role opens Ask Sunny on that role's letter", () => {
    for (const choice of action.choices ?? []) {
      const url = new URL(choice.href, "https://ask-sunny.test");
      expect(url.pathname).toBe("/chat");
      const intent = detectTemplateIntent(url.searchParams.get("q")!);
      expect(intent.kind, choice.label).toBe("explicit");
      if (intent.kind === "explicit") {
        expect(intent.templateKey).toBe(
          choice.label === "Assistant Salon Director" ? "asd-offer-letter" : "sdit-offer-letter",
        );
      }
    }
  });
});
