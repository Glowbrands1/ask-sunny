import { readFileSync } from "node:fs";

import { afterEach, describe, expect, it, vi } from "vitest";

import { parseImportFiles } from "./import";
import {
  MAX_PUBLISH_BYTES,
  bulkOutcome,
  hubSyncConfig,
  planBulkBundles,
  publishAfterSave,
  publishAfterSaveToTargets,
  publishEverything,
  pushToOtherApp,
  syncConfig,
  syncTargets,
  type SyncBundle,
  type SyncConfig,
  type SyncTarget,
} from "./sync";
import { MAX_SYNC_BYTES, receiveSync } from "./sync-receive";

/**
 * PUBLISHING A SAVED CHANGE TO THE OTHER APP — the sending side.
 * Nothing here talks to a real app: `fetch` is a fake.
 */

const KEY = "k".repeat(32);
const cfg = { url: "https://other.example.com", key: KEY, otherAppName: "Ask Bubbles" };

const T = "11111111-1111-4111-8111-111111111111";
const L = "22222222-2222-4222-8222-222222222222";

const bundle: SyncBundle = {
  actorEmail: "ana.editor@example.com",
  tracks: [{ id: T, slug: "claude", title: "Claude Training", sort_order: 1 }],
  modules: [],
  lessons: [
    {
      id: L, track_id: T, module_id: null, slug: "lesson-1", title: "Lesson 1", summary: null,
      body_md: "Hello", week_number: null, sort_order: 1, status: "draft", published_at: null,
    },
  ],
  content_pages: [],
};

afterEach(() => vi.useRealTimers());

describe("syncConfig", () => {
  it("is off unless both the address and a long enough key are set", () => {
    expect(syncConfig({})).toBeNull();
    expect(syncConfig({ AI_TRAINING_SYNC_URL: "https://other.example.com" })).toBeNull();
    expect(syncConfig({ AI_TRAINING_SYNC_URL: "https://other.example.com", AI_TRAINING_SYNC_KEY: "short" })).toBeNull();
    expect(
      syncConfig({ AI_TRAINING_SYNC_URL: "https://other.example.com/", AI_TRAINING_SYNC_KEY: KEY, AI_TRAINING_SYNC_APP_NAME: "Ask Bubbles" }),
    ).toEqual(cfg);
  });

  it("refuses an address that is not secure, except on this computer for testing", () => {
    expect(syncConfig({ AI_TRAINING_SYNC_URL: "http://other.example.com", AI_TRAINING_SYNC_KEY: KEY })).toBeNull();
    expect(syncConfig({ AI_TRAINING_SYNC_URL: "http://localhost:3001", AI_TRAINING_SYNC_KEY: KEY })?.url).toBe("http://localhost:3001");
    expect(syncConfig({ AI_TRAINING_SYNC_URL: "http://127.0.0.1:3001", AI_TRAINING_SYNC_KEY: KEY })?.url).toBe("http://127.0.0.1:3001");
  });

  it("names the other app generically when no name is set", () => {
    expect(syncConfig({ AI_TRAINING_SYNC_URL: "https://other.example.com", AI_TRAINING_SYNC_KEY: KEY })?.otherAppName).toBe("the other app");
  });
});

describe("pushToOtherApp", () => {
  it("posts the bundle to the other app's sync address with the shared key", async () => {
    const fetchImpl = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    expect(await pushToOtherApp(bundle, cfg, fetchImpl)).toEqual({ ok: true });
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe("https://other.example.com/api/ai-training/sync");
    expect(init.method).toBe("POST");
    expect(new Headers(init.headers).get("authorization")).toBe(`Bearer ${KEY}`);
    expect(JSON.parse(String(init.body))).toEqual(bundle);
  });

  it("passes on the other app's own reason when it refuses", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ error: "another lesson in this track already uses that web address" }), { status: 409 }));
    expect(await pushToOtherApp(bundle, cfg, fetchImpl)).toEqual({ ok: false, reason: "another lesson in this track already uses that web address" });
  });

  it("falls back to the HTTP status when the refusal has no reason", async () => {
    const fetchImpl = vi.fn(async () => new Response("nope", { status: 502 }));
    expect(await pushToOtherApp(bundle, cfg, fetchImpl)).toEqual({ ok: false, reason: "HTTP 502" });
  });

  it("says the other app could not be reached when the network fails", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    expect(await pushToOtherApp(bundle, cfg, fetchImpl)).toEqual({ ok: false, reason: "it could not be reached" });
  });

  it("gives up after 10 seconds instead of holding the editor's save", async () => {
    vi.useFakeTimers();
    const fetchImpl = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => reject(new DOMException("timed out", "TimeoutError")));
        }),
    );
    const pending = pushToOtherApp(bundle, cfg, fetchImpl);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await pending).toEqual({ ok: false, reason: "it could not be reached" });
  });
});

