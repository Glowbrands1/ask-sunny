import { afterEach, describe, expect, it, vi } from "vitest";

import PRODUCTION_FLAGS from "@/config/production-flags.json";

import { groundPriorActions, statedPriorActions } from "./prior-actions";

/**
 * ============================================================================
 * PRIOR_ACTIONS_NO_COMMA_ENABLED — PRIOR ACTIONS TYPED WITH NO COMMA (ported from Ask Bubbles 2ff056c0f, 8093b9efb,
 * 226548870; QA, 26 Oct 2026)
 * ============================================================================
 *
 * QA's wording, both apps (the employee invented: the replay pack's Remy Calder):
 *   - "prior coaching verbal 6/25 written 7/28 no deduct" read "Written warning — verbal 6/25 — 07/28/2026";
 *   - "verbal prior coachings 9/8 9/15 9/25" read "Coaching — 9/8 — 09/15/2026; Coaching — 9/8 9/15 — 09/25/2026";
 *   - "… no call no show today. I coached her on 10-16 and gave a verbal on 10-21." listed neither step.
 *
 * `statedPriorActions` (which reads the steps with `priorSteps`, `form-date-answer.ts`, where the fix is) is what the
 * agent loop's propose_form gives the model as prior_steps_said, and what keeps a prior step's date off the form; `groundPriorActions` is the draft's Prior actions at Create. With production's flags
 * (`production-flags.json`) and the flag on, each step holds only its own words. Off, the output is main's, pinned.
 * Every wording runs all lowercase, in sentence case and in ALL CAPS. The route is covered by the replay pack
 * (`app/api/chat/replay-pack/nov10-prior-actions-no-comma-cases.ts`).
 */

const TODAY = "2026-10-26";
const FLAG = "PRIOR_ACTIONS_NO_COMMA_ENABLED";

function production(noComma: boolean): void {
  for (const name of [...PRODUCTION_FLAGS.on, ...PRODUCTION_FLAGS.assumedOn]) vi.stubEnv(name, "true");
  vi.stubEnv(FLAG, noComma ? "true" : "");
}

/** All lowercase, sentence case, and ALL CAPS. */
function casings(text: string): string[] {
  const lower = text.toLowerCase();
  const sentence = lower.replace(/(^|[.!?]\s+)([a-z])/g, (_, lead: string, letter: string) => lead + letter.toUpperCase()).replace(/\bi\b/g, "I");
  return [...new Set([lower, sentence, text.toUpperCase()])];
}

afterEach(() => {
  vi.unstubAllEnvs();
});

/** QA's wordings: what main lists (the defect, pinned) and what the flag lists. */
const REPORTED: { said: string; main: string[]; fixed: string[] }[] = [
  {
    said: "prior coaching verbal 6/25 written 7/28 no deduct",
    main: ["Verbal warning — 06/25/2026", "Written warning — verbal 6/25 — 07/28/2026"],
    fixed: ["Verbal warning — 06/25/2026", "Written warning — 07/28/2026"],
  },
  {
    said: "create a ca for remy calder, she was late on 10-20-26. prior coaching verbal 6/25 written 7/28 no deduct",
    main: ["Verbal warning — 06/25/2026", "Written warning — verbal 6/25 — 07/28/2026"],
    fixed: ["Verbal warning — 06/25/2026", "Written warning — 07/28/2026"],
  },
  {
    said: "prior coaching verbal 6/25/2026 written 7/28/2026",
    main: ["Verbal warning — 06/25/2026", "Written warning — verbal 6/25/2026 — 07/28/2026"],
    fixed: ["Verbal warning — 06/25/2026", "Written warning — 07/28/2026"],
  },
  {
    said: "prior verbal 9/1 written 9/15",
    main: ["Verbal warning — 09/01/2026", "Written warning — 9/1 — 09/15/2026"],
    fixed: ["Verbal warning — 09/01/2026", "Written warning — 09/15/2026"],
  },
  {
    said: "verbal prior coachings 9/8 9/15 9/25",
    main: ["Coaching — 09/08/2026", "Coaching — 9/8 — 09/15/2026", "Coaching — 9/8 9/15 — 09/25/2026"],
    fixed: ["Coaching — 09/08/2026", "Coaching — 09/15/2026", "Coaching — 09/25/2026"],
  },
  {
    said: "perf ca remy calder below goal verbal prior coachings 9/8 9/15 9/25 no deduct",
    main: ["Coaching — 09/08/2026", "Coaching — 9/8 — 09/15/2026", "Coaching — 9/8 9/15 — 09/25/2026"],
    fixed: ["Coaching — 09/08/2026", "Coaching — 09/15/2026", "Coaching — 09/25/2026"],
  },
  {
    said: "Write up Remy Calder, Tanning Consultant, Kearney, no call no show today. I coached her on 10-16 and gave a verbal on 10-21.",
    main: [],
    fixed: ["Coaching — 10/16/2026", "Verbal warning — 10/21/2026"],
  },
  {
    said: "write up remy calder, no call no show today. i coached her on 10/16 and gave a verbal on 10/21.",
    main: ["Verbal warning — 10/21/2026"],
    fixed: ["Coaching — 10/16/2026", "Verbal warning — 10/21/2026"],
  },
];

