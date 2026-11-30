/**
 * PUBLISHING AN AI TRAINING CHANGE TO THE OTHER APP (Ask Sunny <-> Ask Bubbles).
 *
 * Both apps carry the same training content with the same ids. When an editor
 * ticks "Also publish to <other app>", the saved rows are sent to the other
 * app's `/api/ai-training/sync`, which upserts them by id. Opt-in per save;
 * deletes, reordering and submissions never cross.
 *
 * The bundle uses the database's own column names, the shape the importer
 * (`parseImportFiles`) already validates, so the receiver reuses it.
 *
 * A SECOND, INDEPENDENT TARGET: the Leadership Hub, which carries its own copy
 * of AI Training and a receiver that takes exactly the same request. It has its
 * own address and key (AI_TRAINING_HUB_SYNC_URL / AI_TRAINING_HUB_SYNC_KEY) and
 * its own "Also publish to Leadership Hub" box. Sending only: this app's own
 * receiver keeps answering to the sibling's key alone (`syncConfig`).
 */

type Raw = Record<string, unknown>;

export interface SyncBundle {
  /** The editor who made the change; the receiver checks it against its own editor list. */
  actorEmail: string;
  tracks: Raw[];
  modules: Raw[];
  lessons: Raw[];
  content_pages: Raw[];
}

export interface SyncConfig {
  /** The other app's base address, without a trailing slash. */
  url: string;
  /** Shared secret, the same in both apps. */
  key: string;
  /** "Ask Bubbles" in Ask Sunny, "Ask Sunny" in Ask Bubbles. */
  otherAppName: string;
}

export type PushResult = { ok: true } | { ok: false; reason: string };

export const SYNC_PATH = "/api/ai-training/sync";
export const MIN_SYNC_KEY_LENGTH = 24;
const PUSH_TIMEOUT_MS = 10_000;

type Env = Record<string, string | undefined>;

/** The address and key of one target, or null (off) unless both are usable. */
function readTarget(rawUrl: string | undefined, rawKey: string | undefined, name: string): SyncConfig | null {
  const url = (rawUrl ?? "").trim().replace(/\/+$/, "");
  const key = (rawKey ?? "").trim();
  // The key travels with every request, so only a secure address is accepted (plain http only for local testing).
  const secure = /^https:\/\//.test(url) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(url);
  if (!secure || key.length < MIN_SYNC_KEY_LENGTH) return null;
  return { url, key, otherAppName: name };
}

/**
 * The SIBLING app (null = off), unless both the address and a long enough key
 * are set. Also what this app's own receiver checks a request's key against.
 */
export function syncConfig(env: Env = process.env): SyncConfig | null {
  return readTarget(env.AI_TRAINING_SYNC_URL, env.AI_TRAINING_SYNC_KEY, (env.AI_TRAINING_SYNC_APP_NAME ?? "").trim() || "the other app");
}

export const HUB_APP_NAME = "Leadership Hub";

/**
 * The LEADERSHIP HUB (null = off): same rules as the sibling. A Hub key equal to
 * the sibling's is refused, because whoever holds the Hub's key could then write
 * into this app through its receiver.
 */
export function hubSyncConfig(env: Env = process.env): SyncConfig | null {
  const hub = readTarget(env.AI_TRAINING_HUB_SYNC_URL, env.AI_TRAINING_HUB_SYNC_KEY, HUB_APP_NAME);
  if (!hub) return null;
  return hub.key === syncConfig(env)?.key ? null : hub;
}

export type SyncTargetId = "other" | "hub";
export type SyncTarget = SyncConfig & { id: SyncTargetId };

/** Every target publishing is set up for, sibling first. Empty = no box is shown. */
export function syncTargets(env: Env = process.env): SyncTarget[] {
  const out: SyncTarget[] = [];
  const other = syncConfig(env);
  if (other) out.push({ ...other, id: "other" });
  const hub = hubSyncConfig(env);
  if (hub) out.push({ ...hub, id: "hub" });
  return out;
}

type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

