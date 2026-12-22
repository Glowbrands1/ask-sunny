import "server-only";

import { getSupabaseAdmin } from "@/lib/supabase/server";
import { chatHistoryStateChunkedEnabled, chatImportOwnOnlyEnabled, chatImportProvenOwnEnabled } from "@/lib/config/chat-quality-flags";
import { AuthError } from "@/lib/auth/types";
import type { ChatConversation, ChatMessage } from "@/types";
import { CONVERSATION_REFUSED, ChatStoreError } from "./errors";
import { isClientConversationId } from "./client-ids";
import type { ConversationPayload } from "./payload";

/**
 * ============================================================================
 * READING AND WRITING A PERSON'S OWN CHAT HISTORY
 * ============================================================================
 *
 * THE ONE RULE EVERYTHING HERE RESTS ON: every statement carries the caller's
 * own `user_id`, taken from the validated server session and from nowhere else.
 * Not from a body, not from an email, not from a header, not from the `conv_*`
 * id the browser minted — those are correlation keys and prove nothing.
 *
 * SCOPED IN THE STATEMENT, NOT AFTER IT. `eq("user_id", userId)` is on the
 * query rather than a filter applied to its result, which is the difference
 * between a rule the database enforces on every row it considers and a step a
 * future edit can forget. It is also why `(user_id, client_conversation_id)` is
 * the unique key: there is no lookup in this file that can resolve a
 * conversation without naming whose it is.
 *
 * WHAT A FORGED `conv_*` BUYS: nothing. It names a row the caller does not own,
 * the scoped lookup finds no row for them, and the read is refused with the
 * same sentence a genuinely missing conversation gets — so the endpoint cannot
 * be used to learn which ids are real. This is the pattern `assertOwnTurn` in
 * `lib/feedback/store.ts` established, applied to a different resource.
 *
 * ============================================================================
 * THERE IS NO CROSS-USER READ IN THIS FILE
 * ============================================================================
 *
 * Not behind a permission, not behind a role check, not behind a flag. Every
 * exported function takes `userId` as its first argument and uses it. An
 * administrative viewer would be a new function, a new route, a new permission
 * and a change to the privacy wording the History panel shows — which is the
 * friction it should have, and is out of scope here.
 *
 * ============================================================================
 * IT IS THE SECRET-KEY CLIENT, AND `server-only` IS WHY THAT IS SAFE
 * ============================================================================
 *
 * `getSupabaseAdmin()` bypasses row level security by design; the tables are
 * enabled, forced and policy-less so nothing else can reach them at all. The
 * `import "server-only"` at the top of this file makes importing it from a
 * client component a BUILD ERROR rather than a code-review question, which is
 * what keeps that key out of the browser bundle.
 */

/** Conversations one list read returns, most recently updated first. */
export const MAX_CONVERSATIONS = 50;

/** A hard ceiling on one read, so a pathological history cannot exhaust memory. */
const MAX_MESSAGES_PER_READ = 5_000;

/** Conversation ids per history-state read, so one request URL stays short. */
const HISTORY_STATE_BATCH = 100;
/** Rows the database's API returns in one read at most (PostgREST `max-rows`), whatever is asked for. */
const HISTORY_STATE_PAGE = 1_000;
/** Pages one state read takes: 20,000 conversations. Far above any real history; a bound. */
const HISTORY_STATE_MAX_PAGES = 20;
/** Batches of turn counts read at once, so an account with thousands of chats does not wait for them one by one. */
const HISTORY_STATE_PARALLEL = 8;

interface ConversationRow {
  id: string;
  client_conversation_id: string;
  /** Null only on a tombstone, which no read in this module returns. */
  title: string | null;
  created_at: string;
  updated_at: string;
}

interface MessageRow {
  conversation_id: string;
  client_message_id: string;
  role: "user" | "assistant";
  content: string;
  created_at: string;
  position: number;
  turn_id: string | null;
  metadata: Record<string, unknown> | null;
}

function unavailable(action: string): never {
  /*
   * The Postgres message can quote row contents — and rows here hold what
   * somebody asked Sunny about a named employee. It is never surfaced and never
   * logged from this module; an operator gets the detail from Supabase's own
   * logs, where it is already access-controlled.
   */
  throw new ChatStoreError(
    `Ask Sunny could not ${action} just now. Your conversation is still on this device — please try again.`,
  );
}

