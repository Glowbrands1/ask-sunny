import { afterEach, describe, expect, it, vi } from "vitest";

import { fakeSupabase, type FakeStore } from "@/test/fake-supabase";

vi.mock("server-only", () => ({}));

/*
 * PORTED FROM THE SIBLING APP (its audit of 29 Nov 2026, item 3): HR's termination notice said "No Ask Sunny account."
 * when there was one. Only Woven-linked accounts were looked up, so a terminated district manager or admin whose live
 * account was still waiting for link review was reported to HR as having none. This app read the accounts the same
 * way. Through the real reader (`realNoticeDeps().recentTerminations`) over a stand-in database. Invented people and
 * addresses only.
 */

const db = vi.hoisted(() => ({ store: {} as Record<string, Record<string, unknown>[]>, failing: new Set<string>() }));

/** A read that fails, as supabase-js reports one: no rows, an error. Any chained call returns the same read. */
function failingRead(): unknown {
  const result = { data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } };
  const query: Record<string, unknown> = {};
  const proxy: unknown = new Proxy(query, {
    get: (_target, key) => (key === "then" ? (resolve: (value: unknown) => unknown) => Promise.resolve(result).then(resolve) : () => proxy),
  });
  return proxy;
}

vi.mock("@/lib/supabase/server", () => ({
  getSupabaseAdmin: () => {
    const fake = fakeSupabase(db.store as unknown as FakeStore);
    return { ...fake, from: (table: string) => (db.failing.has(table) ? failingRead() : fake.from(table)) };
  },
}));

import { realNoticeDeps } from "./new-hire-notices.server";
import { findAppAccounts, terminationNoticeText, type AccountRow } from "./new-hire-notices";

const DM = { id: "row-dm", external_employee_id: "W-501", first_name: "Odessa", last_name: "Quarrington", email_address: "odessa.quarrington@example.com" };
const SM = { id: "row-sm", external_employee_id: "W-502", first_name: "Tamsin", last_name: "Vellacott", email_address: "tamsin.vellacott@example.com" };

const directoryRow = (person: typeof DM, position: string) => ({
  ...person,
  source_system: "woven",
  preferred_first_name: null,
  employment_status: "terminated",
  hire_date: "2024-03-01",
  termination_date: "2026-11-27",
  termination_last_day_worked: "2026-11-26",
  position_name: position,
  primary_woven_location_id: "L1",
  primary_location_name: "Maple Grove",
});

/** One app account, as `app_users`, `employee_account_links` and the planner's view (`employee_access_accounts`) hold it. */
type Account = { id: string; email: string; status: string; link?: { management: "woven_linked" | "not_woven_managed"; employeeId: string | null } };

function seed(accounts: readonly Account[]) {
  db.store = {
    employee_directory_changes: [
      { employee_id: DM.id, change_kind: "terminated", detected_at: "2026-11-28T23:17:00Z" },
      { employee_id: SM.id, change_kind: "terminated", detected_at: "2026-11-28T23:17:00Z" },
    ],
    employee_access_directory: [directoryRow(DM, "District Manager"), directoryRow(SM, "Salon Director")],
    employee_location_affiliations: [],
    woven_location_map: [],
    salons: [],
    app_users: accounts.map((a) => ({ id: a.id, email: a.email, status: a.status })),
    employee_account_links: accounts.filter((a) => a.link).map((a) => ({ app_user_id: a.id, management: a.link!.management, external_employee_id: a.link!.employeeId })),
    employee_access_accounts: accounts.map((a) => ({
      app_user_id: a.id,
      email: a.email,
      status: a.status,
      management: a.link?.management ?? null,
      linked_external_employee_id: a.link?.employeeId ?? null,
      override_external_employee_id: null,
    })),
  };
}

async function notices() {
  const terminations = await realNoticeDeps().recentTerminations("2026-11-15");
  return new Map(terminations.map(({ employee }) => [employee.externalEmployeeId, terminationNoticeText(employee).body]));
}

afterEach(() => {
  db.failing.clear();
});

