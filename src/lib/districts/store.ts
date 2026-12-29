import "server-only";

import { businessToday } from "@/lib/business-date";
import { supabaseSecretKeyConfigured } from "@/lib/config/server-env";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import type { DistrictChange } from "./changes";
import { setDistrictChanges } from "./roster";

/**
 * The saved district changes, on the server. `ensureDistrictsLoaded()` puts them in force on the roster at most once every
 * ten seconds and is awaited wherever the saved permissions are (`src/lib/permissions/store.ts`), so every synchronous
 * read of the roster after it is current. A failed read keeps what is in memory, never throws into a request and is
 * tried again in two seconds. Until the database update is run there is no table, and the checked-in roster stands.
 */
const TTL_MS = 10_000;
const RETRY_MS = 2_000;
let loadedAt = 0;
let inflight: Promise<void> | null = null;

export const isMissingTable = (error: { code?: string } | null): boolean => error?.code === "42P01" || error?.code === "PGRST205";

/** Null when the database update has not been run. */
export async function readDistrictChanges(): Promise<DistrictChange[] | null> {
  const { data, error } = await getSupabaseAdmin()
    .from("district_changes")
    .select("id, kind, location_id, district, from_district, manager, effective, created_at, created_by")
    .is("cancelled_at", null)
    .order("effective")
    .order("created_at");
  if (isMissingTable(error)) return null;
  if (error) throw new Error("The district changes could not be read.");
  return ((data ?? []) as Record<string, string | null>[]).map((row) => ({
    id: String(row.id),
    kind: row.kind === "manager" ? "manager" : "move",
    locationId: row.location_id,
    district: String(row.district),
    fromDistrict: row.from_district,
    manager: row.manager,
    effective: String(row.effective),
    createdAt: String(row.created_at),
    createdBy: String(row.created_by),
  }));
}

async function load(): Promise<DistrictChange[] | null> {
  const changes = await readDistrictChanges();
  setDistrictChanges(changes ?? [], businessToday());
  loadedAt = Date.now();
  return changes;
}

export async function ensureDistrictsLoaded(now: number = Date.now()): Promise<void> {
  if (!supabaseSecretKeyConfigured() || now - loadedAt < TTL_MS) return;
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      await load();
    } catch {
      console.warn("[districts] could not read district_changes; keeping the districts already in force");
      loadedAt = Date.now() - TTL_MS + RETRY_MS;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

/** Read now, and throw when it cannot be: for an import that stores districts, and for saving. Null: not set up yet. */
export async function reloadDistricts(): Promise<DistrictChange[] | null> {
  return load();
}

/** Before an import works out districts: a report must not be stored under an old one because this read failed. */
export async function loadDistrictsForIngest(): Promise<void> {
  if (supabaseSecretKeyConfigured()) await load();
}

export async function insertDistrictChanges(changes: readonly Omit<DistrictChange, "id" | "createdAt" | "createdBy">[], by: string): Promise<void> {
  const { error } = await getSupabaseAdmin().rpc("save_district_changes", {
    p_changes: changes.map((c) => ({ kind: c.kind, location_id: c.locationId, district: c.district, from_district: c.fromDistrict, manager: c.manager, effective: c.effective })),
    p_by: by,
  });
  if (error) throw new Error("The district change could not be saved.");
}

/** False when it has already started, was cancelled, or is not there. */
export async function cancelDistrictChange(id: string, by: string): Promise<boolean> {
  const { data, error } = await getSupabaseAdmin().rpc("cancel_district_change", { p_id: id, p_today: businessToday(), p_by: by });
  if (error) throw new Error("The district change could not be cancelled.");
  return data === true;
}

/* ── Accounts Woven no longer moves ─────────────────────────── */

/** Accounts whose role and area were set by hand. Throws when they cannot be read, so the sync then changes nobody. */
export async function readPositionHolds(): Promise<Set<string>> {
  const { data, error } = await getSupabaseAdmin().from("woven_position_holds").select("app_user_id");
  if (isMissingTable(error)) return new Set();
  if (error) throw new Error("the accounts set by hand could not be read");
  return new Set(((data ?? []) as { app_user_id: string }[]).map((row) => row.app_user_id));
}

export async function setPositionHold(appUserId: string, held: boolean, by: string): Promise<void> {
  const table = getSupabaseAdmin().from("woven_position_holds");
  const { error } = held ? await table.upsert({ app_user_id: appUserId, held_by: by }, { onConflict: "app_user_id" }) : await table.delete().eq("app_user_id", appUserId);
  if (error && !(isMissingTable(error) && !held)) throw new Error("The Woven setting could not be saved.");
}

/** Test seam. */
export function __resetDistrictStore(): void {
  loadedAt = 0;
  inflight = null;
  setDistrictChanges([], "9999-12-31");
}
