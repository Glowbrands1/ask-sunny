// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import * as React from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { MonitoringTable, type MonitoredForm } from "./monitoring-table";
import type { Permission, Role } from "@/types";

/**
 * WHAT THE TABLE OFFERS, AND WHAT IT SAYS ABOUT EACH ROW.
 *
 * Two rules are asserted over and over because both have already been got
 * wrong in this project:
 *
 *   the STATE IS DERIVED from the follow-up fields and the business date passed
 *   in — never from a stored string, and never from the browser's own clock;
 *
 *   the DOCUMENT'S LIFECYCLE and the FOLLOW-UP STATE are different things. A
 *   draft can be overdue. A finalized form can be followed up. Neither may be
 *   labelled with the other's word.
 */

const TODAY = "2026-09-04";

const navigated = vi.hoisted(() => ({ pushes: [] as string[], refreshes: 0 }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: (url: string) => navigated.pushes.push(url),
    refresh: () => {
      navigated.refreshes += 1;
    },
  }),
}));

const mockSession = vi.hoisted(() => ({
  value: {
    role: "owner",
    user: { name: "QA" },
    can: () => true,
    demoMode: true,
  } as unknown,
}));
vi.mock("@/lib/session/session-context", () => ({ useSession: () => mockSession.value }));

const calls = vi.hoisted(() => ({
  list: [] as { url: string; method: string; body: unknown }[],
}));

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
    calls.list.push({
      url: String(input),
      method: init?.method ?? "GET",
      body: init?.body ? JSON.parse(String(init.body)) : null,
    });
    return Promise.resolve(
      new Response(JSON.stringify({ instance: {}, deleted: { id: "x" } }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
  });
});

afterEach(() => {
  cleanup();
  calls.list = [];
  navigated.pushes = [];
  navigated.refreshes = 0;
  mockSession.value = { role: "owner", user: { name: "QA" }, can: () => true, demoMode: true };
});

function form(overrides: Partial<MonitoredForm> = {}): MonitoredForm {
  return {
    id: "form-1",
    templateName: "Coaching Form",
    templateShortName: "Coaching",
    templateVersion: 1,
    variantKey: null,
    employeeName: "Jordan Vance (test)",
    locationName: "MO Kansas City Wornall",
    createdBy: "demo:salon_director:QA",
    createdByRole: "salon_director",
    source: "manual",
    status: "finalized",
    formDate: "2026-09-01",
    followUpDate: null,
    followedUpAt: null,
    followedUpBy: null,
    finalizedAt: "2026-09-01T12:00:00Z",
    exportedAt: null,
    revisesInstanceId: null,
    isDemo: true,
    updatedAt: "2026-09-01T10:00:00Z",
    ...overrides,
  };
}

const NO_ATTENTION = { overdue: 0, dueThisWeek: 0, needsAttention: 0 };

function table(
  forms: MonitoredForm[],
  options: {
    followUp?: "all" | "drafted" | "open" | "overdue" | "followed_up";
    attention?: { overdue: number; dueThisWeek: number; needsAttention: number };
    demo?: { deletable: number; protected: number };
    outstanding?: MonitoredForm[];
    outstandingExcluded?: number;
    listLimit?: number | null;
    showCount?: number;
    /** The server's answer from FINALIZED_FORM_DELETE_EMAILS (`mayDeleteFinalizedForm`). */
    mayDeleteFinalized?: boolean;
  } = {},
) {
  return render(
    <MonitoringTable
      forms={forms}
      notice={null}
      followUp={options.followUp ?? "all"}
      today={TODAY}
      attention={options.attention ?? NO_ATTENTION}
      demo={options.demo ?? { deletable: 0, protected: 0 }}
      outstanding={options.outstanding}
      outstandingExcluded={options.outstandingExcluded}
      listLimit={options.listLimit}
      showCount={options.showCount}
      mayDeleteFinalized={options.mayDeleteFinalized}
    />,
  );
}

function rowFor(name: string) {
  const row = screen.getByText(name).closest("tr");
  if (!row) throw new Error(`no row for ${name}`);
  return { row, ui: within(row) };
}

/* ------------------------------------------------------------ the counts --- */

describe("the follow-up pills", () => {
  const mixed = [
    form({ id: "d1", employeeName: "Drafted One", status: "draft" }),
    form({ id: "o1", employeeName: "Open One", followUpDate: "2026-09-10" }),
    form({ id: "o2", employeeName: "Due Today", followUpDate: TODAY }),
    form({ id: "l1", employeeName: "Late One", followUpDate: "2026-09-01" }),
    form({
      id: "f1",
      employeeName: "Done One",
      followUpDate: "2026-08-20",
      followedUpAt: "2026-08-21T10:00:00Z",
      followedUpBy: "demo:owner:QA",
    }),
  ];

  function pill(label: string) {
    return screen.getByRole("button", { name: new RegExp(`^${label}\\s*\\d+$`) });
  }

  it("counts live rows, with no fixed numbers anywhere", () => {
    table(mixed);
    expect(pill("All").textContent).toBe("All5");
    expect(pill("Drafted").textContent).toBe("Drafted1");
    expect(pill("Open").textContent).toBe("Open2");
    expect(pill("Overdue").textContent).toBe("Overdue1");
    expect(pill("Followed up").textContent).toBe("Followed up1");
  });

  it("keeps counting every state while one is selected", () => {
    // Otherwise choosing Overdue would leave the other pills reading zero and
    // the manager could not see what else is waiting.
    table(mixed, { followUp: "overdue" });
    expect(pill("Open").textContent).toBe("Open2");
    expect(screen.getAllByRole("row")).toHaveLength(2); // header + the late one
  });

  it("filters to exactly the selected state", () => {
    table(mixed, { followUp: "followed_up" });
    expect(screen.getByText("Done One")).toBeTruthy();
    expect(screen.queryByText("Late One")).toBeNull();
  });

  it("puts the choice in the URL, so it can be linked to and survives a refresh", async () => {
    table(mixed);
    await userEvent.click(pill("Overdue"));
    expect(navigated.pushes).toEqual(["/forms/monitoring?followup=overdue"]);
  });

  it("says nothing is in an empty state rather than showing 'no forms yet'", () => {
    table([form({ employeeName: "Only Draft", status: "draft" })], { followUp: "overdue" });
    expect(screen.getByText("Nothing is overdue.")).toBeTruthy();
  });
});

