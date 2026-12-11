import { describe, expect, it } from "vitest";

import { withoutCreatePrompt } from "./no-create-reply";

/** The sibling app's manager chat, 10–11 Dec 2026: the replies she got over a card that showed no Create draft button, as the sibling app wrote them. */
const LINE = "There's no Create button on this card yet: tell me the date it happened, and I'll add it.";

describe("a reply over a card with no Create button", () => {
  it("drops every sentence that sends the manager to the button, and ends with what is missing", () => {
    const out = withoutCreatePrompt(
      "Here's the Corrective Action Form for **Tamsin**.\n\n**Policy:** Attendance Policy, JBA Policy Manual p.14\n\nThe card above is still open; press Create when it looks right, or tell me what to change.",
      LINE,
    );
    expect(out).toBe(`Here's the Corrective Action Form for **Tamsin**.\n\n**Policy:** Attendance Policy, JBA Policy Manual p.14\n\n${LINE}`);
  });

  it("answers \"there is no create draft button for me to press\" with the missing detail, not scrolling or refreshing", () => {
    const out = withoutCreatePrompt(
      "The Create button is on the Corrective Action Form card itself, above this chat — look for **Create draft** on that card and press it there. I can't press it for you.",
      LINE,
    );
    expect(out).toBe(`I can't press it for you.\n\n${LINE}`);
  });

  it("leaves the rail's \"Create a form from this conversation\" and a sentence opening with \"Create\" alone, and adds the line once", () => {
    const out = withoutCreatePrompt(`You can also use "Create a form from this conversation" any time.\n\n${LINE}`, LINE);
    expect(out).toBe(`You can also use "Create a form from this conversation" any time.\n\n${LINE}`);
    expect(withoutCreatePrompt("Create a CA for her was what you asked.", LINE)).toBe(`Create a CA for her was what you asked.\n\n${LINE}`);
  });

  it("is only the line when every sentence pointed at the button", () => {
    expect(withoutCreatePrompt("Press **Create draft** on the card.", LINE)).toBe(LINE);
  });
});
