import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const read = vi.hoisted(() => ({ facts: null as null | (() => Promise<unknown[]>), roster: null as null | (() => Promise<unknown[]>) }));

vi.mock("@/lib/forms/employee-roster", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/forms/employee-roster")>();
  return { ...actual, readDirectoryFacts: () => read.facts!(), readScopedRoster: () => read.roster!() };
});

import { readStaffList, STAFF_LIST_READ_BUDGET_MS, staffListUnavailable } from "./staff-list-read";

/*
 * Ported from the sibling app (its audit of 29 Nov 2026, item 5): the staff picker and "create this coaching form for
 * everyone on my team" read the roster with readers that never throw, so an outage read as an empty salon. This is their
 * read: an outage is a failed read, never an empty roster. Invented people only.
 */
const SCOPE = { level: "salon", primaryAreaId: "loc-0309", alsoCoversAreaIds: [] } as never;
const PERSON = { id: "e-1", firstName: "Marnie", lastName: "Holloway", preferredFirstName: null, salonIds: ["loc-0309"] };

afterEach(() => {
  read.facts = null;
  read.roster = null;
  vi.useRealTimers();
});

describe("readStaffList", () => {
  it("Woven's titles where the directory read gives them, as before", async () => {
    read.facts = async () => [{ ...PERSON, title: "Tanning Consultant", primaryLocationName: "Kearney" }];
    read.roster = async () => {
      throw new Error("not read");
    };
    expect(await readStaffList(SCOPE)).toEqual({ kind: "read", roster: [{ ...PERSON, title: "Tanning Consultant", primaryLocationName: "Kearney", positionName: "Tanning Consultant" }] });
  });

  it("no titles: the scoped roster; one that loads empty is an empty salon, not an outage", async () => {
    read.facts = async () => [];
    read.roster = async () => [PERSON];
    expect(await readStaffList(SCOPE)).toEqual({ kind: "read", roster: [PERSON] });
    read.roster = async () => [];
    expect(await readStaffList(SCOPE)).toEqual({ kind: "read", roster: [] });
  });

  it("the roster read throws (the directory is down): a failed read", async () => {
    read.facts = async () => [];
    read.roster = async () => {
      throw new Error("The employee directory could not be read.");
    };
    expect(await readStaffList(SCOPE)).toEqual({ kind: "failed" });
  });

  it("no answer within the budget is a failed read", async () => {
    vi.useFakeTimers();
    read.facts = () => new Promise(() => undefined);
    const pending = readStaffList(SCOPE);
    await vi.advanceTimersByTimeAsync(STAFF_LIST_READ_BUDGET_MS + 10);
    expect(await pending).toEqual({ kind: "failed" });
  });

  it("no scope reads nobody, as before", async () => {
    expect(await readStaffList(null)).toEqual({ kind: "read", roster: [] });
  });

  it("the words: couldn't be checked, right now, try again in a moment", () => {
    expect(staffListUnavailable("NE Kearney")).toBe("The staff list couldn't be checked right now, so I can't tell who is at **NE Kearney**. Please try again in a moment.");
  });
});