/*
 * QA, 24 Nov 2026 (Ask Sunny, live): "The overdue counts disagree. The Overview, the sidebar and the Form Monitoring
 * banner say 19 overdue. Form Monitoring's Overdue filter says 8 and Open says 6." The pills counted the 200 loaded
 * rows; the banner counted the follow-up queue. Now Open and Overdue count, and list, the queue the banner counts.
 */
describe("QA 24 Nov: the Overdue and Open pills count the same queue as the banner", () => {
  const QA = "The Overview, the sidebar and the Form Monitoring banner say 19 overdue. Form Monitoring's Overdue filter says 8 and Open says 6.";
  const late = (i: number) => form({ id: `late-${i}`, employeeName: `Late Person ${i}`, followUpDate: "2026-08-2" + (i % 9) });
  const upcoming = (i: number) => form({ id: `open-${i}`, employeeName: `Open Person ${i}`, followUpDate: "2026-09-1" + (i % 9) });
  /* The queue: 19 overdue and 9 open. The newest 200 rows hold only 8 of the overdue and 6 of the open. */
  const queue = [...Array.from({ length: 19 }, (_, i) => late(i)), ...Array.from({ length: 9 }, (_, i) => upcoming(i))];
  const loaded = [...queue.slice(0, 8), ...queue.slice(19, 25), form({ id: "d1", employeeName: "Drafted One", status: "draft" })];
  const banner = { overdue: 19, dueThisWeek: 0, needsAttention: 19 };

  function pill(label: string) {
    return screen.getByRole("button", { name: new RegExp(`^${label}\\s*\\d+$`) });
  }

  it(`${QA} — the Overdue pill says 19, as the banner does, and Open counts every open follow-up`, () => {
    table(loaded, { attention: banner, outstanding: queue, listLimit: 200 });
    expect(screen.getAllByText(/19 overdue/).length).toBeGreaterThan(0);
    expect(pill("Overdue").textContent).toBe("Overdue19");
    expect(pill("Open").textContent).toBe("Open9");
  });

  it("the Overdue list shows all 19, not the 8 that were loaded", () => {
    table(loaded, { followUp: "overdue", attention: banner, outstanding: queue, listLimit: 200 });
    expect(screen.getAllByRole("row")).toHaveLength(1 + 19);
    expect(screen.getByText("Late Person 18")).toBeTruthy();
  });

  it("says when the other pills count only the loaded page of rows", () => {
    table(loaded, { attention: banner, outstanding: queue, listLimit: 200 });
    expect(screen.getByTestId("monitoring-count-scope").textContent).toBe(
      "Showing the newest 200 forms. Open and Overdue count every form; All, Drafted and Followed up count these 200.",
    );
  });

  it("says nothing about a page when every form was loaded", () => {
    table(loaded, { attention: banner, outstanding: queue, listLimit: null });
    expect(screen.queryByTestId("monitoring-count-scope")).toBeNull();
  });

  it("names the test records the Overview also leaves out, on the Overdue list", () => {
    table(loaded, { followUp: "overdue", attention: banner, outstanding: queue, outstandingExcluded: 2, listLimit: null });
    expect(screen.getByTestId("monitoring-count-scope").textContent).toBe(
      "2 test records are not counted here, as on the Overview; they are listed under All.",
    );
  });
});

/* ------------------------------------------------------------- the colour --- */

