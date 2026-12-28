import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { slugify as appSlugify } from "../../src/lib/ai-training/catalog.ts";
import { hubIds, parseCourseFile, planCourseSync, slugify, uuidV5 } from "./files.mjs";
import { applyPlan, createRequest, createStore, loadCatalog, redact, run } from "./publish.mjs";

const root = fileURLToPath(new URL("../..", import.meta.url));

const lesson = `---
track: Getting started
module: Welcome
title: How this course works
slug: how-this-course-works
order: 1
status: draft
targets:
  - sunny
  - bubbles
---

A short lesson.
`;

function writeCourse(dir, path, text) {
  const full = join(dir, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, text);
}

function emptySnap() {
  return { tracks: [], modules: [], lessons: [] };
}

describe("course files", () => {
  it("matches the in-app slug rules", () => {
    for (const title of ["Week 4: Writing prompts!", "Café prompts", "!!!"]) {
      expect(slugify(title)).toBe(appSlugify(title));
    }
  });

  it("parses the example lesson as a draft that is not published", () => {
    const text = readFileSync(join(root, "courses/examples/how-this-course-works.md"), "utf8");
    const parsed = parseCourseFile("courses/examples/how-this-course-works.md", text);
    expect(parsed.errors).toBeUndefined();
    expect(parsed.file.status).toBe("draft");
    expect(parsed.file.example).toBe(true);
    expect(parsed.file.targets).toEqual(["sunny", "bubbles"]);
    expect(parsed.file.trackSlug).toBe("getting-started");
  });

  it("rejects a bad status, a bad slug, and an unknown target", () => {
    const parsed = parseCourseFile(
      "courses/getting-started/broken.md",
      lesson.replace("status: draft", "status: live").replace("slug: how-this-course-works", "slug: Not A Slug").replace("bubbles", "everywhere"),
    );
    expect(parsed.errors.join("\n")).toMatch(/status must be draft or published/);
    expect(parsed.errors.join("\n")).toMatch(/slug must be lowercase/);
    expect(parsed.errors.join("\n")).toMatch(/unknown target everywhere/);
  });

  it("checks the example on the repository without touching a database", async () => {
    let called = false;
    const result = await run(["--check"], { SUNNY_SUPABASE_SERVICE_ROLE_KEY: "super-secret-value" }, {
      root,
      fetchImpl: () => {
        called = true;
        throw new Error("network");
      },
    });
    expect(result.code).toBe(0);
    expect(called).toBe(false);
    expect(result.lines.join("\n")).toMatch(/example, not published: courses\/examples\/how-this-course-works.md/);
    expect(result.lines.join("\n")).not.toMatch(/super-secret-value/);
  });
});