/**
 * Rebuilds the shape the chat surface has always rendered.
 *
 * THE BROWSER'S ID IS THE ID. A conversation read back from Postgres presents
 * as `conv_*`, not as the row's uuid, so the History panel, the chat screen and
 * the Overview band did not have to learn a second identifier — and a thread
 * started on another device opens here by exactly the same code path as one
 * started in this browser.
 *
 * `attachedDocumentIds` is always empty, and honestly so: chat has no
 * attachment system, the field is set to `[]` at both creation sites and never
 * populated, and inventing storage for it here would be inventing a feature.
 */
function toConversation(row: ConversationRow, messages: MessageRow[]): ChatConversation {
  return {
    id: row.client_conversation_id,
    /* Every read here excludes tombstones, so a title is always present. */
    title: row.title ?? "",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    attachedDocumentIds: [],
    messages: messages.map((message) => {
      const metadata = (message.metadata ?? {}) as Record<string, unknown>;
      return {
        ...metadata,
        id: message.client_message_id,
        role: message.role,
        content: message.content,
        createdAt: message.created_at,
        ...(message.turn_id ? { turnId: message.turn_id } : {}),
      } as ChatMessage;
    }),
  };
}

/**
 * Orders a thread the way it was written.
 *
 * `position` first, because that is the array index the browser actually held.
 * `created_at` and then the row id break a tie deterministically, so two
 * concurrent appends that landed on the same position render in the same order
 * on every device instead of shuffling between reads.
 */
function inThreadOrder(a: MessageRow, b: MessageRow): number {
  if (a.position !== b.position) return a.position - b.position;
  const byTime = Date.parse(a.created_at) - Date.parse(b.created_at);
  if (Number.isFinite(byTime) && byTime !== 0) return byTime;
  return a.client_message_id.localeCompare(b.client_message_id);
}

/* ------------------------------------------------------------------ reads -- */

/**
 * This person's history. Never anybody else's — there is no argument through
 * which another user's id could reach this query.
 */
export async function listOwnConversations(
  userId: string,
  limit: number = MAX_CONVERSATIONS,
): Promise<ChatConversation[]> {
  const supabase = getSupabaseAdmin();

  const { data: conversationRows, error: conversationError } = await supabase
    .from("chat_conversations")
    .select("id, client_conversation_id, title, created_at, updated_at")
    .eq("user_id", userId)
    /* A tombstone is not history. See `deleted_at` in the migration. */
    .is("deleted_at", null)
    .is("archived_at", null)
    .order("updated_at", { ascending: false })
    .limit(Math.min(Math.max(limit, 1), MAX_CONVERSATIONS));

  if (conversationError) unavailable("load your history");

  const conversations = (conversationRows ?? []) as ConversationRow[];
  if (conversations.length === 0) return [];

  const { data: messageRows, error: messageError } = await supabase
    .from("chat_messages")
    .select(
      "conversation_id, client_message_id, role, content, created_at, position, turn_id, metadata",
    )
    /*
     * SCOPED BY THE READER AS WELL AS BY THE CONVERSATION. The conversation ids
     * were just read under this person's own id so the `in` is already safe —
     * and the second predicate is here anyway, because a read of message
     * content should not depend on a previous query having been written
     * correctly.
     */
    .eq("user_id", userId)
    .in(
      "conversation_id",
      conversations.map((row) => row.id),
    )
    .limit(MAX_MESSAGES_PER_READ);

  if (messageError) unavailable("load your history");

  const byConversation = new Map<string, MessageRow[]>();
  for (const message of (messageRows ?? []) as MessageRow[]) {
    const bucket = byConversation.get(message.conversation_id) ?? [];
    bucket.push(message);
    byConversation.set(message.conversation_id, bucket);
  }

  return conversations.map((row) =>
    toConversation(row, (byConversation.get(row.id) ?? []).sort(inThreadOrder)),
  );
}

/**
 * One conversation, by the browser's own id, for the person who owns it.
 *
 * REFUSES IDENTICALLY for a conversation that does not exist, one that belongs
 * to somebody else, and an id that is not the shape this application mints. A
 * caller learns nothing from the difference, because there is no difference to
 * read.
 */
