// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";

import { assistantSalonDirectorOfferDocument } from "@/lib/forms/offer-letter-library";
import { fieldsForVariant } from "@/lib/forms/document";

import { DocumentSurface } from "./document/document-surface";

/**
 * The letter stays editable on the fill screen: changing the pay line changes
 * the letter. Invented values only.
 */

const DOCUMENT = assistantSalonDirectorOfferDocument();
const EDITABLE = ["ai", "manager", "employee", "system"] as const;

function defaults(): Record<string, string> {
  return Object.fromEntries(
    fieldsForVariant(DOCUMENT, null)
      .filter((field) => field.defaultValue)
      .map((field) => [field.key, field.defaultValue!]),
  );
}

function Harness() {
  const [values, setValues] = useState(defaults);
  return (
    <DocumentSurface
      document={DOCUMENT}
      mode="fill"
      variant={null}
      editable={EDITABLE}
      values={{ values, checked: {}, filledBy: {} }}
      onValue={(key, value) => setValues((current) => ({ ...current, [key]: value }))}
    />
  );
}

afterEach(cleanup);

describe("an offer letter on the fill screen", () => {
  it("lets the manager edit the pay line, and the letter follows", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    expect(document.querySelectorAll('[data-letterhead="/brand/jba-letterhead-header.png"]').length).toBeGreaterThan(0);
    expect(document.querySelectorAll('[data-letterfoot="/brand/jba-letterhead-footer.png"]').length).toBeGreaterThan(0);
    expect(screen.queryByText(/suntancity.com/)).toBeNull();
    expect(screen.queryByText("Offer Letter")).toBeNull();
    const pay = screen.getByRole("textbox", { name: "Pay type and amount" });
    expect((pay as HTMLTextAreaElement).value).toBe("Hourly pay of $16.00.");
    await user.clear(pay);
    await user.type(pay, "Annual salary of $45,000.");
    expect(screen.getAllByText(/Annual salary of \$45,000\./).length).toBeGreaterThan(0);
  });
});
