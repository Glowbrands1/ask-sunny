import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The AI Training reviewer, leadership meeting 11 Dec 2026: "I don't want all of the notifications. The only thing that
 * I was requesting was if somebody submitted their AI homework in Ask Sunny, I had to go into Ask Sunny to approve it.
 * It didn't show up in the leadership hub for me to review." Asked about terminations: "I don't think that's necessary
 * for us to have in there. It was mostly just getting the AI training."
 *
 * So the Hub is sent, and may mark read, only AI Training notifications. Invented people and addresses.
 */
type Row = { id: string; recipient_email: string; kind: string; title: string; body: string; href: string | null; created_at: string; read_at: string | null };
const db = vi.hoisted(() => ({ rows: [] as Row[], marked: [] as string[][] }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/notifications/repository", () => ({
  markNotificationsRead: vi.fn(async (_email: string, ids: string[]) => {
    db.marked.push(ids);
  }),
}));
vi.mock("@/lib/supabase/server", () => ({
  getSupabaseAdmin: () => ({
    from: () => ({
      select: (_columns: string, opts?: { head?: boolean }) => {
        const filters: ((r: Row) => boolean)[] = [];
        let limit = Infinity;
        const run = () => {
          const rows = db.rows.filter((r) => filters.every((f) => f(r))).sort((a, b) => b.created_at.localeCompare(a.created_at));
          return opts?.head ? { data: null, count: rows.length, error: null } : { data: rows.slice(0, limit), error: null };
        };
        const q = {
          eq: (c: keyof Row, v: string) => (filters.push((r) => r[c] === v), q),
          is: (c: keyof Row, v: null) => (filters.push((r) => r[c] === v), q),
          in: (c: keyof Row, v: string[]) => (filters.push((r) => v.includes(r[c] as string)), q),
          like: (c: keyof Row, pattern: string) => {
            const prefix = pattern.replace(/%$/, "").replace(/\\_/g, "_");
            filters.push((r) => String(r[c]).startsWith(prefix));
            return q;
          },
          order: () => q,
          limit: (n: number) => ((limit = n), q),
          then: (resolve: (v: unknown) => unknown) => resolve(run()),
        };
        return q;
      },
    }),
  }),
}));

import { hubBellForPartner, listHubBellNotifications, markHubBellRead } from "./hub-bell";

const REVIEWER = "rowan.fielding@example.com";
const at = (m: number) => new Date(Date.UTC(2026, 11, 11, 15, m)).toISOString();
const note = (id: number, kind: string, minute: number, read_at: string | null = null, to = REVIEWER): Row => ({
  id: `00000000-0000-4000-8000-${String(id).padStart(12, "0")}`,
  recipient_email: to,
  kind,
  title: kind,
  body: `${kind} body`,
  href: "/ai-training",
  created_at: at(minute),
  read_at,
});

beforeEach(() => {
  db.marked = [];
  db.rows = [
    note(1, "ai_training_submission", 1),
    note(2, "woven_termination", 2),
    note(3, "form_hr_approval_request", 3),
    note(4, "ai_training_resubmission", 4),
    note(5, "account_disabled_terminated", 5),
    note(6, "ai_training_reviewed", 6, at(7)),
    note(7, "ai_training_submission", 8, null, "wren.halloway@example.com"),
    note(8, "aiXtraining_lookalike", 9),
  ];
});

describe("the Hub's bell carries only AI Training", () => {
  it("lists that person's AI Training notifications, never a termination or a form request", async () => {
    const bell = await listHubBellNotifications(REVIEWER, 30);
    expect(bell.items.map((n) => n.kind)).toEqual(["ai_training_reviewed", "ai_training_resubmission", "ai_training_submission"]);
    expect(bell.unread).toBe(2);
  });

  it("the answer to the Hub holds only AI Training, whatever the reader returns", async () => {
    const answer = await hubBellForPartner(
      { email: REVIEWER, action: "list" },
      {
        isActive: async () => true,
        list: async () => ({
          items: [
            { id: "a", kind: "woven_termination", title: "t", body: "", href: null, createdAt: at(1), readAt: null },
            { id: "b", kind: "ai_training_submission", title: "s", body: "", href: null, createdAt: at(2), readAt: null },
          ],
          unread: 1,
        }),
        markRead: async () => {},
      },
    );
    expect(answer.items.map((n) => n.kind)).toEqual(["ai_training_submission"]);
  });

  it("Mark all read in the Hub marks only AI Training read here; terminations and form requests stay unread", async () => {
    await markHubBellRead(REVIEWER, null);
    expect(db.marked).toHaveLength(1);
    expect([...db.marked[0]].sort()).toEqual([note(1, "", 0).id, note(4, "", 0).id]);
  });

  it("an id of a non-AI-Training notification sent by the Hub is not marked read", async () => {
    await markHubBellRead(REVIEWER, [note(2, "", 0).id, note(4, "", 0).id]);
    expect(db.marked).toEqual([[note(4, "", 0).id]]);
    await markHubBellRead(REVIEWER, [note(3, "", 0).id]);
    expect(db.marked).toHaveLength(1);
  });
});