/** Sends the bundle. Never throws: a failure comes back as a reason the editor can read. */
export async function pushToOtherApp(bundle: SyncBundle, cfg: SyncConfig, fetchImpl: FetchLike = fetch): Promise<PushResult> {
  let response: Response;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PUSH_TIMEOUT_MS);
  try {
    response = await fetchImpl(`${cfg.url}${SYNC_PATH}`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${cfg.key}` },
      body: JSON.stringify(bundle),
      signal: controller.signal,
      cache: "no-store",
    });
  } catch {
    return { ok: false, reason: "it could not be reached" };
  } finally {
    clearTimeout(timer);
  }
  if (response.ok) return { ok: true };
  let reason = `HTTP ${response.status}`;
  try {
    const body = (await response.json()) as { error?: unknown };
    if (typeof body?.error === "string" && body.error.trim()) reason = body.error.trim();
  } catch {
    // not JSON: keep the status
  }
  return { ok: false, reason };
}

/**
 * THE STEP AFTER A SUCCESSFUL LOCAL SAVE. Returns a warning for the editor, or
 * nothing. Never throws: the change is already saved in this app, and a problem
 * with the other app must not read as the save having failed.
 */
export async function publishAfterSave(input: {
  publish: boolean | undefined;
  cfg: SyncConfig | null;
  actorEmail: string;
  load: () => Promise<Omit<SyncBundle, "actorEmail">>;
  push?: (bundle: SyncBundle, cfg: SyncConfig) => Promise<PushResult>;
}): Promise<string | undefined> {
  const { cfg } = input;
  if (input.publish !== true || !cfg) return undefined;
  const warn = (reason: string) => `Saved here, but not published to ${cfg.otherAppName}: ${reason}`;
  let rows: Omit<SyncBundle, "actorEmail">;
  try {
    rows = await input.load();
  } catch {
    return warn("the saved change could not be read back");
  }
  const result = await (input.push ?? pushToOtherApp)({ actorEmail: input.actorEmail, ...rows }, cfg);
  return result.ok ? undefined : warn(result.reason);
}

/**
 * The same step for every target the editor ticked. The saved rows are read
 * once; each target is sent to on its own, so one failing never stops the
 * other. Each failure is its own warning line ("Saved here, but not published
 * to <target>: <reason>").
 */
export async function publishAfterSaveToTargets(input: {
  asked: Partial<Record<SyncTargetId, boolean | undefined>>;
  targets: SyncTarget[];
  actorEmail: string;
  load: () => Promise<Omit<SyncBundle, "actorEmail">>;
  push?: (bundle: SyncBundle, cfg: SyncConfig) => Promise<PushResult>;
}): Promise<string | undefined> {
  const chosen = input.targets.filter((t) => input.asked[t.id] === true);
  if (!chosen.length) return undefined;
  let rows: Promise<Omit<SyncBundle, "actorEmail">> | null = null;
  const load = () => (rows ??= input.load());
  const warnings = await Promise.all(
    chosen.map((cfg) => publishAfterSave({ publish: true, cfg, actorEmail: input.actorEmail, load, push: input.push })),
  );
  const said = warnings.filter((w): w is string => !!w);
  return said.length ? said.join("\n") : undefined;
}

/* ---------------- publishing everything (the Manage screen's bulk button) ---------------- */

/** Each request's body stays under this, well inside the receiver's 1,000,000-byte limit. */
export const MAX_PUBLISH_BYTES = 800_000;

const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;

/**
 * Splits everything into requests the receiver accepts: first the tracks,
 * modules and pages (parents before the lessons that need them), then the
 * lessons in batches, each batch carrying the tracks and modules its lessons
 * belong to. A body is kept under `maxBytes`; a single lesson or page too large
 * on its own goes alone, and the receiver says so.
 */
export function planBulkBundles(rows: Omit<SyncBundle, "actorEmail">, actorEmail: string, maxBytes = MAX_PUBLISH_BYTES): SyncBundle[] {
  const empty = (): SyncBundle => ({ actorEmail, tracks: [], modules: [], lessons: [], content_pages: [] });
  const base = bytes(empty());
  // An item adds its own JSON and at most one comma, so the running total never undercounts.
  const size = (row: Raw) => bytes(row) + 1;
  const out: SyncBundle[] = [];

  let current = empty();
  let used = base;
  const take = (table: "tracks" | "modules" | "content_pages", row: Raw) => {
    const add = size(row);
    if (used + add > maxBytes && used > base) {
      out.push(current);
      current = empty();
      used = base;
    }
    current[table].push(row);
    used += add;
  };
  for (const row of rows.tracks) take("tracks", row);
  for (const row of rows.modules) take("modules", row);
  for (const row of rows.content_pages) take("content_pages", row);
  if (used > base) out.push(current);

  const trackById = new Map(rows.tracks.map((t) => [String(t.id), t]));
  const moduleById = new Map(rows.modules.map((m) => [String(m.id), m]));
  let batch = empty();
  let batchUsed = base;
  const close = () => {
    if (batch.lessons.length) out.push(batch);
    batch = empty();
    batchUsed = base;
  };
  for (const lesson of rows.lessons) {
    const parents = (b: SyncBundle) => {
      const track = trackById.get(String(lesson.track_id));
      const mod = lesson.module_id ? moduleById.get(String(lesson.module_id)) : undefined;
      return {
        track: track && !b.tracks.includes(track) ? track : null,
        mod: mod && !b.modules.includes(mod) ? mod : null,
      };
    };
    let need = parents(batch);
    let add = size(lesson) + (need.track ? size(need.track) : 0) + (need.mod ? size(need.mod) : 0);
    if (batchUsed + add > maxBytes && batch.lessons.length) {
      close();
      need = parents(batch);
      add = size(lesson) + (need.track ? size(need.track) : 0) + (need.mod ? size(need.mod) : 0);
    }
    if (need.track) batch.tracks.push(need.track);
    if (need.mod) batch.modules.push(need.mod);
    batch.lessons.push(lesson);
    batchUsed += add;
  }
  close();
  return out;
}

export type BulkResult = { ok: true; lessons: number } | { ok: false; lessons: number; reason: string };

/**
 * Sends every bundle in order and stops at the first refusal, so lessons are
 * never sent after their parents failed. `lessons` counts the ones sent before
 * any stop.
 */
export async function publishEverything(input: {
  rows: Omit<SyncBundle, "actorEmail">;
  actorEmail: string;
  cfg: SyncConfig;
  push?: (bundle: SyncBundle, cfg: SyncConfig) => Promise<PushResult>;
  maxBytes?: number;
}): Promise<BulkResult> {
  const push = input.push ?? pushToOtherApp;
  let lessons = 0;
  for (const bundle of planBulkBundles(input.rows, input.actorEmail, input.maxBytes)) {
    const result = await push(bundle, input.cfg);
    if (!result.ok) return { ok: false, lessons, reason: result.reason };
    lessons += bundle.lessons.length;
  }
  return { ok: true, lessons };
}

/** What the editor reads after "Publish everything to <target>". */
export function bulkOutcome(result: BulkResult, targetName: string): string {
  const n = (count: number) => `${count} lesson${count === 1 ? "" : "s"}`;
  if (result.ok) return `Published ${n(result.lessons)} to ${targetName}.`;
  return result.lessons
    ? `Stopped after publishing ${n(result.lessons)} to ${targetName}: ${result.reason}`
    : `Not published to ${targetName}: ${result.reason}`;
}