describe('a termination notice never says "No Ask Sunny account." when there is one', () => {
  it("an active account waiting for link review (same email, any case) is reported, as not linked to Woven yet", async () => {
    seed([
      // The district manager's account was never linked: it waits for link review. Its email is stored in another case.
      { id: "u-dm", email: "Odessa.Quarrington@Example.com", status: "active" },
      { id: "u-sm", email: SM.email_address, status: "active", link: { management: "woven_linked", employeeId: SM.external_employee_id } },
    ]);
    const body = (await notices()).get(DM.external_employee_id)!;
    expect(body, body).not.toContain("No Ask Sunny account.");
    expect(body).toContain("Has an Ask Sunny account (not yet linked to Woven). Ask Sunny sign-in: still on — an admin should turn it off in Users.");
  });

  it("the linked case is unchanged: the sign-in line, with no word about linking", async () => {
    seed([{ id: "u-sm", email: SM.email_address, status: "active", link: { management: "woven_linked", employeeId: SM.external_employee_id } }]);
    const body = (await notices()).get(SM.external_employee_id)!;
    expect(body).toMatch(/Position: Salon Director\. Salon: Maple Grove\. Ask Sunny sign-in: still on — an admin should turn it off in Users\.$/);
    expect(body).not.toContain("not yet linked");
  });

  it("nobody by the link or the email: still \"No Ask Sunny account.\"", async () => {
    seed([{ id: "u-other", email: "someone.else@example.com", status: "active" }]);
    expect((await notices()).get(DM.external_employee_id)).toMatch(/No Ask Sunny account\.$/);
  });

  it("the accounts cannot be read: the notice still goes, and says the account couldn't be checked, never \"No account\"", async () => {
    seed([{ id: "u-dm", email: DM.email_address, status: "active" }]);
    for (const table of ["employee_access_accounts", "employee_account_links", "app_users"]) db.failing.add(table);
    const all = await notices();
    for (const id of [DM.external_employee_id, SM.external_employee_id]) {
      const body = all.get(id)!;
      expect(body, body).not.toMatch(/No Ask Sunny account/);
      expect(body).toMatch(/Couldn't check for an Ask Sunny account just now — an admin should look in Users\.$/);
    }
  });
});

describe("findAppAccounts: the planner's routes, in its order, never a name", () => {
  const row = (over: Partial<AccountRow>): AccountRow => ({
    appUserId: "u-1",
    email: null,
    status: "active",
    management: null,
    linkedExternalEmployeeId: null,
    overrideExternalEmployeeId: null,
    ...over,
  });
  const person = (id: string, email: string | null) => ({ externalEmployeeId: id, emailAddress: email });

  it("the Woven link first, then a protected account's own EmployeeID", () => {
    const found = findAppAccounts(
      [person("W-1", "a@example.com"), person("W-2", null)],
      [
        row({ appUserId: "u-a", email: "a@example.com", status: "invited" }),
        row({ appUserId: "u-b", status: "disabled", management: "woven_linked", linkedExternalEmployeeId: "W-1" }),
        row({ appUserId: "u-c", status: "active", overrideExternalEmployeeId: "W-2" }),
      ],
    );
    expect(found.get("W-1")).toEqual({ status: "disabled", linked: true });
    expect(found.get("W-2")).toEqual({ status: "active", linked: true });
  });

  it("an email match counts only with an unclassified account: never one a person marked not Woven-managed, nor one linked elsewhere", () => {
    const found = findAppAccounts(
      [person("W-1", "a@example.com"), person("W-2", "b@example.com"), person("W-3", "c@example.com")],
      [
        row({ appUserId: "u-a", email: "a@example.com", management: "not_woven_managed" }),
        row({ appUserId: "u-b", email: "b@example.com", management: "woven_linked", linkedExternalEmployeeId: "W-9" }),
        row({ appUserId: "u-c", email: "C@Example.com", status: "invited" }),
      ],
    );
    expect(found.has("W-1")).toBe(false);
    expect(found.has("W-2")).toBe(false);
    expect(found.get("W-3")).toEqual({ status: "invited", linked: false });
  });

  it("no email in Woven matches nothing; an unknown status is left out", () => {
    const found = findAppAccounts([person("W-1", null), person("W-2", "d@example.com")], [row({ email: "d@example.com", status: "pending" })]);
    expect(found.size).toBe(0);
  });
});

describe("the words", () => {
  const gone = {
    externalEmployeeId: "W-1",
    firstName: "Odessa",
    lastName: "Quarrington",
    preferredFirstName: null,
    emailAddress: null,
    employmentStatus: "terminated",
    hireDate: null,
    positionName: "District Manager",
    primaryLocationId: null,
    primaryLocationName: null,
    locations: [],
  };
  it("an unlinked account that is already off says so, with the link still to review", () => {
    expect(terminationNoticeText({ ...gone, appAccountStatus: "disabled", appAccountLinked: false }).body).toMatch(
      /Has an Ask Sunny account \(not yet linked to Woven\)\. Ask Sunny sign-in: disabled\.$/,
    );
  });
});
