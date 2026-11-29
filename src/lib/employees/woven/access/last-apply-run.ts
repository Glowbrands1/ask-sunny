/**
 * ============================================================================
 * THE LAST APPLY RUN, AS IT REALLY WENT — for the Access Preview
 * ============================================================================
 *
 * Owner, 29 Nov 2026 (audit of 28 Nov): "The Access Preview never reads `employee_access_runs` or
 * `employee_access_actions`", so an administrator could not see that a terminated person's sign-in was NOT turned
 * off. The preview now shows the latest apply run: when, how it ended, how many steps applied and failed, and each
 * failure's code. Codes and counts only: never a name or an email.
 */

export interface LastApplyRun {
  status: "running" | "completed" | "aborted" | "failed";
  /** When it started (ISO). */
  startedAt: string;
  finishedAt: string | null;
  guardCodes: string[];
  applied: number;
  /** Each failed step, `ACTION:result_code`, with how many. */
  failures: { code: string; count: number }[];
}

export type LastApplyRunState = { state: "ready"; run: LastApplyRun | null } | { state: "unavailable" };

/** "Nov 28, 2026, 5:18 PM CT" — the business clock (Central). */
export function centralTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }).format(d)} CT`;
}

/** The banner's words for the last apply run: a tone, a title and its lines. */
export function lastApplyRunSummary(state: LastApplyRunState): { tone: "neutral" | "attention"; title: string; lines: string[] } {
  if (state.state === "unavailable") {
    return { tone: "attention", title: "Last apply run: could not be read", lines: ["The run history did not answer. Reload the page to try again."] };
  }
  const run = state.run;
  if (!run) return { tone: "neutral", title: "Last apply run: none yet", lines: ["No apply run has been recorded."] };
  const when = centralTime(run.startedAt);
  const failed = run.failures.reduce((sum, f) => sum + f.count, 0);
  const lines = run.failures.map((f) => `${f.code} × ${f.count}`);
  switch (run.status) {
    case "running":
      return { tone: "neutral", title: `Last apply run (${when}): still running`, lines: [] };
    case "aborted":
      return {
        tone: "attention",
        title: `Last apply run (${when}): stopped by a safety guard — nothing was applied`,
        lines: run.guardCodes.map((code) => `Guard: ${code}`),
      };
    case "failed":
      return {
        tone: "attention",
        title: `Last apply run (${when}): failed — ${run.applied} applied, ${failed} failed before it stopped`,
        lines,
      };
    case "completed":
      return failed > 0
        ? { tone: "attention", title: `Last apply run (${when}): ${run.applied} applied, ${failed} failed`, lines }
        : { tone: "neutral", title: `Last apply run (${when}): ${run.applied} applied, none failed`, lines: [] };
  }
}

/** The tally's applied count from a run's `counts` (`{ tally: { applied: { ACTION: n } } }`). */
export function appliedFromCounts(counts: unknown): number {
  const applied = (counts as { tally?: { applied?: Record<string, unknown> } } | null)?.tally?.applied ?? {};
  return Object.values(applied).reduce<number>((sum, n) => sum + (typeof n === "number" ? n : 0), 0);
}
