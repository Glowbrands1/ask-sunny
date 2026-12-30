import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DISTRICT_MOVES } from "@/data/district-moves";
import type { AccessScope } from "@/types";

/**
 * Madeline, 28 Dec 2026: "Sarah Cotton is no longer overseeing St Joseph in her district and needs the 3 Lincoln stores
 * added to her district." Woven still lists St Joseph for that DM and its setup is not changed, and forms visibility
 * adds every salon Woven lists, so the district change alone left her reading St Joseph's forms.
 */
const state = vi.hoisted(() => ({ today: "2027-01-04", account: null as { email: string; display_name: string } | null, accountFails: false }));

vi.mock("@/lib/business-date", () => ({ businessToday: () => state.today }));
vi.mock("@/lib/supabase/server", () => ({
  getSupabaseAdmin: () => ({
    from: (table: string) => {
      const lists: Record<string, unknown[]> = {
        employee_access_preview: [{ employee_id: "e1", mapped_primary_salon_number: "0410" }],
        employee_location_affiliations: [{ woven_location_id: "w1", expires_on: null }, { woven_location_id: "w2", expires_on: null }],
        woven_location_map: [{ salon_id: "s1" }, { salon_id: "s2" }],
        salons: [{ salon_number: "0495" }, { salon_number: "0307" }],
      };
      const builder = {
        select: () => builder, eq: () => builder, in: () => builder, is: () => builder,
        limit: async () => ({ data: lists[table] ?? [], error: null }),
        maybeSingle: async () =>
          table !== "app_users" ? { data: null, error: null } : state.accountFails ? { data: null, error: { message: "down" } } : { data: state.account, error: null },
      };
      return builder;
    },
  }),
}));

const { resolveFormsVisibility } = await import("./forms-visibility");

const move = DISTRICT_MOVES.find((entry) => entry.formerManager)!;
const [last, first] = move.formerManager!.split(", ");
const GLOBAL: AccessScope = { level: "global", primaryAreaId: null, alsoCoversAreaIds: [] };
const MOVED = `loc-${move.salonNumber}`;

const salons = async (role = "district_manager", scope = GLOBAL) => {
  const seen = await resolveFormsVisibility({ subject: "u1", role: role as never, scope });
  return [seen.primaryAreaId, ...seen.alsoCoversAreaIds];
};

beforeEach(() => {
  state.today = "2027-01-04";
  state.accountFails = false;
  state.account = { email: `${first}.${last}@example.com`, display_name: `${first} ${last}` };
});
afterEach(() => vi.clearAllMocks());

describe("Sarah Cotton is no longer overseeing St Joseph in her district and needs the 3 Lincoln stores added to her district", () => {
  it("reads the Lincoln stores, and not St Joseph though Woven lists it; Woven's other salons stay", async () => {
    const seen = await salons();
    expect(seen).toEqual(expect.arrayContaining(["loc-0310", "loc-0311", "loc-0312", "loc-0410", "loc-0307"]));
    expect(seen).not.toContain(MOVED);
  });

  it("still reads St Joseph through December", async () => {
    state.today = "2026-12-31";
    expect(await salons()).toContain(MOVED);
  });

  it("another DM Woven lists there keeps it, and so does a salon's own director", async () => {
    state.account = { email: "quill.marlowe@example.com", display_name: "Quill Marlowe" };
    expect(await salons()).toContain(MOVED);
    expect(await salons("salon_director")).toContain(MOVED);
  });

  it("an administrator can still assign it back", async () => {
    expect(await salons("district_manager", { level: "salon", primaryAreaId: MOVED, alsoCoversAreaIds: [] })).toContain(MOVED);
  });

  it("when the account cannot be read, the moved salon is left out", async () => {
    state.accountFails = true;
    expect(await salons()).not.toContain(MOVED);
  });
});