describe("how each state is coloured", () => {
  /*
   * #ef6079 IS `--followup-attention`, and the badge is asserted through the
   * semantic token rather than the hex: a test that greps for the hex would
   * pass on a hard-coded colour, which is exactly what the design system
   * forbids. The token's value is checked separately, once, below.
   */
  it("gives OVERDUE the filled follow-up pink", () => {
    table([form({ employeeName: "Late One", followUpDate: "2026-09-01" })]);
    const badge = rowFor("Late One").ui.getByText("Overdue");
    expect(badge.className).toContain("bg-followup-attention");
    expect(badge.className).toContain("text-followup-attention-foreground");
  });

  it("does NOT make an upcoming follow-up pink", () => {
    table([form({ employeeName: "Open One", followUpDate: "2026-09-10" })]);
    const badge = rowFor("Open One").ui.getByText("Open");
    expect(badge.className).not.toContain("followup");
  });

  it("gives a completed follow-up the success treatment, not pink", () => {
    table([
      form({
        employeeName: "Done One",
        followUpDate: "2026-08-20",
        followedUpAt: "2026-08-21T10:00:00Z",
      }),
    ]);
    const badge = rowFor("Done One").ui.getByText("Followed up");
    expect(badge.className).toContain("status-ready");
    expect(badge.className).not.toContain("followup");
  });

  it("resolves that token to the approved #ef6079", () => {
    const css = readFileSync("src/app/globals.css", "utf8");
    expect(css).toMatch(/--approved-followup:\s*#ef6079/);
    expect(css).toMatch(/--followup-attention:\s*var\(--approved-followup\)/);
    /*
     * The pill's text still resolves to white, but it now travels through the
     * raw card token rather than a second literal — the same two-layer rule
     * the rest of the palette follows. Both links are asserted, so the chain
     * cannot be broken silently at either end.
     */
    expect(css).toMatch(/--followup-attention-foreground:\s*var\(--approved-card\)/);
    expect(css).toMatch(/--approved-card:\s*#ffffff/);
  });
});

/* ---------------------------------------------------------- the two states --- */

describe("the document's lifecycle stays separate from the follow-up's", () => {
  it("shows a draft that is overdue as OVERDUE, and still says it is a draft", () => {
    table([form({ employeeName: "Late Draft", status: "draft", followUpDate: "2026-09-01" })]);
    const { ui } = rowFor("Late Draft");
    expect(ui.getByText("Overdue")).toBeTruthy();
    // The lifecycle rides along under the form name rather than competing for
    // the status column.
    expect(ui.getByText(/v1 · draft/)).toBeTruthy();
  });

  it("shows an untracked draft as Drafted", () => {
    table([form({ employeeName: "Plain Draft", status: "draft" })]);
    expect(rowFor("Plain Draft").ui.getByText("Drafted")).toBeTruthy();
  });

  it("shows a finalized form nobody scheduled as Not tracked", () => {
    table([form({ employeeName: "Filed One" })]);
    expect(rowFor("Filed One").ui.getByText("Not tracked")).toBeTruthy();
  });
});

/* --------------------------------------------------------------- the flows --- */

describe("start tracking", () => {
  it("offers it on a form with no follow-up date, and invents no date", async () => {
    table([form({ employeeName: "Filed One" })]);
    const { ui } = rowFor("Filed One");
    await userEvent.click(ui.getByRole("button", { name: /start tracking/i }));

    const input = ui.getByLabelText("Follow-up date for Filed One") as HTMLInputElement;
    expect(input.type).toBe("date");
    // NOTHING is chosen for the manager, and nothing is sent until they choose.
    expect(input.value).toBe("");
    expect(calls.list).toHaveLength(0);
  });

  it("persists the date the manager picks", async () => {
    table([form({ employeeName: "Filed One" })]);
    const { ui } = rowFor("Filed One");
    await userEvent.click(ui.getByRole("button", { name: /start tracking/i }));
    const input = ui.getByLabelText("Follow-up date for Filed One");
    await userEvent.type(input, "2026-09-10");

    await waitFor(() => expect(calls.list).toHaveLength(1));
    expect(calls.list[0]).toMatchObject({
      url: "/api/forms/instances/form-1/follow-up",
      method: "PUT",
      body: { date: "2026-09-10" },
    });
    expect(navigated.refreshes).toBe(1);
  });

});

describe("changing the date", () => {
  it("saves on change, with no Save button to forget", async () => {
    table([form({ employeeName: "Open One", followUpDate: "2026-09-10" })]);
    const input = rowFor("Open One").ui.getByLabelText("Follow-up date for Open One");
    await userEvent.clear(input);
    await userEvent.type(input, "2026-09-03");

    await waitFor(() => expect(calls.list.at(-1)?.body).toEqual({ date: "2026-09-03" }));
    expect(calls.list.at(-1)?.method).toBe("PUT");
  });

  it("shows how far off the date is, measured against the business date given", () => {
    table([form({ employeeName: "Open One", followUpDate: "2026-09-05" })]);
    expect(rowFor("Open One").ui.getByText("Tomorrow")).toBeTruthy();
  });

  it("sends nothing when the box is cleared — un-tracking is not an action", async () => {
    table([form({ employeeName: "Open One", followUpDate: "2026-09-10" })]);
    const input = rowFor("Open One").ui.getByLabelText("Follow-up date for Open One");
    await userEvent.clear(input);
    expect(calls.list).toHaveLength(0);
  });
});

describe("mark followed up", () => {
  it("is offered on an outstanding follow-up and completes it", async () => {
    table([form({ employeeName: "Late One", followUpDate: "2026-09-01" })]);
    await userEvent.click(
      rowFor("Late One").ui.getByRole("button", { name: /mark followed up/i }),
    );

    await waitFor(() => expect(calls.list).toHaveLength(1));
    expect(calls.list[0]).toMatchObject({
      url: "/api/forms/instances/form-1/follow-up",
      method: "POST",
      body: { action: "complete" },
    });
  });

  it("is not offered on a form nobody scheduled", () => {
    table([form({ employeeName: "Filed One" })]);
    expect(
      rowFor("Filed One").ui.queryByRole("button", { name: /mark followed up/i }),
    ).toBeNull();
  });

  it("is gone once it is done, and the scheduled date is still shown", () => {
    table([
      form({
        employeeName: "Done One",
        followUpDate: "2026-08-20",
        followedUpAt: "2026-08-21T10:00:00Z",
      }),
    ]);
    const { ui } = rowFor("Done One");
    expect(ui.queryByRole("button", { name: /mark followed up/i })).toBeNull();
    // What was scheduled and when it happened are both readable.
    expect(ui.getByText("Aug 20, 2026")).toBeTruthy();
    expect(ui.getByText(/done Aug 21, 2026/)).toBeTruthy();
  });

  it("offers an audited reopen instead", async () => {
    table([
      form({
        employeeName: "Done One",
        followUpDate: "2026-08-20",
        followedUpAt: "2026-08-21T10:00:00Z",
      }),
    ]);
    await userEvent.click(
      rowFor("Done One").ui.getByRole("button", { name: /more actions/i }),
    );
    await userEvent.click(await screen.findByRole("menuitem", { name: /reopen follow-up/i }));

    await waitFor(() => expect(calls.list).toHaveLength(1));
    expect(calls.list[0].body).toEqual({ action: "reopen" });
  });
});

/* -------------------------------------------------------------- the banner --- */

describe("the attention banner", () => {
  it("states the live counts the server passed in", () => {
    table([form({ employeeName: "Late One", followUpDate: "2026-09-01" })], {
      attention: { overdue: 8, dueThisWeek: 4, needsAttention: 12 },
    });
    expect(
      screen.getByText("12 follow-ups need attention — 8 overdue · 4 due this week"),
    ).toBeTruthy();
  });

  it("is absent when nothing needs attention", () => {
    table([form({ employeeName: "Filed One" })]);
    expect(screen.queryByText(/need.* attention/)).toBeNull();
  });

  it("still shows on the Followed up shelf, where the rows cannot tell you", () => {
    // The banner counts the ACTIVE set on the server, not the filtered rows.
    table(
      [
        form({
          employeeName: "Done One",
          followUpDate: "2026-08-20",
          followedUpAt: "2026-08-21T10:00:00Z",
        }),
      ],
      { followUp: "followed_up", attention: { overdue: 3, dueThisWeek: 0, needsAttention: 3 } },
    );
    expect(screen.getByText("3 follow-ups need attention — 3 overdue")).toBeTruthy();
  });
});

/* ------------------------------------------------ delete regression --- */

// On purpose (Pau, 23 Nov 2026): the Archive / Restore items and the Archived shelf are gone; a form is only Draft or Finalized.
describe("delete still works as it did, and there is no archive", () => {
  async function openMenu(name: string) {
    await userEvent.click(rowFor(name).ui.getByRole("button", { name: /more actions/i }));
    return within(await screen.findByRole("menu"));
  }

  it("offers Delete on a draft", async () => {
    const menu = (table([form({ employeeName: "Plain Draft", status: "draft" })]),
      await openMenu("Plain Draft"));
    expect(menu.getByRole("menuitem", { name: /^delete$/i })).toBeTruthy();
    expect(menu.queryByRole("menuitem", { name: /archive/i })).toBeNull();
  });

  it("offers nothing to remove on a finalized form to someone who is not an administrator: no menu at all", () => {
    // Only the named account may delete a finalized form (Pau, 26 Nov 2026; see "pls allow delete for finalized form in my account only").
    mockSession.value = { role: "district_manager", user: { name: "QA" }, can: () => true, demoMode: false };
    table([form({ employeeName: "Filed One" })]);
    expect(rowFor("Filed One").ui.queryByRole("button", { name: /more actions/i })).toBeNull();
  });

  it("still names the record before deleting it", async () => {
    table([form({ employeeName: "Plain Draft", status: "draft" })]);
    const menu = await openMenu("Plain Draft");
    await userEvent.click(menu.getByRole("menuitem", { name: /^delete$/i }));

    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByText("Delete this form?")).toBeTruthy();
    expect(dialog.getByText("Plain Draft")).toBeTruthy();
    expect(dialog.getByText("Coaching Form")).toBeTruthy();
    expect(calls.list).toHaveLength(0);

    await userEvent.click(dialog.getByRole("button", { name: /^delete$/i }));
    await waitFor(() => expect(calls.list).toHaveLength(1));
    expect(calls.list[0]).toMatchObject({ url: "/api/forms/instances/form-1", method: "DELETE" });
  });

  it("still keys the bulk sweep on provenance and states the count", async () => {
    table([form()], { demo: { deletable: 6, protected: 1 } });
    await userEvent.click(screen.getByRole("button", { name: /delete test forms/i }));
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByText("Delete 6 demo forms?")).toBeTruthy();
    expect(dialog.getByText(/not on the employee/i)).toBeTruthy();
  });
});

