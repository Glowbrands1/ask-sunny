"use client";

import { useState, type ReactNode } from "react";

import type { DistrictState } from "./changes";
import { setDistrictState } from "./roster";

/** Puts the server's districts in force in the browser before anything under it draws. */
export function DistrictsProvider({ state, children }: { state: DistrictState | null; children: ReactNode }) {
  const [applied, setApplied] = useState<DistrictState | null | undefined>(undefined);
  if (applied !== state) {
    setDistrictState(state);
    setApplied(state);
  }
  return children;
}
