import { afterEach, describe, expect, it, vi } from "vitest";

import { ClaudeProvider } from "./claude-provider";
import type { ClientAskRequest } from "./types";

/*
 * SILENT-FAILURE CHECK (15 Dec 2026; port of Ask Bubbles' guard): a 200 whose body is not an answer is an error card
 * ("Ask Sunny's answer did not arrive."), never a blank answer bubble. A real answer is unchanged.
 */
const request = { question: "what is the attendance policy?", mode: "standard", conversationId: "conv-1", history: [], context: { userName: "Manager", locationName: "here" } } as unknown as ClientAskRequest;

function answering(body: string) {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(body, { status: 200, headers: { "content-type": "application/json" } })));
}

afterEach(() => vi.unstubAllGlobals());

describe("a 200 with no answer in it", () => {
  it("an unreadable body is an error, not a blank bubble", async () => {
    answering("<html>gateway</html>");
    await expect(new ClaudeProvider().ask(request)).rejects.toThrow("Ask Sunny's answer did not arrive.");
  });

  it("a body without content is an error, not a blank bubble", async () => {
    answering(JSON.stringify({ citations: [] }));
    await expect(new ClaudeProvider().ask(request)).rejects.toThrow("Ask Sunny's answer did not arrive.");
  });

  it("control: a real answer comes through unchanged", async () => {
    answering(JSON.stringify({ content: "Arrive on time for every shift." }));
    expect((await new ClaudeProvider().ask(request)).content).toBe("Arrive on time for every shift.");
  });
});
