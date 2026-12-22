"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/overlays";
import { fetchArchivedChats, type ArchivedChat } from "@/lib/chat/client";
import { formatHistoryTimestamp } from "@/lib/chat/history-time";
import { useAppStore } from "@/lib/store/app-store";

/**
 * "Archived chats" in the History footer (Pau, 22 Dec 2026): chats with no activity for 90 days leave the list every
 * night and are kept here. Reopen puts one back in History and opens it.
 */
export function ArchivedChatsButton({ onOpen }: { onOpen: (id: string) => void }) {
  const { reopenConversation } = useAppStore();
  const [open, setOpen] = useState(false);
  const [chats, setChats] = useState<ArchivedChat[]>([]);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (what: string, work: () => Promise<void>) => {
    setBusy(what);
    setError(null);
    try {
      await work();
    } catch (cause) {
      setError(cause instanceof Error && cause.message ? cause.message : "That could not be done just now. Please try again.");
    } finally {
      setBusy(null);
    }
  };
  const load = (offset: number) =>
    run("load", async () => {
      const page = await fetchArchivedChats(offset);
      setChats((current) => (offset === 0 ? page.chats : [...current, ...page.chats.filter((chat) => !current.some((held) => held.id === chat.id))]));
      setMore(page.more);
    });

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
          setChats([]);
          setMore(false);
          void load(0);
        }}
        className="text-[9.5px] font-black tracking-[0.1em] uppercase text-muted-foreground transition-colors hover:text-foreground"
      >
        Archived chats
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title="Archived chats" description="Chats with no activity for 90 days are kept here. Nothing in them is deleted. Reopen one to put it back in your history.">
          {error ? (
            <p role="alert" className="text-[12px] leading-relaxed text-status-failed">
              {error}
            </p>
          ) : null}
          {chats.length > 0 ? (
            <ul className="scroll-slim max-h-[50vh] space-y-1.5 overflow-y-auto">
              {chats.map((chat) => (
                <li key={chat.id} className="flex items-center gap-2 rounded-[10px] border border-border bg-surface px-2.5 py-2">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12px] font-bold text-foreground">{chat.title}</span>
                    <time dateTime={chat.updatedAt} className="mt-0.5 block text-[10px] text-muted-foreground">
                      {formatHistoryTimestamp(chat.updatedAt)}
                    </time>
                  </span>
                  <Button
                    variant="ghost"
                    disabled={busy !== null}
                    aria-label={`Reopen conversation: ${chat.title}`}
                    onClick={() =>
                      void run(chat.id, async () => {
                        await reopenConversation(chat.id);
                        setOpen(false);
                        onOpen(chat.id);
                      })
                    }
                  >
                    {busy === chat.id ? "Opening…" : "Reopen"}
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[13px] leading-relaxed text-muted-foreground">{busy === "load" ? "Loading…" : error ? null : "No archived chats."}</p>
          )}
          {more ? (
            <Button variant="ghost" disabled={busy !== null} onClick={() => void load(chats.length)}>
              {busy === "load" ? "Loading…" : "Show more"}
            </Button>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
