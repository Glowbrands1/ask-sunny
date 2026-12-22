import "server-only";

import { getSupabaseAdmin } from "@/lib/supabase/server";
import { AuthError } from "@/lib/auth/types";
import type { ChatConversation } from "@/types";
import { isClientConversationId } from "./client-ids";
import { CONVERSATION_REFUSED, ChatStoreError } from "./errors";
import { getOwnConversation } from "./store";

/**
 * ARCHIVED CHATS (Pau, 22 Dec 2026: "can we do like a 90 day clean up?").
 *
 * Every night a chat with no activity for 90 days is archived: `archived_at` is set and nothing else changes. It leaves
 * the History list and the assistant no longer uses it to remember a person (`person-memory-store.ts` already leaves
 * archived chats out). NEVER A DELETE: setting `deleted_at` destroys the messages (the purge trigger), and an old chat
 * may be needed for an HR question. Forms are other tables and are never touched. The person reopens one from
 * "Archived chats" in the History panel.
 */
export const ARCHIVE_AFTER_DAYS = 90;
export const ARCHIVED_PAGE = 50;

export interface ArchivedChat {
  id: string;
  title: string;
  updatedAt: string;
}

/** Archives every account's chats with no activity for 90 days, and says how many. */
export async function archiveInactiveChats(now: Date = new Date()): Promise<{ archived: number; cutoff: string }> {
  const supabase = getSupabaseAdmin();
  const cutoff = new Date(now.getTime() - ARCHIVE_AFTER_DAYS * 86_400_000).toISOString();
  const idle = () =>
    supabase
      .from("chat_conversations")
      .update({ archived_at: now.toISOString() }, { count: "exact" })
      .is("deleted_at", null)
      .is("archived_at", null)
      .lt("updated_at", cutoff)
      .lt("created_at", cutoff);
  // An old chat brought in by Import counts its 90 days from the import, or it would leave the same night.
  let archived = 0;
  for (const run of [() => idle().is("imported_at", null), () => idle().lt("imported_at", cutoff)]) {
    const { error, count } = await run();
    // The database's message can quote a row; only its code leaves here.
    if (error) throw new Error(`chat archive update failed (${error.code ?? "unknown"})`);
    archived += count ?? 0;
  }
  return { archived, cutoff };
}

/** One page of this person's own archived chats, last active first. Titles only, never the messages. */
export async function listOwnArchived(userId: string, offset = 0): Promise<{ chats: ArchivedChat[]; more: boolean }> {
  const { data, error } = await getSupabaseAdmin()
    .from("chat_conversations")
    .select("client_conversation_id, title, updated_at")
    .eq("user_id", userId)
    .is("deleted_at", null)
    .not("archived_at", "is", null)
    .order("updated_at", { ascending: false })
    .order("id", { ascending: true })
    .range(offset, offset + ARCHIVED_PAGE);
  if (error) throw new ChatStoreError("Ask Sunny could not load your archived chats just now. Please try again.");
  const rows = (data ?? []) as { client_conversation_id: string; title: string | null; updated_at: string }[];
  return {
    chats: rows.slice(0, ARCHIVED_PAGE).map((row) => ({ id: row.client_conversation_id, title: row.title ?? "", updatedAt: row.updated_at })),
    more: rows.length > ARCHIVED_PAGE,
  };
}

/**
 * Puts one of this person's own chats back in History and returns it. `updated_at` becomes now, so it is at the top of
 * the list and its 90 days start again (otherwise the next night would archive it straight back).
 */
export async function reopenOwnConversation(userId: string, clientConversationId: string, now: Date = new Date()): Promise<ChatConversation> {
  if (!isClientConversationId(clientConversationId)) throw new AuthError("forbidden", CONVERSATION_REFUSED);
  const { error } = await getSupabaseAdmin()
    .from("chat_conversations")
    .update({ archived_at: null, updated_at: now.toISOString() })
    .eq("user_id", userId)
    .eq("client_conversation_id", clientConversationId)
    .is("deleted_at", null)
    .not("archived_at", "is", null);
  if (error) throw new ChatStoreError("Ask Sunny could not reopen that chat just now. Please try again.");
  // Refuses, in the one sentence, a chat that is missing, deleted or somebody else's.
  return getOwnConversation(userId, clientConversationId);
}
