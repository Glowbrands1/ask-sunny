import { createHash, timingSafeEqual } from "node:crypto";

import type { Submitter } from "./assignment-sources";
import { MIN_SYNC_KEY_LENGTH } from "./sync";
import type { SubmissionFile } from "./files";
import type { SubmissionStatus, TrainingSubmission } from "./types";

/**
 * REVIEWING THIS APP'S AI TRAINING SUBMISSIONS FROM THE LEADERSHIP HUB.
 *
 * A reviewer, 7 Dec 2026: "when AI submissions happen on bubbles or sunny, its
 * not showing on my leadership hub. can you ensure these are all connected?"
 *
 * Submissions stay stored here; the Hub reads them live and saves reviews back
 * through this bridge, so the person who submitted sees the review in this app
 * as usual. Two directions, one shared key (`AI_TRAINING_REVIEW_KEY`):
 *
 *  - The Hub calls POST /api/ai-training/review-bridge to list submissions,
 *    save a review or open an attached file (`handleReviewBridge`). The reviewer
 *    it names must be on THIS app's AI Training editor list.
 *  - This app tells the Hub about a new submission, or one sent again after
 *    "changes requested", so the Hub rings its reviewers' bell
 *    (`tellHubAboutSubmission`, POST <Hub>/api/ai-training/notify).
 *
 * The key is separate from both sync keys: whoever holds it can read and
 * review submissions, which the sync keys never allowed. Pure apart from the
 * injected repository, so it is tested without Next or a database.
 */

/** This app, as the Hub names it. */
export const REVIEW_BRIDGE_APP = { id: "sunny", name: "Ask Sunny" } as const;

export const REVIEW_BRIDGE_PATH = "/api/ai-training/review-bridge";
export const HUB_NOTIFY_PATH = "/api/ai-training/notify";
export const MAX_BRIDGE_BYTES = 100_000;
const HUB_NOTIFY_TIMEOUT_MS = 10_000;

type Env = Record<string, string | undefined>;

/**
 * The shared key, or null (the bridge is off) when unset, shorter than 24
 * characters, or the same as either sync key: a key that also opens the sync
 * receiver, or that the Hub already holds for publishing lessons, must not
 * also open everyone's submissions.
 */
export function reviewBridgeKey(env: Env = process.env): string | null {
  const key = (env.AI_TRAINING_REVIEW_KEY ?? "").trim();
  if (key.length < MIN_SYNC_KEY_LENGTH) return null;
  const others = [env.AI_TRAINING_SYNC_KEY, env.AI_TRAINING_HUB_SYNC_KEY].map((k) => (k ?? "").trim());
  return others.includes(key) ? null : key;
}

/** The Hub's base address (the same one lessons are published to), https only (http only for localhost). */
export function hubBaseUrl(env: Env = process.env): string | null {
  const url = (env.AI_TRAINING_HUB_SYNC_URL ?? "").trim().replace(/\/+$/, "");
  const secure = /^https:\/\//.test(url) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(url);
  return secure ? url : null;
}

/** This app's own public address, for links back to a lesson; null when not known. */
export function thisAppBaseUrl(env: Env = process.env): string | null {
  const site = (env.NEXT_PUBLIC_SITE_URL ?? "").trim().replace(/\/+$/, "");
  if (/^https?:\/\/\S+$/.test(site)) return site;
  const production = (env.VERCEL_PROJECT_PRODUCTION_URL ?? "").trim().replace(/\/+$/, "");
  return production && !/[\s/]/.test(production) ? `https://${production}` : null;
}

const digest = (value: string) => createHash("sha256").update(value).digest();

function keyMatches(headers: Headers, key: string): boolean {
  const presented = /^Bearer\s+(.+)$/i.exec(headers.get("authorization") ?? "")?.[1]?.trim() ?? "";
  // Comparing fixed-length digests keeps the comparison constant-time whatever was presented.
  return presented.length > 0 && timingSafeEqual(digest(presented), digest(key));
}

