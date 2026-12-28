/**
 * Publish course files into the training catalogs.
 *
 * Writes only rows it owns (lessons.source_path equals the file). A missing
 * column, a slug owned by someone else, or a removed file never becomes a
 * write. Leadership Hub is off unless HUB_AI_TRAINING_ENABLED is exactly "true".
 */

import { pathToFileURL } from "node:url";

import { hubIds, loadCourseFiles, planCourseSync } from "./files.mjs";

const TARGETS = ["sunny", "bubbles"];

export function normalizeProjectUrl(raw) {
  const trimmed = String(raw ?? "").trim();
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("project URL is not a URL");
  }
  if (parsed.protocol !== "https:") throw new Error("project URL must use https");
  if (parsed.username || parsed.password) throw new Error("project URL must not include a password");
  if (parsed.search || parsed.hash) throw new Error("project URL must not include a query");
  return parsed.origin;
}

export function redact(text, secrets) {
  let out = String(text);
  for (const secret of secrets) {
    if (typeof secret === "string" && secret.length >= 12) out = out.split(secret).join("[redacted]");
  }
  return out;
}

function eqFilter(column, value) {
  const escaped = String(value).replaceAll('"', '""');
  return `${column}=eq.${encodeURIComponent(`"${escaped}"`)}`;
}

export function createRequest({ url, key, fetchImpl }) {
  const root = normalizeProjectUrl(url);
  return async function request(method, path, { query, body, prefer, headers } = {}) {
    const init = {
      method,
      headers: {
        apikey: key,
        authorization: `Bearer ${key}`,
        accept: "application/json",
        ...(headers ?? {}),
      },
    };
    if (body !== undefined) {
      init.headers["content-type"] = "application/json";
      init.body = JSON.stringify(body);
    }
    if (prefer) init.headers.prefer = prefer;
    let response;
    try {
      response = await fetchImpl(`${root}${path}${query ? `?${query}` : ""}`, init);
    } catch {
      const error = new Error("the project could not be reached");
      error.code = "network";
      throw error;
    }
    const text = await response.text();
    let parsed = null;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = { message: text.slice(0, 200) };
      }
    }
    return { status: response.status, body: parsed };
  };
}

function asArray(body) {
  return Array.isArray(body) ? body : [];
}

function errorText(res) {
  const message = res.body?.message || res.body?.error || res.body?.hint || `HTTP ${res.status}`;
  return String(message).slice(0, 300);
}

function isMissingSourcePath(res) {
  const message = errorText(res);
  return (
    res.body?.code === "42703" ||
    res.body?.code === "PGRST204" ||
    /source_path/i.test(message)
  );
}

async function getAll(request, table, select) {
  const rows = [];
  for (let offset = 0; offset < 20_000; offset += 1000) {
    const res = await request("GET", `/rest/v1/${table}`, {
      query: `select=${encodeURIComponent(select)}&limit=1000&offset=${offset}`,
    });
    if (res.status >= 400) {
      const error = new Error(errorText(res));
      error.response = res;
      throw error;
    }
    const page = asArray(res.body);
    rows.push(...page);
    if (page.length < 1000) break;
  }
  return rows;
}

export async function loadCatalog(request) {
  let lessons;
  try {
    lessons = await getAll(
      request,
      "ai_training_lessons",
      "id,track_id,slug,source_path,status,published_at,title",
    );
  } catch (error) {
    if (isMissingSourcePath(error.response ?? { body: { message: error.message } })) {
      const missing = new Error("source_path is not on ai_training_lessons yet");
      missing.code = "migration";
      throw missing;
    }
    throw error;
  }
  const tracks = await getAll(request, "ai_training_tracks", "id,slug,title,sort_order");
  const modules = await getAll(request, "ai_training_modules", "id,track_id,slug,title,sort_order");
  return {
    tracks: tracks.map((row) => ({
      id: row.id,
      slug: row.slug,
      title: row.title,
      sortOrder: row.sort_order ?? 0,
    })),
    modules: modules.map((row) => ({
      id: row.id,
      trackId: row.track_id,
      slug: row.slug,
      title: row.title,
      sortOrder: row.sort_order ?? 0,
    })),
    lessons: lessons.map((row) => ({
      id: row.id,
      trackId: row.track_id,
      slug: row.slug,
      title: row.title,
      sourcePath: row.source_path ?? null,
      status: row.status,
      publishedAt: row.published_at ?? null,
    })),
  };
}

