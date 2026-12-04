// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("next/navigation", () => ({ usePathname: () => "/" }));
vi.mock("@/lib/session/session-context", () => ({
  useSession: () => ({ can: () => true }),
}));
vi.mock("@/lib/demo/runtime", () => ({ demoRuntime: { quickActions: [] } }));

import { JumpToRow } from "./jump-to-row";

afterEach(cleanup);

describe("the Overview shortcut row", () => {
  it("shows Offer letter beside coaching, and the two roles only after it is pressed", async () => {
    const user = userEvent.setup();
    render(<JumpToRow />);

    expect(screen.getByRole("link", { name: "Create a coaching form" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Ask Sunny a question" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Review Daily Stats" })).toBeTruthy();

    const offer = screen.getByRole("button", { name: "Offer letter" });
    expect(offer.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("link", { name: "Assistant Salon Director" })).toBeNull();

    await user.click(offer);
    expect(offer.getAttribute("aria-expanded")).toBe("true");

    const asd = screen.getByRole("link", { name: "Assistant Salon Director" });
    const sdit = screen.getByRole("link", { name: "Salon Director In Training" });
    expect(asd.getAttribute("href")).toContain("assistant%20salon%20director%20offer%20letter");
    expect(sdit.getAttribute("href")).toContain("salon%20director%20in%20training%20offer%20letter");
    expect(asd.className).toContain("rounded-full");
    expect(asd.className).toContain("bg-surface");
  });
});
