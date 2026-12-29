import { weekOf, type AssignmentMark, type AssignmentPeriod, type AssignmentPerson, type Extension } from "./assignments";
import { REVIEW_BRIDGE_PATH, hubBaseUrl, reviewBridgeKey } from "./review-bridge";
import { HUB_APP_NAME } from "./sync";

/**
 * AI TRAINING -> ASSIGNMENTS: WHO SUBMITTED, IN EVERY APP (Pau, 15 Dec 2026: "make sure this syncs to those who actually
 * submitted ... and if approved make sure it also syncs here ... in all apps ... bubble sunny and leadership").
 *
 * People send AI Training work in this app, its sibling app or the Leadership Hub, and each app keeps its own. The tracker
 * reads all three: this app's own table, and the other two over the key they already share for reviewing
 * (AI_TRAINING_REVIEW_KEY):
 *
 *  - the sibling app: POST <AI_TRAINING_SYNC_URL>/api/ai-training/review-bridge { action: "submitters", since }
 *  - the Hub:         POST <AI_TRAINING_HUB_SYNC_URL>/api/ai-training/submitters { since }
 *
 * Each answers { submitters: [{ id, userName, status, createdAt }] }: who sent work, when, and whether it was approved.
 * Never the work, an email or a sign-in id. The Hub also sends its `roster` (Pau, 28 Dec 2026: marks set in one app never
 * reached the others): the people, marks and chosen periods this tracker then shows instead of its own. An app that is off, down or slow is listed as unreachable and the grid says
 * so; it never fails the page. Pure apart from the injected fetch.
 */

export const HUB_SUBMITTERS_PATH = "/api/ai-training/submitters";
export const MAX_SUBMITTERS = 2000;
const TIMEOUT_MS = 6_000;

export type SubmitterStatus = "pending" | "approved" | "changes_requested";

/** One row as the apps send it. */
export interface Submitter {
  /** The submission's id, from an app new enough to send it. */
  id?: string;
  userName: string;
  status: SubmitterStatus;
  /** ISO time. */
  createdAt: string;
}

export interface SubmitterSource {
  app: string;
  url: string;
  body: Record<string, unknown>;
}

type Env = Record<string, string | undefined>;

const secure = (raw: string | undefined): string | null => {
  const url = (raw ?? "").trim().replace(/\/+$/, "");
  return /^https:\/\//.test(url) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(url) ? url : null;
};

/** The other two apps, those with an address; none when the review key is unset. */
export function submitterSources(since: string, env: Env = process.env): { key: string; sources: SubmitterSource[] } | null {
  const key = reviewBridgeKey(env);
  if (!key) return null;
  const sources: SubmitterSource[] = [];
  const sibling = secure(env.AI_TRAINING_SYNC_URL);
  if (sibling) {
    sources.push({
      app: (env.AI_TRAINING_SYNC_APP_NAME ?? "").trim() || "the other app",
      url: `${sibling}${REVIEW_BRIDGE_PATH}`,
      body: { action: "submitters", since },
    });
  }
  const hub = hubBaseUrl(env);
  if (hub) sources.push({ app: HUB_APP_NAME, url: `${hub}${HUB_SUBMITTERS_PATH}`, body: { since } });
  return { key, sources };
}

const STATUSES: readonly SubmitterStatus[] = ["pending", "approved", "changes_requested"];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MONTH = /^20[0-9]{2}-(0[1-9]|1[0-2])$/;
const DAY = /^20[0-9]{2}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/;

/** The Hub's roster, marks and the periods its reviewers chose (by submission id). */
export interface HubRoster {
  people: AssignmentPerson[];
  marks: AssignmentMark[];
  periods: Record<string, AssignmentPeriod>;
}

