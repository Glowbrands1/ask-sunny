// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { InlineForm } from "@/features/chat/inline-form";
import { msbCaDocument } from "@/lib/forms/msb-ca";

/**
 * Production fill form, 4 Dec 2026 (draft "TEST Employee / MSB CA v1"):
 * click, the label, and Space all left "None in the last 3 months"
 * aria-checked false, and the PDF printed an empty "CA date / description"
 * row. The wording below is that report.
 */

vi.mock("@/lib/session/session-context", () => ({
  useSession: () => ({
    user: { avatarInitials: "QH", name: "Quinn Harlow" },
    role: "salon_director",
    isAdmin: false,
    can: () => true,
    demoMode: false,
  }),
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function msbInstance() {
  return {
    instance: {
      id: "inst-msb",
      templateName: "MSB CA",
      templateVersion: 1,
      templateVersionId: "ver-msb",
      variantKey: null,
      employeeName: "Quinn Harlow",
      locationId: "loc-0101",
      locationName: null,
      source: "ask_sunny",
      status: "draft" as const,
      followUpDate: null,
    },
    version: { document: msbCaDocument(), variants: [] },
    values: [
      { fieldKey: "employee_name", value: "Quinn Harlow", checked: [], filledBy: "system" },
      { fieldKey: "prior_msb_cas", value: "", checked: [], filledBy: "manager" },
    ],
    events: [{ kind: "created", actor: "user-1", createdAt: "2026-12-04T12:00:00Z" }],
  };
}

describe("None in the last 3 months stays ticked", () => {
  it("click, the label, and Space keep it ticked, hide the empty row, and save it", async () => {
    const sent: { values?: Record<string, string>; checked?: Record<string, string[]> }[] = [];
    const loaded = msbInstance();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (input: unknown, init: RequestInit = {}) => {
        const url = String(input);
        const body = init.body ? (JSON.parse(String(init.body)) as { values?: Record<string, string>; checked?: Record<string, string[]> }) : {};
        if (url === "/api/forms/instances/inst-msb" && init.method === "PATCH") {
          sent.push(body);
          return {
            ok: true,
            json: async () => ({
              ...loaded,
              values: [
                ...loaded.values.filter((row) => row.fieldKey !== "prior_msb_cas" && row.fieldKey !== "prior_msb_cas_none"),
                { fieldKey: "prior_msb_cas", value: body.values?.prior_msb_cas ?? "", checked: [], filledBy: "manager" },
                { fieldKey: "prior_msb_cas_none", value: null, checked: body.checked?.prior_msb_cas_none ?? [], filledBy: "manager" },
              ],
            }),
          };
        }
        return { ok: true, json: async () => loaded };
      }),
    );

    render(
      <InlineForm
        reference={{ instanceId: "inst-msb", proposalId: "prop-msb", templateName: "MSB CA" }}
        prefill={{ kind: "complete" }}
      />,
    );

    const none = () => screen.getByRole("checkbox", { name: "None in the last 3 months" });
    await waitFor(() => expect(none()).toBeTruthy());
    expect(none().getAttribute("aria-checked")).toBe("false");
    expect(screen.getByLabelText("CA date / description")).toBeTruthy();

    fireEvent.click(none());
    expect(none().getAttribute("aria-checked")).toBe("true");
    expect(screen.queryByLabelText("CA date / description")).toBeNull();

    fireEvent.click(screen.getByText("None in the last 3 months"));
    expect(none().getAttribute("aria-checked")).toBe("false");
    expect(screen.getByLabelText("CA date / description")).toBeTruthy();

    none().focus();
    await userEvent.keyboard("[Space]");
    expect(none().getAttribute("aria-checked")).toBe("true");
    expect(screen.queryByLabelText("CA date / description")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(sent.length).toBe(1));
    expect(sent[0]?.checked?.prior_msb_cas_none).toEqual(["none"]);
    expect(sent[0]?.values?.prior_msb_cas).toBe("");
  });
});
