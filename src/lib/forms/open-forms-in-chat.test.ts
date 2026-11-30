import { describe, expect, it } from "vitest";

import { otherOpenFormsLine } from "@/lib/ai/agent-loop/prompt";
import type { ChatMessage } from "@/types";

import { activeFormInstanceFor, openFormInstancesFor } from "./proposal-continuation";

/*
 * The owner, 29 Nov 2026: "When i opne a form, and open another one, shnny gets bugged and not respond properly bec it
 * sees the ither form is still open". Every form a chat created or opened stays on screen; OPEN_FORMS_IN_CHAT_ENABLED
 * sends all of them, not only the newest.
 */
const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

const assistant = (id: string, instanceId?: string, extra: Partial<ChatMessage> = {}): ChatMessage =>
  ({ id, role: "assistant", content: "card", ...(instanceId ? { formInstanceRef: { instanceId, proposalId: `p-${id}`, label: "Form" } } : {}), ...extra }) as ChatMessage;
const user = (id: string): ChatMessage => ({ id, role: "user", content: "hi" }) as ChatMessage;

describe("OPEN_FORMS_IN_CHAT: every form open in the chat", () => {
  it("lists every opened form, newest first, once each", () => {
    const messages = [user("u1"), assistant("a1", A), user("u2"), assistant("a2", B), user("u3"), assistant("a3", A)];
    expect(openFormInstancesFor(messages)).toEqual([A, B]);
    // The single open form the chat already sent is unchanged: the newest.
    expect(activeFormInstanceFor(messages)).toBe(A);
  });

  it("skips failed answers and stops at six", () => {
    const ids = Array.from({ length: 8 }, (_, index) => `0000000${index}-0000-4000-8000-000000000000`);
    const messages = [...ids.map((id, index) => assistant(`a${index}`, id)), assistant("bad", B, { error: { kind: "unknown", retryable: true } } as Partial<ChatMessage>)];
    expect(openFormInstancesFor(messages)).toEqual([...ids].reverse().slice(0, 6));
  });

  it("names each other open form, its person and state, for the loop", () => {
    const line = otherOpenFormsLine([{ id: A, form: "Coaching Form", employee: "Odessa Pellham", formDate: "2026-11-18", status: "draft" }], true);
    expect(line).toBe(
      `Also open on the manager's screen, further up this chat: instance_id ${A}: Coaching Form for Odessa Pellham (a saved draft, dated 11/18/2026). A message about one of these (its person or its form) is about that form: read_form and edit_form it by its instance_id; it is on screen, never a form on file, and never a new card. A message that names no person or form is about the newest form (above). A finalized one changes only through a new draft that revises it (edit_form).`,
    );
  });
});