/** A submission as the Hub reads it: never who it is in this app's sign-in (subject) or their email. */
export interface BridgeSubmission {
  id: string;
  lessonId: string | null;
  lessonTitle: string | null;
  lessonUrl: string | null;
  userName: string;
  title: string;
  body: string;
  linkUrl: string | null;
  files: SubmissionFile[];
  status: SubmissionStatus;
  feedback: string;
  reviewedByName: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

export interface BridgeDeps {
  /** `reviewBridgeKey()`; null answers 404. */
  key: string | null;
  /** This app's AI Training editors (lower-case emails). */
  editors: readonly string[];
  /** This app's public address, for `lessonUrl`. */
  baseUrl: string | null;
  list: (status: SubmissionStatus | "all") => Promise<TrainingSubmission[]>;
  /**
   * Saves the review as this app's own Manage screen does, bells included;
   * false when the submission does not exist.
   */
  review: (id: string, status: SubmissionStatus, feedback: string, reviewerName: string, reviewerEmail: string) => Promise<boolean>;
  /** The files on a submission; null when it does not exist. */
  filesOf: (id: string) => Promise<SubmissionFile[] | null>;
  /** A one-hour link named after the file. */
  open: (file: SubmissionFile) => Promise<string>;
  /**
   * Who sent work since a day: name, status and time only, for the other apps' Assignments trackers (Pau,
   * 15 Dec 2026). Absent = the action is unknown.
   */
  submitters?: (since: string) => Promise<Submitter[]>;
}

type Status = 200 | 400 | 401 | 403 | 404 | 413 | 500;
export type BridgeResult = { status: Status; body: Record<string, unknown> };

const refuse = (status: Status, error: string): BridgeResult => ({ status, body: { error } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REVIEW_STATUSES: readonly SubmissionStatus[] = ["pending", "approved", "changes_requested"];
const DAY = /^20[0-9]{2}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/;
const readSince = (value: unknown): string | null => (typeof value === "string" && DAY.test(value) ? value : null);

export function toBridgeSubmission(s: TrainingSubmission, baseUrl: string | null): BridgeSubmission {
  return {
    id: s.id,
    lessonId: s.lessonId,
    lessonTitle: s.lessonTitle,
    lessonUrl: baseUrl && s.lessonHref ? `${baseUrl}${s.lessonHref}` : null,
    userName: s.userName,
    title: s.title,
    body: s.body,
    linkUrl: s.linkUrl,
    files: s.files.map((f) => ({ name: f.name, path: f.path, size: f.size })),
    status: s.status,
    feedback: s.feedback,
    reviewedByName: s.reviewedByName,
    reviewedAt: s.reviewedAt,
    createdAt: s.createdAt,
  };
}

export async function handleReviewBridge(req: { headers: Headers; text(): Promise<string> }, deps: BridgeDeps): Promise<BridgeResult> {
  if (!deps.key) return refuse(404, "not found");
  if (!keyMatches(req.headers, deps.key)) return refuse(401, "the review key was not accepted");

  const text = await req.text();
  if (Buffer.byteLength(text, "utf8") > MAX_BRIDGE_BYTES) return refuse(413, "the request is too large");
  let payload: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(text);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return refuse(400, "the request could not be read");
    payload = parsed as Record<string, unknown>;
  } catch {
    return refuse(400, "the request could not be read");
  }

  // "Who submitted" for the other apps' Assignments trackers: the key alone, as the Hub's bell notice. It gives names,
  // review statuses and times, never the work, an email or a sign-in id, so it names no reviewer.
  if (payload.action === "submitters" && deps.submitters) {
    const since = readSince(payload.since);
    if (!since) return refuse(400, "since must be a day (YYYY-MM-DD)");
    try {
      return { status: 200, body: { app: REVIEW_BRIDGE_APP.name, submitters: await deps.submitters(since) } };
    } catch (error) {
      console.error("[ai-training] review bridge: who submitted could not be read:", error);
      return refuse(500, "the submissions could not be read or saved just now");
    }
  }

  const reviewerEmail = typeof payload.reviewerEmail === "string" ? payload.reviewerEmail.trim().toLowerCase() : "";
  if (!reviewerEmail || !deps.editors.includes(reviewerEmail)) return refuse(403, "you are not on its AI Training editor list");

  try {
    switch (payload.action) {
      case "list": {
        const status = payload.status ?? "all";
        if (status !== "all" && !REVIEW_STATUSES.includes(status as SubmissionStatus)) return refuse(400, "unknown status");
        const rows = await deps.list(status as SubmissionStatus | "all");
        return { status: 200, body: { app: REVIEW_BRIDGE_APP.name, submissions: rows.slice(0, 300).map((s) => toBridgeSubmission(s, deps.baseUrl)) } };
      }
      case "review": {
        if (typeof payload.id !== "string" || !UUID.test(payload.id)) return refuse(400, "unknown submission");
        if (!REVIEW_STATUSES.includes(payload.status as SubmissionStatus)) return refuse(400, "unknown status");
        const feedback = payload.feedback ?? "";
        if (typeof feedback !== "string") return refuse(400, "the feedback could not be read");
        if (feedback.trim().length > 10_000) return refuse(400, "the feedback is too long (10,000 characters at most)");
        const name = typeof payload.reviewerName === "string" ? payload.reviewerName.trim() : "";
        if (name.length > 120) return refuse(400, "the reviewer's name is too long");
        const saved = await deps.review(payload.id, payload.status as SubmissionStatus, feedback.trim(), name || reviewerEmail, reviewerEmail);
        return saved ? { status: 200, body: { ok: true } } : refuse(404, "that submission no longer exists");
      }
      case "open_file": {
        if (typeof payload.submissionId !== "string" || !UUID.test(payload.submissionId)) return refuse(404, "that file is not available");
        const files = await deps.filesOf(payload.submissionId);
        const file = files?.find((f) => f.path === payload.path);
        if (!file) return refuse(404, "that file is not available");
        return { status: 200, body: { url: await deps.open(file) } };
      }
      default:
        return refuse(400, "unknown action");
    }
  } catch (error) {
    console.error("[ai-training] review bridge failed:", error);
    return refuse(500, "the submissions could not be read or saved just now");
  }
}

type FetchLike = (url: string, init: RequestInit) => Promise<{ ok: boolean; status: number }>;

/**
 * Tells the Hub a submission arrived (or came back after "changes requested"),
 * so the Hub rings its reviewers' bell. Off unless the Hub's address and the
 * review key are both set. Never throws: the submission is already saved, and
 * a Hub that is down must not turn it into a failed submission.
 */
export async function tellHubAboutSubmission(
  input: { submissionId: string; submitterName: string; lessonTitle: string },
  env: Env = process.env,
  fetchImpl: FetchLike = fetch,
): Promise<"sent" | "off" | "failed"> {
  const url = hubBaseUrl(env);
  const key = reviewBridgeKey(env);
  if (!url || !key) return "off";
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), HUB_NOTIFY_TIMEOUT_MS);
  try {
    const res = await fetchImpl(`${url}${HUB_NOTIFY_PATH}`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({ app: REVIEW_BRIDGE_APP.id, ...input }),
      signal: controller.signal,
    });
    if (res.ok) return "sent";
    console.error(`[ai-training] the Leadership Hub did not take the submission notice (HTTP ${res.status}).`);
    return "failed";
  } catch (error) {
    console.error("[ai-training] the Leadership Hub could not be told about a submission:", error);
    return "failed";
  } finally {
    clearTimeout(timer);
  }
}
