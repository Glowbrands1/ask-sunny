import { describe, expect, it, vi } from "vitest";

/*
 * Pau's live backfill, 18 Dec 2026: "2 salons didn't finish linking: 231
 * Liberty stayed at 86 of 108; 409 St Joseph went from 90 of 116 to 90 of 510
 * (no new linked reviews added)". The 394 and 450 new reviews were filed, then
 * looking their ids up in one request failed ("look up filed reviews failed").
 */
const calls: string[][] = [];
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({
  getSupabaseAdmin: () => ({
    from: () => {
      const query = {
        select: () => query,
        eq: () => query,
        in: (_column: string, ids: string[]) => {
          calls.push(ids);
          if (ids.length > 100) return Promise.resolve({ data: null, error: { code: "URI_TOO_LONG" } });
          return Promise.resolve({ data: ids.map((id) => ({ id: `row-${id}`, external_review_id: id })), error: null });
        },
      };
      return query;
    },
  }),
}));

import { createSupabaseStore, LOOKUP_BATCH } from "./store";

describe("lookupIdsByExternalId", () => {
  it("409: looks up 394 newly filed reviews in batches and finds every one", async () => {
    calls.length = 0;
    const ids = Array.from({ length: 394 }, (_, i) => `GBPREVIEW${String(i).padStart(4, "0")}`);
    const map = await createSupabaseStore().lookupIdsByExternalId("loc-409", ids);
    expect(map.size).toBe(394);
    expect(map.get("GBPREVIEW0393")).toBe("row-GBPREVIEW0393");
    expect(calls.every((c) => c.length <= LOOKUP_BATCH)).toBe(true);
    expect(calls).toHaveLength(4);
  });

  it("asks nothing for no ids", async () => {
    calls.length = 0;
    expect((await createSupabaseStore().lookupIdsByExternalId("loc-409", [])).size).toBe(0);
    expect(calls).toEqual([]);
  });
});
