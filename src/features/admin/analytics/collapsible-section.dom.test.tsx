// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { CollapsibleSection } from "./collapsible-section";

afterEach(cleanup);

/* Pau, 30 Nov 2026: "make this collapsable" — the "Usage by person" table on Analytics. */
describe("CollapsibleSection", () => {
  it("is folded by default, and says what it holds while folded", () => {
    const { container } = render(
      <CollapsibleSection title="Usage by person" count="31 people">
        <p>table</p>
      </CollapsibleSection>,
    );
    const details = container.querySelector("details")!;
    expect(details.open).toBe(false);
    expect(screen.getByRole("heading", { name: "Usage by person" })).toBeDefined();
    expect(screen.getByText("31 people")).toBeDefined();
  });

  it("opens by default where asked (the By Leader tab)", () => {
    const { container } = render(
      <CollapsibleSection title="Usage by person" defaultOpen>
        <p>table</p>
      </CollapsibleSection>,
    );
    expect(container.querySelector("details")!.open).toBe(true);
  });
});
