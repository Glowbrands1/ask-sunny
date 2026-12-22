import { NextResponse } from "next/server";

import { assertLiveMode, assertNoConfigurationProblems, assertWithinRateLimit, errorResponse } from "@/lib/api/respond";
import { authorizeRequest } from "@/lib/auth/server";
import { reopenOwnConversation } from "@/lib/chat/archive";

/** POST /api/chat/conversations/[id]/reopen — put one of your own archived chats back in History. */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertLiveMode();
    assertNoConfigurationProblems();
    const context = await authorizeRequest(request, "ask_questions");
    assertWithinRateLimit(request, "mutate");
    const { id } = await params;
    return NextResponse.json({ conversation: await reopenOwnConversation(context.identity.subject, id) });
  } catch (error) {
    return errorResponse(error, "POST /api/chat/conversations/[id]/reopen");
  }
}
