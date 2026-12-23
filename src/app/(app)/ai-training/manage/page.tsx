import type { Metadata } from "next";

import { ensureAiTrainingEditor, readOrExplain } from "@/features/ai-training/data.server";
import { ManageScreen } from "@/features/ai-training/manage-screen";
import { listPages, listSubmissionsForReview, loadCatalog } from "@/lib/ai-training/repository";
import { hubSyncConfig, syncConfig } from "@/lib/ai-training/sync";
import { requirePagePermission } from "@/lib/auth/page";

export const metadata: Metadata = {
  title: "Manage AI Training",
};

export const dynamic = "force-dynamic";

// "Publish everything to Leadership Hub" is a Server Action on this page that sends several requests in a row.
export const maxDuration = 300;

/** Editing the program: the named AI Training editors only (see `@/lib/ai-training/editors`). */
export default async function ManageAiTrainingPage({ searchParams }: { searchParams: Promise<{ tab?: string | string[] }> }) {
  const identity = await requirePagePermission("view_ai_training");
  ensureAiTrainingEditor(identity);

  const loaded = await readOrExplain(async () => {
    const [catalog, pages, submissions] = await Promise.all([
      loadCatalog(true, identity),
      listPages(),
      listSubmissionsForReview("all"),
    ]);
    return { catalog, pages, submissions };
  });

  // The bell's link opens the Submissions tab: /ai-training/manage?tab=submissions.
  const { tab } = await searchParams;

  return <ManageScreen problem={loaded.problem} data={loaded.data} otherAppName={syncConfig()?.otherAppName ?? null} hubName={hubSyncConfig()?.otherAppName ?? null} initialTab={typeof tab === "string" ? tab : undefined} />;
}