/* --------------------------------------------------------------- who may act --- */

describe("who may act", () => {
  it("shows no follow-up controls to somebody without the forms permission", () => {
    mockSession.value = {
      role: "assistant_salon_director",
      user: { name: "QA" },
      can: () => false,
      demoMode: false,
    };
    table([form({ employeeName: "Late One", followUpDate: "2026-09-01" })]);
    const { ui } = rowFor("Late One");
    expect(ui.queryByRole("button", { name: /mark followed up/i })).toBeNull();
    expect((ui.getByLabelText("Follow-up date for Late One") as HTMLInputElement).disabled).toBe(
      true,
    );
    // Reading the record is still allowed.
    expect(ui.getByRole("button", { name: /pdf/i })).toBeTruthy();
  });
});

/* ------------------------------------------------------- tap targets --- */

/*
 * AT LEAST 24PX TO TAP, on a phone. The PDF link, Mark followed up, Start
 * tracking and the row menu were 7-28px high, so a thumb meant for one landed
 * on the row or on its neighbour. jsdom does no layout, so the sizing classes
 * are what can be pinned: min-h-8 / size-8 is 32px.
 */
describe("small row controls are big enough to tap", () => {
  const sized = (element: HTMLElement) => /\b(?:min-h-8|size-8)\b/.test(element.className);

  it("Start tracking, PDF and the row menu", () => {
    // A draft now: a finalized form has no row menu (no archive, no delete; Pau, 23 Nov 2026).
    table([form({ employeeName: "Filed One", status: "draft" })]);
    const { ui } = rowFor("Filed One");
    expect(sized(ui.getByRole("button", { name: /start tracking/i }))).toBe(true);
    expect(sized(ui.getByRole("button", { name: /pdf/i }))).toBe(true);
    expect(sized(ui.getByRole("button", { name: "More actions for Filed One" }))).toBe(true);
  });

  it("Mark followed up", () => {
    table([form({ employeeName: "Late One", followUpDate: "2026-09-01" })]);
    expect(sized(rowFor("Late One").ui.getByRole("button", { name: /mark followed up/i }))).toBe(true);
  });
});

