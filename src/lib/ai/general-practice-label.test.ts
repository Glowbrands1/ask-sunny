import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { generalAdviceLabel, opensGeneralPractice, settledGeneralPractice, type GeneralPracticeTurn } from "./general-advice";

/**
 * THE OLDER CHAT'S UNLABELLED "AS A GENERAL APPROACH…" LINES (GENERAL_ADVICE_ENABLED). The owner, 28 Nov 2026, said
 * "ok good" to: the older chat's unlabelled "as a general approach…" lines get the same rule as the new labelled general
 * advice — the exact label, never inside an answer that cites a policy, never on pay, discipline or legal topics.
 *
 * The live answer is conv_mvmnwgmq2y3usjb (24 Oct 2026): a cited dress-code answer [p.15]–[p.17] that ends "As a
 * general approach, if you're rolling this out to a team, …" with no label.
 */
const BRAND = "Sun Tan City";
const LABEL = generalAdviceLabel(BRAND);
const LIVE = readFileSync(new URL("./__fixtures__/live-answers/conv_mvmnwgmq2y3usjb.txt", import.meta.url), "utf8");
const GENERAL_APPROACH = "As a general approach, if you're rolling this out to a team, it lands better to walk the standard at a shift huddle and let people ask about the grey areas before you start sending anyone home.";
const FORM_OFFER = "If you do need to document a conversation with someone on appearance, ask me to create a coaching form for them.";

const turn = (over: Partial<GeneralPracticeTurn>): GeneralPracticeTurn => ({
  reply: LIVE,
  words: "what is the dress code",
  brand: BRAND,
  formTurn: false,
  sourceTitles: [],
  ...over,
});

describe("the live cited answer (conv_mvmnwgmq2y3usjb)", () => {
  it("is the fixture this test is about", () => {
    expect(LIVE).toContain(GENERAL_APPROACH);
    expect(LIVE).toContain(FORM_OFFER);
  });

  it("drops the unlabelled \"As a general approach…\" sentence and keeps the cited policy text and the closing form offer", () => {
    const out = settledGeneralPractice(turn({}));
    expect(out).not.toMatch(/as a general approach/i);
    expect(out).not.toMatch(/shift huddle/);
    expect(out).not.toContain(LABEL);
    // Every cited paragraph is exactly as it was.
    const cited = LIVE.trim().split(/\n{2,}/).slice(0, -1).join("\n\n");
    expect(out.startsWith(cited), out).toBe(true);
    expect(out.endsWith(`\n\n${FORM_OFFER}`), out).toBe(true);
  });

  it("does the same on a general question: a cited answer never carries general practice", () => {
    expect(settledGeneralPractice(turn({ words: "how should I roll out the appearance standards to my team?" }))).not.toMatch(/as a general approach/i);
  });

  it("does the same when the markers were taken out but the reply names a returned document", () => {
    const unmarked = LIVE.replace(/\s?\[p\.\d+\]/g, "").replace(/JBA Policy Manual/g, "Appearance Standards");
    const out = settledGeneralPractice(turn({ reply: unmarked, sourceTitles: ["Appearance Standards"] }));
    expect(out).not.toMatch(/as a general approach/i);
    expect(out).toContain(FORM_OFFER);
  });
});

describe("settledGeneralPractice", () => {
  const CITED = "Phones stay in the back room during a shift [S1].";

  it("never drops a sentence that carries a citation marker, even one that opens \"In general\"", () => {
    const reply = `${CITED}\n\nIn general, phones may be used on a break, away from guests [S1]. Generally speaking, a basket in the back helps.`;
    expect(settledGeneralPractice(turn({ reply }))).toBe(`${CITED}\n\nIn general, phones may be used on a break, away from guests [S1].`);
  });

  it("a marker written after the full stop stays with its sentence", () => {
    const reply = `${CITED}\n\nAs a general rule, phones stay off the floor. [S1]`;
    expect(settledGeneralPractice(turn({ reply }))).toBe(reply);
  });

  it("drops the whole paragraph, and a list under it, when it holds nothing else", () => {
    const reply = `${CITED}\n\nAs general practice, a few tips:\n- Put a basket in the back.\n- Remind people at the huddle.\n\nWant me to start a coaching form for anyone?`;
    expect(settledGeneralPractice(turn({ reply }))).toBe(`${CITED}\n\nWant me to start a coaching form for anyone?`);
  });

  it("an answer that cites nothing, on a general question: the practice gets the exact label instead of being dropped", () => {
    const reply = "I couldn't find anything on team huddles in the documents.\n\nAs a general approach, keep it to ten minutes and open with one win. If it turns into a conversation with someone, ask me to create a coaching form for them.";
    expect(settledGeneralPractice(turn({ reply, words: "how do I run a good team huddle?" }))).toBe(
      `I couldn't find anything on team huddles in the documents.\n\n${LABEL}\nAs a general approach, keep it to ten minutes and open with one win.\n\nIf it turns into a conversation with someone, ask me to create a coaching form for them.`,
    );
  });

  it("an answer that cites nothing, on pay, discipline or legal: dropped, never labelled", () => {
    const tail = "\n\nIn general, most salons start a little above minimum wage.";
    for (const words of ["what should I pay a new hire?", "should I write her up for being late again?", "can I fire someone for complaining about their schedule?"]) {
      const out = settledGeneralPractice(turn({ reply: `That isn't in the documents; please check with HR or your manager.${tail}`, words }));
      expect(out, words).toBe("That isn't in the documents; please check with HR or your manager.");
    }
  });

  it("a restricted answer that was only general practice is replaced by not-in-the-documents and HR", () => {
    const out = settledGeneralPractice(turn({ reply: "Generally speaking, a raise after 90 days is common.", words: "when should I give her a raise?" }));
    expect(out).toMatch(/not .*Sun Tan City documents|can't find that in the Sun Tan City documents/);
    expect(out).toMatch(/HR or your manager/);
    expect(out).not.toMatch(/90 days/);
  });

  it("a turn about a form: dropped", () => {
    const reply = "I've started the coaching form below.\n\nAs a general approach, keep the conversation private.";
    expect(settledGeneralPractice(turn({ reply, words: "start a coaching form for her", formTurn: true }))).toBe("I've started the coaching form below.");
  });

  it("leaves a drafting ask, an answer already labelled, and an answer with no general practice exactly as they were", () => {
    const draft = `Here's your message:\n\nIn general, phones stay in the back room ${"[S1]"}. Thanks, team!`;
    expect(settledGeneralPractice(turn({ reply: draft, drafting: true }))).toBe(draft);
    const labelled = `Not in the documents.\n\n${LABEL}\nIn general, keep it short.`;
    expect(settledGeneralPractice(turn({ reply: labelled, words: "how do I run a huddle?" }))).toBe(labelled);
    expect(settledGeneralPractice(turn({ reply: `${CITED}  \n\nAsk me to create a form if you need one.` }))).toBe(`${CITED}  \n\nAsk me to create a form if you need one.`);
  });

  it("recognises the openers, and not a sentence that merely mentions them", () => {
    for (const sentence of ["As a general approach, walk it at a huddle.", "In general, keep it private.", "Generally speaking, less is more.", "**As a general rule**, praise in public.", "- As a rule of thumb, ten minutes."]) {
      expect(opensGeneralPractice(sentence), sentence).toBe(true);
    }
    for (const sentence of ["The general manager signs it [p.3].", "Generally, tattoos must be covered.", "Talk to her in general terms."]) {
      expect(opensGeneralPractice(sentence), sentence).toBe(false);
    }
  });
});
