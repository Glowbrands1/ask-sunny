import "server-only";

import { EMBEDDING_DIMENSIONS, RETRIEVAL } from "@/lib/config/models";
import { getEmbeddingProvider } from "@/lib/embeddings";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import type { KnowledgeDocument, SearchResult, SourceCitation } from "@/types";
import { readRowsForBrand } from "../brand-rows";
import { shownCitations } from "../empty-card-drop";
import {
  rowToCitation,
  rowToDocument,
  rowToSearchResult,
  isRetired,
  type KnowledgeDocumentRow,
  type MatchedChunkRow,
} from "../mappers";
import {
  resolveRoleDocument,
  type KnowledgeDocumentRole,
} from "../document-roles";
import {
  resolvePolicyManual,
  relabelManualRows,
  withSectionsInForce,
  type ManualChunk,
} from "@/lib/forms/official-policy-manual";
import {
  buildRoleGrounding,
  roleIdentityFailure,
  type RoleGroundingResult,
} from "../role-grounding";
import type { KnowledgeProvider, KnowledgeQuery } from "../types";

/** The manual's rows, or why none could be cited. */
export type OfficialPolicyManualResult =
  | {
      readonly ok: true;
      readonly documentId: string;
      readonly documentTitle: string;
      /** The document's category, for a chat source card. Forms ignore it. */
      readonly documentCategory?: string;
      readonly matchedBy: "tag" | "fallback";
      readonly chunks: readonly ManualChunk[];
    }
  | {
      readonly ok: false;
      readonly reason: string;
      /** Why no manual: none claims to be it, or more than one does. Absent on a read failure. */
      readonly problem?: "not_found" | "ambiguous";
    };

/** The document columns needed to resolve a role and shape a citation. */
interface RoleDocumentRow {
  id: string;
  title: string;
  category: string;
  original_filename: string;
  tags: string[] | null;
  version: number;
  source?: string | null;
}

/**
 * A superseded upload's tags travel to the document that replaced it, for
 * IDENTITY ONLY: a manual someone tagged "official-policy-manual" is still
 * found by that tag once its current Woven copy has taken over. Nothing is
 * written; a database without the superseded state yet simply inherits nothing.
 */
async function withInheritedTags(client: ReturnType<typeof getSupabaseAdmin>, scopeId: string, documents: RoleDocumentRow[]): Promise<RoleDocumentRow[]> {
  try {
    const { data, error } = await client
      .from("knowledge_documents")
      .select("tags, superseded_by")
      .eq("knowledge_scope_id", scopeId)
      .eq("status", "superseded");
    if (error || !data || data.length === 0) return documents;
    const inherited = new Map<string, Set<string>>();
    for (const row of data as { tags: string[] | null; superseded_by: string | null }[]) {
      if (!row.superseded_by || !row.tags?.length) continue;
      const set = inherited.get(row.superseded_by) ?? new Set<string>();
      for (const tag of row.tags) set.add(tag);
      inherited.set(row.superseded_by, set);
    }
    return documents.map((doc) => {
      const extra = inherited.get(doc.id);
      return extra ? { ...doc, tags: [...new Set([...(doc.tags ?? []), ...extra])] } : doc;
    });
  } catch {
    return documents;
  }
}

/** The chunk columns needed to pin a section and render it as grounding. */
interface RoleChunkRow {
  id: string;
  chunk_index: number;
  locator: string;
  page: number | null;
  section: string | null;
  content: string;
  metadata: Record<string, unknown> | null;
}

/**
 * The document's own page number for a chunk, as ingestion recorded it.
 *
 * Read defensively because `metadata` is jsonb written by several generations
 * of the pipeline: anything that is not a positive whole number is treated as
 * absent, and the caller falls back to the PDF sheet.
 */
function readPrintedPage(metadata: Record<string, unknown> | null): number | null {
  const value = metadata?.printedPage;
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : null;
}

/** The headings printed inside a chunk, with the page each is on. */
function readSections(
  metadata: Record<string, unknown> | null,
): { heading: string; page: number }[] {
  const value = metadata?.sections;
  if (!Array.isArray(value)) return [];

  return value.flatMap((entry) => {
    if (typeof entry !== "object" || entry === null) return [];
    const { heading, page } = entry as { heading?: unknown; page?: unknown };
    if (typeof heading !== "string" || heading.trim() === "") return [];
    if (typeof page !== "number" || !Number.isInteger(page) || page <= 0) return [];
    return [{ heading: heading.trim(), page }];
  });
}

