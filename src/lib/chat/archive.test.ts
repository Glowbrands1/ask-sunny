import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fakeChatSupabase, type FakeChatSupabase } from "@/test/fake-chat-supabase";

/** Pau, 22 Dec 2026: "can we do like a 90 day clean up?" — archived after 90 days without activity, never deleted, and reopened by its owner. */
const ME = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const NOW = new Date("2026-12-22T08:30:00.000Z");
const ago = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString();
const id = (name: string) => `conv_mxw6gt7x${name.padEnd(7, "0")}`;
const chat = (name: string, active: number, over: Record<string, unknown> = {}) => ({
  id: `row-${name}`, user_id: ME, client_conversation_id: id(name), title: name, created_at: ago(200), updated_at: ago(active), deleted_at: null, archived_at: null, imported_at: null, ...over,
});

let db: FakeChatSupabase;
const row = (name: string) => db.tables.chat_conversations.find((entry) => entry.id === `row-${name}`)!;
const archive = () => import("./archive");
const store = () => import("./store");

beforeEach(() => {
  vi.resetModules();
  db = fakeChatSupabase({
    chat_conversations: [
      chat("old", 91), chat("recent", 89), chat("theirs", 120, { user_id: OTHER }),
      chat("deleted", 120, { deleted_at: ago(100), title: null }), chat("imported", 120, { imported_at: ago(1) }), chat("oldimport", 120, { imported_at: ago(95) }),
    ],
    chat_messages: [{ id: "m-1", user_id: ME, conversation_id: "row-old", client_message_id: "msg_1", role: "user", content: "hello", created_at: ago(91), position: 0, metadata: {} }],
  });
  vi.doMock("@/lib/supabase/server", () => ({ getSupabaseAdmin: () => db.client }));
});
afterEach(() => vi.doUnmock("@/lib/supabase/server"));

describe("the nightly 90-day archive", () => {
  it("archives every account's chats idle for 90 days, and only those; no message is lost", async () => {
    const outcome = await (await archive()).archiveInactiveChats(NOW);
    expect(outcome.archived).toBe(3);
    expect(["old", "theirs", "oldimport"].map((name) => row(name).archived_at)).toEqual(Array(3).fill(NOW.toISOString()));
    expect(["recent", "deleted", "imported"].map((name) => row(name).archived_at)).toEqual([null, null, null]);
    expect(row("old").deleted_at).toBeNull();
    expect(db.tables.chat_messages).toHaveLength(1);
    expect((await (await archive()).archiveInactiveChats(NOW)).archived).toBe(0);
  });

  it("leaves the History list, and the browser is told which are archived", async () => {
    await (await archive()).archiveInactiveChats(NOW);
    const { listOwnConversations, ownHistoryState } = await store();
    expect((await listOwnConversations(ME)).map((entry) => entry.title)).not.toContain("old");
    const state = await ownHistoryState(ME);
    expect([...state.archived].sort()).toEqual([id("old"), id("oldimport")].sort());
    expect(state.stored.map((entry) => entry.id)).toContain(id("old"));
  });

  it("a failed update throws, without the database's own message", async () => {
    db.failOn("chat_conversations");
    await expect((await archive()).archiveInactiveChats(NOW)).rejects.toThrow("chat archive update failed (XX000)");
  });
});

describe("reopening an archived chat", () => {
  it("lists the person's own archived chats only, and brings one back whole with its 90 days restarted", async () => {
    const { archiveInactiveChats, listOwnArchived, reopenOwnConversation } = await archive();
    await archiveInactiveChats(NOW);
    expect((await listOwnArchived(ME)).chats.map((entry) => entry.id).sort()).toEqual([id("old"), id("oldimport")].sort());
    const reopened = await reopenOwnConversation(ME, id("old"), NOW);
    expect(reopened.messages.map((message) => message.content)).toEqual(["hello"]);
    expect((await archiveInactiveChats(NOW)).archived).toBe(0);
    expect((await listOwnArchived(ME)).chats.map((entry) => entry.id)).toEqual([id("oldimport")]);
  });

  it("refuses somebody else's chat and changes nothing", async () => {
    const { archiveInactiveChats, reopenOwnConversation } = await archive();
    await archiveInactiveChats(NOW);
    await expect(reopenOwnConversation(ME, id("theirs"), NOW)).rejects.toThrow("not available");
    expect(row("theirs").archived_at).toBe(NOW.toISOString());
  });

  it("pages, and says when there are more", async () => {
    db.tables.chat_conversations = Array.from({ length: 60 }, (_, n) => chat(`p${n}`, 100 + n, { archived_at: ago(1) }));
    const { listOwnArchived } = await archive();
    const [first, second] = [await listOwnArchived(ME), await listOwnArchived(ME, 50)];
    expect([first.chats.length, first.more, second.chats.length, second.more]).toEqual([50, true, 10, false]);
  });

  it("a chat continued in an open tab is in use again; an old copy sent again is not", async () => {
    await (await archive()).archiveInactiveChats(NOW);
    const { saveOwnConversation } = await store();
    const payload = { clientConversationId: id("old"), title: "old", createdAt: ago(200), updatedAt: ago(91), messages: [] };
    await saveOwnConversation(ME, payload);
    expect(row("old").archived_at).toBe(NOW.toISOString());
    await saveOwnConversation(ME, { ...payload, updatedAt: new Date(NOW.getTime() + 60_000).toISOString() });
    expect(row("old").archived_at).toBeNull();
  });
});
