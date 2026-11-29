/**
 * A SMALL IN-MEMORY STAND-IN FOR THE SUPABASE CLIENT.
 *
 * It exists so the rules that decide whether a form may be DESTROYED can be
 * tested. Those rules — draft-only deletion, provenance-only bulk cleanup, a
 * count that must still match — live in `src/lib/forms/instances.ts`, and a
 * test that mocks the whole function away would only assert that mocks return
 * what they were told to.
 *
 * WHAT IT MODELS FAITHFULLY, because the tests depend on it:
 *
 *   `form_instance_overview` reads the SAME array as `form_instances`, so a
 *   deleted row disappears from the view exactly as it does in Postgres.
 *
 *   Deleting a `form_instances` row removes its values and events, mirroring
 *   the declared ON DELETE CASCADE. The declaration itself is asserted
 *   separately against the migration SQL — a fake cannot prove a foreign key,
 *   so it does not pretend to; it only makes the cascade's CONSEQUENCE
 *   observable here.
 *
 * WHAT IT DOES NOT MODEL: row level security, triggers, enum validity, and
 * every operator nobody calls. It is a test double, not a database.
 */

type Row = Record<string, unknown>;

/** Stands in for the schema's `gen_random_uuid()` default. */
let insertCounter = 0;
type Predicate = (row: Row) => boolean;

export interface FakeStore {
  form_instances: Row[];
  form_instance_values: Row[];
  form_instance_events: Row[];
  form_template_versions: Row[];
  /**
   * Present so the VERSION-PINNING contract can be tested end to end.
   *
   * `createInstance` resolves the current published version through
   * `form_template_current`, and the whole point of that indirection is that
   * moving the pointer changes what a NEW form pins while leaving existing ones
   * alone. A fixture without these two tables can only test the halves.
   */
  form_templates?: Row[];
  form_template_current?: Row[];
  /**
   * Present so SEEDING and DOCUMENT INGESTION can be tested end to end.
   *
   * `ensureTemplateLibrary` records a bundled asset row per template it
   * installs, and an uploaded PDF or Word document becomes a row here before
   * anything is read out of it. Without the table the library cannot install at
   * all in a fixture, so the tests that check a re-issued form is published
   * once — and never twice — would have nothing to run against.
   */
  form_template_assets?: Row[];
  /**
   * Present to model the deletion record (board f066, `20261120001000_form_instance_deletions.sql`): a store that
   * has it gets one row per deleted form, as the BEFORE DELETE trigger writes it, from the row's stamp (who, role,
   * how) when it is under ten minutes old, else as `other`. A store without it is as before.
   */
  form_instance_deletions?: Row[];
}

/** The view is a read of the same array — see the note above. */
const VIEW_SOURCE: Record<string, keyof FakeStore> = {
  form_instance_overview: "form_instances",
};

/** The children that go when a form goes, as the foreign keys declare. */
const CASCADES = ["form_instance_values", "form_instance_events"] as const;

class FakeQuery implements PromiseLike<{ data: unknown; error: null }> {
  private op: "select" | "delete" | "update" | "insert" | "upsert" | null = null;
  private upsertRows: Row[] = [];
  private insertRows: Row[] | null = null;
  private conflictKeys: string[] = [];
  private filters: Predicate[] = [];
  private payload: Row = {};
  private oneRow = false;
  private orderKey: string | null = null;
  private ascending = true;
  private max: number | null = null;
  private offset = 0;

  constructor(
    private store: FakeStore,
    private table: string,
  ) {}

  private rows(): Row[] {
    const key = VIEW_SOURCE[this.table] ?? (this.table as keyof FakeStore);
    const rows = this.store[key];
    if (!rows) throw new Error(`fake-supabase: no table "${this.table}"`);
    return rows;
  }

  private matched(): Row[] {
    return this.rows().filter((row) => this.filters.every((test) => test(row)));
  }

