"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";

import { slugify } from "@/lib/ai-training/catalog";
import type { LessonRow, ModuleRow, PageRow, TrackRow } from "@/lib/ai-training/import";
import {
  canSeeLessonTrack,
  createSubmission,
  deleteLesson,
  deleteModule,
  getLessonById,
  getSubmissionFiles,
  importRows,
  loadEverythingForSync,
  loadSyncBundle,
  moveLesson,
  reviewSubmission,
  saveLesson,
  saveModule,
  savePage,
  saveTrack,
  lessonPageHref,
  submissionAfterEdit,
  updateOwnSubmission,
} from "@/lib/ai-training/repository";
import type { LessonStatus, SubmissionStatus } from "@/lib/ai-training/types";
import { authorizeRequest } from "@/lib/auth/server";
import type { AuthenticatedIdentity } from "@/lib/auth/types";
import { announceNewLessons } from "@/lib/ai-training/announce.server";
import { canEditAiTraining } from "@/lib/ai-training/editors";
import { aiTrainingNotifyEmails, resubmissionNotifications, reviewNotifications, submissionNotifications, submittedConfirmation } from "@/lib/ai-training/notify";
import { createNotifications } from "@/lib/notifications/repository";
import { tellHubAboutSubmission } from "@/lib/ai-training/review-bridge";
import { cleanNewModuleTitle } from "@/lib/ai-training/module-name";
import { AI_TRAINING_FILES_BUCKET, NOTHING_TO_SUBMIT, type SubmissionFile } from "@/lib/ai-training/files";
import { checkAttachment, checkAttachments, openAttachment, prepareAttachment } from "@/lib/ai-training/files.server";
import { bulkOutcome, hubSyncConfig, publishAfterSaveToTargets, publishEverything, syncTargets } from "@/lib/ai-training/sync";

/**
 * AI TRAINING'S SERVER FUNCTIONS.
 *
 * A Server Function can be called directly by anyone who can reach the app, so
 * every one of these checks the caller first — through `authorizeRequest`, the
 * same check every API route uses (verified identity, `view_ai_training` in the
 * server's matrix) — and validates its inputs here rather than trusting the
 * form that sent them. Editing the program additionally needs an admin console
 * role (`ADMIN_CONSOLE_ROLES`), the same answer the rest of this app gives to
 * "who administers it".
 *
 * They RETURN failures rather than throwing: a production build replaces a
 * thrown message with a generic one, and "that slug is taken" is something the
 * administrator needs to read.
 */

/** `warning`: saved here, but something after the save (publishing to the other app or the Leadership Hub) did not work; one line per target. */
export type ActionResult<T = undefined> = { ok: true; value?: T; warning?: string } | { ok: false; message: string };

/** Which targets the editor ticked: the sibling app's box and the Leadership Hub's. */
interface PublishChoice {
  other: boolean | undefined;
  hub: boolean | undefined;
}

/**
 * Publishes the just-saved rows to each target the editor ticked (and is set
 * up); a warning per target that failed, or nothing. One failing never stops the other.
 */
function publish(identity: AuthenticatedIdentity, asked: PublishChoice, target: Parameters<typeof loadSyncBundle>[0]) {
  return publishAfterSaveToTargets({ asked, targets: syncTargets(), actorEmail: identity.email, load: () => loadSyncBundle(target) });
}

async function caller(): Promise<AuthenticatedIdentity> {
  const request = new Request("http://ai-training.internal/", { headers: new Headers(await headers()) });
  return (await authorizeRequest(request, "view_ai_training")).identity;
}

async function administrator(): Promise<AuthenticatedIdentity> {
  const identity = await caller();
  if (!canEditAiTraining(identity)) throw new Error("Editing AI Training is limited to its named editors.");
  return identity;
}

async function attempt<T>(work: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, value: await work() };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Something went wrong.";
    return { ok: false, message };
  }
}