/* ------------------------------------------- form revisions: Edit / History --- */

describe("Edit and History on a row (NEXT_PUBLIC_FORM_REVISIONS_ENABLED)", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("off: the row has no Edit or History, exactly as before", () => {
    table([form()]);
    const { ui } = rowFor(form().employeeName);
    expect(ui.queryByText("Edit")).toBeNull();
    expect(ui.queryByText("History")).toBeNull();
    expect(ui.getByText("PDF")).toBeTruthy();
  });

  /*
   * Edit only for a role the server lets edit that template
   * (`authorizeInstance(..., "edit")` needs the template's create
   * permission). The roles here are read from the real permission matrix.
   */
  const signedInAs = async (role: string) => {
    const { DEFAULT_PERMISSION_MATRIX, hasPermission } = await import("@/lib/permissions");
    mockSession.value = {
      role,
      user: { name: "QA" },
      can: (permission: Permission) => hasPermission(DEFAULT_PERMISSION_MATRIX, role as Role, permission),
      demoMode: false,
    };
  };

  it("on: an owner sees Edit and History", async () => {
    vi.stubEnv("NEXT_PUBLIC_FORM_REVISIONS_ENABLED", "true");
    await signedInAs("owner");
    table([form()]);
    const { ui } = rowFor(form().employeeName);
    expect(ui.getByText("Edit")).toBeTruthy();
    expect(ui.getByText("History")).toBeTruthy();
  });

  it("on: an assistant salon director, who may view but not edit, sees History and no Edit", async () => {
    vi.stubEnv("NEXT_PUBLIC_FORM_REVISIONS_ENABLED", "true");
    await signedInAs("assistant_salon_director");
    table([form(), form({ id: "form-2", employeeName: "Tessaly Brone", status: "draft", finalizedAt: null })]);
    for (const name of [form().employeeName, "Tessaly Brone"]) {
      const { ui } = rowFor(name);
      expect(ui.queryByText("Edit")).toBeNull();
      expect(ui.getByText("History")).toBeTruthy();
    }
  });

  it("off: an assistant salon director sees neither", async () => {
    await signedInAs("assistant_salon_director");
    table([form()]);
    const { ui } = rowFor(form().employeeName);
    expect(ui.queryByText("Edit")).toBeNull();
    expect(ui.queryByText("History")).toBeNull();
  });

  it("on: a finalized row offers Edit and History", () => {
    vi.stubEnv("NEXT_PUBLIC_FORM_REVISIONS_ENABLED", "true");
    table([form()]);
    const { ui } = rowFor(form().employeeName);
    expect(ui.getByText("Edit")).toBeTruthy();
    expect(ui.getByText("History")).toBeTruthy();
  });
});

/* ------------------------------------------------------- the row menu "…" --- */

/*
 * Pau, 29 Oct 2026: "for bubbles in form i cant click the ... wanted to delete
 * some form but the ... is not showing when clicked". A role that may track
 * follow-ups but not manage records got a "…" whose menu had no item: an
 * empty box that looks like nothing opened. The "…" now shows only when the
 * menu has something in it.
 */
