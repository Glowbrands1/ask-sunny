import "server-only";

import { getSupabaseAdmin } from "@/lib/supabase/server";

import { PRIOR_ACTIONS_KEY } from "./prior-actions";

/**
 * THE FORMS ON FILE COULD NOT BE READ WHEN THIS FORM WAS DRAFTED (audit, 28 Nov 2026): recorded on a drafted event of
 * its own (`priorFormsUnavailable`), so Finalize and "Finalize and send for approval" never write "N/A" into its blank
 * Prior actions box (`fillNoPriorActionsFound`, `priorFormsWereUnavailable`). Only ever written after a failed read.
 * Its own module, beside `instances.ts`, so the draft route's callers that stand in for the instances module still run.
 */
export async function recordPriorFormsUnavailable(instanceId: string, actor: string): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from("form_instance_events")
    .insert({ instance_id: instanceId, kind: "drafted", actor, detail: { priorFormsUnavailable: [PRIOR_ACTIONS_KEY] } });
  if (error) throw new Error(`Could not record the drafted event: ${error.message}`);
}