/**
 * The real retriever: pgvector similarity search over ingested chunks.
 *
 * Server-side only — it holds a service-role client. The browser reaches it
 * through /api/knowledge/*, never directly.
 *
 * `toCitations` is unchanged in spirit from LocalKnowledgeProvider: results in,
 * source cards out. The source-card UI does not know which retriever ran.
 */
/** Board f109: the manual reader's label for each chunk of the official manual, kept per scope under its version. */
const manualLabels = new Map<string, { readonly key: string; readonly chunks: readonly ManualChunk[] }>();

export class SupabaseKnowledgeProvider implements KnowledgeProvider {
  readonly name = "Supabase pgvector retrieval";

  /** Last raw match rows, so a caller can build citations without re-querying. */
  private lastRows: MatchedChunkRow[] = [];

  /**
   * Board f109 (QA, 23 Nov 2026): a search hit from the official manual is labelled as the manual reader labels it (the
   * section in force, `withSectionsInForce`), by its chunk id; a row from any other document is left as it is. The labels
   * are read once per manual version (the version check is one small query) and kept; on any failure the rows stand.
   */
  private async withManualLabels(scopeId: string | undefined, rows: MatchedChunkRow[]): Promise<MatchedChunkRow[]> {
    if (!scopeId || rows.length === 0) return rows;
    try {
      const current = await this.officialPolicyManualVersion(scopeId);
      if (!current || !rows.some((row) => row.document_id === current.documentId)) return rows;
      const key = `${current.documentId}@${current.version}`;
      let kept = manualLabels.get(scopeId);
      if (kept?.key !== key) {
        const manual = await this.fetchOfficialPolicyManual(scopeId);
        if (!manual.ok || manual.documentId !== current.documentId) return rows;
        kept = { key, chunks: manual.chunks };
        manualLabels.set(scopeId, kept);
      }
      return relabelManualRows(rows, current.documentId, kept.chunks);
    } catch {
      return rows;
    }
  }

  async search(query: KnowledgeQuery): Promise<SearchResult[]> {
    const rows = await this.match(query);
    return rows.map(rowToSearchResult);
  }

  /**
   * Retrieval that keeps the full row, including category and similarity, so
   * citations are built from database values rather than reconstructed.
   */
  async match(query: KnowledgeQuery): Promise<MatchedChunkRow[]> {
    const trimmed = query.query.trim();
    if (!trimmed) return [];

    const embeddings = getEmbeddingProvider();
    if (embeddings.dimensions !== EMBEDDING_DIMENSIONS) {
      throw new Error(
        "The configured embedding model does not match the database vector width.",
      );
    }

    const queryEmbedding = await embeddings.embedQuery(trimmed);

    const { data, error } = await getSupabaseAdmin().rpc("match_knowledge_chunks", {
      query_embedding: queryEmbedding,
      scope_id: query.scopeId,
      match_count: query.limit ?? RETRIEVAL.topK,
      min_similarity: RETRIEVAL.minSimilarity,
      filter_categories: query.categories?.length ? query.categories : null,
    });

    if (error) {
      // The Supabase error can carry the query payload; only the message is
      // kept, and the question text is never re-logged here.
      throw new Error(`Knowledge retrieval failed: ${error.message}`);
    }

    /* K1 (owner's review, 28 Nov 2026): the shared manual's rows as this company reads them, before they are labelled. */
    const rows = await readRowsForBrand((data ?? []) as MatchedChunkRow[]);
    this.lastRows = await this.withManualLabels(query.scopeId, rows);
    return this.lastRows;
  }

  toCitations(results: SearchResult[]): SourceCitation[] {
    /* By chunk and locator: a manual hit split at a heading line is two rows of one chunk (board f109, QA's controls). */
    const byChunkId = new Map(this.lastRows.map((row) => [`${row.chunk_id}\0${row.locator}`, row]));
    // EXCERPT_EMPTY_CARD_DROP_ENABLED: no empty card, none labelled with the sibling company.
    return shownCitations(
      results
        .map((result) => byChunkId.get(`${result.chunkId}\0${result.locator}`))
        .filter((row): row is MatchedChunkRow => Boolean(row))
        .map(rowToCitation),
    );
  }

