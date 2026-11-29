import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { sameDayOnFileQuestion } from "@/lib/forms/same-incident";

import { formAskedOutsideLibrary } from "./form-not-in-library";
import { anotherIncidentOffer, quoteNamesForm } from "./tools";

/*
 * QA's silent-failure scan (29 Nov 2026), production chats of 28 Nov; the manager's words, the person invented.
 */
const TEMPLATES = [
  { name: "Coaching Form", shortName: null },
  { name: "Follow-Up Coaching Form", shortName: null },
];
const COCHING = "make me a coching document for tamsin being late to her shift. She was late 11/7/26 arrive at 10:15 and on 11/12/26 she arrived at 5:08.";
const ON_FILE = [{ id: "co-1124", form: "Coaching Form", status: "finalized" as const, formDate: "2026-11-24", finalizedAt: "2026-11-27T21:03:36Z" }];

afterEach(() => vi.unstubAllEnvs());

describe("\"make me a coching document …\" (FORM_NAME_CLOSE_SPELLING_ENABLED)", () => {
  it("off (today): no library form answers to it", () => {
    expect(formAskedOutsideLibrary(COCHING, TEMPLATES, quoteNamesForm)).toBe("coching document");
  });

  it("on: \"coching\" reads as the Coaching Form's own word, and no other word is bent", () => {
    vi.stubEnv("FORM_NAME_CLOSE_SPELLING_ENABLED", "1");
    expect(formAskedOutsideLibrary(COCHING, TEMPLATES, quoteNamesForm)).toBeNull();
    expect(quoteNamesForm("coching document", TEMPLATES[0]!)).toBe(true);
    expect(formAskedOutsideLibrary("Draft a vacation request form", TEMPLATES, quoteNamesForm)).toBe("vacation request form");
  });
});

describe("the same incident on file, for a manager who may not open Form Monitoring (SAME_INCIDENT_CREATOR_READ_ENABLED)", () => {
  it("is asked only whether it is a separate incident", () => {
    expect(sameDayOnFileQuestion("Tamsin", "Coaching Form", ON_FILE, { mayOpen: false })).toBe("Tamsin already has a Coaching for 11/24 (finalized 11/27). Is this a separate incident?");
  });

  it("anyone else is still offered to open it, as before", () => {
    expect(sameDayOnFileQuestion("Tamsin", "Coaching Form", ON_FILE)).toBe("Tamsin already has a Coaching for 11/24 (finalized 11/27). Do you want to open that one, or is this a separate incident?");
  });
});

describe("the other incident's card is offered (ONE_CARD_PER_INCIDENT_ENABLED)", () => {
  it("names its dates as the manager gave them", () => {
    expect(anotherIncidentOffer("Coaching Form", "Tamsin", ["11/7", "11/12"])).toBe("Want me to make a separate Coaching Form for Tamsin for 11/7 and 11/12 next?");
    expect(anotherIncidentOffer("Coaching Form", "Tamsin", ["11/24"])).toBe("Want me to make a separate Coaching Form for Tamsin for 11/24 next?");
  });
});

describe("the open form as saved (OPEN_FORM_STATE_IN_LOOP_ENABLED)", () => {
  it("a finalized form is never \"still open\": nothing to create, a change goes on a revising draft, no one-draft rule", async () => {
    const { openFormStateLine } = await import("./prompt");
    const line = openFormStateLine("f-1", { form: "Coaching Form", employee: "Tamsin Quillon", formDate: "2026-11-28", status: "finalized", finalizedAt: "2026-11-28T16:36:38Z" });
    expect(line).toContain("instance_id f-1, the Coaching Form for Tamsin Quillon dated 11/28/2026 (read_form shows it). It is FINALIZED (on 11/28/2026)");
    expect(line).toContain("never tell the manager to press Create on it");
    expect(line).toContain("The app has no rule of one draft per person or per form");
  });

  it("a saved draft is already created", async () => {
    const { openFormStateLine } = await import("./prompt");
    expect(openFormStateLine("f-2", { form: "Coaching Form", employee: null, formDate: null, status: "draft", finalizedAt: null })).toContain("It is a saved draft: already created");
  });
});