/** Like `attempt`, for a save that may also carry a warning about publishing it. */
async function attemptSave<T>(work: () => Promise<{ value: T; warning?: string }>): Promise<ActionResult<T>> {
  try {
    const { value, warning } = await work();
    return warning ? { ok: true, value, warning } : { ok: true, value };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Something went wrong.";
    return { ok: false, message };
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function id(value: unknown, what = "item"): string {
  if (typeof value !== "string" || !UUID.test(value)) throw new Error(`Unknown ${what}.`);
  return value;
}

function textField(value: unknown, label: string, max: number, required = true): string {
  const s = typeof value === "string" ? value.trim() : "";
  if (required && !s) throw new Error(`${label} is required.`);
  if (s.length > max) throw new Error(`${label} is too long (${max.toLocaleString()} characters at most).`);
  return s;
}

function linkField(value: unknown): string | null {
  const s = typeof value === "string" ? value.trim() : "";
  if (!s) return null;
  if (!/^https?:\/\/\S+$/i.test(s) || s.length > 2000) throw new Error("The link must start with http:// or https://.");
  return s;
}

function refresh() {
  revalidatePath("/ai-training", "layout");
}

/* ---------------- staff ---------------- */

export async function submitLessonResponse(input: {
  lessonId: string;
  title: string;
  body: string;
  linkUrl: string;
  /** Files already uploaded with `prepareSubmissionFile` / `finishSubmissionFile` (checked again here). */
  files?: { path: string; name: string }[];
}): Promise<ActionResult> {
  return attempt(async () => {
    const identity = await caller();
    const lessonId = id(input?.lessonId, "lesson");
    const found = await getLessonById(lessonId);
    // A draft or archived lesson is not something staff can see, so not something they can submit to.
    if (!found || (found.status !== "published" && !canEditAiTraining(identity))) throw new Error("That lesson is not available.");
    // Nor a lesson in a track kept for named people (track-access.ts).
    if (!(await canSeeLessonTrack(found.trackId, identity))) throw new Error("That lesson is not available.");
    const body = textField(input.body, "Your response", 20_000, false);
    const linkUrl = linkField(input.linkUrl);
    const files = await checkAttachments(identity.subject, input.files);
    if (!body && !linkUrl && !files.length) throw new Error(NOTHING_TO_SUBMIT);
    const submissionId = await createSubmission({
      lessonId,
      userSubject: identity.subject,
      userName: identity.displayName || identity.email,
      userEmail: identity.email,
      title: textField(input.title, "Title", 300, false) || found.title,
      body,
      linkUrl,
      files,
    });
    await notifyReviewers(identity, found.title, await quietly(() => lessonPageHref(found)));
    // The Leadership Hub's reviewers hear of it too (review-bridge.ts); never fails the submission.
    await tellHubAboutSubmission({ submissionId, submitterName: identity.displayName || identity.email, lessonTitle: found.title });
    refresh();
    return undefined;
  });
}

/** A lookup only the bell needs: any failure gives null, never a failed save. */
async function quietly<T>(work: () => Promise<T>): Promise<T | null> {
  try {
    return await work();
  } catch {
    return null;
  }
}

/** Bell messages after the work is saved: a failed notification is logged, never reported as a failed save. */
async function ring(rows: Parameters<typeof createNotifications>[0], what: string): Promise<void> {
  try {
    await createNotifications(rows);
  } catch (error) {
    console.error(`[ai-training] ${what} saved, but its notification was not:`, error);
  }
}

/**
 * The bell for the people on `AI_TRAINING_NOTIFY_EMAILS`. The submission is
 * already saved: a failed notification is logged, never reported to the person
 * submitting as a failed submission.
 */
async function notifyReviewers(identity: AuthenticatedIdentity, lessonTitle: string, href: string | null): Promise<void> {
  await ring(
    [
      ...submissionNotifications({
        recipients: aiTrainingNotifyEmails(),
        submitterName: identity.displayName,
        submitterEmail: identity.email,
        lessonTitle,
      }),
      // Pau, 1 Dec 2026: "have a notification in their notif bar that they have submitted their work".
      submittedConfirmation({ submitterEmail: identity.email, lessonTitle, lessonHref: href }),
    ],
    "the submission",
  );
}

export async function editMySubmission(input: {
  id: string;
  title: string;
  body: string;
  linkUrl: string;
  /** The files it keeps and any new ones, in order. Leaving one out unlists it; the stored file stays. */
  files?: { path: string; name: string }[];
}): Promise<ActionResult> {
  return attempt(async () => {
    const identity = await caller();
    const body = textField(input.body, "Your response", 20_000, false);
    const linkUrl = linkField(input.linkUrl);
    const files = await checkAttachments(identity.subject, input.files);
    if (!body && !linkUrl && !files.length) throw new Error(NOTHING_TO_SUBMIT);
    const saved = await updateOwnSubmission(id(input?.id, "submission"), identity.subject, {
      title: textField(input.title, "Title", 300),
      body,
      linkUrl,
      files,
    });
    if (!saved) throw new Error("That submission can no longer be edited.");
    // Changed work goes back to waiting for review: the reviewers hear of it, as of a new submission.
    const after = await quietly(() => submissionAfterEdit(id(input?.id, "submission")));
    if (after) {
      await ring(
        resubmissionNotifications({ recipients: aiTrainingNotifyEmails(), submitterName: identity.displayName, submitterEmail: identity.email, lessonTitle: after.lessonTitle ?? "AI Training" }),
        "the changed submission",
      );
      await tellHubAboutSubmission({ submissionId: id(input?.id, "submission"), submitterName: identity.displayName || identity.email, lessonTitle: after.lessonTitle ?? "AI Training" });
    }
    refresh();
    return undefined;
  });
}

/*
 * ATTACHING A FILE (Pau, 7 Dec 2026: a manager "can see the option to submit,
 * but cannot attach a document"). The browser asks for a one-time upload
 * address, sends the bytes straight to Storage, then asks the server to check
 * what arrived. The file is only part of a submission once that submission is
 * saved with it.
 */

/** A one-time upload address for one file, inside the caller's own folder. */
export async function prepareSubmissionFile(input: { name: string; size: number }): Promise<ActionResult<{ path: string; token: string; bucket: string }>> {
  return attempt(async () => {
    const identity = await caller();
    const prepared = await prepareAttachment(identity.subject, input);
    return { ...prepared, bucket: AI_TRAINING_FILES_BUCKET };
  });
}

/** Checks an uploaded file is really there, at most 25 MB, and the type its name says. */
export async function finishSubmissionFile(input: { path: string; name: string }): Promise<ActionResult<SubmissionFile>> {
  return attempt(async () => checkAttachment((await caller()).subject, input));
}

/** A one-hour link to a file on a submission: for its author, and for AI Training's reviewers. */
export async function openSubmissionFile(input: { submissionId: string; path: string }): Promise<ActionResult<string>> {
  return attempt(async () => {
    const identity = await caller();
    const submission = await getSubmissionFiles(id(input?.submissionId, "submission"));
    const file = submission?.files.find((f) => f.path === input.path);
    if (!submission || !file || (submission.userSubject !== identity.subject && !canEditAiTraining(identity))) {
      throw new Error("That file is not available.");
    }
    return openAttachment(file);
  });
}

/* ---------------- administrators ---------------- */

export async function saveLessonAction(input: {
  id: string | null;
  trackId: string;
  moduleId: string | null;
  slug: string;
  title: string;
  summary: string;
  bodyMd: string;
  weekNumber: string;
  status: LessonStatus;
  /** Set when the editor chose "+ New module…": the module is created first, then the lesson saved into it. */
  newModuleTitle?: string | null;
  /** The "Also publish to <other app>" box. */
  publishToOther?: boolean;
  /** The "Also publish to Leadership Hub" box. */
  publishToHub?: boolean;
}): Promise<ActionResult<{ lessonId: string; moduleId: string | null }>> {
  return attemptSave(async () => {
    const identity = await administrator();
    const title = textField(input.title, "Title", 300);
    const trackId = id(input.trackId, "track");
    const newModuleTitle = typeof input.newModuleTitle === "string" ? cleanNewModuleTitle(input.newModuleTitle) : null;
    const slug = slugify(textField(input.slug, "Slug", 160, false) || title);
    const week = typeof input.weekNumber === "string" ? input.weekNumber.trim() : "";
    if (week && !/^\d{1,4}$/.test(week)) throw new Error("Lesson number must be a whole number.");
    if (input.status !== "draft" && input.status !== "published") throw new Error("Unknown status.");
    if (typeof input.bodyMd !== "string" || input.bodyMd.length > 500_000) throw new Error("The lesson is too long.");
    const createdModuleId = newModuleTitle
      ? await saveModule(null, { trackId, title: newModuleTitle, slug: slugify(newModuleTitle), adminOnly: false })
      : null;
    const moduleId = createdModuleId ?? (input.moduleId ? id(input.moduleId, "module") : null);
    const lessonInput = {
      trackId,
      moduleId,
      slug,
      title,
      summary: textField(input.summary, "Summary", 2000, false) || null,
      bodyMd: input.bodyMd,
      weekNumber: week ? Number(week) : null,
      status: input.status,
    };
    const lessonId = input.id ? id(input.id, "lesson") : null;
    // Published here before? Then saving it again does not tell everyone again (announce.ts).
    const publishedBefore = lessonId ? !!(await getLessonById(lessonId))?.publishedAt : false;
    let saved: string;
    try {
      saved = await saveLesson(lessonId, lessonInput);
    } catch (error) {
      // Undo the module made for this lesson, so fixing the lesson and saving again does not clash with it.
      if (createdModuleId) await deleteModule(createdModuleId).catch(() => undefined);
      throw error;
    }
    if (input.status === "published" && !publishedBefore) await announceNewLessons([saved], identity.email);
    refresh();
    return {
      value: { lessonId: saved, moduleId },
      warning: await publish(identity, { other: input.publishToOther, hub: input.publishToHub }, { lessonId: saved }),
    };
  });
}

export async function deleteLessonAction(lessonId: string): Promise<ActionResult> {
  return attempt(async () => {
    await administrator();
    await deleteLesson(id(lessonId, "lesson"));
    refresh();
    return undefined;
  });
}

export async function setLessonStatusAction(
  lessonId: string,
  status: LessonStatus,
  publishToOther?: boolean,
  publishToHub?: boolean,
): Promise<ActionResult> {
  return attemptSave(async () => {
    const identity = await administrator();
    const found = await getLessonById(id(lessonId, "lesson"));
    if (!found) throw new Error("That lesson no longer exists.");
    if (status !== "draft" && status !== "published") throw new Error("Unknown status.");
    await saveLesson(found.id, { ...found, status });
    if (status === "published" && !found.publishedAt) await announceNewLessons([found.id], identity.email);
    refresh();
    return { value: undefined, warning: await publish(identity, { other: publishToOther, hub: publishToHub }, { lessonId: found.id }) };
  });
}

export async function moveLessonAction(lessonId: string, direction: "up" | "down"): Promise<ActionResult> {
  return attempt(async () => {
    await administrator();
    if (direction !== "up" && direction !== "down") throw new Error("Unknown direction.");
    await moveLesson(id(lessonId, "lesson"), direction);
    refresh();
    return undefined;
  });
}

export async function saveModuleAction(input: {
  id: string | null;
  trackId: string;
  title: string;
  adminOnly: boolean;
  publishToOther?: boolean;
  publishToHub?: boolean;
}): Promise<ActionResult> {
  return attemptSave(async () => {
    const identity = await administrator();
    const title = textField(input.title, "Module name", 300);
    const moduleId = await saveModule(input.id ? id(input.id, "module") : null, {
      trackId: id(input.trackId, "track"),
      title,
      slug: slugify(title),
      adminOnly: input.adminOnly === true,
    });
    refresh();
    return { value: undefined, warning: await publish(identity, { other: input.publishToOther, hub: input.publishToHub }, { moduleId }) };
  });
}

export async function addTrackAction(title: string): Promise<ActionResult> {
  return attempt(async () => {
    await administrator();
    const clean = textField(title, "Track name", 200);
    await saveTrack({ title: clean, slug: slugify(clean) });
    refresh();
    return undefined;
  });
}

export async function savePageAction(input: {
  key: string;
  title: string;
  bodyMd: string;
  publishToOther?: boolean;
  publishToHub?: boolean;
}): Promise<ActionResult> {
  return attemptSave(async () => {
    const identity = await administrator();
    if (typeof input.key !== "string" || !/^[a-z0-9_]{1,60}$/.test(input.key)) throw new Error("Unknown page.");
    if (typeof input.bodyMd !== "string" || input.bodyMd.length > 500_000) throw new Error("The page is too long.");
    await savePage(input.key, textField(input.title, "Title", 300), input.bodyMd);
    refresh();
    return { value: undefined, warning: await publish(identity, { other: input.publishToOther, hub: input.publishToHub }, { pageKey: input.key }) };
  });
}

/**
 * "PUBLISH EVERYTHING TO LEADERSHIP HUB": every track, module, lesson (drafts
 * included, status as it is) and page, in several requests each well under the
 * receiver's size limit (`planBulkBundles`). The editors only, like every other
 * edit. Returns what the editor reads: "Published N lessons to Leadership Hub."
 * or, as a failure, the first refusal.
 */
export async function publishEverythingToHubAction(): Promise<ActionResult<string>> {
  return attempt(async () => {
    const identity = await administrator();
    const cfg = hubSyncConfig();
    if (!cfg) throw new Error("Publishing to the Leadership Hub is not set up.");
    const result = await publishEverything({ rows: await loadEverythingForSync(), actorEmail: identity.email, cfg });
    const said = bulkOutcome(result, cfg.otherAppName);
    if (!result.ok) throw new Error(said);
    return said;
  });
}

export async function reviewSubmissionAction(input: {
  id: string;
  status: SubmissionStatus;
  feedback: string;
}): Promise<ActionResult> {
  return attempt(async () => {
    const identity = await administrator();
    if (!["pending", "approved", "changes_requested"].includes(input.status)) throw new Error("Unknown status.");
    const reviewer = identity.displayName || identity.email;
    const before = await reviewSubmission(id(input.id, "submission"), input.status, textField(input.feedback, "Feedback", 10_000, false), reviewer);
    if (!before) throw new Error("That submission no longer exists.");
    // A Regional Director of Operations, 1 Dec 2026: "where they can see a notification when I "approve" their
    // assignment". The submitter hears the outcome; the other reviewers hear who reviewed it.
    await ring(
      reviewNotifications({
        status: input.status,
        previousStatus: before.status,
        reviewerName: reviewer,
        reviewerEmail: identity.email,
        submitterName: before.userName,
        submitterEmail: before.userEmail,
        lessonTitle: before.lessonTitle ?? "AI Training",
        lessonHref: before.lessonHref,
        recipients: aiTrainingNotifyEmails(),
      }),
      "the review",
    );
    refresh();
    return undefined;
  });
}

/**
 * One table's worth of an import, already parsed in the browser by
 * `parseImportFiles`. The rows are re-checked here: ids must be uuids, and only
 * the known columns are written.
 */
export async function importTableAction(
  table: "tracks" | "modules" | "lessons" | "pages",
  rows: unknown[],
): Promise<ActionResult<number>> {
  return attempt(async () => {
    await administrator();
    if (!Array.isArray(rows) || rows.length > 500) throw new Error("Send at most 500 rows at a time.");
    const str = (v: unknown, max = 300) => (typeof v === "string" ? v.slice(0, max) : "");
    const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.trunc(v) : 0);
    const opt = (v: unknown) => (v === null || v === undefined ? null : id(v));
    const clean = rows.map((raw) => {
      const r = (raw ?? {}) as Record<string, unknown>;
      switch (table) {
        case "tracks":
          return { id: id(r.id, "track"), slug: slugify(str(r.slug)), title: str(r.title), sort_order: num(r.sort_order) } satisfies TrackRow;
        case "modules":
          return { id: id(r.id, "module"), track_id: id(r.track_id, "track"), slug: str(r.slug), title: str(r.title), sort_order: num(r.sort_order), admin_only: r.admin_only === true } satisfies ModuleRow;
        case "lessons":
          return {
            id: id(r.id, "lesson"),
            track_id: id(r.track_id, "track"),
            module_id: opt(r.module_id),
            slug: slugify(str(r.slug, 160)),
            title: str(r.title),
            summary: typeof r.summary === "string" ? r.summary.slice(0, 2000) : null,
            body_md: str(r.body_md, 500_000),
            week_number: typeof r.week_number === "number" ? Math.trunc(r.week_number) : null,
            sort_order: num(r.sort_order),
            status: r.status === "published" ? "published" : "draft",
            published_at: typeof r.published_at === "string" && !Number.isNaN(Date.parse(r.published_at)) ? r.published_at : null,
          } satisfies LessonRow;
        case "pages":
          if (typeof r.key !== "string" || !/^[a-z0-9_]{1,60}$/.test(r.key)) throw new Error("A page has an unusable key.");
          return { key: r.key, title: str(r.title) || r.key, body_md: str(r.body_md, 500_000) } satisfies PageRow;
      }
    });
    const count = await importRows(table, clean as TrackRow[]);
    refresh();
    return count;
  });
}
