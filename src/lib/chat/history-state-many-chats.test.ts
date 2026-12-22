import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fakeChatSupabase } from "@/test/fake-chat-supabase";

/**
 * A production account with 2,893 chats (22 Dec 2026): the database's API returns 1,000 rows a read, and the history
 * state read had no order, so the newest chats were missing and the browser stopped saving the open one after a reload.
 */
const ME = "11111111-1111-4111-8111-111111111111";
const COUNT = 2_300;
const id = (n: number) => `conv_${String(n).padStart(6, "0")}`;

describe("ownHistoryState for an account with thousands of chats", () => {
  beforeEach(() => vi.resetModules());
  afterEach(() => vi.doUnmock("@/lib/supabase/server"));

  it("reports every chat, the newest deletion, and each chat's turns", async () => {
    const db = fakeChatSupabase({
      chat_conversations: Array.from({ length: COUNT }, (_, n) => ({
        id: `row-${String(n).padStart(6, "0")}`, user_id: ME, client_conversation_id: id(n),
        created_at: new Date(Date.UTC(2026, 9, 1) + n * 60_000).toISOString(), deleted_at: n === COUNT - 2 ? "2026-12-21T17:01:23Z" : null,
      })),
      chat_messages: [0, 1].map((n) => ({ id: `m-${n}`, user_id: ME, conversation_id: `row-${String(COUNT - 1).padStart(6, "0")}`, client_message_id: `msg_${n}` })),
    });
    vi.doMock("@/lib/supabase/server", () => ({ getSupabaseAdmin: () => db.client }));
    const { ownHistoryState } = await import("./store");
    const state = await ownHistoryState(ME);
    expect(state.stored).toHaveLength(COUNT - 1);
    expect(state.stored.find((entry) => entry.id === id(COUNT - 1))).toEqual({ id: id(COUNT - 1), messages: 2 });
    expect(state.deleted).toEqual([id(COUNT - 2)]);
  });
});
