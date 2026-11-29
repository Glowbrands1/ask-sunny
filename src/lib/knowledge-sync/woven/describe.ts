import type { SinkMetadata } from "../ports";
import { CONTENT_TYPE_LABEL, type ContentType, type ManifestItem } from "../types";
import { businessToday } from "@/lib/business-date";

/**
 * How a Woven item is filed in Ask Sunny's library. The category decides which
 * shelf it sits on; the tags mark its origin so it is recognisable in the
 * Knowledge Base screen and in search filters.
 */
const CATEGORY: Record<ContentType, string> = {
  policy: "policies_compliance",
  handbook: "policies_compliance",
  procedure: "operations",
  file_library: "other",
  knowledge_element: "training",
  course: "training",
};

const SINGULAR: Record<ContentType, string> = {
  policy: "Policy",
  handbook: "Handbook",
  procedure: "Procedure",
  file_library: "File Library document",
  knowledge_element: "Knowledge Element",
  course: "Course",
};

/** The day a Woven timestamp fell on in the business zone, as YYYY-MM-DD; a bare date, or an unreadable value, as given. */
function updatedDay(value: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value.trim())) return value.trim();
  const moment = new Date(value);
  return Number.isNaN(moment.getTime()) ? value.slice(0, 10) : businessToday(moment);
}

export function describeWovenItem(item: ManifestItem): SinkMetadata {
  // The business zone's day (audit, 28 Nov 2026, finding 13), not the UTC day the timestamp's first ten characters give.
  const updated = item.sourceUpdatedAt ? ` Last updated in Woven ${updatedDay(item.sourceUpdatedAt)}.` : "";
  return {
    title: item.title.trim() || `${SINGULAR[item.contentType]} from Woven`,
    description: `${SINGULAR[item.contentType]} synced from Woven (${CONTENT_TYPE_LABEL[item.contentType]}).${updated}`.slice(0, 1000),
    category: CATEGORY[item.contentType],
    tags: ["woven", `woven-${item.contentType.replace("_", "-")}`],
  };
}
