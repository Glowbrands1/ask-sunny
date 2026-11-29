import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { MANAGER_RESOURCES_ENABLED } from "@/config/manager-resources";
import { ResourcesScreen } from "@/features/resources/resources-screen";
import { requirePagePermission } from "@/lib/auth/page";

export const metadata: Metadata = {
  title: "Manager Resources",
};

export const dynamic = "force-dynamic";

export default async function ResourcesPage() {
  await requirePagePermission("view_manager_resources");
  /*
   * Hidden from everyone, administrators included (the owner, 28 Nov 2026: "hide this to everyone since i think all
   * inside are placeholders"): a typed URL is a 404 like any page that does not exist. See
   * `src/config/manager-resources.ts` to turn it back on.
   */
  if (!MANAGER_RESOURCES_ENABLED) notFound();

  return <ResourcesScreen />;
}