describe("the row menu \"…\" opens with something in it", () => {
  const trackOnly = () => {
    mockSession.value = {
      role: "location_manager",
      user: { name: "QA" },
      can: (permission: Permission) => permission === "create_coaching_form",
      demoMode: false,
    };
  };
  const admin = () => {
    mockSession.value = { role: "admin", user: { name: "QA" }, can: () => true, demoMode: false };
  };

  it("for bubbles in form i cant click the ... wanted to delete some form: an admin gets Delete on a draft", async () => {
    admin();
    table([form({ employeeName: "Draft One", status: "draft", finalizedAt: null })]);
    await userEvent.click(rowFor("Draft One").ui.getByRole("button", { name: "More actions for Draft One" }));
    expect(await screen.findByRole("menuitem", { name: /delete/i })).toBeTruthy();
  });

  it("an admin NOT on the list gets no \"…\" on a form that was replaced by a newer version", () => {
    admin();
    table([form({ employeeName: "Filed One", status: "revised" })]);
    expect(rowFor("Filed One").ui.queryByRole("button", { name: "More actions for Filed One" })).toBeNull();
  });

  /*
   * Changed on purpose (Pau, 26 Nov 2026, screenshot of "v8 · revised" rows with no "…"): "i cant still dlete some of
   * it". The named account gets Delete on an older version too, with the same warning as a finalized form.
   */
  it("i cant still dlete some of it: the named account gets Delete on a revised form, after the warning", async () => {
    admin();
    table([form({ employeeName: "Filed One", status: "revised" })], { mayDeleteFinalized: true });
    await userEvent.click(rowFor("Filed One").ui.getByRole("button", { name: "More actions for Filed One" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: /^delete$/i }));
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByTestId("delete-finalized-warning").textContent).toMatch(/cannot be undone/i);
    await userEvent.click(dialog.getByRole("button", { name: /^delete$/i }));
    await waitFor(() => expect(calls.list).toHaveLength(1));
    expect(calls.list[0]).toMatchObject({ method: "DELETE" });
  });

  it("a manager who may delete drafts but is not an administrator gets no \"…\" on a finalized form", () => {
    mockSession.value = { role: "regional_manager", user: { name: "QA" }, can: () => true, demoMode: false };
    table([form({ employeeName: "Filed One" })]);
    expect(rowFor("Filed One").ui.queryByRole("button", { name: "More actions for Filed One" })).toBeNull();
  });

  /*
   * Pau, 24 Nov 2026, with a screenshot of Ask Bubbles' Forms Register: "why cant delete? in bubbles — fix and merge". The row was
   * a finalized Corrective Action (the employee's name is invented here: Garnet Fairbrook), "v4 · finalized", and had no "…" because only drafts could be deleted. Decision (Pau,
   * asked in the session): administrators may delete a finalized form; nobody else.
   *
   * Narrowed on purpose by Pau, 26 Nov 2026: "pls allow delete for finalized form in my account only". The server now
   * names the account (FINALIZED_FORM_DELETE_EMAILS → `mayDeleteFinalized`); the role alone no longer offers it.
   */
  const correctiveAction = () =>
    form({
      employeeName: "Garnet Fairbrook",
      templateName: "Corrective Action",
      templateShortName: "Corrective Action",
      templateVersion: 4,
      status: "finalized",
    });

  it("pls allow delete for finalized form in my account only: an administrator NOT on the list gets no \"…\" on it", () => {
    admin();
    table([correctiveAction()]);
    expect(rowFor("Garnet Fairbrook").ui.queryByRole("button", { name: "More actions for Garnet Fairbrook" })).toBeNull();
  });

  it("why cant delete? in bubbles: the named account gets Delete on a finalized Corrective Action, after a warning", async () => {
    admin();
    table([correctiveAction()], { mayDeleteFinalized: true });
    await userEvent.click(rowFor("Garnet Fairbrook").ui.getByRole("button", { name: "More actions for Garnet Fairbrook" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: /^delete$/i }));

    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByText("Garnet Fairbrook")).toBeTruthy();
    expect(dialog.getByText("finalized")).toBeTruthy();
    expect(dialog.getByTestId("delete-finalized-warning").textContent).toMatch(/cannot be undone/i);
    expect(dialog.getByTestId("delete-finalized-warning").textContent).toMatch(/recorded with your name/i);
    // Nothing is sent until the administrator confirms.
    expect(calls.list).toHaveLength(0);

    await userEvent.click(dialog.getByRole("button", { name: /^delete$/i }));
    await waitFor(() => expect(calls.list).toHaveLength(1));
    expect(calls.list[0]).toMatchObject({ url: "/api/forms/instances/form-1", method: "DELETE" });
  });

  it("a draft's dialog is unchanged: no finalized warning", async () => {
    admin();
    table([form({ employeeName: "Draft One", status: "draft", finalizedAt: null })]);
    await userEvent.click(rowFor("Draft One").ui.getByRole("button", { name: "More actions for Draft One" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: /^delete$/i }));
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.queryByTestId("delete-finalized-warning")).toBeNull();
  });

  /*
   * Pau, 26 Nov 2026, after Delete appeared on finalized rows for their account: "oh i can but there is no check box".
   * The named account (`mayDeleteFinalized`) can tick finalized and revised forms for the bulk delete too; the
   * confirmation says it includes finalized forms. Everyone else still ticks drafts only (the test below).
   */
  it("oh i can but there is no check box: the named account can tick finalized and revised forms for the bulk delete", async () => {
    admin();
    table(
      [
        form({ employeeName: "Filed One" }),
        form({ id: "r", employeeName: "Older One", status: "revised" }),
        form({ id: "d", employeeName: "Draft One", status: "draft", finalizedAt: null }),
      ],
      { mayDeleteFinalized: true },
    );
    const filed = rowFor("Filed One").ui.getByRole("checkbox");
    const older = rowFor("Older One").ui.getByRole("checkbox");
    expect(rowFor("Draft One").ui.getByRole("checkbox")).toBeTruthy();

    await userEvent.click(filed);
    await userEvent.click(older);
    await userEvent.click(screen.getByRole("button", { name: /delete selected/i }));
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByText("Delete 2 forms?")).toBeTruthy();
    expect(dialog.getByText(/cannot be undone/i)).toBeTruthy();
  });

  it("a finalized form is still not ticked for the bulk delete, even by an administrator", () => {
    admin();
    table([form({ employeeName: "Filed One" }), form({ id: "d", employeeName: "Draft One", status: "draft", finalizedAt: null })]);
    expect(rowFor("Filed One").ui.queryByRole("checkbox")).toBeNull();
    expect(rowFor("Draft One").ui.getByRole("checkbox")).toBeTruthy();
  });

  it("the ... is not showing when clicked: a role that cannot manage gets no empty \"…\" on a draft", () => {
    trackOnly();
    table([form({ employeeName: "Draft One", status: "draft", finalizedAt: null })]);
    expect(rowFor("Draft One").ui.queryByRole("button", { name: "More actions for Draft One" })).toBeNull();
  });

  it("that role still gets Reopen follow-up on a followed-up row", async () => {
    trackOnly();
    table([
      form({
        employeeName: "Done One",
        followUpDate: "2026-09-01",
        followedUpAt: "2026-09-02T12:00:00Z",
        followedUpBy: "QA",
      }),
    ]);
    await userEvent.click(rowFor("Done One").ui.getByRole("button", { name: "More actions for Done One" }));
    const items = await screen.findAllByRole("menuitem");
    expect(items.map((item) => item.textContent)).toEqual(["Reopen follow-up"]);
  });
});

