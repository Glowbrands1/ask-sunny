import "server-only";

import { amPriorWarningsEnabled } from "@/lib/config/chat-quality-flags";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import type { FormsActor } from "./access";
import { chatFormsActor, type FormRecordsActor } from "./chat-form-records";
import { instanceListFilterFor, visibleInstances } from "./instance-scope";
import { listInstances } from "./instances";
import { MSB_CA_TEMPLATE_KEY, priorMsbCasFromStored, type PriorMsbCaRow, type StoredMsbCa } from "./msb-ca";
import { privateAwareLimit } from "./private-creators";

/**
 * MSB corrective actions already stored for this employee, for the prior-CA
 * list on a new MSB CA. The same visibility as Form Monitoring. A name that
 * could be two people is not written onto the form: the manager types those.
 * Nothing on file is changed. A failed read returns nothing, so the form
 * still asks and a manual row can be entered.
 */

const READ_LIMIT = 200;

function nameKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z]+/g, " ").trim();
}

export async function readPriorMsbCasOnFile(input: {
  actor: FormRecordsActor;
  employeeName: string;
  formDate: string;
  locationId?: string | null;
  excludeInstanceId?: string;
}): Promise<PriorMsbCaRow[]> {
  try {
    const formsActor = await chatFormsActor(input.actor);
    if (!formsActor) return [];
    return await priorMsbCasVisible(formsActor, input);
  } catch (error) {
    console.warn(
      JSON.stringify({
        event: "msb_ca_priors.read_failed",
        error: error instanceof Error ? error.message : String(error),
      }),
    );
    return [];
  }
}

async function priorMsbCasVisible(
  actor: FormsActor,
  input: { employeeName: string; formDate: string; locationId?: string | null; excludeInstanceId?: string },
): Promise<PriorMsbCaRow[]> {
  const words = nameKey(input.employeeName)
    .split(" ")
    .filter((word) => word.length >= 2);
  if (words.length < 2 || !input.locationId) return [];

  const read = await listInstances(privateAwareLimit(READ_LIMIT), {
    ...instanceListFilterFor(actor),
    employeeNameWords: words,
  });
  const ownOnly = visibleInstances(actor, read);
  const visible = amPriorWarningsEnabled()
    ? visibleInstances(actor, read, { assistantOwnFormsRule: false })
    : ownOnly;
  if (visible.length > READ_LIMIT || read.length >= privateAwareLimit(READ_LIMIT)) return [];

  const sameName = visible.filter(
    (row) => row.id !== input.excludeInstanceId && nameKey(row.employeeName) === nameKey(input.employeeName),
  );
  if (sameName.some((row) => (row.locationId ?? null) !== input.locationId)) return [];

  const candidates = sameName.filter((row) => row.templateKey === MSB_CA_TEMPLATE_KEY);
  const warnings = await warningTypes(candidates.map((row) => row.id));
  const stored: StoredMsbCa[] = candidates.map((row) => ({
    id: row.id,
    employeeName: row.employeeName,
    formDate: row.formDate,
    status: row.status,
    hrApprovalState: row.hrApprovalState,
    warning: warnings.get(row.id) ?? null,
    revisesInstanceId: row.revisesInstanceId,
  }));
  return priorMsbCasFromStored(stored, {
    employeeName: input.employeeName,
    formDate: input.formDate,
    excludeId: input.excludeInstanceId,
  });
}

async function warningTypes(ids: readonly string[]): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  if (ids.length === 0) return found;
  const { data, error } = await getSupabaseAdmin()
    .from("form_instance_values")
    .select("instance_id, checked")
    .eq("field_key", "warning_type")
    .in("instance_id", [...ids]);
  if (error) throw new Error(error.message);
  for (const row of data ?? []) {
    const checked = Array.isArray(row.checked) ? (row.checked as string[]) : [];
    const warning = checked.find((key) => key === "verbal" || key === "written" || key === "termination" || key === "demotion");
    if (warning) found.set(String(row.instance_id), warning);
  }
  return found;
}