function lessonColumns(file, trackId, moduleId, publishedAt) {
  return {
    track_id: trackId,
    module_id: moduleId,
    slug: file.slug,
    title: file.title,
    summary: file.summary,
    body_md: file.body,
    sort_order: file.order,
    status: file.status,
    published_at: publishedAt,
  };
}

async function findOne(request, table, select, filters) {
  const res = await request("GET", `/rest/v1/${table}`, {
    query: `select=${encodeURIComponent(select)}&${filters}&limit=1`,
  });
  if (res.status >= 400) throw new Error(errorText(res));
  return asArray(res.body)[0] ?? null;
}

export function createStore(request) {
  return {
    async insertTrack({ slug, title, sortOrder }) {
      const res = await request("POST", "/rest/v1/ai_training_tracks", {
        prefer: "return=representation",
        body: { slug, title, sort_order: sortOrder },
      });
      if (res.status === 409 || res.body?.code === "23505") return { conflict: true };
      if (res.status >= 400) throw new Error(errorText(res));
      const row = asArray(res.body)[0];
      if (!row?.id) throw new Error("the track was not returned");
      return { id: row.id };
    },
    async findTrack(slug) {
      const row = await findOne(request, "ai_training_tracks", "id,slug", eqFilter("slug", slug));
      return row ? { id: row.id } : null;
    },
    async insertModule({ trackId, slug, title, sortOrder }) {
      const res = await request("POST", "/rest/v1/ai_training_modules", {
        prefer: "return=representation",
        body: { track_id: trackId, slug, title, sort_order: sortOrder, admin_only: false },
      });
      if (res.status === 409 || res.body?.code === "23505") return { conflict: true };
      if (res.status >= 400) throw new Error(errorText(res));
      const row = asArray(res.body)[0];
      if (!row?.id) throw new Error("the module was not returned");
      return { id: row.id };
    },
    async findModule(trackId, slug) {
      const row = await findOne(
        request,
        "ai_training_modules",
        "id",
        `${eqFilter("track_id", trackId)}&${eqFilter("slug", slug)}`,
      );
      return row ? { id: row.id } : null;
    },
    async insertLesson({ file, trackId, moduleId, publishedAt }) {
      const res = await request("POST", "/rest/v1/ai_training_lessons", {
        prefer: "return=representation",
        body: { ...lessonColumns(file, trackId, moduleId, publishedAt), source_path: file.sourcePath },
      });
      if (res.status === 409 || res.body?.code === "23505") return { conflict: true };
      if (res.status >= 400) throw new Error(errorText(res));
      const row = asArray(res.body)[0];
      if (!row?.id) throw new Error("the lesson was not returned");
      return { id: row.id };
    },
    async updateOwnedLesson({ id, sourcePath, file, trackId, moduleId, publishedAt }) {
      const res = await request("PATCH", "/rest/v1/ai_training_lessons", {
        prefer: "return=representation",
        query: `${eqFilter("id", id)}&${eqFilter("source_path", sourcePath)}`,
        body: lessonColumns(file, trackId, moduleId, publishedAt),
      });
      if (res.status >= 400) throw new Error(errorText(res));
      return { updated: asArray(res.body).length > 0 };
    },
  };
}

