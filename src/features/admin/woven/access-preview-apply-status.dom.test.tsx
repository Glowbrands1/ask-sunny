// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import { WOVEN_SAMPLE_DATASET as SAMPLE } from "@/data/demo/woven";
import type { LastApplyRunState } from "@/lib/employees/woven/access/last-apply-run";

import { AccessPreview } from "./access-preview";
import { sampleAccessPlan } from "./sample-plan";

/**
 * Audit, 28 Nov 2026: "The Access Preview never reads `employee_access_runs` or `employee_access_actions`", so a
 * terminated person whose sign-in was NOT turned off was visible nowhere, and a typo in WOVEN_ACCESS_APPLY_ACTIONS
 * read only as "off (preview only)". The preview now shows the last apply run's real outcome and the refused setting.
 */
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
afterEach(cleanup);

const plan = sampleAccessPlan(SAMPLE);
const renderPreview = (over: { accessMode?: "off" | "shadow" | "apply"; accessModeProblem?: string | null; lastApplyRun?: LastApplyRunState | null }) =>
  render(
    <AccessPreview
      planState={{ state: "ready", plan }}
      accessMode={over.accessMode ?? "apply"}
      accessModeProblem={over.accessModeProblem ?? null}
      lastApplyRun={over.lastApplyRun ?? null}
      actionFilter={null}
      loginEmailDomains={[...SAMPLE.loginEmailDomains]}
      sampleRows={[...SAMPLE.accessPreview]}
      actionsDisabled
    />,
  );

const RUN = { startedAt: "2026-11-28T23:17:40Z", finishedAt: "2026-11-28T23:18:40Z", guardCodes: [] as string[] };

describe("the Access Preview shows the last apply run as it really went", () => {
  it("a run whose one disable failed says so, with the failure's code", () => {
    renderPreview({
      lastApplyRun: { state: "ready", run: { ...RUN, status: "completed", applied: 0, failures: [{ code: "DISABLE_TERMINATED:revocation_not_recorded", count: 1 }] } },
    });
    expect(screen.getByText("Last apply run (Nov 28, 2026, 5:17 PM CT): 0 applied, 1 failed")).toBeTruthy();
    expect(screen.getByText("DISABLE_TERMINATED:revocation_not_recorded × 1")).toBeTruthy();
  });

  it("an aborted run says nothing was applied, and names the guard", () => {
    renderPreview({ lastApplyRun: { state: "ready", run: { ...RUN, status: "aborted", guardCodes: ["terminations_exceed_threshold"], applied: 0, failures: [] } } });
    expect(screen.getByText(/stopped by a safety guard — nothing was applied/)).toBeTruthy();
    expect(screen.getByText("Guard: terminations_exceed_threshold")).toBeTruthy();
  });

  it("a clean run says how many applied and that none failed", () => {
    renderPreview({ lastApplyRun: { state: "ready", run: { ...RUN, status: "completed", applied: 2, failures: [] } } });
    expect(screen.getByText("Last apply run (Nov 28, 2026, 5:17 PM CT): 2 applied, none failed")).toBeTruthy();
  });

  it("a history that could not be read is said, never shown as 'no run'", () => {
    renderPreview({ lastApplyRun: { state: "unavailable" } });
    expect(screen.getByText("Last apply run: could not be read")).toBeTruthy();
  });

  it("a refused WOVEN_ACCESS_APPLY_ACTIONS is said, not just 'off (preview only)'", () => {
    renderPreview({ accessMode: "off", accessModeProblem: "WOVEN_ACCESS_APPLY_ACTIONS may name only … Access mode was treated as off." });
    expect(screen.getByText("The access mode is off because its settings were refused")).toBeTruthy();
    expect(screen.getByText(/Access mode was treated as off/)).toBeTruthy();
  });

  it("mode off with no run and no problem: unchanged, nothing extra", () => {
    renderPreview({ accessMode: "off", lastApplyRun: { state: "ready", run: null } });
    expect(screen.queryByText(/Last apply run/)).toBeNull();
    expect(screen.queryByText(/settings were refused/)).toBeNull();
  });
});
