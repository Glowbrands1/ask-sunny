import { createClient } from "@supabase/supabase-js";
import { afterEach, describe, expect, it, vi } from "vitest";

import { fetchWithRefusalRetry } from "./retry-fetch";
import { __setSupabaseAdmin, getSupabaseAdmin } from "./server";

/**
 * 30 Dec 2026, the ops alert: "The scheduled new-hire invitation run ended off (new_hire_invites_failed). New hires it
 * did not reach have no sign-in yet." One of its parallel reads had been answered 401 PGRST303.
 */
const refused = (header = true) =>
  new Response(JSON.stringify({ code: "PGRST303", message: "JWT issued at future", details: null, hint: null }), {
    status: 401,
    headers: { "content-type": "application/json", ...(header ? { "proxy-status": "PostgREST; error=PGRST303" } : {}) },
  });
const rows = () => new Response(JSON.stringify([{ id: "1" }]), { status: 200, headers: { "content-type": "application/json" } });
const client = (send: typeof fetch, wait = vi.fn(async () => undefined)) => ({
  wait,
  db: createClient("https://example.supabase.co", "sb_secret_example", { auth: { persistSession: false }, global: { fetch: fetchWithRefusalRetry(send, wait) } }),
});

describe("a read refused with PGRST303", () => {
  it.each([true, false])("is asked again and answers (named in the header: %s)", async (header) => {
    const send = vi.fn<typeof fetch>().mockResolvedValueOnce(refused(header)).mockResolvedValueOnce(rows());
    const { db } = client(send);
    const { data, error } = await db.from("employee_access_runs").select("id");
    expect(error).toBeNull();
    expect(data).toEqual([{ id: "1" }]);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("a write is sent again with the same body", async () => {
    const send = vi.fn<typeof fetch>().mockResolvedValueOnce(refused()).mockResolvedValueOnce(rows());
    const { db } = client(send);
    await db.from("notes").insert({ text: "once" });
    expect(send.mock.calls[1][1]?.body).toBe(send.mock.calls[0][1]?.body);
    expect(send.mock.calls[1][1]?.body).toContain("once");
  });

  it("is given up after two more tries, with the refusal still readable", async () => {
    const send = vi.fn<typeof fetch>().mockImplementation(async () => refused());
    const { db, wait } = client(send);
    const { error } = await db.from("salons").select("id");
    expect(error?.code).toBe("PGRST303");
    expect(send).toHaveBeenCalledTimes(3);
    expect(wait).toHaveBeenCalledTimes(2);
  });
});

describe("every other answer comes back as it was, asked once", () => {
  it.each([
    [401, "PGRST301"],
    [403, "42501"],
    [500, "XX000"],
  ])("%s %s", async (status, code) => {
    const send = vi.fn<typeof fetch>().mockImplementation(async () => new Response(JSON.stringify({ code, message: "no" }), { status }));
    const { error } = await client(send).db.from("salons").select("id");
    expect(error?.code).toBe(code);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("sign-in and storage calls are never repeated", async () => {
    const send = vi.fn<typeof fetch>().mockImplementation(async () => refused());
    await fetchWithRefusalRetry(send, async () => undefined)("https://example.supabase.co/auth/v1/admin/users", { method: "POST", body: "{}" });
    expect(send).toHaveBeenCalledTimes(1);
  });
});

describe("the app's own server client", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    __setSupabaseAdmin(null);
  });

  it("asks again, so one refused read no longer ends the hourly run", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("SUPABASE_SECRET_KEY", "sb_secret_example");
    const send = vi.fn<typeof fetch>().mockResolvedValueOnce(refused()).mockResolvedValueOnce(rows());
    vi.stubGlobal("fetch", send);
    __setSupabaseAdmin(null);
    const { error } = await getSupabaseAdmin().from("employee_access_runs").select("counts");
    expect(error).toBeNull();
    expect(send).toHaveBeenCalledTimes(2);
  });
});