export async function applyPlan(actions, store) {
  const trackIds = new Map();
  const moduleIds = new Map();
  /** @type {string[]} */
  const notes = [];
  for (const action of actions) {
    if (action.op === "note") {
      notes.push(action.message);
      continue;
    }
    if (action.op === "skip-lesson") {
      notes.push(`skipped ${action.sourcePath} (${action.reason})`);
      continue;
    }
    if (action.op === "use-track") {
      trackIds.set(action.slug, action.id);
      continue;
    }
    if (action.op === "insert-track") {
      const inserted = await store.insertTrack(action);
      if (inserted.conflict) {
        const existing = await store.findTrack(action.slug);
        if (!existing) throw new Error(`track ${action.slug} could not be read after a conflict`);
        trackIds.set(action.slug, existing.id);
        notes.push(`track ${action.slug} already exists; its title was left unchanged`);
      } else {
        trackIds.set(action.slug, inserted.id);
        notes.push(`inserted track ${action.slug}`);
      }
      continue;
    }
    if (action.op === "use-module") {
      moduleIds.set(`${action.trackSlug}/${action.slug}`, action.id);
      continue;
    }
    if (action.op === "insert-module") {
      const trackId = trackIds.get(action.trackSlug);
      if (!trackId) throw new Error(`module ${action.slug} has no track`);
      const inserted = await store.insertModule({ ...action, trackId });
      const key = `${action.trackSlug}/${action.slug}`;
      if (inserted.conflict) {
        const existing = await store.findModule(trackId, action.slug);
        if (!existing) throw new Error(`module ${key} could not be read after a conflict`);
        moduleIds.set(key, existing.id);
        notes.push(`module ${key} already exists; its title was left unchanged`);
      } else {
        moduleIds.set(key, inserted.id);
        notes.push(`inserted module ${key}`);
      }
      continue;
    }
    if (action.op === "insert-lesson" || action.op === "update-lesson") {
      const trackId = trackIds.get(action.file.trackSlug);
      const moduleId = moduleIds.get(`${action.file.trackSlug}/${action.file.moduleSlug}`);
      if (!trackId || !moduleId) throw new Error(`${action.file.sourcePath} is missing a track or module`);
      if (action.op === "insert-lesson") {
        const inserted = await store.insertLesson({ file: action.file, trackId, moduleId, publishedAt: action.publishedAt });
        if (inserted.conflict) {
          notes.push(`skipped ${action.file.sourcePath} (a lesson already uses this slug or path; it was not overwritten)`);
        } else notes.push(`inserted ${action.file.sourcePath}`);
      } else {
        const updated = await store.updateOwnedLesson({
          id: action.id,
          sourcePath: action.sourcePath,
          file: action.file,
          trackId,
          moduleId,
          publishedAt: action.publishedAt,
        });
        notes.push(
          updated.updated
            ? `updated ${action.sourcePath}`
            : `skipped ${action.sourcePath} (the row is no longer one this publisher owns)`,
        );
      }
      continue;
    }
    throw new Error(`unknown action ${action.op}`);
  }
  return notes;
}

function describePlan(actions) {
  return actions.map((action) => {
    if (action.op === "note") return action.message;
    if (action.op === "skip-lesson") return `would skip ${action.sourcePath} (${action.reason})`;
    if (action.op === "insert-track") return `would insert track ${action.slug}`;
    if (action.op === "insert-module") return `would insert module ${action.trackSlug}/${action.slug}`;
    if (action.op === "insert-lesson") return `would insert ${action.file.sourcePath}`;
    if (action.op === "update-lesson") return `would update ${action.sourcePath}`;
    return null;
  }).filter(Boolean);
}

function credentials(env, name) {
  const prefix = name === "sunny" ? "SUNNY" : "BUBBLES";
  return {
    url: (env[`${prefix}_SUPABASE_URL`] ?? "").trim(),
    key: (env[`${prefix}_SUPABASE_SERVICE_ROLE_KEY`] ?? "").trim(),
  };
}

async function publishApp({ name, files, env, mode, fetchImpl, now }) {
  const prefix = `${name}:`;
  if (files.length === 0) return { code: 0, lines: [`${prefix} no lesson to publish`] };
  const { url, key } = credentials(env, name);
  if (!url || !key) {
    return {
      code: mode === "publish" ? 1 : 0,
      lines: [`${prefix} credentials are not set; nothing was written`],
    };
  }
  let request;
  try {
    request = createRequest({ url, key, fetchImpl });
  } catch (error) {
    return { code: mode === "publish" ? 1 : 0, lines: [`${prefix} ${error.message}; nothing was written`] };
  }
  let snap;
  try {
    snap = await loadCatalog(request);
  } catch (error) {
    const line =
      error.code === "migration"
        ? `${prefix} source_path is not on ai_training_lessons yet; nothing was written`
        : `${prefix} the catalog could not be read; nothing was written`;
    return { code: mode === "publish" ? 1 : 0, lines: [line] };
  }
  const actions = planCourseSync(files, snap, now);
  if (mode !== "publish") {
    return { code: 0, lines: describePlan(actions).map((line) => `${prefix} ${line}`) };
  }
  try {
    const notes = await applyPlan(actions, createStore(request));
    return { code: 0, lines: notes.map((line) => `${prefix} ${line}`) };
  } catch (error) {
    return { code: 1, lines: [`${prefix} stopped before finishing (${error.message}). Rows this publisher does not own were not changed.`] };
  }
}

function hubReady(env) {
  return (env.HUB_AI_TRAINING_ENABLED ?? "").trim() === "true";
}

function hubSecrets(env) {
  return {
    url: (env.HUB_SUPABASE_URL ?? "").trim(),
    key: (env.HUB_SUPABASE_SERVICE_ROLE_KEY ?? "").trim(),
    actor: (env.HUB_AI_TRAINING_ACTOR_EMAIL ?? "").trim(),
  };
}

