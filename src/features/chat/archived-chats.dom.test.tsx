// @vitest-environment jsdom
import * as React from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ fetchArchivedChats: vi.fn(), reopenConversation: vi.fn() }));
vi.mock("@/lib/chat/client", () => ({ fetchArchivedChats: api.fetchArchivedChats }));
vi.mock("@/lib/store/app-store", () => ({ useAppStore: () => ({ reopenConversation: api.reopenConversation }) }));
const { ArchivedChatsButton } = await import("./archived-chats");
const { ConversationList } = await import("./conversation-list");

const page = (from: number, count: number, more: boolean) => ({ chats: Array.from({ length: count }, (_, n) => ({ id: `conv_${from + n}`, title: `Chat ${from + n}`, updatedAt: "2026-09-01T10:00:00.000Z" })), more });
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("Archived chats", () => {
  it("lists them, shows more, and Reopen brings one back and opens it", async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    api.fetchArchivedChats.mockResolvedValueOnce(page(0, 2, true)).mockResolvedValueOnce(page(2, 1, false));
    render(<ArchivedChatsButton onOpen={onOpen} />);
    await user.click(screen.getByRole("button", { name: "Archived chats" }));
    await screen.findByText("Chat 1");
    await user.click(screen.getByRole("button", { name: "Show more" }));
    await user.click(await screen.findByRole("button", { name: "Reopen conversation: Chat 2" }));
    expect(api.fetchArchivedChats.mock.calls).toEqual([[0], [2]]);
    expect(api.reopenConversation).toHaveBeenCalledWith("conv_2");
    await waitFor(() => expect(onOpen).toHaveBeenCalledWith("conv_2"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("says so when one cannot be reopened, and stays open", async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    api.fetchArchivedChats.mockResolvedValue(page(0, 1, false));
    api.reopenConversation.mockRejectedValue(new Error("Could not reopen that chat just now."));
    render(<ArchivedChatsButton onOpen={onOpen} />);
    await user.click(screen.getByRole("button", { name: "Archived chats" }));
    await user.click(await screen.findByRole("button", { name: "Reopen conversation: Chat 0" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Could not reopen that chat just now.");
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("says when there are none", async () => {
    api.fetchArchivedChats.mockResolvedValue(page(0, 0, false));
    render(<ArchivedChatsButton onOpen={vi.fn()} />);
    await userEvent.setup().click(screen.getByRole("button", { name: "Archived chats" }));
    expect(await screen.findByText("No archived chats.")).toBeTruthy();
  });

  it.each([[true, false], [false, true]])("with no chats in the list, Clear history follows the archived ones (%s)", (hasArchived, disabled) => {
    render(<ConversationList conversations={[]} activeId={null} onSelect={vi.fn()} onNew={vi.fn()} onDelete={vi.fn()} onClearAll={vi.fn()} accountHistory hasArchived={hasArchived} archivedControl={<ArchivedChatsButton onOpen={vi.fn()} />} />);
    expect(screen.getByRole("button", { name: "Archived chats" })).toBeTruthy();
    expect((screen.getByRole("button", { name: "Clear history" }) as HTMLButtonElement).disabled).toBe(disabled);
  });
});