describe("the bundle's shape", () => {
  it("is exactly what the importer reads, including a lesson in no module", () => {
    const parsed = parseImportFiles([{ name: "sync.json", text: JSON.stringify(bundle) }]);
    expect(parsed.problems).toEqual([]);
    expect(parsed.tracks).toHaveLength(1);
    expect(parsed.modules).toHaveLength(0);
    expect(parsed.lessons[0]).toMatchObject({ id: L, module_id: null, status: "draft" });
  });
});

describe("publishAfterSave — runs after the editor's own save has succeeded", () => {
  const rows = { tracks: bundle.tracks, modules: [], lessons: bundle.lessons, content_pages: [] };
  const load = vi.fn(async () => rows);

  it("does nothing when the box was not ticked", async () => {
    const push = vi.fn();
    expect(await publishAfterSave({ publish: false, cfg, actorEmail: "a@example.com", load, push })).toBeUndefined();
    expect(push).not.toHaveBeenCalled();
  });

  it("does nothing when sync is not set up in this app", async () => {
    const push = vi.fn();
    expect(await publishAfterSave({ publish: true, cfg: null, actorEmail: "a@example.com", load, push })).toBeUndefined();
    expect(push).not.toHaveBeenCalled();
  });

  it("sends the saved rows with the editor's email and reports nothing when it worked", async () => {
    const push = vi.fn(async () => ({ ok: true as const }));
    expect(await publishAfterSave({ publish: true, cfg, actorEmail: "ana.editor@example.com", load, push })).toBeUndefined();
    expect(push).toHaveBeenCalledWith({ actorEmail: "ana.editor@example.com", ...rows }, cfg);
  });

  it("turns a failure into a warning, never an error, so the local save still counts", async () => {
    const push = vi.fn(async () => ({ ok: false as const, reason: "it could not be reached" }));
    expect(await publishAfterSave({ publish: true, cfg, actorEmail: "a@example.com", load, push })).toBe(
      "Saved here, but not published to Ask Bubbles: it could not be reached",
    );
  });

  it("warns, rather than throws, when the saved rows cannot be read back", async () => {
    const push = vi.fn();
    const broken = vi.fn(async () => {
      throw new Error("db down");
    });
    expect(await publishAfterSave({ publish: true, cfg, actorEmail: "a@example.com", load: broken, push })).toBe(
      "Saved here, but not published to Ask Bubbles: the saved change could not be read back",
    );
    expect(push).not.toHaveBeenCalled();
  });
});

/* ---------------- the Leadership Hub: a second, independent target ---------------- */

const HUB_KEY = "h".repeat(32);
const SIBLING = { AI_TRAINING_SYNC_URL: "https://other.example.com", AI_TRAINING_SYNC_KEY: KEY, AI_TRAINING_SYNC_APP_NAME: "Ask Bubbles" };
const HUB = { AI_TRAINING_HUB_SYNC_URL: "https://hub.example.com/", AI_TRAINING_HUB_SYNC_KEY: HUB_KEY };