async function readHubRows(request, table, select) {
  const res = await request("GET", `/rest/v1/${table}`, {
    query: `select=${encodeURIComponent(select)}&limit=1000`,
    headers: { "accept-profile": "ai_training" },
  });
  if (res.status === 401) {
    const error = new Error("credentials were rejected");
    error.code = "auth";
    throw error;
  }
  if (res.status !== 200 || !Array.isArray(res.body)) return null;
  return res.body;
}

function hubProbeKind(res) {
  if (res.status === 404 || res.body?.code === "PGRST202") return "missing";
  if (res.status === 401 || res.status === 403) return "auth";
  if (res.status === 200 && res.body?.ok === false && res.body?.status === 403) return "not-editor";
  if (res.status === 200 && res.body?.ok === false && res.body?.status === 400) return "ready";
  return "unexpected";
}

function hubBundle(file, ids, publishedAt, includeTrack, includeModule) {
  const bundle = { tracks: [], modules: [], lessons: [], pages: [] };
  if (includeTrack) {
    bundle.tracks.push({ id: ids.trackId, slug: file.trackSlug, title: file.trackTitle, sort_order: 0 });
  }
  if (includeModule) {
    bundle.modules.push({
      id: ids.moduleId,
      track_id: ids.trackId,
      slug: file.moduleSlug,
      title: file.moduleTitle,
      sort_order: file.order,
      admin_only: false,
    });
  }
  bundle.lessons.push({
    id: ids.lessonId,
    track_id: ids.trackId,
    module_id: ids.moduleId,
    slug: file.slug,
    title: file.title,
    summary: file.summary,
    body_md: file.body,
    week_number: null,
    sort_order: file.order,
    status: file.status,
    published_at: publishedAt,
  });
  return bundle;
}

async function publishHub({ files, env, mode, fetchImpl, now }) {
  if (!hubReady(env)) return { code: 0, lines: ["hub: off"] };
  if (files.length === 0) return { code: 0, lines: ["hub: no lesson to publish"] };
  const secrets = hubSecrets(env);
  if (!secrets.url || !secrets.key || !secrets.actor) {
    return { code: 0, lines: ["hub: secrets are not set; nothing was sent"] };
  }
  if (mode !== "publish") {
    return {
      code: 0,
      lines: files.map((file) => `hub: would send ${file.sourcePath}`).concat("hub: nothing was sent"),
    };
  }
  let request;
  try {
    request = createRequest({ url: secrets.url, key: secrets.key, fetchImpl });
  } catch (error) {
    return { code: 0, lines: [`hub: ${error.message}; nothing was sent`] };
  }
  const probe = await request("POST", "/rest/v1/rpc/ai_training_sync_receive", {
    body: { p_actor_email: secrets.actor, p_bundle: null },
  });
  const kind = hubProbeKind(probe);
  if (kind === "missing") return { code: 0, lines: ["hub: the training migration is not applied; nothing was sent"] };
  if (kind === "not-editor") return { code: 0, lines: ["hub: the actor email is not an editor there; nothing was sent"] };
  if (kind === "auth") return { code: 1, lines: ["hub: credentials were rejected; nothing was sent"] };
  if (kind !== "ready") return { code: 1, lines: ["hub: the receive call did not answer as expected; nothing was sent"] };

  let tracks = null;
  let modules = null;
  let lessons = null;
  try {
    tracks = await readHubRows(request, "tracks", "id,slug,title,sort_order");
    modules = tracks && (await readHubRows(request, "modules", "id,track_id,slug,title,sort_order"));
    lessons = modules && (await readHubRows(request, "lessons", "id,track_id,slug"));
  } catch (error) {
    if (error.code === "auth") return { code: 1, lines: ["hub: credentials were rejected; nothing was sent"] };
    tracks = null;
  }
  const readable = Boolean(tracks && modules && lessons);

  /** @type {string[]} */
  const lines = [];
  for (const file of files) {
    const ids = hubIds(file);
    let trackId = ids.trackId;
    let moduleId = ids.moduleId;
    let includeTrack = true;
    let includeModule = true;
    if (readable) {
      const track = tracks.find((row) => row.slug === file.trackSlug);
      if (track && track.id !== ids.trackId) {
        trackId = track.id;
        includeTrack = false;
      } else if (track) includeTrack = false;
      const moduleRow = modules.find((row) => row.track_id === trackId && row.slug === file.moduleSlug);
      if (moduleRow && moduleRow.id !== ids.moduleId) {
        moduleId = moduleRow.id;
        includeModule = false;
      } else if (moduleRow) includeModule = false;
      const lesson = lessons.find((row) => row.track_id === trackId && row.slug === file.slug);
      if (lesson && lesson.id !== ids.lessonId) {
        lines.push(`hub: skipped ${file.sourcePath} (a different lesson already uses this slug)`);
        continue;
      }
    }
    const owned = { ...ids, trackId, moduleId };
    const publishedAt = file.status === "published" ? now : null;
    const res = await request("POST", "/rest/v1/rpc/ai_training_sync_receive", {
      body: {
        p_actor_email: secrets.actor,
        p_bundle: hubBundle(file, owned, publishedAt, includeTrack, includeModule),
      },
    });
    if (res.status === 200 && res.body?.ok === true) {
      lines.push(`hub: sent ${file.sourcePath}`);
      continue;
    }
    if (res.status === 200 && res.body?.status === 409) {
      lines.push(`hub: skipped ${file.sourcePath} (the Hub already has a different row with this name; it was not overwritten)`);
      continue;
    }
    return {
      code: 1,
      lines: lines.concat(`hub: stopped on ${file.sourcePath}; rows that were not sent were left as they were`),
    };
  }
  return { code: 0, lines };
}