  /* `select` after `update` must not change the operation, so it only claims
   * the slot when nothing else has. */
  select() {
    this.op ??= "select";
    return this;
  }
  delete() {
    this.op = "delete";
    return this;
  }
  update(payload: Row) {
    this.op = "update";
    this.payload = payload;
    return this;
  }
  insert(payload: Row | Row[]) {
    this.op = "insert";
    /*
     * The array form is a multi-row insert — `reviseInstance` carries a form's
     * values onto its revision that way — so each element is its own row.
     */
    if (Array.isArray(payload)) {
      this.insertRows = payload;
      this.payload = payload[0] ?? {};
    } else {
      this.insertRows = null;
      this.payload = payload;
    }
    return this;
  }
  /**
   * `upsert` with the array form, which is how `writeValues` stores field
   * values: one row per field, keyed on (instance_id, field_key).
   *
   * Modelled rather than aliased to `insert` because the conflict target is
   * what makes saving idempotent — a fake that appended duplicates would let a
   * double-save look fine here and corrupt a form in Postgres.
   */
  upsert(payload: Row | Row[], options?: { onConflict?: string }) {
    this.op = "upsert";
    this.upsertRows = Array.isArray(payload) ? payload : [payload];
    this.conflictKeys = (options?.onConflict ?? "id").split(",").map((key) => key.trim());
    return this;
  }

  eq(column: string, value: unknown) {
    this.filters.push((row) => row[column] === value);
    return this;
  }
  neq(column: string, value: unknown) {
    this.filters.push((row) => row[column] !== undefined && row[column] !== null && row[column] !== value);
    return this;
  }
  is(column: string, value: null) {
    this.filters.push((row) => (row[column] ?? null) === value);
    return this;
  }
  not(column: string, operator: "is", value: null) {
    if (operator !== "is") throw new Error(`fake-supabase: not(${operator}) unsupported`);
    this.filters.push((row) => (row[column] ?? null) !== value);
    return this;
  }
  like(column: string, pattern: string) {
    // Only the trailing-% form is used, and anything else should fail loudly
    // rather than match by accident — this operator bounds a delete.
    if (!pattern.endsWith("%") || pattern.slice(0, -1).includes("%")) {
      throw new Error(`fake-supabase: like(${pattern}) unsupported`);
    }
    const prefix = pattern.slice(0, -1);
    this.filters.push((row) => String(row[column] ?? "").startsWith(prefix));
    return this;
  }
  gte(column: string, value: string | number) {
    this.filters.push((row) => row[column] !== undefined && row[column] !== null && String(row[column]) >= String(value));
    return this;
  }
  lte(column: string, value: string | number) {
    this.filters.push((row) => row[column] !== undefined && row[column] !== null && String(row[column]) <= String(value));
    return this;
  }
  /**
   * An exact, case-insensitive match (no `%` or `_`): what `findOpenIncidentDraft` sends for
   * the employee's name. OFF unless a test turns it on (`modelExactIlike`): until 6 Nov 2026 the
   * fake had no `ilike`, the call threw, and suites written since rely on that lookup finding
   * nothing. Anything with a wildcard fails loudly rather than match by accident.
   */
  ilike(column: string, pattern: string) {
    if (!exactIlike.on) throw new Error("fake-supabase: ilike unsupported (see modelExactIlike)");
    if (/[%_]/.test(pattern)) throw new Error(`fake-supabase: ilike(${pattern}) unsupported`);
    this.filters.push((row) => String(row[column] ?? "").toLowerCase() === pattern.toLowerCase());
    return this;
  }

