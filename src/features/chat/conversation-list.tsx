"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogActions,
  DialogClose,
  DialogContent,
  Tooltip,
} from "@/components/ui/overlays";
import { cn } from "@/lib/utils/cn";
import {
  formatHistoryTimestamp,
  formatHistoryTimestampExact,
  groupConversationHistory,
  lastActivityAt,
} from "@/lib/chat/history-time";
import { activityNowIso } from "@/lib/utils/date";
import type { ChatConversation } from "@/types";

/**
 * "Now" for the section headings, re-read every minute so a panel left open
 * across midnight moves today's threads under Yesterday without a reload.
 */
function useHistoryNow(): Date {
  const [now, setNow] = useState(() => new Date(activityNowIso()));
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date(activityNowIso())), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

export function ConversationList({
  conversations,
  activeId,
  onSelect,
  onNew,
  onDelete,
  onClearAll,
  showHeading = true,
  accountHistory = false,
  importControl,
  archivedControl,
  hasArchived = false,
}: {
  conversations: ChatConversation[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onNew: () => void;
  onDelete: (id: string) => void;
  /**
   * Clears the history. May reject — clearing now removes the ACCOUNT's copy
   * first and this browser's second, and the dialog stays open and says so
   * when the first half could not be done.
   */
  onClearAll: () => Promise<void> | void;
  /**
   * The rail owns its own "History" heading. The mobile drawer already has a
   * titled header bar above this component, so it opts out rather than
   * stacking two headings on top of each other.
   */
  showHeading?: boolean;
  /**
   * WHETHER HISTORY IS THE ACCOUNT'S OR ONLY THIS BROWSER'S, and it decides one
   * thing: what the destructive control promises.
   *
   * "Removes every conversation stored in this browser" was true while chat
   * lived in IndexedDB alone and became false the moment history followed
   * somebody to their other devices. A delete that understates its own reach is
   * the kind of thing a person discovers by losing something, so the sentence
   * moved with the behaviour.
   *
   * Demo mode keeps the original wording, because there it is still exactly
   * true: the preview has no account to clear, `assertLiveMode` refuses every
   * chat endpoint, and promising an account-wide delete would be a promise the
   * deployment cannot keep.
   */
  accountHistory?: boolean;
  /**
   * The Import control, drawn in the footer beside Clear history. Supplied by
   * the chat screen rather than built here so this list stays presentational;
   * nothing about it depends on who is signed in.
   */
  importControl?: ReactNode;
  /** The Archived chats control, beside it, supplied the same way. */
  archivedControl?: ReactNode;
  /** There are archived chats: Clear history has something to clear even when the list is empty. */
  hasArchived?: boolean;
}) {
  const [clearOpen, setClearOpen] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [clearError, setClearError] = useState<string | null>(null);
  /*
   * ONE CONVERSATION'S DELETE IS CONFIRMED TOO. The trash control sits on the
   * right edge of every thread card and is transparent until hovered, so on a
   * touch screen — where nothing hovers — a tap meant for the card's right
   * half landed on it and removed the thread from the account outright. Live
   * QA lost a thread with a draft form in it exactly that way. The rail and
   * the History drawer both draw this list, so both ask.
   */
  const [pendingDelete, setPendingDelete] = useState<ChatConversation | null>(null);

  const now = useHistoryNow();

  /*
   * NEWEST ACTIVITY FIRST, in Central-time day sections. The ordering, the
   * zone and what counts as activity are all decided in `history-time.ts`.
   */
  const grouped = useMemo(
    () => groupConversationHistory(conversations, now),
    [conversations, now],
  );

  return (
    /*
     * ==========================================================================
     * THE HISTORY PANEL TAKES THE PEACH GROUND
     * ==========================================================================
     *
     * The Marquee Chat artifact's fourth item, and it is a structural argument
     * rather than a preference: "The rail stays grey, the history panel takes
     * the peach ground with white thread cards, and the open thread gets a
     * yellow left edge. Two neutral panels side by side need different grounds
     * or they read as one."
     *
     * That is exactly what was wrong. The panel was `bg-sidebar` — the same
     * grey as the navigation rail immediately to its left — so at a glance the
     * chat tab had one 400px grey column rather than a rail and a history.
     *
     * SO THE INKS MOVE BACK TO THE CANVAS TOKENS. An earlier note here warned
     * that the canvas inks measured 1.26:1 and 1.92:1 in this list and had to
     * be the rail's. That was correct WHILE the panel was grey; the ground is
     * peach now, which is what those tokens are contrast-checked against, and
     * the rail's darker inks would be the wrong ones here instead.
     *
     * THE OPEN THREAD IS A YELLOW LEFT EDGE, not a navy fill. Yellow is the
     * direction's "where you are" marker — the rail pill and the active report
     * tab — and a thread card is exactly that: which of these am I reading. It
     * also stays a white card, so the selected row does not change shape.
     */
    <div className="flex h-full flex-col bg-background">
      <div className="shrink-0 p-3.5 pb-2.5">
        {/* The near-black pill the artifact draws, not a full-width button. */}
        <button
          type="button"
          onClick={onNew}
          className="pill-action w-full justify-center bg-selected text-selected-foreground transition-colors hover:bg-selected-hover"
        >
          <Plus className="size-3" />
          New chat
        </button>
      </div>

      {/*
        NO VISIBLE "HISTORY" HEADING. The artifact's panel is labelled by its
        own bucket rows — Today, Yesterday, Previous 7 Days — and a heading
        above them would be a fourth label saying what the three already say.
        The region keeps an accessible name so a screen reader still hears what
        this list is, and the drawer supplies its own visible title instead.
      */}
      <div
        {...(showHeading ? { role: "region", "aria-label": "Chat history" } : {})}
        className="scroll-slim flex-1 overflow-y-auto px-3.5 pb-2"
      >
        {conversations.length === 0 ? (
          <p className="px-1 py-6 text-center text-[11px] leading-relaxed text-muted-foreground">
            No conversations yet. Your chat history is private to your account.
          </p>
        ) : (
          grouped.map((group) => (
            <div key={group.section} className="mb-3 last:mb-0">
              <p className="eyebrow pb-1.5 tracking-[0.16em]">{group.section}</p>
              <ul className="space-y-1.5">
                {group.items.map((conversation) => {
                  const active = conversation.id === activeId;
                  return (
                    <li key={conversation.id} className="group/item relative">
                      <button
                        type="button"
                        onClick={() => onSelect(conversation.id)}
                        aria-current={active ? "true" : undefined}
                        className={cn(
                          "flex w-full items-start gap-2 rounded-[10px] border border-border bg-surface px-2.5 py-2 pr-8 text-left leading-tight transition-shadow",
                          active
                            ? "border-l-[3px] border-l-brand-yellow shadow-raised"
                            : "shadow-soft hover:shadow-raised",
                        )}
                      >
                        {/*
                          NO ICON ON A THREAD CARD. `MessageSquare` at 12px
                          rendered as a small empty square — it read as an
                          unticked checkbox down the left of every row, which is
                          worse than no icon. The artifact's cards are the title
                          and the time, and the card itself already says what it
                          is.
                        */}
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[11.5px] font-bold text-foreground">
                            {conversation.title}
                          </span>
                          <time
                            dateTime={lastActivityAt(conversation)}
                            title={`Last active ${formatHistoryTimestampExact(lastActivityAt(conversation))}`}
                            className="mt-0.5 block text-[9.5px] text-muted-foreground"
                          >
                            {formatHistoryTimestamp(lastActivityAt(conversation))}
                          </time>
                        </span>
                      </button>
                      <Tooltip content="Delete conversation">
                        <button
                          type="button"
                          onClick={() => setPendingDelete(conversation)}
                          aria-label={`Delete conversation: ${conversation.title}`}
                          className="absolute top-1/2 right-1 -translate-y-1/2 rounded-[var(--radius-xs)] p-1.5 text-muted-foreground opacity-0 transition-opacity group-hover/item:opacity-100 hover:bg-surface-muted hover:text-status-failed focus-visible:opacity-100"
                        >
                          <Trash2 className="size-3" />
                        </button>
                      </Tooltip>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))
        )}
      </div>

      {/*
        THE FOOTER IS ONE LINE, on a hairline rather than a panel edge — the
        artifact's `.ft`: "Clear history · History is private to your account."
      */}
      <div className="mt-auto shrink-0 border-t border-border px-3.5 py-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {importControl}
          {archivedControl}
          <button
            type="button"
            onClick={() => setClearOpen(true)}
            disabled={conversations.length === 0 && !hasArchived}
            className="text-[9.5px] font-black tracking-[0.1em] uppercase text-muted-foreground transition-colors hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:text-muted-foreground"
          >
            Clear history
          </button>
        </div>
        <p className="mt-1 text-[9.5px] leading-relaxed text-muted-foreground">
          History is private to your account.
          {accountHistory
            ? " Sunny uses it to remember the people you tell it about. Delete a conversation and Sunny forgets it."
            : null}
        </p>
      </div>

      <Dialog
        open={clearOpen}
        onOpenChange={(open) => {
          setClearOpen(open);
          if (!open) setClearError(null);
        }}
      >
        <DialogContent
          title="Clear chat history?"
          description={
            accountHistory
              ? "Removes every conversation from your Ask Sunny account and from this browser."
              : "Removes every conversation stored in this browser."
          }
        >
          <p className="text-[13px] leading-relaxed text-muted-foreground">
            {accountHistory ? (
              <>
                This permanently deletes {conversations.length > 0 ? `all ${conversations.length} conversations` : "your archived chats"}{" "}
                from your Ask Sunny history, on this and every other device you
                sign in on. Documents, forms, and everything else in Ask Sunny are
                unaffected.
              </>
            ) : (
              <>
                This permanently deletes all {conversations.length} conversations
                from your history. Documents, forms, and everything else in Ask
                Sunny are unaffected.
              </>
            )}
          </p>
          {hasArchived && conversations.length > 0 ? <p className="text-[13px] leading-relaxed text-muted-foreground">Your archived chats are deleted too.</p> : null}
          {/*
            THE DIALOG STAYS OPEN WHEN THE ACCOUNT'S COPY COULD NOT BE CLEARED.
            Closing on a failure would report a delete that did not happen, and
            the conversations would still be there on the next load with no
            explanation.
          */}
          {clearError ? (
            <p role="alert" className="text-[12px] leading-relaxed text-status-failed">
              {clearError}
            </p>
          ) : null}
          <DialogActions>
            <DialogClose asChild>
              <Button variant="ghost" disabled={clearing}>
                Cancel
              </Button>
            </DialogClose>
            <Button
              variant="destructive"
              disabled={clearing}
              onClick={async () => {
                setClearing(true);
                setClearError(null);
                try {
                  await onClearAll();
                  setClearOpen(false);
                } catch (error) {
                  setClearError(
                    error instanceof Error && error.message
                      ? error.message
                      : "Ask Sunny could not clear your history just now. Nothing was deleted.",
                  );
                } finally {
                  setClearing(false);
                }
              }}
            >
              {clearing ? "Clearing…" : "Clear history"}
            </Button>
          </DialogActions>
        </DialogContent>
      </Dialog>

      <Dialog
        open={pendingDelete !== null}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(null);
        }}
      >
        <DialogContent title="Delete this conversation?" description={pendingDelete?.title ?? ""}>
          <p className="text-[13px] leading-relaxed text-muted-foreground">
            {accountHistory
              ? "This permanently removes the conversation from your Ask Sunny history on every device, and Sunny forgets what you told it here. Forms created from it are not deleted."
              : "This permanently removes the conversation from this browser. Forms created from it are not deleted."}
          </p>
          <DialogActions>
            <DialogClose asChild>
              <Button variant="ghost">Cancel</Button>
            </DialogClose>
            <Button
              variant="destructive"
              onClick={() => {
                if (pendingDelete) onDelete(pendingDelete.id);
                setPendingDelete(null);
              }}
            >
              Delete conversation
            </Button>
          </DialogActions>
        </DialogContent>
      </Dialog>
    </div>
  );
}