function modeFrom(argv) {
  const flags = argv.filter((arg) => arg === "--check" || arg === "--dry-run" || arg === "--publish");
  if (flags.length !== 1) return null;
  if (flags[0] === "--check") return "check";
  if (flags[0] === "--dry-run") return "dry-run";
  return "publish";
}

function secretValues(env) {
  return [
    env.SUNNY_SUPABASE_SERVICE_ROLE_KEY,
    env.BUBBLES_SUPABASE_SERVICE_ROLE_KEY,
    env.HUB_SUPABASE_SERVICE_ROLE_KEY,
    env.HUB_AI_TRAINING_ACTOR_EMAIL,
    env.SUNNY_SUPABASE_URL,
    env.BUBBLES_SUPABASE_URL,
    env.HUB_SUPABASE_URL,
  ];
}

/**
 * @param {string[]} argv
 * @param {Record<string, string | undefined>} env
 * @param {{ fetchImpl?: typeof fetch, root?: string, now?: string }} [deps]
 */
export async function run(argv, env, deps = {}) {
  const mode = modeFrom(argv);
  if (!mode) {
    return { code: 1, lines: ["Use one of --check, --dry-run, or --publish."] };
  }
  if (mode === "publish" && env.GITHUB_REF !== "refs/heads/main") {
    return { code: 1, lines: ["Refusing to write: a publish runs from main only. Nothing was written."] };
  }
  const root = deps.root ?? env.COURSES_ROOT ?? process.cwd();
  const loaded = loadCourseFiles(root);
  if (loaded.errors.length) {
    return { code: 1, lines: loaded.errors };
  }
  /** @type {string[]} */
  const lines = [`checked ${loaded.files.length} file(s)`];
  for (const file of loaded.files.filter((item) => item.example)) {
    lines.push(`example, not published: ${file.sourcePath}`);
  }
  const publishable = loaded.files.filter((file) => !file.example);
  if (mode === "check") {
    lines.push(publishable.length === 0 ? "no lesson files to publish" : `${publishable.length} file(s) would be considered on publish`);
    return { code: 0, lines: lines.map((line) => redact(line, secretValues(env))) };
  }
  const fetchImpl = deps.fetchImpl ?? globalThis.fetch;
  const now = deps.now ?? new Date().toISOString();
  let code = 0;
  for (const name of TARGETS) {
    const wanted = publishable.filter((file) => file.targets.includes(name));
    const result = await publishApp({ name, files: wanted, env, mode, fetchImpl, now });
    lines.push(...result.lines);
    if (result.code !== 0) code = result.code;
  }
  const hubFiles = publishable.filter((file) => file.targets.includes("hub"));
  const hub = await publishHub({ files: hubFiles, env, mode, fetchImpl, now });
  lines.push(...hub.lines);
  if (hub.code !== 0) code = hub.code;
  return { code, lines: lines.map((line) => redact(line, secretValues(env))) };
}

const invoked = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invoked) {
  const result = await run(process.argv.slice(2), process.env);
  for (const line of result.lines) console.log(line);
  process.exit(result.code);
}