  /**
   * The mandatory grounding for a document ROLE, read straight from the tables.
   *
   * NOT A VECTOR QUERY. There is no query embedding here and no similarity
   * ordering, because the whole point of a role is that inclusion does not
   * depend on the question's wording.
   *
   * THE SAME VISIBILITY RULES AS RETRIEVAL, deliberately mirrored from
   * `match_knowledge_chunks`: the document must be indexed, its status must be
   * `indexed`, and the chunk version must equal the document version. Skipping
   * that last one would let a superseded chunk from an earlier upload be pinned
   * as mandatory policy — the one place stale text would be guaranteed to
   * appear rather than merely likely to.
   *
   * NEVER RETURNS NULL AND NEVER THROWS PAST ITS CONTRACT. Every outcome is a
   * `RoleGroundingResult`, so a caller cannot accidentally treat "the framework
   * could not be read" as "no framework was wanted". Query errors are caught
   * HERE and translated into failure codes, because a Supabase error can echo
   * the request payload — which carries the manager's question and company
   * policy text — and none of that may travel further.
   */
  /**
   * ==========================================================================
   * THE OFFICIAL POLICY MANUAL, PINNED BY IDENTITY
   * ==========================================================================
   *
   * A Corrective Action Form cites one document, and the business named it:
   * "for corrective action please refer always to this". So it is resolved the
   * way the frameworks are — by tag, with the filename and title as a fallback
   * — and its chunks are fetched WHOLE rather than retrieved.
   *
   * NO SIMILARITY IS INVOLVED, deliberately. The blank citations that prompted
   * this came from a semantic search gated at the threshold the open-ended chat
   * path uses: a manager writing "she was wearing slippers today" does not
   * write in the manual's vocabulary, so the one document the form needs did
   * not clear a bar tuned for a different job. Identity does not have that
   * failure mode.
   *
   * WHAT IS RETURNED IS ROWS, not a citation. Which section the ticked offense
   * points at, and what the reference then reads, is decided by
   * `lib/forms/official-policy-manual.ts` — which is pure, so the decision is
   * testable against the manual's own text.
   */
  /**
   * AGENT LOOP PR 6 (QA's review of #1059): which document is the official policy manual and its version, from the
   * small document list only (no chunks). The agent loop reads this every turn and re-reads the manual's chunks only
   * when the document or its version changed (a Woven sync writes a new version), so a turn never cites a stale
   * manual and the large chunk read is skipped when nothing changed. The same selection as `fetchOfficialPolicyManual`,
   * which is left as it is for today's path. Null when the manual cannot be named (the caller then reads it in full).
   */
  async officialPolicyManualVersion(scopeId: string): Promise<{ readonly documentId: string; readonly version: string } | null> {
    try {
      const client = getSupabaseAdmin();
      const { data, error } = await client
        .from("knowledge_documents")
        .select("id, title, category, original_filename, tags, version, source")
        .eq("knowledge_scope_id", scopeId)
        .eq("indexed", true)
        .eq("status", "indexed");
      if (error) return null;
      const resolution = resolvePolicyManual(await withInheritedTags(client, scopeId, (data ?? []) as RoleDocumentRow[]));
      if (!resolution.ok) return null;
      const document = resolution.document as RoleDocumentRow;
      return { documentId: document.id, version: String(document.version) };
    } catch {
      return null;
    }
  }

  async fetchOfficialPolicyManual(
    scopeId: string,
  ): Promise<OfficialPolicyManualResult> {
    const client = getSupabaseAdmin();

    let documents: RoleDocumentRow[];
    try {
      const { data, error } = await client
        .from("knowledge_documents")
        .select("id, title, category, original_filename, tags, version, source")
        .eq("knowledge_scope_id", scopeId)
        .eq("indexed", true)
        .eq("status", "indexed");

      if (error) throw new Error(error.message);
      documents = await withInheritedTags(client, scopeId, (data ?? []) as RoleDocumentRow[]);
    } catch {
      return { ok: false, reason: "The official policy manual could not be looked up." };
    }

    const resolution = resolvePolicyManual(documents);
    if (!resolution.ok) {
      return {
        ok: false,
        problem: resolution.problem,
        reason:
          resolution.problem === "ambiguous"
            ? "More than one document claims to be the official policy manual, so none was cited."
            : "The official policy manual is not in the knowledge base, so no policy was cited.",
      };
    }

    const document = resolution.document as RoleDocumentRow;

    let chunks: RoleChunkRow[];
    try {
      const { data, error } = await client
        .from("knowledge_chunks")
        .select("id, chunk_index, locator, page, section, content, metadata")
        .eq("document_id", document.id)
        .eq("version", document.version)
        .order("chunk_index", { ascending: true });

      if (error) throw new Error(error.message);
      chunks = (data ?? []) as RoleChunkRow[];
    } catch {
      return { ok: false, reason: `The sections of "${document.title}" could not be read.` };
    }

    return {
      ok: true,
      documentId: document.id,
      documentTitle: document.title,
      documentCategory: document.category,
      matchedBy: resolution.matchedBy,
      /* Board f109: each chunk labelled with the section in force, read from the manual's own headings (`withSectionsInForce`). */
      chunks: withSectionsInForce(chunks.map((chunk) => ({
        chunkIndex: chunk.chunk_index,
        chunkId: chunk.id,
        locator: chunk.locator,
        page: chunk.page,
        content: chunk.content,
        /*
         * The heading ingestion read off the sheet. Null on anything indexed
         * before PDF extraction learned to recognise one, which the section
         * lookup handles by reading the chunk's own lines instead.
         */
        section: chunk.section,
        /*
         * The document's OWN page number and its printed headings, written by
         * ingestion into `metadata` — no column, so an existing corpus can be
         * backfilled without a migration. Absent on anything not yet re-indexed
         * or backfilled, and the lookup falls back to the PDF sheet.
         */
        printedPage: readPrintedPage(chunk.metadata),
        sections: readSections(chunk.metadata),
      }))),
    };
  }