  in(column: string, values: unknown[]) {
    this.filters.push((row) => values.includes(row[column]));
    return this;
  }
  /**
   * Alternatives of `col.ilike.*word*` (the employee-name search), and — for HR approval's filters
   * (`hr-approval-rules.ts`) — `col.is.null`, `col.eq.value` and `col.neq.value`, a value optionally in double quotes.
   */
  or(expression: string) {
    const tests = expression.split(",").map((part) => {
      const ilike = /^(\w+)\.ilike\.\*([^*]*)\*$/.exec(part);
      if (ilike) {
        const [, column, word] = ilike;
        return (row: Row) => String(row[column!] ?? "").toLowerCase().includes(word!.toLowerCase());
      }
      // `col.cs.{"value"}`: an array column that contains the value (HR approval's senders).
      const contains = /^(\w+)\.cs\.\{"?([^"}]*)"?\}$/.exec(part);
      if (contains) {
        const [, column, value] = contains;
        return (row: Row) => Array.isArray(row[column!]) && (row[column!] as unknown[]).map(String).includes(value!);
      }
      const isNull = /^(\w+)\.is\.null$/.exec(part);
      if (isNull) return (row: Row) => (row[isNull[1]!] ?? null) === null;
      const compare = /^(\w+)\.(eq|neq)\.(?:"([^"]*)"|([^",]*))$/.exec(part);
      if (compare) {
        const [, column, op, quoted, bare] = compare;
        const value = quoted ?? bare ?? "";
        return op === "eq"
          ? (row: Row) => row[column!] !== undefined && row[column!] !== null && String(row[column!]) === value
          : (row: Row) => row[column!] !== undefined && row[column!] !== null && String(row[column!]) !== value;
      }
      throw new Error(`fake-supabase: or(${part}) unsupported`);
    });
    this.filters.push((row) => tests.some((test) => test(row)));
    return this;
  }
  order(column: string, options?: { ascending?: boolean }) {
    this.orderKey = column;
    this.ascending = options?.ascending !== false;
    return this;
  }
  limit(count: number) {
    this.max = count;
    return this;
  }
  /** Inclusive, as supabase-js: `.range(0, 999)` is the first 1,000 rows. */
  range(from: number, to: number) {
    this.offset = from;
    this.max = to - from + 1;
    return this;
  }
  maybeSingle() {
    this.oneRow = true;
    return this;
  }
  /**
   * Like `maybeSingle`, and used after an insert to read the row back.
   *
   * `createInstance` does `.insert(…).select("id").single()`, which is how it
   * learns the generated id — so an insert has to RETURN something for the
   * version-pinning tests to be able to load what they just created.
   */
  single() {
    this.oneRow = true;
    return this;
  }

  private run(): { data: unknown; error: null } {
    const rows = this.rows();

    if (this.op === "upsert") {
      for (const incoming of this.upsertRows) {
        const existing = rows.find((row) =>
          this.conflictKeys.every((key) => row[key] === incoming[key]),
        );
        if (existing) Object.assign(existing, incoming);
        else rows.push({ id: `fake-${(insertCounter += 1)}`, ...incoming });
      }
      return { data: null, error: null };
    }

    if (this.op === "insert") {
      /*
       * `id` is a database default in the real schema, so a payload without one
       * is normal and the fake has to supply it — otherwise the row it returns
       * cannot be loaded back by id.
       */
      const stamped = (payload: Row): Row => ({
        id: `fake-${(insertCounter += 1)}`,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        ...payload,
      });
      /*
       * THE PRIMARY KEY IS UNIQUE, as in Postgres: an insert that names an id
       * already present is refused with unique_violation and writes nothing.
       */
      const ids = (this.insertRows ?? [this.payload]).map((row) => row.id).filter((id) => id !== undefined);
      if (ids.some((id) => rows.some((row) => row.id === id))) {
        return {
          data: null,
          error: { code: "23505", message: `duplicate key value violates unique constraint "${this.table}_pkey"` },
        } as unknown as { data: unknown; error: null };
      }
      if (this.insertRows) {
        const inserted = this.insertRows.map(stamped);
        rows.push(...inserted);
        return { data: this.oneRow ? (inserted[0] ?? null) : inserted, error: null };
      }
      const inserted = stamped(this.payload);
      rows.push(inserted);
      return { data: this.oneRow ? inserted : null, error: null };
    }

    const hits = this.matched();

    if (this.op === "delete") {
      const cascades = (VIEW_SOURCE[this.table] ?? this.table) === "form_instances";
      for (const row of hits) {
        if (cascades && this.store.form_instance_deletions) recordDeletion(this.store, row);
        rows.splice(rows.indexOf(row), 1);
        if (!cascades) continue;
        for (const child of CASCADES) {
          this.store[child] = this.store[child].filter((entry) => entry.instance_id !== row.id);
        }
      }
      return { data: null, error: null };
    }

    if (this.op === "update") {
      for (const row of hits) Object.assign(row, this.payload);
    }

    let data = [...hits];
    if (this.orderKey) {
      const key = this.orderKey;
      data.sort((a, b) => String(a[key]).localeCompare(String(b[key])));
      if (!this.ascending) data.reverse();
    }
    if (this.max !== null || this.offset > 0) data = data.slice(this.offset, this.max === null ? undefined : this.offset + this.max);

    return { data: this.oneRow ? (data[0] ?? null) : data, error: null };
  }

  then<TResult1 = { data: unknown; error: null }, TResult2 = never>(
    onfulfilled?: ((value: { data: unknown; error: null }) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): PromiseLike<TResult1 | TResult2> {
    /*
     * FAKE_SUPABASE_DELAY_MS (dev, opt-in; unset or 0 changes nothing): each query answers after this many ms, as a
     * database round trip would, so a timing check (PARALLEL_READS_ENABLED, 29 Nov 2026) sees reads that wait on each
     * other. The query runs after the wait.
     */
    const delayMs = Number(process.env.FAKE_SUPABASE_DELAY_MS ?? 0);
    if (Number.isFinite(delayMs) && delayMs > 0) {
      return new Promise<void>((resolve) => setTimeout(resolve, delayMs)).then(() => this.run()).then(onfulfilled, onrejected);
    }
    return Promise.resolve(this.run()).then(onfulfilled, onrejected);
  }
}

