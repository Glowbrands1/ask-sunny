"use client";

import type { ReactNode } from "react";

import { TooltipProvider } from "@/components/ui/overlays";
import type { DistrictState } from "@/lib/districts/changes";
import { DistrictsProvider } from "@/lib/districts/provider";
import type { PermissionOverrides } from "@/lib/permissions";
import type { AuthenticatedSession } from "@/lib/session/authenticated-user";
import { SessionProvider } from "@/lib/session/session-context";
import { AppStoreProvider } from "@/lib/store/app-store";

/**
 * Client provider composition.
 *
 * AppStoreProvider wraps SessionProvider because the session's permission
 * checks read the (editable, persisted) permission matrix from the store.
 *
 * THE IDENTITY ARRIVES AS A PROP, resolved by the root layout on the server
 * before any of this rendered. That is what makes the first paint correct: a
 * client that had to go and ask who it was would render a signed-out shell,
 * then a signed-in one, and the flash between them is visible on every page
 * load. Nothing here fetches an identity, and nothing here can change one.
 */
export function Providers({
  children,
  session = null,
  productionAuth = false,
  initialPermissionOverrides,
  districts = null,
}: {
  children: ReactNode;
  /** The districts set on the Leadership Hub's People page; null for the checked-in ones. */
  districts?: DistrictState | null;
  initialPermissionOverrides?: PermissionOverrides;
  session?: AuthenticatedSession | null;
  productionAuth?: boolean;
}) {
  return (
    <DistrictsProvider state={districts}>
      <AppStoreProvider>
        <SessionProvider
          session={session}
          productionAuth={productionAuth}
          initialPermissionOverrides={initialPermissionOverrides}
        >
          <TooltipProvider delayDuration={220} skipDelayDuration={400}>
            {children}
          </TooltipProvider>
        </SessionProvider>
      </AppStoreProvider>
    </DistrictsProvider>
  );
}
