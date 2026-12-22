import { describe, expect, it, vi } from "vitest";

import { retryRefusedFetch } from "./retry-refused-fetch";

/** Pau, 22 Dec 2026: the new-hire invitation run failed 3 times in a day because one read of ten was answered 401. */
const REST = "https://project.supabase.co/rest/v1/employee_access_accounts?select=*";
const answers = (...statuses: number[]) => vi.fn(async () => new Response("[]", { status: statuses.shift() ?? 200 }));
const noWait = async () => undefined;

describe("retryRefusedFetch", () => {
  it("asks again when the database API refuses the key once, for a read and a write", async () => {
    for (const init of [undefined, { method: "POST", body: "{}" }]) {
      const send = answers(401, 200);
      expect((await retryRefusedFetch(send, noWait)(REST, init)).status).toBe(200);
      expect(send).toHaveBeenCalledTimes(2);
    }
  });

  it("a key that is really wrong still fails, after three tries", async () => {
    const send = answers(401, 401, 401, 200);
    expect((await retryRefusedFetch(send, noWait)(REST)).status).toBe(401);
    expect(send).toHaveBeenCalledTimes(3);
  });

  it.each([
    [REST, 200],
    [REST, 403],
    [REST, 500],
    ["https://project.supabase.co/auth/v1/user", 401],
  ])("does not repeat %s answered %i", async (url, status) => {
    const send = answers(status);
    expect((await retryRefusedFetch(send, noWait)(url)).status).toBe(status);
    expect(send).toHaveBeenCalledTimes(1);
  });
});
