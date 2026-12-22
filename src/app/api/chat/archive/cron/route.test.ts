import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const run = vi.hoisted(() => ({ next: null as unknown, calls: 0 }));
const alerts = vi.hoisted(() => [] as { kind: string; detail: string }[]);
vi.mock("@/lib/chat/archive", () => ({
  archiveInactiveChats: async () => {
    run.calls += 1;
    if (run.next instanceof Error) throw run.next;
    return run.next;
  },
}));
vi.mock("@/lib/ops/alerts", () => ({ notifyOps: async (alert: { kind: string; detail: string }) => void alerts.push(alert) }));
const { GET } = await import("./route");

const SECRET = "cron-secret-for-tests-0123456789abcdef";
const request = (secret = SECRET) => new Request("https://app.test/api/chat/archive/cron", { headers: { authorization: `Bearer ${secret}` } });

beforeEach(() => {
  run.calls = 0;
  alerts.length = 0;
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
  vi.stubEnv("SUPABASE_SECRET_KEY", "sb_secret_test");
  vi.stubEnv("CRON_SECRET", SECRET);
});
afterEach(() => vi.unstubAllEnvs());

describe("GET /api/chat/archive/cron", () => {
  it("archives, and answers a count only", async () => {
    run.next = { archived: 17, cutoff: "2026-09-23T08:26:00.000Z" };
    const response = await GET(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "archived", archived: 17, cutoff: "2026-09-23T08:26:00.000Z" });
  });

  it("does nothing without the secret", async () => {
    expect((await GET(request("wrong"))).status).toBe(401);
    expect(run.calls).toBe(0);
  });

  it("a run that threw rings the owner's bell and still fails", async () => {
    run.next = new Error("boom");
    await expect(GET(request())).rejects.toThrow("boom");
    expect(alerts[0]!.detail).toContain("chat_archive");
  });

  it("runs once a night", () => {
    const crons = (JSON.parse(readFileSync("vercel.json", "utf8")) as { crons: { path: string; schedule: string }[] }).crons;
    expect(crons.filter((cron) => cron.path === "/api/chat/archive/cron").map((cron) => cron.schedule)).toEqual([expect.stringMatching(/^\d+ 8 \* \* \*$/)]);
  });
});