  async fetchRoleGrounding(
    role: KnowledgeDocumentRole,
    scopeId: string,
  ): Promise<RoleGroundingResult> {
    const client = getSupabaseAdmin();

    let documents: RoleDocumentRow[];
    try {
      const { data, error } = await client
        .from("knowledge_documents")
        .select("id, title, category, original_filename, tags, version")
        .eq("knowledge_scope_id", scopeId)
        .eq("indexed", true)
        .eq("status", "indexed");

      if (error) throw new Error(error.message);
      documents = await withInheritedTags(client, scopeId, (data ?? []) as RoleDocumentRow[]);
    } catch {
      return {
        ok: false,
        failure: {
          code: "role_document_query_failed",
          detail: `The knowledge document lookup for the ${role.id} role did not complete.`,
        },
      };
    }

    const resolution = resolveRoleDocument(documents, role);
    if (!resolution.ok) {
      return {
        ok: false,
        failure: roleIdentityFailure(role, resolution.problem, resolution.candidates),
      };
    }

    const document = resolution.document as RoleDocumentRow;

    let chunks: RoleChunkRow[];
    try {
      const { data, error } = await client
        .from("knowledge_chunks")
        .select("id, chunk_index, locator, page, section, content")
        .eq("document_id", document.id)
        .eq("version", document.version)
        .order("chunk_index", { ascending: true });

      if (error) throw new Error(error.message);
      chunks = (data ?? []) as RoleChunkRow[];
    } catch {
      return {
        ok: false,
        failure: {
          code: "role_chunk_query_failed",
          detail: `The chunk lookup for "${document.title}" did not complete.`,
        },
      };
    }

    return buildRoleGrounding({
      role,
      document,
      matchedBy: resolution.matchedBy,
      chunks,
    });
  }

  async listDocuments(scopeId?: string): Promise<KnowledgeDocument[]> {
    let builder = getSupabaseAdmin()
      .from("knowledge_documents")
      .select("*")
      .order("updated_at", { ascending: false });

    if (scopeId) builder = builder.eq("knowledge_scope_id", scopeId);

    const { data, error } = await builder;
    if (error) throw new Error(`Could not list knowledge documents: ${error.message}`);

    /*
     * Retired documents (unpublished or removed at their source) are filtered
     * here rather than in the query: a `status <> 'retired'` filter would be an
     * error against a database whose enum does not have that value yet.
     */
    return ((data ?? []) as KnowledgeDocumentRow[]).filter((row) => !isRetired(row)).map(rowToDocument);
  }

  /**
   * ONE document, by id, or null.
   *
   * What the read-only citation route needs, and the reason it is a separate
   * method rather than a filter over `listDocuments`: that one is the INVENTORY
   * — it answers "what does this company hold", which is exactly the question a
   * non-administrator must not be able to ask. This answers "what is the
   * document I was just shown a quote from", which every role Sunny answers for
   * may ask.
   *
   * Selected on id AND scope together, matching the original-file route: a
   * document id belonging to another brand's corpus matches nothing and comes
   * back null rather than being read across the boundary.
   */
  async getDocument(id: string, scopeId?: string): Promise<KnowledgeDocument | null> {
    let builder = getSupabaseAdmin()
      .from("knowledge_documents")
      .select("*")
      .eq("id", id);

    if (scopeId) builder = builder.eq("knowledge_scope_id", scopeId);

    const { data, error } = await builder.maybeSingle();
    if (error) throw new Error(`Could not read knowledge document: ${error.message}`);
    if (!data || isRetired(data as KnowledgeDocumentRow)) return null;

    return rowToDocument(data as KnowledgeDocumentRow);
  }
}
