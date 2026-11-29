import { describe, expect, it, vi } from "vitest";

/* The business zone is read when business-date.ts loads: production is Central. */
vi.hoisted(() => {
  process.env.NEXT_PUBLIC_BUSINESS_TIMEZONE = "America/Chicago";
});

import type { ManifestItem } from "../types";
import { describeWovenItem } from "./describe";

/**
 * "LAST UPDATED IN WOVEN" IS THE BUSINESS ZONE'S DAY (audit of silent failures, 28 Nov 2026, finding 13): the timestamp's
 * first ten characters are the UTC day, so a policy changed at 7 PM Central on Nov 28 read "2026-11-29" to the AI.
 */
const item = (sourceUpdatedAt: string | null) => ({ contentType: "policy", title: "Invented Policy", sourceUpdatedAt }) as unknown as ManifestItem;

describe("describeWovenItem's last-updated day", () => {
  it("7 PM Central on Nov 28 (01:00 UTC on Nov 29) is 2026-11-28", () => {
    expect(describeWovenItem(item("2026-11-29T01:00:00Z")).description).toContain("Last updated in Woven 2026-11-28.");
  });

  it("control: a morning change, a bare date and no date read as before", () => {
    expect(describeWovenItem(item("2026-11-28T15:00:00Z")).description).toContain("Last updated in Woven 2026-11-28.");
    expect(describeWovenItem(item("2026-11-28")).description).toContain("Last updated in Woven 2026-11-28.");
    expect(describeWovenItem(item(null)).description).not.toContain("Last updated");
  });
});