/*
 * Owner, 24 Nov 2026: "the manager will be able to see that in form monitoring with a note "approved"". The page sets
 * `hrApproved` only for the form's creator, its senders and HR (`mayReadHrDecision`); the row says it.
 */
describe("a form HR approved", () => {
  it("reads \"Approved by HR\" in its row; a form without it says nothing about HR", () => {
    table([form({ id: "approved-1", hrApproved: true }), form({ id: "plain-1", employeeName: "Rowan Pike (test)" })]);
    const notes = screen.getAllByTestId("hr-approved-note");
    expect(notes).toHaveLength(1);
    // Was " · Approved by HR" in plain text; it is now a green pill (Pau, 15 Dec 2026), the separator outside it.
    expect(notes[0]!.textContent).toBe("Approved by HR");
    expect(notes[0]!.className).toContain("rounded-full");
    expect(notes[0]!.className).toContain("bg-status-outperforming");
    expect(notes[0]!.closest("tr")!.textContent).toContain("Jordan Vance (test)");
  });
});

/*
 * Pau, 24 Nov 2026: "can u just create a multi click button and delete inside
 * both apps so we can easily delete the ones we dont want"
 */
describe("can u just create a multi click button and delete inside both apps so we can easily delete the ones we dont want", () => {
  const drafts = () => [
    form({ id: "a", employeeName: "Draft A", status: "draft", finalizedAt: null }),
    form({ id: "b", employeeName: "Draft B", status: "draft", finalizedAt: null }),
    form({ id: "c", employeeName: "Draft C", status: "draft", finalizedAt: null }),
    form({ id: "f", employeeName: "Filed One" }),
  ];
  const box = (name: string) =>
    screen.getByRole("checkbox", { name: `Select the Coaching for ${name}` }) as HTMLInputElement;

  it("selects one draft and shows the action bar", async () => {
    table(drafts());
    expect(screen.queryByText(/selected$/)).toBeNull();
    await userEvent.click(box("Draft A"));
    expect(box("Draft A").checked).toBe(true);
    expect(screen.getByText("1 selected")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(screen.queryByText("1 selected")).toBeNull();
  });

  it("the header box selects every draft shown and nothing else", async () => {
    table(drafts());
    await userEvent.click(screen.getByRole("checkbox", { name: "Select all drafts shown" }));
    expect(screen.getByText("3 selected")).toBeTruthy();
    await userEvent.click(box("Draft B"));
    expect(screen.getByText("2 selected")).toBeTruthy();
    expect(
      (screen.getByRole("checkbox", { name: "Select all drafts shown" }) as HTMLInputElement).indeterminate,
    ).toBe(true);
  });

  it("shift-click selects the range", async () => {
    table(drafts());
    const user = userEvent.setup();
    await user.click(box("Draft A"));
    await user.keyboard("{Shift>}");
    await user.click(box("Draft C"));
    await user.keyboard("{/Shift}");
    expect(screen.getByText("3 selected")).toBeTruthy();
  });

  it("a finalized form has no checkbox", () => {
    table(drafts());
    expect(rowFor("Filed One").ui.queryByRole("checkbox")).toBeNull();
  });

  it("no checkboxes without manage_form_records", () => {
    mockSession.value = {
      role: "location_manager",
      user: { name: "QA" },
      can: (permission: Permission) => permission === "create_coaching_form",
      demoMode: false,
    };
    table(drafts());
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
  });

  it("a new filter clears the selection", async () => {
    const view = table(drafts());
    await userEvent.click(box("Draft A"));
    view.rerender(
      <MonitoringTable
        forms={drafts()}
        notice={null}
        followUp="drafted"
        today={TODAY}
        attention={NO_ATTENTION}
        demo={{ deletable: 0, protected: 0 }}
      />,
    );
    expect(screen.queryByText("1 selected")).toBeNull();
  });

  it("deletes once per id through the existing route and reports a partial failure", async () => {
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.list.push({ url, method: init?.method ?? "GET", body: null });
      const failing = url.endsWith("/b");
      return Promise.resolve(
        new Response(JSON.stringify(failing ? { error: "this form is finalized" } : { deleted: {} }), {
          status: failing ? 409 : 200,
          headers: { "content-type": "application/json" },
        }),
      );
    });
    table(drafts());
    await userEvent.click(screen.getByRole("checkbox", { name: "Select all drafts shown" }));
    await userEvent.click(screen.getByRole("button", { name: "Delete selected" }));
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByText(/removed for good/i)).toBeTruthy();
    await userEvent.click(dialog.getByRole("button", { name: /delete 3 drafts/i }));
    await waitFor(() => expect(screen.getByText(/Deleted 2\. 1 could not be deleted/)).toBeTruthy());
    const deletes = calls.list.filter((c) => c.method === "DELETE").map((c) => c.url).sort();
    expect(deletes).toEqual([
      "/api/forms/instances/a",
      "/api/forms/instances/b",
      "/api/forms/instances/c",
    ]);
    expect(navigated.refreshes).toBe(1);
    // The failure stays selected.
    expect(screen.getByText("1 selected")).toBeTruthy();
    expect(box("Draft B").checked).toBe(true);
  });
});