/** Neighbours that read the same with the flag on as off. */
const UNCHANGED: { said: string; lines: string[] }[] = [
  { said: "prior coaching: verbal 6/25, written 7/28", lines: ["Verbal warning — 06/25/2026", "Written warning — 07/28/2026"] },
  { said: "previous coaching jba manual 1-1-26", lines: ["Coaching — JBA Policy Manual — 01/01/2026"] },
  { said: "previous coaching jba manual 11-1-26 jba manual 11-1-25", lines: ["Coaching — JBA Policy Manual — 11/01/2026", "Coaching — JBA Policy Manual — 11/01/2025"] },
  // An account after a step is not a step: "late again 7/28" is left as the reader gives it.
  { said: "prior coaching verbal 6/25 late again 7/28", lines: ["Verbal warning — 06/25/2026"] },
  // A Coaching Form's own coaching is that form's, never read again as a held one.
  { said: "coaching form for remy calder, she was late on 10/5 and 10/15, I coached her on 10/16", lines: ["Coaching — 10/16/2026"] },
  // Another person's coaching is never this employee's step.
  { said: "write up remy calder, I coached her coworker, not her, on 10-16", lines: [] },
  { said: "no prior", lines: [] },
];

describe(`${FLAG} on (with production's flags)`, () => {
  for (const { said, fixed } of REPORTED) {
    for (const text of casings(said)) {
      it(`"${text}" lists ${JSON.stringify(fixed)}`, () => {
        production(true);
        expect(statedPriorActions(text, TODAY)).toEqual(fixed);
      });
    }
  }

  it("the draft's Prior actions at Create get the same rows", () => {
    production(true);
    for (const { said, fixed } of REPORTED) {
      for (const text of casings(said)) {
        expect(groundPriorActions({ drafted: "", notes: text, today: TODAY }).value.split("\n").filter(Boolean), text).toEqual(fixed);
      }
    }
  });

  for (const { said, lines } of UNCHANGED) {
    for (const text of casings(said)) {
      it(`"${text}" reads as before`, () => {
        production(false);
        const before = statedPriorActions(text, TODAY);
        expect(before).toEqual(lines);
        production(true);
        expect(statedPriorActions(text, TODAY)).toEqual(before);
      });
    }
  }
});

describe(`${FLAG} off: main's reading, pinned`, () => {
  // Pinned on purpose: this is the defect QA reported. With the flag off it must stay byte for byte.
  for (const { said, main } of REPORTED) {
    for (const text of casings(said)) {
      it(`"${text}"`, () => {
        production(false);
        // The manager's own words keep their casing ("Written warning — VERBAL 6/25 — …" in ALL CAPS): compared lowercased.
        expect(statedPriorActions(text, TODAY).map((line) => line.toLowerCase())).toEqual(main.map((line) => line.toLowerCase()));
      });
    }
  }

  it("on, but without PRIOR_ACTIONS_PARSE_ENABLED, nothing changes (the flag is read with it, as in the sibling app)", () => {
    production(true);
    vi.stubEnv("PRIOR_ACTIONS_PARSE_ENABLED", "");
    const on = REPORTED.map(({ said }) => statedPriorActions(said, TODAY));
    vi.stubEnv(FLAG, "");
    expect(on).toEqual(REPORTED.map(({ said }) => statedPriorActions(said, TODAY)));
  });
});
