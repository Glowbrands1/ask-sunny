/**
 * Read course markdown and decide what a publish may do.
 *
 * Pure: no network. A lesson is owned when its source_path equals the file.
 * Anything else is left alone. There is no delete.
 */

import { readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { createHash } from "node:crypto";

/** At least one folder under courses/, then a lowercase file name. */
export const COURSE_FILE_PATH =
  /^courses(?:\/[a-z0-9][a-z0-9-]{0,80})+\/[a-z0-9][a-z0-9-]{0,80}\.md$/;

const LESSON_SLUG = /^[a-z0-9][a-z0-9-]{0,160}$/;
const TRACK_SLUG = /^[a-z0-9][a-z0-9-]{0,80}$/;
const KNOWN_FIELDS = new Set(["track", "module", "title", "slug", "order", "status", "targets", "summary"]);
const TARGETS = new Set(["sunny", "bubbles", "hub"]);

/** Same rules as the in-app lesson slug, so a file can land on an existing track. */
export function slugify(title) {
  return (
    String(title)
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 120) || "lesson"
  );
}

export function uuidV5(name, namespace) {
  const ns = Buffer.from(String(namespace).replace(/-/g, ""), "hex");
  if (ns.length !== 16) throw new Error("The UUID namespace is not 16 bytes.");
  const hash = createHash("sha1").update(ns).update(String(name), "utf8").digest();
  const bytes = Buffer.from(hash.subarray(0, 16));
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Stable ids for Leadership Hub rows this publisher creates. */
export const HUB_NAMESPACE = "a4e1c0b2-7d55-4f3a-9c18-6e0b7a2d4f91";

export function hubIds(file) {
  return {
    trackId: uuidV5(`track:${file.trackSlug}`, HUB_NAMESPACE),
    moduleId: uuidV5(`module:${file.trackSlug}/${file.moduleSlug}`, HUB_NAMESPACE),
    lessonId: uuidV5(`lesson:${file.sourcePath}`, HUB_NAMESPACE),
  };
}

export function isExamplePath(sourcePath) {
  return sourcePath.startsWith("courses/examples/");
}

function unquote(value) {
  if (
    (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
    (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
  ) {
    return value.slice(1, -1);
  }
  return value;
}

export function parseFrontmatter(meta) {
  const lines = meta.split("\n");
  /** @type {Record<string, string | string[]>} */
  const fields = {};
  /** @type {string[]} */
  const errors = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.trim() === "") {
      i += 1;
      continue;
    }
    if (/^\s/.test(line)) {
      errors.push(`indented line outside a list: ${line.trim()}`);
      i += 1;
      continue;
    }
    const match = /^([a-z_]+):\s*(.*)$/.exec(line);
    if (!match) {
      errors.push(`could not read "${line}"`);
      i += 1;
      continue;
    }
    const key = match[1];
    const rest = match[2].trim();
    if (Object.prototype.hasOwnProperty.call(fields, key)) errors.push(`duplicate field ${key}`);
    if (rest === "|" || rest === ">") {
      errors.push(`${key} must be a single line`);
      i += 1;
      continue;
    }
    if (rest === "") {
      const items = [];
      let j = i + 1;
      while (j < lines.length && /^\s*-\s+/.test(lines[j])) {
        items.push(unquote(lines[j].replace(/^\s*-\s+/, "").trim()));
        j += 1;
      }
      if (items.length === 0) errors.push(`${key} needs a value`);
      fields[key] = items;
      i = j;
      continue;
    }
    if (rest.startsWith("[") && rest.endsWith("]")) {
      fields[key] = rest
        .slice(1, -1)
        .split(",")
        .map((part) => unquote(part.trim()))
        .filter((part) => part !== "");
    } else if (key === "targets" && rest.includes(",")) {
      fields[key] = rest
        .split(",")
        .map((part) => unquote(part.trim()))
        .filter((part) => part !== "");
    } else {
      fields[key] = unquote(rest);
    }
    i += 1;
  }
  return { fields, errors };
}

function markdownProblems(body) {
  /** @type {string[]} */
  const problems = [];
  if (body.includes("\0")) problems.push("the body contains a null character");
  if (body.trim() === "") problems.push("the body is empty");
  if (body.length > 500_000) problems.push("the body is longer than 500,000 characters");
  const fences = body.match(/```/g);
  if (fences && fences.length % 2 !== 0) problems.push("a code fence is not closed");
  return problems;
}

/**
 * @param {string} sourcePath repo-relative path using /
 * @param {string} text file contents
 */
export function parseCourseFile(sourcePath, text) {
  /** @type {string[]} */
  const errors = [];
  const where = sourcePath || "(unnamed file)";
  if (
    !COURSE_FILE_PATH.test(sourcePath) ||
    sourcePath.includes("..") ||
    sourcePath.includes("//") ||
    sourcePath.length < 12 ||
    sourcePath.length > 300
  ) {
    errors.push(`${where}: path must look like courses/<folder>/<lesson>.md in lowercase, at most 300 characters`);
  }
  const normalised = String(text).replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  if (!normalised.startsWith("---\n")) {
    errors.push(`${where}: the file must start with --- frontmatter`);
    return { errors };
  }
  const end = normalised.indexOf("\n---\n", 4);
  if (end < 0) {
    errors.push(`${where}: the frontmatter is not closed with ---`);
    return { errors };
  }
  const { fields, errors: metaErrors } = parseFrontmatter(normalised.slice(4, end));
  for (const problem of metaErrors) errors.push(`${where}: ${problem}`);
  for (const key of Object.keys(fields)) {
    if (!KNOWN_FIELDS.has(key)) errors.push(`${where}: unknown field ${key}`);
  }
  const trackTitle = typeof fields.track === "string" ? fields.track.trim() : "";
  const moduleTitle = typeof fields.module === "string" ? fields.module.trim() : "";
  const title = typeof fields.title === "string" ? fields.title.trim() : "";
  const slug = typeof fields.slug === "string" ? fields.slug.trim() : "";
  const status = typeof fields.status === "string" ? fields.status.trim() : "";
  const summary = typeof fields.summary === "string" ? fields.summary.trim() : "";
  const orderText = typeof fields.order === "string" ? fields.order.trim() : "";
  const targets = Array.isArray(fields.targets) ? fields.targets : typeof fields.targets === "string" ? [fields.targets] : [];

  if (!trackTitle || trackTitle.length > 200) errors.push(`${where}: track must be 1 to 200 characters`);
  if (!moduleTitle || moduleTitle.length > 300) errors.push(`${where}: module must be 1 to 300 characters`);
  if (!title || title.length > 300) errors.push(`${where}: title must be 1 to 300 characters`);
  if (!LESSON_SLUG.test(slug)) errors.push(`${where}: slug must be lowercase letters, numbers, and hyphens`);
  if (!/^(0|[1-9][0-9]*)$/.test(orderText) || Number(orderText) > 1_000_000) {
    errors.push(`${where}: order must be a whole number from 0 to 1000000`);
  }
  if (status !== "draft" && status !== "published") errors.push(`${where}: status must be draft or published`);
  if (summary.length > 2000) errors.push(`${where}: summary must be at most 2,000 characters`);
  const uniqueTargets = [...new Set(targets.map((item) => String(item).trim()))];
  if (uniqueTargets.length === 0) errors.push(`${where}: targets must list sunny, bubbles, or hub`);
  for (const target of uniqueTargets) {
    if (!TARGETS.has(target)) errors.push(`${where}: unknown target ${target}`);
  }
  const body = normalised.slice(end + "\n---\n".length).replace(/^\n/, "");
  for (const problem of markdownProblems(body)) errors.push(`${where}: ${problem}`);

  const trackSlug = slugify(trackTitle);
  const moduleSlug = slugify(moduleTitle);
  if (trackTitle && !TRACK_SLUG.test(trackSlug)) errors.push(`${where}: track title does not make a usable web address`);
  if (moduleTitle && !LESSON_SLUG.test(moduleSlug)) errors.push(`${where}: module title does not make a usable web address`);
  if (errors.length) return { errors };

  return {
    file: {
      sourcePath,
      trackTitle,
      trackSlug,
      moduleTitle,
      moduleSlug,
      title,
      slug,
      order: Number(orderText),
      status,
      targets: uniqueTargets,
      summary: summary === "" ? null : summary,
      body,
      example: isExamplePath(sourcePath),
    },
  };
}

export function discoverCourseFiles(repoRoot) {
  const dir = join(repoRoot, "courses");
  let info;
  try {
    info = statSync(dir);
  } catch {
    return { error: "courses/ is missing" };
  }
  if (!info.isDirectory()) return { error: "courses/ is not a folder" };
  /** @type {{ path: string, text: string }[]} */
  const found = [];
  const seen = new Set();
  const walk = (abs) => {
    const real = realpathSync(abs);
    if (seen.has(real)) return;
    seen.add(real);
    for (const name of readdirSync(abs)) {
      if (name.startsWith(".")) continue;
      const full = join(abs, name);
      if (statSync(full).isDirectory()) {
        walk(full);
        continue;
      }
      if (!name.toLowerCase().endsWith(".md")) continue;
      if (name.toLowerCase() === "readme.md") continue;
      const sourcePath = relative(repoRoot, full).split(sep).join("/");
      found.push({ path: sourcePath, text: readFileSync(full, "utf8") });
    }
  };
  walk(dir);
  found.sort((a, b) => a.path.localeCompare(b.path));
  return { files: found };
}

/** Cross-file rules: one title per slug, one lesson slug per track. */
export function validateCourseSet(files) {
  /** @type {string[]} */
  const errors = [];
  const trackTitles = new Map();
  const moduleTitles = new Map();
  const lessonSlots = new Map();
  for (const file of files) {
    const previousTrack = trackTitles.get(file.trackSlug);
    if (previousTrack && previousTrack !== file.trackTitle) {
      errors.push(`${file.sourcePath}: track slug ${file.trackSlug} is also used by "${previousTrack}"`);
    }
    trackTitles.set(file.trackSlug, file.trackTitle);
    const moduleKey = `${file.trackSlug}/${file.moduleSlug}`;
    const previousModule = moduleTitles.get(moduleKey);
    if (previousModule && previousModule !== file.moduleTitle) {
      errors.push(`${file.sourcePath}: module slug ${moduleKey} is also used by "${previousModule}"`);
    }
    moduleTitles.set(moduleKey, file.moduleTitle);
    const slot = `${file.trackSlug}/${file.slug}`;
    const previous = lessonSlots.get(slot);
    if (previous) errors.push(`${file.sourcePath}: slug ${file.slug} is already used by ${previous}`);
    lessonSlots.set(slot, file.sourcePath);
  }
  return errors;
}

export function loadCourseFiles(repoRoot) {
  const discovered = discoverCourseFiles(repoRoot);
  if (discovered.error) return { errors: [discovered.error], files: [] };
  /** @type {string[]} */
  const errors = [];
  /** @type {NonNullable<ReturnType<typeof parseCourseFile>["file"]>[]} */
  const files = [];
  for (const found of discovered.files) {
    const parsed = parseCourseFile(found.path, found.text);
    if (parsed.errors) errors.push(...parsed.errors);
    else if (parsed.file) files.push(parsed.file);
  }
  errors.push(...validateCourseSet(files));
  return { errors, files };
}

function publishedAtFor(existing, status, now) {
  if (status === "published") return existing?.publishedAt ?? now;
  return existing?.publishedAt ?? null;
}

/**
 * @param {ReturnType<typeof loadCourseFiles>["files"]} files publishable files only
 * @param {{ tracks: any[], modules: any[], lessons: any[] }} snap
 * @param {string} now ISO timestamp
 */
export function planCourseSync(files, snap, now) {
  /** @type {any[]} */
  const actions = [];
  const tracksBySlug = new Map(snap.tracks.map((track) => [track.slug, track]));
  const modulesByKey = new Map(snap.modules.map((mod) => [`${mod.trackId}/${mod.slug}`, mod]));
  const lessonsByPath = new Map(
    snap.lessons.filter((lesson) => lesson.sourcePath).map((lesson) => [lesson.sourcePath, lesson]),
  );
  const lessonsBySlot = new Map(snap.lessons.map((lesson) => [`${lesson.trackId}/${lesson.slug}`, lesson]));
  let nextTrackSort = snap.tracks.reduce((max, track) => Math.max(max, track.sortOrder), -1) + 1;
  const noted = new Set();
  const scheduledTracks = new Set();
  const scheduledModules = new Set();
  const moduleSortNext = new Map();

  const takeModuleSort = (trackSlug) => {
    const track = tracksBySlug.get(trackSlug);
    const key = track ? track.id : `new:${trackSlug}`;
    if (!moduleSortNext.has(key)) {
      const existing = track ? snap.modules.filter((mod) => mod.trackId === track.id).map((mod) => mod.sortOrder) : [];
      moduleSortNext.set(key, existing.reduce((max, value) => Math.max(max, value), -1) + 1);
    }
    const value = moduleSortNext.get(key);
    moduleSortNext.set(key, value + 1);
    return value;
  };

  const sorted = [...files].sort(
    (a, b) =>
      a.trackSlug.localeCompare(b.trackSlug) ||
      a.moduleSlug.localeCompare(b.moduleSlug) ||
      a.order - b.order ||
      a.sourcePath.localeCompare(b.sourcePath),
  );

  for (const file of sorted) {
    const track = tracksBySlug.get(file.trackSlug);
    if (!track && !scheduledTracks.has(file.trackSlug)) {
      actions.push({ op: "insert-track", slug: file.trackSlug, title: file.trackTitle, sortOrder: nextTrackSort });
      nextTrackSort += 1;
      scheduledTracks.add(file.trackSlug);
    } else if (track && !noted.has(`track:${file.trackSlug}`)) {
      actions.push({ op: "use-track", slug: track.slug, id: track.id });
      if (track.title !== file.trackTitle) {
        actions.push({ op: "note", message: `track ${file.trackSlug} already exists; its title was left unchanged` });
      }
      noted.add(`track:${file.trackSlug}`);
    }

    const moduleKey = `${file.trackSlug}/${file.moduleSlug}`;
    const existingModule = track ? modulesByKey.get(`${track.id}/${file.moduleSlug}`) : undefined;
    if (!existingModule && !scheduledModules.has(moduleKey)) {
      actions.push({
        op: "insert-module",
        trackSlug: file.trackSlug,
        slug: file.moduleSlug,
        title: file.moduleTitle,
        sortOrder: takeModuleSort(file.trackSlug),
      });
      scheduledModules.add(moduleKey);
    } else if (existingModule && !noted.has(`module:${moduleKey}`)) {
      actions.push({ op: "use-module", trackSlug: file.trackSlug, slug: existingModule.slug, id: existingModule.id });
      if (existingModule.title !== file.moduleTitle) {
        actions.push({ op: "note", message: `module ${moduleKey} already exists; its title was left unchanged` });
      }
      noted.add(`module:${moduleKey}`);
    }

    const owned = lessonsByPath.get(file.sourcePath);
    const slotLesson = track ? lessonsBySlot.get(`${track.id}/${file.slug}`) : undefined;
    if (owned) {
      if (slotLesson && slotLesson.id !== owned.id) {
        actions.push({
          op: "skip-lesson",
          sourcePath: file.sourcePath,
          reason: "another lesson already uses this slug and was not created from this file",
        });
        continue;
      }
      actions.push({
        op: "update-lesson",
        id: owned.id,
        sourcePath: file.sourcePath,
        file,
        publishedAt: publishedAtFor(owned, file.status, now),
      });
      continue;
    }
    if (slotLesson) {
      actions.push({
        op: "skip-lesson",
        sourcePath: file.sourcePath,
        reason: "a lesson with this slug was not created from a file",
      });
      continue;
    }
    actions.push({
      op: "insert-lesson",
      file,
      publishedAt: file.status === "published" ? now : null,
    });
  }

  const paths = new Set(files.map((file) => file.sourcePath));
  for (const lesson of snap.lessons) {
    if (!lesson.sourcePath || lesson.sourcePath.startsWith("courses/examples/")) continue;
    if (!paths.has(lesson.sourcePath)) {
      actions.push({
        op: "note",
        message: `left in place ${lesson.sourcePath} (file removed; the row was not deleted or unpublished)`,
      });
    }
  }
  return actions;
}

export const WRITE_OPS = new Set(["insert-track", "insert-module", "insert-lesson", "update-lesson"]);