describe("hubSyncConfig and syncTargets", () => {
  it("is off unless both the Hub's address and a long enough key are set", () => {
    expect(hubSyncConfig({})).toBeNull();
    expect(hubSyncConfig({ AI_TRAINING_HUB_SYNC_URL: "https://hub.example.com" })).toBeNull();
    expect(hubSyncConfig({ AI_TRAINING_HUB_SYNC_KEY: HUB_KEY })).toBeNull();
    expect(hubSyncConfig({ ...HUB, AI_TRAINING_HUB_SYNC_KEY: "h".repeat(23) })).toBeNull();
    expect(hubSyncConfig(HUB)).toEqual({ url: "https://hub.example.com", key: HUB_KEY, otherAppName: "Leadership Hub" });
  });

  it("refuses an insecure Hub address, except on this computer for testing", () => {
    expect(hubSyncConfig({ ...HUB, AI_TRAINING_HUB_SYNC_URL: "http://hub.example.com" })).toBeNull();
    expect(hubSyncConfig({ ...HUB, AI_TRAINING_HUB_SYNC_URL: "http://localhost:3002" })?.url).toBe("http://localhost:3002");
  });

  it("refuses a Hub key that is the sibling's key", () => {
    expect(hubSyncConfig({ ...SIBLING, ...HUB, AI_TRAINING_HUB_SYNC_KEY: KEY })).toBeNull();
    expect(syncConfig({ ...SIBLING, ...HUB, AI_TRAINING_HUB_SYNC_KEY: KEY })?.key).toBe(KEY);
  });

  it("lists each target that is set up, independently of the other", () => {
    expect(syncTargets({})).toEqual([]);
    expect(syncTargets(SIBLING).map((t) => t.id)).toEqual(["other"]);
    expect(syncTargets(HUB).map((t) => [t.id, t.otherAppName])).toEqual([["hub", "Leadership Hub"]]);
    expect(syncTargets({ ...SIBLING, ...HUB }).map((t) => [t.id, t.otherAppName, t.url])).toEqual([
      ["other", "Ask Bubbles", "https://other.example.com"],
      ["hub", "Leadership Hub", "https://hub.example.com"],
    ]);
  });

  it("leaves the sibling exactly as it was: the Hub's settings never change syncConfig", () => {
    expect(syncConfig({ ...SIBLING, ...HUB })).toEqual(cfg);
    expect(syncConfig(HUB)).toBeNull();
  });
});

describe("this app's own receiver and the Hub's key", () => {
  const env = { ...SIBLING, ...HUB };
  const deps = () => ({
    config: syncConfig(env),
    editors: ["ana.editor@example.com"],
    importRows: vi.fn(async (_t: string, rows: unknown[]) => rows.length),
    addMissingTracks: vi.fn(async (rows: unknown[]) => rows.length),
    findClash: vi.fn(async () => null),
  });
  const req = (key: string) => ({
    headers: new Headers({ authorization: `Bearer ${key}` }),
    text: async () => JSON.stringify(bundle),
  });

  it("refuses the Hub's key", async () => {
    const d = deps();
    expect(await receiveSync(req(HUB_KEY), d)).toEqual({ status: 401, body: { error: "the sync key was not accepted" } });
    expect(d.importRows).not.toHaveBeenCalled();
  });

  it("still accepts the sibling's key", async () => {
    expect((await receiveSync(req(KEY), deps())).status).toBe(200);
  });

  it("is still configured from syncConfig alone", () => {
    const route = readFileSync("src/app/api/ai-training/sync/route.ts", "utf8");
    expect(route).toContain("config: syncConfig(),");
    expect(route).not.toMatch(/hubSyncConfig|syncTargets|AI_TRAINING_HUB/);
  });
});

