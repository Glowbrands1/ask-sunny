import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AccessScope } from "@/types";

/**
 * Madeline, 25 Dec 2026: "Marissa and I need to be able to manage users and districts ourselves ... Assign and change their
 * district, stores and teams"; 28 Dec: only data moving forward, and nothing changes in Woven. People are invented.
 */
type Row = Record<string, string | null>;
const db = vi.hoisted(() => ({ today: "2027-02-10", rows: [] as Record<string, string | null>[], fail: false, missing: false, account: null as { email: string; display_name: string } | null }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/config/server-env", async (original) => ({ ...(await original<object>()), supabaseSecretKeyConfigured: () => true }));
vi.mock("@/lib/business-date", async (original) => ({ ...(await original<object>()), businessToday: () => db.today }));
vi.mock("@/lib/supabase/server", () => ({
  getSupabaseAdmin: () => ({
    from: (table: string) => {
      const lists: Record<string, unknown[]> = {
        employee_access_preview: [{ employee_id: "e1", mapped_primary_salon_number: "0410" }],
        employee_location_affiliations: [{ woven_location_id: "w1", expires_on: null }],
        woven_location_map: [{ salon_id: "s1" }],
        salons: [{ salon_number: "0463" }],
      };
      const answer = () => {
        if (table !== "district_changes") return { data: lists[table] ?? [], error: null };
        if (db.missing) return { data: null, error: { code: "PGRST205" } };
        return db.fail ? { data: null, error: { code: "08006" } } : { data: db.rows.filter((r) => !r.cancelled_at), error: null };
      };
      const builder = {
        select: () => builder, eq: () => builder, in: () => builder, is: () => builder, order: () => builder,
        limit: async () => answer(),
        maybeSingle: async () => ({ data: table === "app_users" ? db.account : null, error: null }),
        then: (done: (value: unknown) => void) => done(answer()),
      };
      return builder;
    },
    rpc: async (name: string, args: { p_changes: Row[]; p_id: string; p_today: string; p_by: string }) => {
      if (name === "save_district_changes") {
        for (const c of args.p_changes) db.rows.push({ ...c, id: `c${db.rows.length + 1}`, created_at: `2027-01-01T00:00:${String(db.rows.length).padStart(2, "0")}Z`, created_by: args.p_by, cancelled_at: null });
        return { data: null, error: null };
      }
      const row = db.rows.find((r) => r.id === args.p_id && !r.cancelled_at && r.effective! > args.p_today);
      if (row) row.cancelled_at = "x";
      return { data: !!row, error: null };
    },
  }),
}));

const { PRODUCTION_DISTRICTS, PRODUCTION_SALONS, salonByNumber } = await import("@/data/salons");
const { changeDistricts, districtBoard } = await import("./hub.server");
const { isManager } = await import("./changes");
const { ensureDistrictsLoaded, loadDistrictsForIngest, __resetDistrictStore } = await import("./store");
const { correctedDistrictLabel, correctedDistrictLabelByStoreName } = await import("@/lib/reporting/district-overrides");
const { salonsFor } = await import("@/features/l10/lib/config");
const { resolveFormsVisibility } = await import("@/lib/forms/forms-visibility");
const { decidePositionChanges } = await import("@/lib/admin/position-sync");

const CHECKED_IN = JSON.stringify([PRODUCTION_SALONS, PRODUCTION_DISTRICTS]);
const GLOBAL: AccessScope = { level: "global", primaryAreaId: null, alsoCoversAreaIds: [] };
const user = (id: string, displayName: string, role = "district_manager", scope = GLOBAL) => ({ id, email: `${displayName.replace(" ", ".")}@example.com`.toLowerCase(), displayName, role, status: "active", scope }) as never;
const USERS = [user("quill", "Quill Marlowe"), user("one", "Cher"), user("director", "Dale Rivers", "salon_director")];
const ACTOR = { id: "a", email: "admin@example.com", role: "admin", scope: GLOBAL } as never;
const move = (locationIds: string[], district: string, effective = "2027-03-01", managerId: string | null = null) => changeDistricts({ action: "district_move", locationIds, district, effective, managerId }, ACTOR, USERS);
const runBy = (district: string, managerId: string | null, effective = "2027-03-01") => changeDistricts({ action: "district_manager", district, managerId, effective }, ACTOR, USERS);
const on = async (day: string) => {
  db.today = day;
  __resetDistrictStore();
  await ensureDistrictsLoaded();
};
const formsOf = async (name: string) => {
  db.account = { email: "x@example.com", display_name: name };
  const seen = await resolveFormsVisibility({ subject: "u1", role: "district_manager", scope: GLOBAL });
  return [seen.primaryAreaId, ...seen.alsoCoversAreaIds];
};

beforeEach(() => {
  Object.assign(db, { today: "2027-02-10", rows: [], fail: false, missing: false });
  __resetDistrictStore();
});
afterEach(() => __resetDistrictStore());

describe("Assign and change their district", () => {
  it("nothing saved, or no table yet: exactly the checked-in districts", async () => {
    await on("2027-02-10");
    db.missing = true;
    await on("2027-02-10");
    expect(JSON.stringify([PRODUCTION_SALONS, PRODUCTION_DISTRICTS])).toBe(CHECKED_IN);
    expect(await districtBoard()).toBeNull();
    await expect(move(["loc-0307"], "Omaha NE")).rejects.toThrow("not been run");
  });

  it("a salon moves on its first day, not before, everywhere the roster is read; taking it back restores it", async () => {
    await move(["loc-0307"], "omaha ne");
    await on("2027-02-28");
    expect(salonByNumber("0307")!.districtName).toBe("NE Central");
    await on("2027-03-01");
    expect(salonByNumber("0307")).toMatchObject({ districtId: "dist-omaha-ne", districtName: "Omaha NE" });
    db.rows = [];
    await on("2027-03-01");
    expect(JSON.stringify([PRODUCTION_SALONS, PRODUCTION_DISTRICTS])).toBe(CHECKED_IN);
  });

  it("only data moving forward: a report keeps the district of its own period, whatever the workbook says", async () => {
    await move(["loc-0307"], "Omaha NE");
    await loadDistrictsForIngest();
    expect(correctedDistrictLabel("0307", "Omaha NE", "2027-02-28")).toBe("NE Central");
    expect(correctedDistrictLabel("0307", "NE Central", "2027-03-07")).toBe("Omaha NE");
    expect(correctedDistrictLabelByStoreName("NE Grand Island", "NE Central", "2027-03-31")).toBe("Omaha NE");
    expect(correctedDistrictLabel("0309", "NE Central", "2027-03-31")).toBe("NE Central");
    // Moved in March then April; with March cancelled, February is still the district it was really in.
    await move(["loc-0307"], "Kansas City", "2027-04-01");
    await changeDistricts({ action: "district_cancel", id: "c1" }, ACTOR, USERS);
    expect(["2027-02-28", "2027-03-31", "2027-04-30"].map((end) => correctedDistrictLabel("0307", "x", end))).toEqual(["NE Central", "NE Central", "Kansas City"]);
    // A salon whose earlier move is in the code keeps that history too.
    await move(["loc-0495"], "Kansas City");
    expect(["2026-12-31", "2027-01-31", "2027-03-31"].map((end) => correctedDistrictLabel("0495", "x", end))).toEqual(["Omaha NE", "St Joseph", "Kansas City"]);
  });

  it("an import stops rather than store old districts when the changes cannot be read; a page keeps what it had", async () => {
    await move(["loc-0307"], "Omaha NE", "2027-02-01");
    db.fail = true;
    await expect(loadDistrictsForIngest()).rejects.toThrow();
    await ensureDistrictsLoaded(Date.now() + 60_000);
    expect(salonByNumber("0307")!.districtName).toBe("Omaha NE");
  });

  it("a new district with its manager; a district with no salon left is gone", async () => {
    await move(["loc-0307", "loc-0309", "loc-0462"], "Tri Cities", "2027-02-01", "quill");
    expect(PRODUCTION_DISTRICTS.map((d) => d.name)).not.toContain("NE Central");
    expect(PRODUCTION_DISTRICTS.find((d) => d.id === "dist-tri-cities")).toMatchObject({ name: "Tri Cities", manager: "Marlowe, Quill" });
    expect((await districtBoard())!.districts.find((d) => d.name === "Tri Cities")).toEqual({ name: "Tri Cities", manager: "Quill Marlowe", locationIds: ["loc-0307", "loc-0309", "loc-0462"] });
  });

  it("a change that has not started can be cancelled; one that has cannot", async () => {
    await move(["loc-0307"], "Omaha NE");
    await move(["loc-0309"], "Omaha NE", "2027-02-01");
    const board = (await districtBoard())!;
    expect(board.changes.map((c) => [c.locationId, c.from, c.to, c.started])).toEqual([["loc-0307", "NE Central", "Omaha NE", false], ["loc-0309", "NE Central", "Omaha NE", true]]);
    await changeDistricts({ action: "district_cancel", id: "c1" }, ACTOR, USERS);
    await expect(changeDistricts({ action: "district_cancel", id: "c2" }, ACTOR, USERS)).rejects.toThrow("already started");
    expect((await districtBoard())!.changes).toHaveLength(1);
  });

  it("refuses a first day before this month, an unknown salon, no change, and an admin who covers only some areas", async () => {
    for (const [ids, day] of [[["loc-0307"], "2027-01-31"], [["loc-0307"], "2027-02-30"], [["loc-9999"], "2027-03-01"], [["loc-0313"], "2027-03-01"]] as const) await expect(move([...ids], "Omaha NE", day)).rejects.toThrow();
    await expect(runBy("Omaha NE", "one")).rejects.toThrow("first and last name");
    await expect(changeDistricts({ action: "district_cancel", id: "c1" }, { ...(ACTOR as object), scope: { level: "district", primaryAreaId: "dist-omaha-ne", alsoCoversAreaIds: [] } } as never, USERS)).rejects.toThrow("only some areas");
    expect(db.rows).toEqual([]);
  });
});

describe("updated on reporting, L10 scorecard, etc.", () => {
  it("a salon shows on the SD L10 its scorecard rows are on, and is not offered again where it left", async () => {
    const rows = (...names: string[]) => names.map((name) => ({ metric: `${name} · PPTA` }));
    const names = (key: string, on: ReturnType<typeof rows>) => salonsFor(key, on).map((s) => s.name);
    expect(names("stc-sd-one", [])).toEqual(["Manhattan", "Grand Island", "Kearney"]);
    expect(names("stc-sd-two", rows("Omaha Maple", "Kearney"))).toContain("Kearney");
    await move(["loc-0309"], "Omaha NE", "2027-02-01");
    expect(names("stc-sd-one", rows("Manhattan"))).toEqual(["Manhattan", "Grand Island"]);
    // Moved, but its rows are still here: they keep showing until they are moved too.
    expect(names("stc-sd-one", rows("Kearney"))).toContain("Kearney");
  });
});

describe("override what is not right in Woven", () => {
  it("who runs a district decides whose forms they see, though Woven still lists the old person there", async () => {
    // Woven lists 0463 (Kansas City) for whoever this is.
    const before = PRODUCTION_DISTRICTS.find((d) => d.name === "Kansas City")!.manager!.split(", ").reverse().join(" ");
    await runBy("Kansas City", "quill");
    await on("2027-02-28");
    expect(await formsOf(before)).toContain("loc-0463");
    expect(await formsOf("Quill Marlowe")).not.toContain("loc-0468");
    await on("2027-03-01");
    expect(await formsOf(before)).toEqual(["loc-0410"]);
    expect(await formsOf("Quill Marlowe")).toEqual(expect.arrayContaining(["loc-0463", "loc-0468", "loc-0476"]));
  });

  it("one person can run two districts", async () => {
    await runBy("Kansas City", "quill", "2027-02-01");
    await runBy("NE Central", "quill", "2027-02-01");
    expect(await formsOf("Quill Marlowe")).toEqual(expect.arrayContaining(["loc-0463", "loc-0309"]));
  });

  it("says when the person chosen has a role that would not show them the district", async () => {
    expect(await runBy("NE Central", "director")).toEqual([expect.stringContaining("Dale Rivers")]);
    expect(await runBy("NE Central", "quill")).toEqual([]);
  });

  it("the nightly Woven sync leaves an account set by hand alone, and still changes the others", () => {
    const row = (appUserId: string) => ({ externalEmployeeId: appUserId, employeeName: "N", wovenStatus: "active", proposedRole: "salon_director", proposedPrimaryAreaId: "loc-0307", account: { appUserId, via: "link", management: "woven_linked", isProtected: false, status: "active", role: "district_manager", scopeLevel: "global", primaryAreaId: null, linkMethod: "manual" } }) as never;
    const { changes, skipped } = decidePositionChanges([row("hand"), row("other")], new Map(), new Set(["hand"]));
    expect(changes.map((c) => c.appUserId)).toEqual(["other"]);
    expect(skipped).toEqual([{ appUserId: "hand", reason: "set_by_hand" }]);
  });
});

describe("who a district's manager is", () => {
  it("whole names only: a name inside another name is someone else", () => {
    expect(isManager("Smith, Ann", "joann.smithson@example.com", "Joann Smithson")).toBe(false);
    expect(isManager("Smith, Ann", "x@example.com", "Annette Smith")).toBe(false);
    for (const [email, name] of [["Ann.Smith@example.com", "Ann"], ["annsmith@example.com", null], ["x@example.com", "Ann Lee Smith"], ["ann.smith2@example.com", null]] as const) expect(isManager("Smith, Ann", email, name)).toBe(true);
    expect(isManager("O'Neil-Ray, Ann", "x@example.com", "Ann ONeil Ray")).toBe(true);
  });

  it("two accounts with one name: neither is given the district", async () => {
    const twice = [...USERS, user("quill2", "Quill Marlowe")];
    const district = "NE Central";
    await expect(changeDistricts({ action: "district_manager", district, managerId: "quill", effective: db.today }, ACTOR, twice)).rejects.toThrow("also named Quill Marlowe");
    expect(db.rows).toEqual([]);
  });
});