describe("what may be written", () => {
  const file = parseCourseFile("courses/getting-started/how-this-course-works.md", lesson).file;

  it("inserts a lesson the catalog does not have", () => {
    const actions = planCourseSync([file], emptySnap(), "2026-12-04T00:00:00.000Z");
    expect(actions.map((action) => action.op)).toEqual(["insert-track", "insert-module", "insert-lesson"]);
    expect(actions.at(-1).publishedAt).toBeNull();
  });

  it("updates a lesson only when source_path is this file", () => {
    const snap = {
      tracks: [{ id: "track-1", slug: "getting-started", title: "Stored title", sortOrder: 2 }],
      modules: [{ id: "module-1", trackId: "track-1", slug: "welcome", title: "Welcome", sortOrder: 0 }],
      lessons: [
        {
          id: "owned",
          trackId: "track-1",
          slug: "how-this-course-works",
          title: "Old",
          sourcePath: file.sourcePath,
          status: "draft",
          publishedAt: null,
        },
      ],
    };
    const actions = planCourseSync([file], snap, "2026-12-04T00:00:00.000Z");
    const writes = actions.filter((action) => action.op === "update-lesson" || action.op === "insert-lesson");
    expect(writes).toEqual([
      expect.objectContaining({ op: "update-lesson", id: "owned", sourcePath: file.sourcePath }),
    ]);
    expect(actions.some((action) => action.op === "insert-track")).toBe(false);
    expect(actions.some((action) => action.message?.includes("title was left unchanged"))).toBe(true);
  });

  it("does not overwrite a lesson that was not created from a file", () => {
    const snap = {
      tracks: [{ id: "track-1", slug: "getting-started", title: "Getting started", sortOrder: 0 }],
      modules: [{ id: "module-1", trackId: "track-1", slug: "welcome", title: "Welcome", sortOrder: 0 }],
      lessons: [
        {
          id: "editor",
          trackId: "track-1",
          slug: "how-this-course-works",
          title: "Written in the app",
          sourcePath: null,
          status: "published",
          publishedAt: "2026-01-01T00:00:00.000Z",
        },
      ],
    };
    const actions = planCourseSync([file], snap, "2026-12-04T00:00:00.000Z");
    expect(actions.some((action) => action.op === "insert-lesson" || action.op === "update-lesson")).toBe(false);
    expect(actions).toContainEqual(
      expect.objectContaining({ op: "skip-lesson", sourcePath: file.sourcePath }),
    );
  });

  it("logs a removed file and does not delete the row", () => {
    const actions = planCourseSync([], {
      tracks: [],
      modules: [],
      lessons: [
        {
          id: "owned",
          trackId: "track-1",
          slug: "old",
          title: "Old",
          sourcePath: "courses/getting-started/old.md",
          status: "published",
          publishedAt: "2026-01-01T00:00:00.000Z",
        },
      ],
    }, "2026-12-04T00:00:00.000Z");
    expect(actions.map((action) => action.op)).toEqual(["note"]);
    expect(actions[0].message).toMatch(/left in place courses\/getting-started\/old.md/);
    expect(actions[0].message).toMatch(/not deleted/);
  });
});