export async function getOwnConversation(
  userId: string,
  clientConversationId: string,
): Promise<ChatConversation> {
  if (!isClientConversationId(clientConversationId)) {
    throw new AuthError("forbidden", CONVERSATION_REFUSED);
  }

  const supabase = getSupabaseAdmin();

  const { data, error } = await supabase
    .from("chat_conversations")
    .select("id, client_conversation_id, title, created_at, updated_at")
    .eq("user_id", userId)
    .eq("client_conversation_id", clientConversationId)
    /*
     * A DELETED CONVERSATION READS AS A MISSING ONE, and gets the same refusal.
     * There is no state in which opening something the person deleted is the
     * right answer, and distinguishing it would tell a caller that an id they
     * guessed was once real.
     */
    .is("deleted_at", null)
    .maybeSingle();

  /*
   * A DATABASE FAILURE IS NOT A REFUSAL — the same distinction `assertOwnTurn`
   * draws. Telling somebody their own conversation is not theirs because
   * Supabase was briefly unreachable is both wrong and alarming.
   */
  if (error) unavailable("open that conversation");
  if (!data) throw new AuthError("forbidden", CONVERSATION_REFUSED);

  const row = data as ConversationRow;

  const { data: messageRows, error: messageError } = await supabase
    .from("chat_messages")
    .select(
      "conversation_id, client_message_id, role, content, created_at, position, turn_id, metadata",
    )
    .eq("user_id", userId)
    .eq("conversation_id", row.id)
    .limit(MAX_MESSAGES_PER_READ);

  if (messageError) unavailable("open that conversation");

  return toConversation(row, ((messageRows ?? []) as MessageRow[]).sort(inThreadOrder));
}

/**
 * ============================================================================
 * WHAT THE ACCOUNT SAYS ABOUT THIS PERSON'S HISTORY — IDS AND COUNTS ONLY
 * ============================================================================
 *
 * Three answers a hydrating browser needs and cannot work out for itself:
 *
 *   WHAT IS ALREADY STORED, AND HOW MUCH OF IT. The count is what makes a
 *   chunked import resumable — a large conversation crosses several requests,
 *   so "is it stored" is the wrong question. An interrupted run leaves a
 *   conversation that exists and is incomplete, and offering it again is the
 *   only way the rest of it arrives.
 *
 *   WHAT WAS DELETED. The tombstones, by their browser-local `conv_*` name, so
 *   a second device can drop its stale copy instead of resurrecting it.
 *
 *   WHEN HISTORY WAS LAST CLEARED. One instant that answers for every
 *   conversation created before it, including the ones this account never saw
 *   because they were never imported.
 *
 * NO CONTENT TRAVELS IN EITHER DIRECTION. No titles, no turns, no timestamps of
 * anything anybody wrote. This is deliberately not a second way to read a
 * conversation.
 */
export interface OwnHistoryState {
  stored: { id: string; messages: number }[];
  /** The stored ones that are archived (`archive.ts`): the browser takes its own copy of them off the list. */
  archived: string[];
  deleted: string[];
  clearedAt: string | null;
}

/** Tombstones one state read reports. Far above any real history; a bound. */
const MAX_TOMBSTONES = 1_000;