describe("publishAfterSaveToTargets — each ticked target on its own", () => {
  const other: SyncTarget = { ...cfg, id: "other" };
  const hub: SyncTarget = { url: "https://hub.example.com", key: HUB_KEY, otherAppName: "Leadership Hub", id: "hub" };
  const rows = { tracks: bundle.tracks, modules: [], lessons: bundle.lessons, content_pages: [] };

  it("does nothing when no box is ticked, or a ticked target is not set up", async () => {
    const push = vi.fn();
    const load = vi.fn(async () => rows);
    expect(await publishAfterSaveToTargets({ asked: {}, targets: [other, hub], actorEmail: "a@example.com", load, push })).toBeUndefined();
    expect(await publishAfterSaveToTargets({ asked: { hub: true }, targets: [other], actorEmail: "a@example.com", load, push })).toBeUndefined();
    expect(push).not.toHaveBeenCalled();
    expect(load).not.toHaveBeenCalled();
  });

  it("sends only to the target that was ticked", async () => {
    const push = vi.fn(async () => ({ ok: true as const }));
    const load = vi.fn(async () => rows);
    expect(await publishAfterSaveToTargets({ asked: { other: false, hub: true }, targets: [other, hub], actorEmail: "a@example.com", load, push })).toBeUndefined();
    expect(push).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith({ actorEmail: "a@example.com", ...rows }, hub);
  });

  it("reads the saved rows once and sends them to both", async () => {
    const push = vi.fn(async () => ({ ok: true as const }));
    const load = vi.fn(async () => rows);
    await publishAfterSaveToTargets({ asked: { other: true, hub: true }, targets: [other, hub], actorEmail: "a@example.com", load, push });
    expect(load).toHaveBeenCalledTimes(1);
    expect(push.mock.calls.map((c) => (c as unknown as [SyncBundle, SyncConfig])[1].otherAppName)).toEqual(["Ask Bubbles", "Leadership Hub"]);
  });

  it("still publishes to the Hub when the other app fails, and says which one failed", async () => {
    const push = vi.fn(async (_b: SyncBundle, c: SyncConfig) =>
      c.otherAppName === "Ask Bubbles" ? { ok: false as const, reason: "it could not be reached" } : { ok: true as const },
    );
    const warning = await publishAfterSaveToTargets({ asked: { other: true, hub: true }, targets: [other, hub], actorEmail: "a@example.com", load: async () => rows, push });
    expect(warning).toBe("Saved here, but not published to Ask Bubbles: it could not be reached");
    expect(push).toHaveBeenCalledTimes(2);
  });

  it("reports each failing target on its own line", async () => {
    const push = vi.fn(async (_b: SyncBundle, c: SyncConfig) => ({ ok: false as const, reason: c.otherAppName === "Leadership Hub" ? "you are not on its AI Training editor list" : "HTTP 502" }));
    const warning = await publishAfterSaveToTargets({ asked: { other: true, hub: true }, targets: [other, hub], actorEmail: "a@example.com", load: async () => rows, push });
    expect(warning?.split("\n")).toEqual([
      "Saved here, but not published to Ask Bubbles: HTTP 502",
      "Saved here, but not published to Leadership Hub: you are not on its AI Training editor list",
    ]);
  });

  it("warns for every ticked target when the saved rows cannot be read back", async () => {
    const push = vi.fn();
    const warning = await publishAfterSaveToTargets({
      asked: { other: true, hub: true },
      targets: [other, hub],
      actorEmail: "a@example.com",
      load: async () => {
        throw new Error("db down");
      },
      push,
    });
    expect(warning?.split("\n")).toEqual([
      "Saved here, but not published to Ask Bubbles: the saved change could not be read back",
      "Saved here, but not published to Leadership Hub: the saved change could not be read back",
    ]);
    expect(push).not.toHaveBeenCalled();
  });
});

