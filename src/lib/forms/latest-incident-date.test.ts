import { afterEach, describe, expect, it, vi } from "vitest";

import { appConfig } from "@/lib/ai/agent-loop/app-config";
import { rulesBookText } from "@/lib/ai/agent-loop/rules-book";
import { chosenDateLine, latestDateLine } from "@/lib/ai/agent-loop/tools";

import { latestIncidentDate } from "./incident-dates";

/*
 * QA's silent-failure scan (29 Nov 2026): "coaching for <P> for closing duties on 11/24 and being late on 11/7 11/12"
 * was asked "which one date?"; another manager gave two late dates plus "today". The owner (29 Nov): keep the incident's
 * date, never ask. LATEST_INCIDENT_DATE_ENABLED dates the card with the latest date given.
 */
describe("LATEST_INCIDENT_DATE: the latest of several dates", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  const TODAY = "2026-11-29";

  it("picks the latest typed date", () => {
    expect(latestIncidentDate(["2026-11-24", "2026-11-07", "2026-11-12"], "coaching for <P> for closing duties on 11/24 and being late on 11/7 11/12", TODAY)).toBe("2026-11-24");
  });

  it("counts \"today\" as an incident day", () => {
    expect(latestIncidentDate(["2026-11-07", "2026-11-12"], "create a coaching form for <P> being late to her shift on 11/7 and 11/12, today she arrived at 10:06", TODAY)).toBe(TODAY);
  });

  it("counts \"yesterday\" and \"last night\"", () => {
    expect(latestIncidentDate(["2026-11-07", "2026-11-12"], "late 11/7 and 11/12 and again yesterday", TODAY)).toBe("2026-11-28");
    expect(latestIncidentDate(["2026-11-07", "2026-11-12"], "late 11/7, 11/12 and last night", TODAY)).toBe("2026-11-28");
  });

  it("never picks a day after today", () => {
    expect(latestIncidentDate(["2026-11-07", "2026-12-20"], "late 11/7, meeting 12/20", TODAY)).toBe("2026-11-07");
  });

  it("the line the reply says", () => {
    expect(latestDateLine("2026-11-24")).toBe("Dated 11/24/2026, the latest date you gave; say if you want another date.");
  });

  // Live check (29 Nov 2026): the named incident's day was dated, but the reply offered "11/7" and dropped 11/12.
  it("the line for the named incident's day offers every other date", () => {
    expect(chosenDateLine("2026-11-24", ["2026-11-07", "2026-11-12"])).toBe("Dated 11/24/2026 (when it happened); say if you want 11/07/2026 or 11/12/2026.");
    expect(chosenDateLine("2026-11-07", ["2026-11-12"])).toBe("Dated 11/07/2026 (when it happened); say if you want 11/12/2026.");
  });

  it("with the flag on, the rules book never asks which date goes on the form", () => {
    vi.stubEnv("LATEST_INCIDENT_DATE_ENABLED", "true");
    const book = rulesBookText(appConfig());
    expect(book).not.toMatch(/Which date goes on the form\?" \(each date/);
    expect(book).not.toMatch(/Ask which date at most ONCE/);
    expect(book).toMatch(/dated with the latest date the manager gave/);
    // Live check (29 Nov 2026): "CA for <P> for the no call no show on 11/7. she was also late 11/12" was dated 11/12; the named incident's day stands.
    expect(book).toMatch(/CA for the no call no show on 11\/7\. she was also late 11\/12/);
    expect(book).toMatch(/never the latest/);
  });

  it("with the flag off, the rules book is as before", () => {
    vi.stubEnv("LATEST_INCIDENT_DATE_ENABLED", "false");
    expect(rulesBookText(appConfig())).toMatch(/Which date goes on the form/);
  });
});