/** The roster in the Hub's answer; null when it sent none (a Hub older than 28 Dec 2026). Rows that cannot be read are dropped. */
export function readRoster(body: unknown): HubRoster | null {
  const roster = (body as { roster?: Record<string, unknown> } | null)?.roster;
  if (!roster || !Array.isArray(roster.people) || !Array.isArray(roster.marks) || !Array.isArray(roster.periods)) return null;
  const rows = (list: unknown[]) => list.filter((r): r is Record<string, unknown> => !!r && typeof r === "object");
  const day = (v: unknown): string | null => (typeof v === "string" && DAY.test(v) ? v : null);
  const period = (raw: unknown): AssignmentPeriod | null => {
    const p = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const week = day(p.week);
    if (week) return weekOf(week) === week ? { week } : null;
    return typeof p.month === "string" && MONTH.test(p.month) && (p.half === 0 || p.half === 1) ? { month: p.month, half: p.half } : null;
  };
  const extension = (raw: unknown): { extension?: Extension } => {
    if (!raw || typeof raw !== "object") return {};
    const e = raw as Record<string, unknown>;
    return { extension: { requestedOn: day(e.requestedOn), dueOn: day(e.dueOn), approvedBy: typeof e.approvedBy === "string" ? e.approvedBy : null } };
  };
  return {
    people: rows(roster.people).flatMap((r) =>
      typeof r.id === "string" && typeof r.name === "string" && r.name.trim()
        ? [{
            id: r.id,
            name: r.name,
            group: typeof r.group === "string" ? r.group : null,
            startDate: typeof r.startDate === "string" ? r.startDate : null,
            sortOrder: typeof r.sortOrder === "number" ? r.sortOrder : null,
            cadence: r.cadence === "week" ? "week" : "half",
          }]
        : [],
    ),
    marks: rows(roster.marks).flatMap((r) => {
      const p = period(r.period);
      return p && typeof r.personId === "string" && (r.state === "done" || r.state === "extended") ? [{ personId: r.personId, period: p, state: r.state, ...extension(r.extension) }] : [];
    }),
    periods: Object.fromEntries(
      rows(roster.periods).flatMap((r) => {
        const p = period(r.period);
        return p && typeof r.submissionId === "string" ? [[r.submissionId, p] as const] : [];
      }),
    ),
  };
}

/** The rows of an answer that can be read; anything else is dropped. */
export function readSubmitters(body: unknown): Submitter[] | null {
  const list = (body as { submitters?: unknown } | null)?.submitters;
  if (!Array.isArray(list)) return null;
  const out: Submitter[] = [];
  for (const raw of list.slice(0, MAX_SUBMITTERS)) {
    const r = raw as Record<string, unknown> | null;
    const userName = typeof r?.userName === "string" ? r.userName.trim().slice(0, 200) : "";
    const createdAt = typeof r?.createdAt === "string" ? r.createdAt : "";
    if (!userName || Number.isNaN(Date.parse(createdAt))) continue;
    const status = STATUSES.includes(r?.status as SubmitterStatus) ? (r!.status as SubmitterStatus) : "pending";
    out.push({ ...(typeof r?.id === "string" && UUID.test(r.id) ? { id: r.id.toLowerCase() } : {}), userName, status, createdAt });
  }
  return out;
}

type FetchLike = (url: string, init: RequestInit) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

/** Reads the other two apps at once. */
export async function fetchRemoteSubmitters(
  since: string,
  env: Env = process.env,
  fetchImpl: FetchLike = fetch,
): Promise<{ rows: (Submitter & { app: string })[]; unreachable: string[]; roster: HubRoster | null }> {
  const config = submitterSources(since, env);
  if (!config) return { rows: [], unreachable: [], roster: null };
  const results = await Promise.all(
    config.sources.map(async (source) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
      try {
        const res = await fetchImpl(source.url, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${config.key}` },
          body: JSON.stringify(source.body),
          signal: controller.signal,
          cache: "no-store",
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const answer = await res.json();
        const rows = readSubmitters(answer);
        if (!rows) throw new Error("the answer could not be read");
        return { app: source.app, rows, roster: source.app === HUB_APP_NAME ? readRoster(answer) : null };
      } catch (error) {
        console.error(`[ai-training] assignments: could not read who submitted in ${source.app}:`, error);
        return { app: source.app, rows: null, roster: null };
      } finally {
        clearTimeout(timer);
      }
    }),
  );
  return {
    rows: results.flatMap((r) => (r.rows ?? []).map((row) => ({ ...row, app: r.app }))),
    unreachable: results.filter((r) => !r.rows).map((r) => r.app),
    roster: results.find((r) => r.roster)?.roster ?? null,
  };
}
