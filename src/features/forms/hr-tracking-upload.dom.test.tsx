// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { HrTrackingUpload } from "./hr-tracking-upload";

/**
 * HR uploads her tracking spreadsheet (Pau, 10 Dec 2026: "so when coleen updates it, sunny or bubble can reference to
 * it"). The panel says when it was last uploaded; choosing a file sends it, and a refusal is shown in the server's words.
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function choose(file: File) {
  fireEvent.change(screen.getByLabelText("Choose the HR tracking spreadsheet"), { target: { files: [file] } });
}

describe("HR tracking spreadsheet panel", () => {
  it("says it is not uploaded yet, uploads the chosen file, and says how many rows the assistant now reads", async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ rows: 42 }), { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    render(<HrTrackingUpload status={{ importedAt: null, rows: 0 }} assistantName="Helper" />);
    expect(screen.getByText(/Not uploaded yet/)).toBeTruthy();
    choose(new File(["x"], "tracking.xlsx"));
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Uploaded 42 rows. Helper reads them from your next question."));
    expect(fetch).toHaveBeenCalledWith("/api/forms/hr-tracking", expect.objectContaining({ method: "POST" }));
    expect(screen.getByText(/42 rows Helper can look up/)).toBeTruthy();
  });

  it("shows the server's refusal and keeps the last upload's line", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "No row in that file is this company's. Nothing was changed." }), { status: 422 })));
    render(<HrTrackingUpload status={{ importedAt: "2026-12-09T15:00:00Z", rows: 7 }} assistantName="Helper" />);
    choose(new File(["x"], "wrong.xlsx"));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("No row in that file is this company's. Nothing was changed."));
    expect(screen.getByText(/Last uploaded 12\/09\/2026: 7 rows/)).toBeTruthy();
  });
});