/*
 * Reported 18 Nov 2026: test forms listed as overdue on the Overview could not
 * be found in Form Monitoring ("doesnt show in my form registry"). The page
 * loaded the newest 200 forms and stopped; those forms had ~500 newer ones.
 */
describe("Load more", () => {
  it("is offered when the list stopped at its page, and asks for the next page in the URL", async () => {
    table([form()], { listLimit: 200 });
    await userEvent.click(screen.getByRole("button", { name: "Load more forms" }));
    expect(navigated.pushes.at(-1)).toBe("/forms/monitoring?show=400");
  });

  it("adds a page to what is already loaded", async () => {
    table([form()], { listLimit: 400, showCount: 400 });
    await userEvent.click(screen.getByRole("button", { name: "Load more forms" }));
    expect(navigated.pushes.at(-1)).toBe("/forms/monitoring?show=600");
  });

  it("is not offered when every form is already loaded", () => {
    table([form()], { listLimit: null });
    expect(screen.queryByRole("button", { name: "Load more forms" })).toBeNull();
  });
});

/*
 * Pau, 26 Nov 2026, with a screenshot of the forms list: "can you put the search bar here on top of these forms
 * instead". The employee search sits directly above the forms table: below the follow-up banner and the filter pills,
 * not above them.
 */
describe("the employee search's place on the list", () => {
  it("sits after the banner and the filter pills, directly above the forms table", () => {
    render(
      <MonitoringTable
        forms={[form({ employeeName: "Wren Oakhollow" })]}
        notice={null}
        followUp="all"
        today={TODAY}
        attention={{ overdue: 1, dueThisWeek: 0, needsAttention: 1 }}
        demo={{ deletable: 0, protected: 0 }}
        search={<form role="search" aria-label="Find an employee's forms" />}
      />,
    );
    const search = screen.getByRole("search", { name: "Find an employee's forms" });
    const table = screen.getByRole("table");
    const pills = screen.getAllByRole("button", { name: /^All/ })[0]!;
    const after = (a: Node, b: Node) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    expect(after(pills, search), "the search should come after the filter pills").toBe(true);
    expect(after(search, table), "the search should come before the table").toBe(true);
  });
});

/** A District Manager's QA on a phone and on Corrective Actions with HR (1 Jan 2027). Invented names. */
describe("a Corrective Action that is with HR, for its District Manager", () => {
  const withHr = { id: "ca-1", status: "draft" as const, templateShortName: "Corrective Action", hrStatus: "Waiting for HR approval" };

  it("\"DM's menu shows an enabled Delete\": no Delete and no tick box where the server would refuse it", () => {
    table([form({ ...withHr, deleteHeld: true })]);
    expect(screen.getByTestId("hr-status-note").textContent).toContain("Waiting for HR approval");
    expect(screen.queryByRole("button", { name: /More actions/ })).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.getByRole("button", { name: /PDF/ })).toBeTruthy();
  });

  it("its creator's own draft with HR keeps Delete", () => {
    table([form({ ...withHr, deleteHeld: false })]);
    expect(screen.getByRole("button", { name: /More actions/ })).toBeTruthy();
  });

  it("\"the pinned PDF and … buttons cover the HR status\": nothing is pinned, and no width is forced, below md", () => {
    table([form({ ...withHr })]);
    const actions = screen.getByRole("button", { name: /PDF/ }).closest("td")!;
    expect(actions.className.split(" ")).toContain("md:sticky");
    expect(actions.className.split(" ")).not.toContain("sticky");
    const grid = actions.closest("table")!;
    expect(grid.className.split(" ")).toContain("md:min-w-[900px]");
    expect(grid.className.split(" ")).not.toContain("min-w-[900px]");
    expect(screen.getByTestId("hr-status-note").closest("td")!.className).toContain("max-md:block");
  });

  it("\"Created by column shows a truncated account ID\": the person's name, never the id", () => {
    table([form({ createdBy: "0b6f1c1e-2a8d-4c55-9a10-5f3b6c7d8e9f", createdByName: "Thistle Bellweather" }), form({ id: "form-2", createdBy: "1c7a2d2f-2a8d-4c55-9a10-5f3b6c7d8e9f" })]);
    expect(screen.getByText("Thistle Bellweather")).toBeTruthy();
    expect(screen.getByText("Unknown user")).toBeTruthy();
    expect(document.body.innerHTML).not.toMatch(/0b6f1c1e|1c7a2d2f/);
  });

  it("an unsent one reads \"Draft (not sent to HR)\" and who last edited it", () => {
    table([form({ ...withHr, hrStatus: "Draft (not sent to HR)", lastEdited: "Last edited by Bramble, today" })]);
    expect(screen.getByTestId("hr-status-note").textContent).toContain("Draft (not sent to HR)");
    expect(screen.getByText("Last edited by Bramble, today")).toBeTruthy();
  });
});