export async function ownHistoryState(userId: string): Promise<OwnHistoryState> {
  const supabase = getSupabaseAdmin();

  /*
   * EVERY CONVERSATION, A PAGE AT A TIME, NEWEST FIRST (a production chat, 22 Dec 2026). The database's API returns at
   * most 1,000 rows a read whatever `limit` asks for, and this read had no order, so an account with 2,893 chats got its
   * 1,000 oldest: its newest chats were missing from `stored` (the browser stopped saving them after a reload) and its
   * newest deletions from `deleted`.
   */
  const conversations: { id: string; client_conversation_id: string; deleted_at: string | null; archived_at: string | null }[] = [];
  for (let page = 0; page < HISTORY_STATE_MAX_PAGES; page += 1) {
    const { data: rows, error } = await supabase
      .from("chat_conversations")
      .select("id, client_conversation_id, deleted_at, archived_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .order("id", { ascending: true })
      .range(page * HISTORY_STATE_PAGE, (page + 1) * HISTORY_STATE_PAGE - 1);

    if (error) unavailable("check your history");

    conversations.push(...((rows ?? []) as typeof conversations));
    if ((rows ?? []).length < HISTORY_STATE_PAGE) break;
  }

  /*
   * `?? null` rather than `=== null`, because a column that was never set reads
   * as undefined through some clients and as null through others. Treating
   * "absent" as "deleted" would report every live conversation as a tombstone
   * and hide somebody's whole history.
   */
  const live = conversations.filter((row) => (row.deleted_at ?? null) === null);
  const deleted = conversations
    .filter((row) => (row.deleted_at ?? null) !== null)
    .slice(0, MAX_TOMBSTONES)
    .map((row) => row.client_conversation_id);

  /*
   * HOW MANY TURNS EACH LIVE CONVERSATION HOLDS. Read as ids rather than as a
   * grouped count because supabase-js has no `group by`, and a count per
   * conversation would be one round trip each. Bounded by the read cap above.
   */
  const counts = new Map<string, number>();
  if (live.length > 0) {
    /*
     * CHAT_HISTORY_STATE_CHUNKED_ENABLED: in batches. One `in` over every live
     * conversation put up to 1,500 ids in one request URL; for an account with
     * thousands of chats the read failed, this answered 503, and a freshly
     * signed-in browser showed "No conversations yet" (QA, 31 Oct 2026). Off,
     * the single read as before.
     */
    const ids = live.map((row) => row.id);
    const batches = chatHistoryStateChunkedEnabled() || ids.length > HISTORY_STATE_PAGE
      ? Array.from({ length: Math.ceil(ids.length / HISTORY_STATE_BATCH) }, (_, index) =>
          ids.slice(index * HISTORY_STATE_BATCH, (index + 1) * HISTORY_STATE_BATCH),
        )
      : [ids];
    for (let start = 0; start < batches.length; start += HISTORY_STATE_PARALLEL) {
      const reads = await Promise.all(
        batches.slice(start, start + HISTORY_STATE_PARALLEL).map((batch) =>
          supabase
            .from("chat_messages")
            .select("conversation_id")
            .eq("user_id", userId)
            .in("conversation_id", batch)
            .limit(MAX_MESSAGES_PER_READ),
        ),
      );
      for (const { data: messageRows, error: messageError } of reads) {
        if (messageError) unavailable("check your history");

        for (const row of (messageRows ?? []) as { conversation_id: string }[]) {
          counts.set(row.conversation_id, (counts.get(row.conversation_id) ?? 0) + 1);
        }
      }
    }
  }

  const { data: boundaryRow, error: boundaryError } = await supabase
    .from("chat_history_boundaries")
    .select("history_cleared_at")
    .eq("user_id", userId)
    .maybeSingle();

  if (boundaryError) unavailable("check your history");

  return {
    stored: live.map((row) => ({
      id: row.client_conversation_id,
      messages: counts.get(row.id) ?? 0,
    })),
    archived: live.filter((row) => (row.archived_at ?? null) !== null).map((row) => row.client_conversation_id),
    deleted,
    clearedAt:
      (boundaryRow as { history_cleared_at: string } | null)?.history_cleared_at ?? null,
  };
}

/* ----------------------------------------------------------------- writes -- */

export interface SaveOptions {
  /** True when this came from a person's explicit one-time import. */
  imported?: boolean;
}

/**
 * Stores a conversation and its turns, idempotently.
 *
 * ============================================================================
 * THE WHOLE THREAD IS SENT EVERY TIME, AND THAT IS WHAT MAKES IT SAFE
 * ============================================================================
 *
 * A save is not "append what is new" — the browser has no reliable way to know
 * what the server already took when a request timed out mid-flight. It sends
 * the thread as it stands, and the two unique constraints turn that into
 * convergence: the conversation is matched on `(user_id, client_conversation_id)`
 * and each turn on `(conversation_id, client_message_id)`, so a double-clicked
 * Import, a refresh mid-run, a retry after a network failure and a second tab
 * saving the same thread all end at one conversation with one copy of each turn.
 *
 * TURNS ARE UPSERTED RATHER THAN IGNORED ON CONFLICT, because a turn does
 * change after it is first written: the person rates the answer, and a form
 * they confirmed attaches its instance pointer. Ignoring the conflict would
 * freeze a message at the moment it was first synced.
 *
 * `position` IS REWRITTEN FROM THE ARRAY on every save, so the order the
 * browser holds stays the order Postgres holds.
 */
export type SaveOutcome =
  /** Written. */
  | "saved"
  /**
   * Refused because the person deleted it — a tombstone for this conversation,
   * or a Clear History boundary it sits behind.
   *
   * RETURNED RATHER THAN THROWN, because the two callers need opposite things
   * from it. A stale browser SYNCING must be told no, loudly, so it stops; an
   * IMPORT of a mixed batch must record it as one conversation declined and
   * carry on with the rest, exactly as it does for a seeded demo thread. A
   * thrown error could only serve one of them.
   */
  | "suppressed"
  /**
   * Refused because another account wrote it (CHAT_IMPORT_OWN_ONLY_ENABLED): a
   * browser's store is not keyed by account, so a chat one person had on a
   * shared browser was offered to the next person who signed in there.
   */
  | "another_account"
  /**
   * Refused because an IMPORT could not be proven this account's: an answered turn of it has no activity row recorded
   * for this account (CHAT_IMPORT_PROVEN_OWN_ENABLED). Distinct from "another_account": no other account is shown to
   * have written it, so the reason given never says so.
   */
  | "not_proven";

export async function saveOwnConversation(
  userId: string,
  payload: ConversationPayload,
  options: SaveOptions = {},
): Promise<SaveOutcome> {
  const supabase = getSupabaseAdmin();

  const { data: existing, error: lookupError } = await supabase
    .from("chat_conversations")
    .select("id, deleted_at, archived_at")
    .eq("user_id", userId)
    .eq("client_conversation_id", payload.clientConversationId)
    .maybeSingle();

  if (lookupError) unavailable("save that conversation");

  const row = existing as { id: string; deleted_at: string | null; archived_at?: string | null } | null;

  /*
   * A DELETED CONVERSATION IS NOT REOPENED BY WRITING TO IT.
   *
   * The tombstone keeps the slot, so a stale browser re-sending a thread the
   * person deleted on another device resolves to it here and is refused. This
   * is the server-side half of the suppression rule — the browser drops its own
   * copy on the next hydration, and until it does, nothing it sends can undo
   * the delete.
   */
  if (row?.deleted_at) return "suppressed";

  // CHAT_IMPORT_OWN_ONLY_ENABLED: another account's chat is not stored on this one.
  if (chatImportOwnOnlyEnabled() && (await writtenByAnotherAccount(userId, payload))) return "another_account";
  /*
   * CHAT_IMPORT_PROVEN_OWN_ENABLED: an IMPORT of a chat this account does not
   * hold yet must prove it is this account's — every answered turn recorded
   * for this account. No turn on record (no turn id, a turn with no activity
   * row, a turn with no actor) is not proof; it is declined (independent
   * review, 31 Oct 2026: the check above passed such a chat).
   */
  if (options.imported && !row && chatImportProvenOwnEnabled() && !(await provenOwn(userId, payload))) return "not_proven";

  /*
   * AND NOTHING FROM BEFORE A CLEAR COMES BACK EITHER. Clear History removes
   * the rows and records the instant; a conversation created at or before it is
   * one the person deleted, whether or not the account ever held it. Comparing
   * on `createdAt` rather than `updatedAt` is what stops a stale browser
   * rescuing one by continuing it after the fact.
   */
  const boundary = await clearBoundaryFor(userId);
  if (boundary !== null) {
    /*
     * THE HONEST-CLOCK CHECK. Usually the one that fires, and free.
     */
    const created = Date.parse(payload.createdAt);
    if (!Number.isFinite(created) || created <= Date.parse(boundary)) {
      return "suppressed";
    }

    /*
     * ======================================================================
     * AND THE ONE A WRONG CLOCK CANNOT TALK ITS WAY PAST
     * ======================================================================
     *
     * `createdAt` is `nowIso()` from the creating browser, so a machine whose
     * clock ran a day fast stamps its conversations into the future and the
     * check above waves them through. That is not a hypothetical: it is the
     * exact way a stale conversation defeated a Clear History it pre-dated.
     *
     * `turn_id` is the answer, because it is the one thing on a conversation
     * that the browser RECEIVED rather than chose. It names an
     * `activity_events` row whose `occurred_at` is server-set — defaulted
     * precisely so that a caller cannot backdate activity — so it says when a
     * turn really happened on this server's own clock.
     *
     * ANY turn at or before the boundary condemns the conversation, not all of
     * them. A thread from before the clear that a stale browser continued
     * afterwards is still a thread the person cleared; the turns they deleted
     * do not become undeleted because a later one was added on top.
     *
     * A GENUINELY NEW CONVERSATION IS UNAFFECTED, in both of its states: on its
     * first save it carries no turn id at all, because the answer has not come
     * back yet, and on every save after that its turn ids are events that
     * occurred after the clear.
     */
    if (await hasTurnAtOrBefore(userId, payload, boundary)) return "suppressed";
  }

  let conversationId = row?.id ?? null;

  if (conversationId) {
    // A chat continued after it was archived (a tab left open) is in use again; an old copy re-sent is not.
    const continued = Boolean(row?.archived_at) && Date.parse(payload.updatedAt) > Date.parse(row!.archived_at!);
    const { error } = await supabase
      .from("chat_conversations")
      .update({ title: payload.title, updated_at: payload.updatedAt, ...(continued ? { archived_at: null } : {}) })
      .eq("id", conversationId)
      /*
       * BOTH PREDICATES, ALWAYS. The id was just read under this person's own
       * scope, so the second is redundant today — and an update that can only
       * ever touch a row the caller owns should say so in the statement rather
       * than rely on the statement above it having been written correctly.
       */
      .eq("user_id", userId);

    if (error) unavailable("save that conversation");
  } else {
    const { data, error } = await supabase
      .from("chat_conversations")
      .insert({
        /*
         * FROM THE SESSION. There is no field on `ConversationPayload` through
         * which a caller could have supplied this, which is the guarantee —
         * a route cannot read what the type does not have.
         */
        user_id: userId,
        client_conversation_id: payload.clientConversationId,
        title: payload.title,
        created_at: payload.createdAt,
        updated_at: payload.updatedAt,
        imported_at: options.imported ? new Date().toISOString() : null,
      })
      .select("id")
      .maybeSingle();

    if (error) {
      /*
       * A UNIQUE VIOLATION HERE IS A RACE, NOT A FAULT: two tabs saved the same
       * new thread at once, or a retry overtook a request that had in fact
       * landed. The row the other writer created is the right one, so this
       * re-reads it and carries on — which is the behaviour that makes a
       * double-clicked Import produce one conversation rather than an error.
       */
      const { data: raced, error: raceError } = await supabase
        .from("chat_conversations")
        .select("id")
        .eq("user_id", userId)
        .eq("client_conversation_id", payload.clientConversationId)
        .maybeSingle();

      if (raceError || !raced) unavailable("save that conversation");
      conversationId = (raced as { id: string }).id;
    } else {
      conversationId = (data as { id: string } | null)?.id ?? null;
    }
  }

  if (!conversationId) unavailable("save that conversation");

  if (payload.messages.length === 0) return "saved";

  const { error: messageError } = await supabase.from("chat_messages").upsert(
    payload.messages.map((message) => ({
      conversation_id: conversationId,
      /* From the session, for the same reason as the conversation above. */
      user_id: userId,
      client_message_id: message.clientMessageId,
      role: message.role,
      content: message.content,
      created_at: message.createdAt,
      position: message.position,
      turn_id: message.turnId,
      metadata: message.metadata,
    })),
    { onConflict: "conversation_id,client_message_id" },
  );

  if (messageError) unavailable("save that conversation");

  return "saved";
}

/**
 * Deletes one of this person's conversations, or refuses.
 *
 * The messages go with it through `on delete cascade`. The refusal is the same
 * sentence a missing conversation gets, so a caller sweeping ids learns nothing
 * about which of them exist.
 */
export async function deleteOwnConversation(
  userId: string,
  clientConversationId: string,
): Promise<void> {
  if (!isClientConversationId(clientConversationId)) {
    throw new AuthError("forbidden", CONVERSATION_REFUSED);
  }

  const supabase = getSupabaseAdmin();

  /*
   * OWNERSHIP IS ESTABLISHED BEFORE ANYTHING IS DESTROYED, and separately from
   * the delete, so "that was not yours" and "that did not exist" are answered
   * before a destructive statement runs rather than inferred from how many rows
   * it happened to remove.
   */
  const { data, error } = await supabase
    .from("chat_conversations")
    .select("id, deleted_at")
    .eq("user_id", userId)
    .eq("client_conversation_id", clientConversationId)
    .maybeSingle();

  if (error) unavailable("delete that conversation");
  if (!data) throw new AuthError("forbidden", CONVERSATION_REFUSED);

  const row = data as { id: string; deleted_at: string | null };
  /* Deleting an already-deleted conversation is a no-op, not an error. */
  if (row.deleted_at) return;

  /*
   * ==========================================================================
   * A TOMBSTONE, NOT A HARD DELETE — AND THE CONTENT GOES ALL THE SAME
   * ==========================================================================
   *
   * A hard delete would leave the server with no record that this conversation
   * ever existed, and a second browser still holding it locally would present
   * it to the next hydration as history the account had simply never seen. The
   * union would take it back and offer to import it again. That is the defect
   * this replaces.
   *
   * WHAT SURVIVES IS THE DECISION, NOT THE CONVERSATION. `deleted_at` is set
   * and the title — which is the person's own first question — is nulled in the
   * same statement. The turns are destroyed by the trigger on this transition,
   * in the database, so every path that ever soft-deletes purges the content
   * rather than only the one written here.
   *
   * The row that remains carries this person's own `conv_*` id, a timestamp,
   * and nothing they wrote.
   */
  const { error: deleteError } = await supabase
    .from("chat_conversations")
    .update({ deleted_at: new Date().toISOString(), title: null })
    .eq("id", row.id)
    .eq("user_id", userId);

  if (deleteError) unavailable("delete that conversation");
}

/**
 * Clears this person's whole history from their account.
 *
 * SCOPED BY `user_id` AND NOTHING ELSE, which is the only shape this statement
 * may ever have: a delete on these tables without that predicate would be a
 * truncate of everybody's history wearing a feature's name.
 */
export async function deleteAllOwnConversations(userId: string): Promise<void> {
  const supabase = getSupabaseAdmin();

  /*
   * ==========================================================================
   * THE BOUNDARY IS WRITTEN FIRST, AND THAT ORDER IS THE SAFETY PROPERTY
   * ==========================================================================
   *
   * If the boundary lands and the delete fails, the person's history is
   * suppressed everywhere and the rows are still there to remove on the next
   * attempt — inconvenient, and correct. The other order fails the other way:
   * the rows go, no boundary exists, and every browser holding a stale copy
   * offers to import it all back. A Clear History that resurrects itself is the
   * exact failure this is built to prevent.
   *
   * SERVER CLOCK, NEVER A CALLER'S. A client-supplied instant would let a
   * browser suppress history it did not clear, or move the line backwards to
   * undo somebody else's clear.
   */
  const clearedAt = new Date().toISOString();

  const { error: boundaryError } = await supabase
    .from("chat_history_boundaries")
    .upsert({ user_id: userId, history_cleared_at: clearedAt, updated_at: clearedAt }, {
      onConflict: "user_id",
    });

  if (boundaryError) unavailable("clear your history");

  /*
   * THEN THE ROWS GO FOR REAL. A hard delete is right here where it was wrong
   * for a single conversation: the boundary already answers "was this deleted"
   * for every conversation created before it, so per-conversation tombstones
   * would be thousands of rows saying what one row says — and any tombstones
   * from earlier single deletes are covered by it too.
   *
   * SCOPED BY `user_id` AND NOTHING ELSE, which is the only shape this
   * statement may ever have: a delete on this table without that predicate
   * would be a truncate of everybody's history wearing a feature's name.
   */
  const { error } = await supabase
    .from("chat_conversations")
    .delete()
    .eq("user_id", userId);

  if (error) unavailable("clear your history");
}

/** The instant this person last cleared everything, or null. */
async function clearBoundaryFor(userId: string): Promise<string | null> {
  const supabase = getSupabaseAdmin();

  const { data, error } = await supabase
    .from("chat_history_boundaries")
    .select("history_cleared_at")
    .eq("user_id", userId)
    .maybeSingle();

  if (error) unavailable("save that conversation");

  const value = (data as { history_cleared_at: string } | null)?.history_cleared_at;
  if (!value || !Number.isFinite(Date.parse(value))) return null;
  return value;
}

/**
 * Whether any turn in this conversation was RECORDED BY THIS SERVER at or
 * before the boundary.
 *
 * The unforgeable half of the clear check. `activity_events.occurred_at` is
 * written by Postgres, from the server's clock, and the migration that created
 * it says why in as many words: it is defaulted rather than accepted so that a
 * caller cannot backdate activity. A browser can lie about `createdAt`; it
 * cannot lie about when a turn it was handed actually happened.
 *
 * SCOPED TO THE CALLER'S OWN EVENTS. `actor_user_id` is on the query, so a
 * forged turn id belonging to somebody else matches nothing — this can neither
 * read another person's activity nor be used to probe whose a turn is.
 */
/**
 * Whether another account wrote this conversation: one of its answered turns
 * was answered for someone else. `activity_events.actor_user_id` is set by the
 * server, never by the browser. (Not by looking for its id in another
 * account's chats: no chat table is ever read across accounts.)
 */
function turnIdsOf(payload: ConversationPayload): string[] {
  return [
    ...new Set(
      payload.messages
        .map((message) => message.turnId)
        .filter((turnId): turnId is string => typeof turnId === "string"),
    ),
  ];
}

/** Turn ids per activity read, so one request URL stays short (CHAT_IMPORT_PROVEN_OWN_ENABLED). */
const TURN_ID_BATCH = 100;

/** The activity rows behind these turns: one read, or batches with CHAT_IMPORT_PROVEN_OWN_ENABLED. */
async function turnActors(turnIds: string[]): Promise<{ id?: string; actor_user_id: string | null }[]> {
  const supabase = getSupabaseAdmin();
  const batches = chatImportProvenOwnEnabled()
    ? Array.from({ length: Math.ceil(turnIds.length / TURN_ID_BATCH) }, (_, index) =>
        turnIds.slice(index * TURN_ID_BATCH, (index + 1) * TURN_ID_BATCH),
      )
    : [turnIds];
  const rows: { id?: string; actor_user_id: string | null }[] = [];
  for (const batch of batches) {
    const { data, error } = await supabase.from("activity_events").select("id, actor_user_id").in("id", batch);
    if (error) unavailable("save that conversation");
    rows.push(...((data ?? []) as { id?: string; actor_user_id: string | null }[]));
  }
  return rows;
}

async function writtenByAnotherAccount(userId: string, payload: ConversationPayload): Promise<boolean> {
  const turnIds = turnIdsOf(payload);
  if (turnIds.length === 0) return false;
  return (await turnActors(turnIds)).some((turn) => turn.actor_user_id !== null && turn.actor_user_id !== userId);
}

/** Every answered turn of this chat is on record as this account's. */
async function provenOwn(userId: string, payload: ConversationPayload): Promise<boolean> {
  const turnIds = turnIdsOf(payload);
  if (turnIds.length === 0) return false;
  const rows = await turnActors(turnIds);
  const mine = new Set(rows.filter((row) => row.actor_user_id === userId).map((row) => row.id));
  return turnIds.every((id) => mine.has(id));
}

async function hasTurnAtOrBefore(
  userId: string,
  payload: ConversationPayload,
  boundary: string,
): Promise<boolean> {
  const turnIds = [
    ...new Set(
      payload.messages
        .map((message) => message.turnId)
        .filter((turnId): turnId is string => typeof turnId === "string"),
    ),
  ];

  /*
   * A conversation with no recorded turn cannot be dated this way — which is
   * the FIRST SAVE of a brand new one, before any answer has come back. It is
   * allowed through, and the clock-free sweep in the browser is what keeps a
   * stale conversation with no turn ids from being offered in the first place.
   */
  if (turnIds.length === 0) return false;

  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("activity_events")
    .select("id")
    .eq("actor_user_id", userId)
    .in("id", turnIds)
    .lte("occurred_at", boundary)
    .limit(1);

  if (error) unavailable("save that conversation");

  return ((data ?? []) as unknown[]).length > 0;
}