/** The deletion trigger, modelled: the row as Postgres's `forms_record_deletion()` writes it. */
function recordDeletion(store: FakeStore, row: Row): void {
  const at = typeof row.deletion_requested_at === "string" ? Date.parse(row.deletion_requested_at) : NaN;
  const stamped = Number.isFinite(at) && Date.now() - at < 10 * 60_000;
  const template = (store.form_templates ?? []).find((entry) => entry.id === row.template_id);
  store.form_instance_deletions!.push({
    id: `fake-${(insertCounter += 1)}`,
    instance_id: row.id,
    template_key: template?.key ?? row.template_key ?? null,
    template_name: template?.name ?? row.template_name ?? null,
    employee_name: row.employee_name ?? null,
    form_date: row.form_date ?? null,
    status: row.status ?? null,
    location_id: row.location_id ?? null,
    location_name: row.location_name ?? null,
    created_by: row.created_by ?? null,
    deleted_by: stamped ? row.deletion_requested_by ?? null : null,
    deleted_by_role: stamped ? row.deletion_requested_role ?? null : null,
    deleted_via: (stamped ? row.deletion_requested_via : null) ?? "other",
    deleted_at: new Date().toISOString(),
    snapshot: { instance: { ...row }, values: store.form_instance_values.filter((value) => value.instance_id === row.id) },
  });
}

export function fakeSupabase(store: FakeStore) {
  return { from: (table: string) => new FakeQuery(store, table), rpc: (name: string, args: Record<string, unknown>) => fakeRpc(store, name, args) };
}

/**
 * The database functions a test reaches, modelled on their migrations. Only `form_hr_approval_write_values`
 * (20261123001000): HR's edit of a form waiting for them — refused unless the form is a draft pending HR, then the rows
 * are upserted on (instance_id, field_key) as `writeValues` upserts them. Anything else fails loudly.
 */
async function fakeRpc(store: FakeStore, name: string, args: Record<string, unknown>): Promise<{ data: null; error: { message: string } | null }> {
  if (name !== "form_hr_approval_write_values") throw new Error(`fake-supabase: rpc(${name}) unsupported`);
  const tables = store as unknown as Record<string, Row[] | undefined>;
  const instance = (tables.form_instances ?? []).find((row) => row.id === args.p_instance_id);
  if (!instance || instance.status !== "draft" || instance.hr_approval_state !== "pending") {
    return { data: null, error: { message: "That form is not waiting for HR approval." } };
  }
  const values = (tables.form_instance_values ??= []);
  for (const incoming of (args.p_rows ?? []) as Row[]) {
    const row: Row = { instance_id: args.p_instance_id, ...incoming, updated_at: new Date().toISOString() };
    const at = values.findIndex((existing) => existing.instance_id === row.instance_id && existing.field_key === row.field_key);
    if (at >= 0) values[at] = { ...values[at], ...row };
    else values.push({ id: `value-${values.length + 1}`, ...row });
  }
  return { data: null, error: null };
}

const exactIlike = { on: false };

/**
 * Lets `.ilike(column, exact)` match, case-insensitively, for the duration of `run`
 * (DRAFT_REUSE_OWN_ONLY_ENABLED replay cases, 6 Nov 2026). Off by default: see `ilike`.
 */
export async function modelExactIlike<T>(run: () => Promise<T>): Promise<T> {
  exactIlike.on = true;
  try {
    return await run();
  } finally {
    exactIlike.on = false;
  }
}