describe("the database calls", () => {
  it("updates only where source_path matches and never sends DELETE", async () => {
    const calls = [];
    const request = async (method, path, options = {}) => {
      calls.push({ method, path, options });
      if (method === "PATCH") return { status: 200, body: [{ id: "owned" }] };
      return { status: 200, body: [{ id: "new-id" }] };
    };
    const store = createStore(request);
    const file = parseCourseFile("courses/getting-started/how-this-course-works.md", lesson).file;
    await store.updateOwnedLesson({
      id: "owned",
      sourcePath: file.sourcePath,
      file,
      trackId: "track-1",
      moduleId: "module-1",
      publishedAt: null,
    });
    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe("PATCH");
    expect(calls[0].options.query).toContain("source_path=eq.");
    expect(calls[0].options.query).toContain(encodeURIComponent('"courses/getting-started/how-this-course-works.md"'));
    expect(calls[0].options.body.source_path).toBeUndefined();
    const source = readFileSync(new URL("./publish.mjs", import.meta.url), "utf8");
    const filesSource = readFileSync(new URL("./files.mjs", import.meta.url), "utf8");
    expect(source.includes("DELETE")).toBe(false);
    expect(filesSource.includes("DELETE")).toBe(false);
    expect(source.includes(".delete(")).toBe(false);
  });

  it("stops before writing when source_path is not on the table", async () => {
    const calls = [];
    const fetchImpl = async (url, init) => {
      calls.push({ url, method: init.method });
      return new Response(
        JSON.stringify({ code: "42703", message: "column ai_training_lessons.source_path does not exist" }),
        { status: 400 },
      );
    };
    const request = createRequest({
      url: "https://example.supabase.co",
      key: "service-role-key-value",
      fetchImpl,
    });
    await expect(loadCatalog(request)).rejects.toMatchObject({ code: "migration" });
    expect(calls.every((call) => call.method === "GET")).toBe(true);
  });

  it("a dry run reads and does not write", async () => {
    const dir = mkdtempSync(join(tmpdir(), "courses-"));
    writeCourse(
      dir,
      "courses/getting-started/how-this-course-works.md",
      lesson.replace("  - bubbles\n", "  - bubbles\n  - hub\n"),
    );
    const calls = [];
    const result = await run(["--dry-run"], {
      GITHUB_REF: "refs/heads/main",
      SUNNY_SUPABASE_URL: "https://sunny.supabase.co",
      SUNNY_SUPABASE_SERVICE_ROLE_KEY: "sunny-service-role-key",
      BUBBLES_SUPABASE_URL: "https://bubbles.supabase.co",
      BUBBLES_SUPABASE_SERVICE_ROLE_KEY: "bubbles-service-role-key",
      HUB_AI_TRAINING_ENABLED: "true",
      HUB_SUPABASE_URL: "https://hub.supabase.co",
      HUB_SUPABASE_SERVICE_ROLE_KEY: "hub-service-role-key",
      HUB_AI_TRAINING_ACTOR_EMAIL: "editor@example.com",
    }, {
      root: dir,
      now: "2026-12-04T00:00:00.000Z",
      fetchImpl: async (url, init) => {
        calls.push({ url, method: init.method, body: init.body });
        if (init.method !== "GET") throw new Error(`unexpected ${init.method}`);
        return new Response("[]", { status: 200 });
      },
    });
    expect(result.code).toBe(0);
    expect(result.lines.join("\n")).toMatch(/sunny: would insert courses\/getting-started\/how-this-course-works.md/);
    expect(result.lines.join("\n")).toMatch(/hub: would send/);
    expect(result.lines.join("\n")).toMatch(/nothing was sent/);
    expect(calls.every((call) => call.method === "GET")).toBe(true);
    expect(calls.some((call) => call.url.startsWith("https://hub."))).toBe(false);
  });

  it("does not call Leadership Hub when the flag is off", async () => {
    const dir = mkdtempSync(join(tmpdir(), "courses-"));
    writeCourse(
      dir,
      "courses/getting-started/how-this-course-works.md",
      lesson.replace("targets:\n  - sunny\n  - bubbles", "targets:\n  - hub"),
    );
    let called = false;
    const result = await run(["--publish"], { GITHUB_REF: "refs/heads/main" }, {
      root: dir,
      fetchImpl: () => {
        called = true;
        throw new Error("network");
      },
    });
    expect(result.code).toBe(0);
    expect(called).toBe(false);
    expect(result.lines).toContain("hub: off");
  });

  it("does not send a lesson when the Hub migration is missing or the slug belongs to someone else", async () => {
    const dir = mkdtempSync(join(tmpdir(), "courses-"));
    writeCourse(
      dir,
      "courses/getting-started/how-this-course-works.md",
      lesson.replace("targets:\n  - sunny\n  - bubbles", "targets:\n  - hub"),
    );
    const env = {
      GITHUB_REF: "refs/heads/main",
      HUB_AI_TRAINING_ENABLED: "true",
      HUB_SUPABASE_URL: "https://hub.supabase.co",
      HUB_SUPABASE_SERVICE_ROLE_KEY: "hub-service-role-key",
      HUB_AI_TRAINING_ACTOR_EMAIL: "editor@example.com",
    };
    const missing = await run(["--publish"], env, {
      root: dir,
      fetchImpl: async () =>
        new Response(JSON.stringify({ code: "PGRST202", message: "Could not find the function" }), { status: 404 }),
    });
    expect(missing.code).toBe(0);
    expect(missing.lines.join("\n")).toMatch(/migration is not applied/);

    const bodies = [];
    const clash = await run(["--publish"], env, {
      root: dir,
      fetchImpl: async (_url, init) => {
        if (init.method === "GET") return new Response("[]", { status: 200 });
        const body = JSON.parse(init.body);
        bodies.push(body);
        if (body.p_bundle === null) {
          return new Response(JSON.stringify({ ok: false, status: 400, error: "the change could not be read" }), { status: 200 });
        }
        return new Response(
          JSON.stringify({ ok: false, status: 409, error: "already has a different lesson" }),
          { status: 200 },
        );
      },
    });
    expect(clash.code).toBe(0);
    expect(clash.lines.join("\n")).toMatch(/not overwritten/);
    expect(bodies.filter((body) => body.p_bundle && body.p_bundle.lessons)).toHaveLength(1);
    expect(bodies.some((body) => initHasDelete(body))).toBe(false);

    const posted = [];
    const ownedBySomeoneElse = await run(["--publish"], env, {
      root: dir,
      fetchImpl: async (url, init) => {
        if (init.method === "GET" && url.includes("/lessons")) {
          return new Response(
            JSON.stringify([{ id: "11111111-1111-4111-8111-111111111111", track_id: "22222222-2222-4222-8222-222222222222", slug: "how-this-course-works" }]),
            { status: 200 },
          );
        }
        if (init.method === "GET" && url.includes("/modules")) {
          return new Response(
            JSON.stringify([{ id: "33333333-3333-4333-8333-333333333333", track_id: "22222222-2222-4222-8222-222222222222", slug: "welcome", title: "Welcome", sort_order: 0 }]),
            { status: 200 },
          );
        }
        if (init.method === "GET" && url.includes("/tracks")) {
          return new Response(
            JSON.stringify([{ id: "22222222-2222-4222-8222-222222222222", slug: "getting-started", title: "Getting started", sort_order: 0 }]),
            { status: 200 },
          );
        }
        if (init.method === "GET") return new Response("[]", { status: 200 });
        const body = JSON.parse(init.body);
        posted.push(body);
        if (body.p_bundle === null) {
          return new Response(JSON.stringify({ ok: false, status: 400, error: "the change could not be read" }), { status: 200 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      },
    });
    expect(ownedBySomeoneElse.code).toBe(0);
    expect(ownedBySomeoneElse.lines.join("\n")).toMatch(/different lesson already uses this slug/);
    expect(posted.some((body) => body.p_bundle && body.p_bundle.lessons)).toBe(false);
  });

  it("refuses to publish from a branch other than main", async () => {
    const result = await run(["--publish"], { GITHUB_REF: "refs/heads/feature" }, { root });
    expect(result.code).toBe(1);
    expect(result.lines.join("\n")).toMatch(/Nothing was written/);
  });

  it("hides secret values", () => {
    expect(redact("key sunny-service-role-key leaked", ["sunny-service-role-key"])).toBe("key [redacted] leaked");
  });
});

describe("applying a plan", () => {
  it("does not turn a slug conflict into an update", async () => {
    const file = parseCourseFile("courses/getting-started/how-this-course-works.md", lesson).file;
    const actions = planCourseSync([file], emptySnap(), "2026-12-04T00:00:00.000Z");
    const notes = await applyPlan(actions, {
      async insertTrack() {
        return { id: "track-1" };
      },
      async findTrack() {
        return null;
      },
      async insertModule() {
        return { id: "module-1" };
      },
      async findModule() {
        return null;
      },
      async insertLesson() {
        return { conflict: true };
      },
      async updateOwnedLesson() {
        throw new Error("must not update");
      },
    });
    expect(notes.join("\n")).toMatch(/not overwritten/);
  });
});

describe("the workflow and the migration", () => {
  it("checks pull requests without secrets and writes only from main", () => {
    const yaml = readFileSync(join(root, ".github/workflows/publish-courses.yml"), "utf8");
    const validate = yaml.split("\n  publish:")[0];
    expect(validate.includes("secrets.")).toBe(false);
    expect(yaml.includes("pull_request_target")).toBe(false);
    expect(yaml).toMatch(/branches: \[main\]/);
    expect(yaml).toMatch(/courses\/\*\*/);
    expect(yaml).toMatch(/workflow_dispatch/);
    expect(yaml).toMatch(/github.event_name != 'pull_request'/);
    expect(yaml).toMatch(/default: true/);
  });

  it("the migration only adds the ownership column", () => {
    const sql = readFileSync(
      join(root, "supabase/migrations/20261204001000_ai_training_lesson_source_path.sql"),
      "utf8",
    );
    expect(sql).toMatch(/add column source_path text/);
    expect(sql.toLowerCase()).not.toMatch(/\b(drop|delete|truncate|update)\b/);
    const repository = readFileSync(join(root, "src/lib/ai-training/repository.ts"), "utf8");
    expect(repository.includes("source_path")).toBe(false);
  });

  it("uses the RFC UUID version 5 vector", () => {
    expect(uuidV5("www.example.com", "6ba7b810-9dad-11d1-80b4-00c04fd430c8")).toBe(
      "2ed6657d-e927-568b-95e1-2665a8aea6a2",
    );
    const file = parseCourseFile("courses/getting-started/how-this-course-works.md", lesson).file;
    expect(hubIds(file).lessonId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});

function initHasDelete(body) {
  return JSON.stringify(body).includes("DELETE");
}
