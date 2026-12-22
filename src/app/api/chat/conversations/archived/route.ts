import { NextResponse } from "next/server";

import { assertLiveMode, assertNoConfigurationProblems, assertWithinRateLimit, errorResponse } from "@/lib/api/respond";
import { authorizeRequest } from "@/lib/auth/server";
import { listOwnArchived } from "@/lib/chat/archive";

/** GET /api/chat/conversations/archived?offset=N — a page of your own archived chats, titles only. */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    assertLiveMode();
    assertNoConfigurationProblems();
    const context = await authorizeRequest(request, "ask_questions");
    assertWithinRateLimit(request, "search");
    const offset = Number(new URL(request.url).searchParams.get("offset") ?? "0");
    return NextResponse.json(await listOwnArchived(context.identity.subject, Number.isSafeInteger(offset) && offset > 0 ? offset : 0));
  } catch (error) {
    return errorResponse(error, "GET /api/chat/conversations/archived");
  }
}
