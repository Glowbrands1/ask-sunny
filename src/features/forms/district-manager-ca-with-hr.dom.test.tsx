// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { FormEditHistory } from "./form-edit-history";
import { DistrictCaDrafts, DistrictFormsWithHr } from "./hr-approval-lists";
import { HrApprovalPanel, type HrApprovalPanelView } from "./hr-approval-panel";

/** A District Manager and the Corrective Actions HR has (1 Jan 2027: "ALL district manager should see"). Invented names. */
afterEach(cleanup);

describe("the District Manager's list", () => {
  it("names each Corrective Action, says where it stands and opens it; nothing when there is none", () => {
    render(<DistrictFormsWithHr rows={[{ id: "ca-1", line: "Corrective Action Form for Juniper Calloway at Invented Place", label: "Waiting for HR approval", state: "pending" }]} />);
    expect(screen.getByRole("heading", { name: "Corrective Actions with HR at your salons" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Juniper Calloway.*Waiting for HR approval/ }).getAttribute("href")).toBe("/forms/hr-approval/ca-1");
    cleanup();
    const { container } = render(<DistrictFormsWithHr rows={[]} />);
    expect(container.textContent).toBe("");
  });
});

describe("on a phone (QA, 1 Jan 2027, 390x844)", () => {
  it("\"truncates each entry with an ellipsis, hiding employee name/location\": the line is never cut", () => {
    render(<DistrictFormsWithHr rows={[{ id: "ca-1", line: "Corrective Action Form for Juniper Calloway at Invented Place", label: "Waiting for HR approval", state: "pending" }]} />);
    expect(screen.getByText(/Juniper Calloway/).className).not.toMatch(/truncate|text-ellipsis|whitespace-nowrap/);
  });
});

describe("the approval panel on the form", () => {
  const view: HrApprovalPanelView = { state: "pending", label: "Waiting for HR approval", requestedAt: null, waiting: "Sent today", overdue: false, canDecide: false, canEdit: true, notesPrivate: true, history: [] };
  it("says it is with HR and can be edited; no note box, no decision", () => {
    render(<HrApprovalPanel instanceId="ca-1" view={view} call={async () => null} onChanged={() => {}} />);
    expect(screen.getByText(/HR has this form and has not approved it yet\..*You can still edit it/)).toBeTruthy();
    expect(screen.getByText("HR's notes go to the manager who sent the form.")).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });
  it("the creator's panel still has the note box", () => {
    render(<HrApprovalPanel instanceId="ca-1" view={{ ...view, notesPrivate: undefined }} call={async () => null} onChanged={() => {}} />);
    expect(screen.getByRole("textbox")).toBeTruthy();
  });
});

describe("the drafts to review before HR (1 Jan 2027)", () => {
  it("labelled, with who created and last edited each, opening its form", () => {
    render(<DistrictCaDrafts rows={[{ id: "ca-9", line: "Corrective Action Form for Juniper Calloway at Invented Place", label: "Draft (not sent to HR)", createdBy: "Thistle", lastEdited: "Last edited by Bramble, today" }]} />);
    expect(screen.getByRole("heading", { name: "Corrective Action drafts at your salons" })).toBeTruthy();
    const link = screen.getByRole("link", { name: /Juniper Calloway/ });
    expect(link.getAttribute("href")).toBe("/forms/monitoring/ca-9");
    expect(link.textContent).toContain("Created by Thistle · Last edited by Bramble, today");
    expect(link.textContent).toContain("Draft (not sent to HR)");
  });

  it("the edit history says who changed what, from what, to what", () => {
    render(<FormEditHistory entries={[{ by: "Bramble", at: "2026-12-31T16:00:00Z", changes: [{ label: "Observation", from: "20 minutes", to: "25 minutes" }] }]} />);
    const text = screen.getByTestId("form-edit-history").textContent!;
    for (const part of ["Bramble", "Observation:", "20 minutes", "25 minutes"]) expect(text).toContain(part);
  });
});