describe("publishing everything to the Hub", () => {
  const id = (prefix: string, n: number) => `${prefix}${String(n).padStart(7, "0")}-1111-4111-8111-111111111111`;
  const tracks = [0, 1].map((n) => ({ id: id("a", n), slug: `track-${n}`, title: `Track ${n}`, sort_order: n }));
  const modules = [0, 1, 2].map((n) => ({ id: id("b", n), track_id: tracks[n % 2].id, slug: `module-${n}`, title: `Module ${n}`, sort_order: n, admin_only: false }));
  // 60 lessons of ~40 KB each: about 2.4 MB in all, so several requests.
  const lessons = Array.from({ length: 60 }, (_, n) => ({
    id: id("c", n), track_id: tracks[n % 2].id, module_id: n % 5 === 0 ? null : modules[n % 3].id, slug: `lesson-${n}`, title: `Lesson ${n}`,
    summary: null, body_md: `é${"x".repeat(40_000)}`, week_number: null, sort_order: n, status: n % 4 === 0 ? "draft" : "published", published_at: null,
  }));
  const content_pages = [{ key: "announcement", title: "Announcement", body_md: "Hello" }];
  const rows = { tracks, modules, lessons, content_pages };
  const size = (b: SyncBundle) => Buffer.byteLength(JSON.stringify(b), "utf8");

  it("keeps every request under 800 KB, inside the receiver's limit", () => {
    const plan = planBulkBundles(rows, "ana.editor@example.com");
    expect(plan.length).toBeGreaterThan(3);
    for (const b of plan) {
      expect(size(b)).toBeLessThanOrEqual(MAX_PUBLISH_BYTES);
      expect(size(b)).toBeLessThan(MAX_SYNC_BYTES);
    }
  });

  it("sends the tracks, modules and pages first, then the lessons, each batch with its own tracks and modules", () => {
    const plan = planBulkBundles(rows, "ana.editor@example.com");
    expect(plan[0]).toMatchObject({ tracks, modules, content_pages, lessons: [] });
    for (const b of plan.slice(1)) {
      expect(b.lessons.length).toBeGreaterThan(0);
      expect(b.content_pages).toEqual([]);
      for (const l of b.lessons) {
        expect(b.tracks.map((t) => t.id)).toContain(l.track_id);
        if (l.module_id) expect(b.modules.map((m) => m.id)).toContain(l.module_id);
      }
      expect(new Set(b.tracks.map((t) => t.id)).size).toBe(b.tracks.length);
      expect(new Set(b.modules.map((m) => m.id)).size).toBe(b.modules.length);
    }
  });

  it("sends every lesson exactly once, drafts included and in order, with the editor's email on every request", () => {
    const plan = planBulkBundles(rows, "ana.editor@example.com");
    expect(plan.flatMap((b) => b.lessons)).toEqual(lessons);
    expect(plan.every((b) => b.actorEmail === "ana.editor@example.com")).toBe(true);
    expect(plan.flatMap((b) => b.lessons).filter((l) => l.status === "draft")).toHaveLength(15);
  });

  it("is what the receiver's importer reads, request by request", () => {
    for (const b of planBulkBundles(rows, "ana.editor@example.com")) {
      expect(parseImportFiles([{ name: "sync.json", text: JSON.stringify(b) }]).problems).toEqual([]);
    }
  });

  it("splits by the size it is given", () => {
    const small = planBulkBundles(rows, "a@example.com", 100_000);
    expect(small.every((b) => size(b) <= 100_000)).toBe(true);
    expect(small.flatMap((b) => b.lessons)).toHaveLength(60);
  });

  it("sends nothing when there is nothing", () => {
    expect(planBulkBundles({ tracks: [], modules: [], lessons: [], content_pages: [] }, "a@example.com")).toEqual([]);
  });

  it("sends the requests in order and counts the lessons", async () => {
    const push = vi.fn(async () => ({ ok: true as const }));
    const hub = { url: "https://hub.example.com", key: HUB_KEY, otherAppName: "Leadership Hub" };
    expect(await publishEverything({ rows, actorEmail: "a@example.com", cfg: hub, push })).toEqual({ ok: true, lessons: 60 });
    const sent = push.mock.calls.map((c) => (c as unknown as [SyncBundle])[0]);
    expect(sent[0].lessons).toEqual([]);
    expect(sent.flatMap((b) => b.lessons)).toEqual(lessons);
    expect(push.mock.calls.every((c) => (c as unknown as [SyncBundle, SyncConfig])[1] === hub)).toBe(true);
  });

  it("stops at the first refusal, with the Hub's own reason and how many lessons went", async () => {
    let calls = 0;
    const push = vi.fn(async () => (++calls === 3 ? { ok: false as const, reason: "you are not on its AI Training editor list" } : { ok: true as const }));
    const hub = { url: "https://hub.example.com", key: HUB_KEY, otherAppName: "Leadership Hub" };
    const plan = planBulkBundles(rows, "a@example.com");
    const result = await publishEverything({ rows, actorEmail: "a@example.com", cfg: hub, push });
    expect(result).toEqual({ ok: false, lessons: plan[1].lessons.length, reason: "you are not on its AI Training editor list" });
    expect(push).toHaveBeenCalledTimes(3);
  });

  it("says what happened in plain words", () => {
    expect(bulkOutcome({ ok: true, lessons: 42 }, "Leadership Hub")).toBe("Published 42 lessons to Leadership Hub.");
    expect(bulkOutcome({ ok: true, lessons: 1 }, "Leadership Hub")).toBe("Published 1 lesson to Leadership Hub.");
    expect(bulkOutcome({ ok: false, lessons: 0, reason: "it could not be reached" }, "Leadership Hub")).toBe(
      "Not published to Leadership Hub: it could not be reached",
    );
    expect(bulkOutcome({ ok: false, lessons: 20, reason: "HTTP 500" }, "Leadership Hub")).toBe("Stopped after publishing 20 lessons to Leadership Hub: HTTP 500");
  });
});
