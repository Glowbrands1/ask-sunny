/**
 * AI TRAINING ATTACHMENTS: the rules the browser, the Server Actions and the
 * tests share (Pau, 7 Dec 2026). A manager reported: "I can see the option to
 * submit, but I cannot attach a document." A submission now takes a written
 * response, a link and/or up to 5 files.
 *
 * The same rules are in the Leadership Hub and in the sibling app. The bucket
 * and its limits are in supabase/migrations/20261207001000_ai_training_submission_files.sql.
 */

export const AI_TRAINING_FILES_BUCKET = "ai-training-files";
export const AI_TRAINING_FILE_MAX_BYTES = 26_214_400;
export const AI_TRAINING_MAX_FILES = 5;
export const AI_TRAINING_FILE_ACCEPT = ".pdf,.docx,.xlsx,.pptx,.png,.jpg,.jpeg";
export const AI_TRAINING_FILE_HINT = "PDF, Word, Excel, PowerPoint, PNG or JPG, up to 25 MB each, 5 files at most.";
export const AI_TRAINING_FILE_TYPE_MESSAGE = "Only PDF, Word (docx), Excel (xlsx), PowerPoint (pptx), PNG and JPG files can be attached.";
export const NOTHING_TO_SUBMIT = "Write a response, add a link or attach a file.";

/** One attached file, as a submission keeps it. */
export interface SubmissionFile {
  name: string;
  path: string;
  size: number;
}

export const FILE_TYPES: Readonly<Record<string, { ext: string; mime: string; magic: readonly number[] }>> = {
  pdf: { ext: "pdf", mime: "application/pdf", magic: [0x25, 0x50, 0x44, 0x46] },
  docx: { ext: "docx", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", magic: [0x50, 0x4b] },
  xlsx: { ext: "xlsx", mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", magic: [0x50, 0x4b] },
  pptx: { ext: "pptx", mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation", magic: [0x50, 0x4b] },
  png: { ext: "png", mime: "image/png", magic: [0x89, 0x50, 0x4e, 0x47] },
  jpg: { ext: "jpg", mime: "image/jpeg", magic: [0xff, 0xd8, 0xff] },
  jpeg: { ext: "jpg", mime: "image/jpeg", magic: [0xff, 0xd8, 0xff] },
};

export const extensionOf = (name: string): string | null => /\.([A-Za-z0-9]+)$/.exec(name.trim())?.[1]?.toLowerCase() ?? null;

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Does the start of the file look like its extension says? (Catches a renamed file; not a virus scan.) */
export function looksLike(ext: string, head: Uint8Array): boolean {
  const t = FILE_TYPES[ext.toLowerCase()];
  return !!t && head.length >= t.magic.length && t.magic.every((b, i) => head[i] === b);
}

/** The checks made before anything is uploaded (the bucket checks size and type again). A message, or null. */
export function validateAttachment(name: unknown, size: unknown): string | null {
  if (typeof name !== "string" || name.trim() === "") return "The file needs a name.";
  const nm = name.trim();
  if (nm.length > 200) return "The file name is too long (200 characters at most).";
  if (/[\u0000-\u001f\u007f-\u009f]/.test(nm) || /[/\\]/.test(nm)) return "The file name cannot contain slashes, line breaks or control characters.";
  const ext = extensionOf(nm);
  if (!ext || !FILE_TYPES[ext]) return AI_TRAINING_FILE_TYPE_MESSAGE;
  if (nm.replace(/\.[A-Za-z0-9]+$/, "").trim() === "") return "The file needs a name before its type (for example Lesson 4.pdf).";
  if (typeof size !== "number" || !Number.isFinite(size) || size <= 0) return `"${nm}" is empty.`;
  if (size > AI_TRAINING_FILE_MAX_BYTES) return `"${nm}" is larger than 25 MB (it is ${formatBytes(size)}).`;
  return null;
}

/** A name safe in a storage path: letters, digits, '_' and '-', then the extension (.jpeg becomes .jpg). */
export function sanitiseName(name: string): string {
  const ext = FILE_TYPES[extensionOf(name) ?? ""]?.ext ?? "bin";
  const stem =
    name
      .trim()
      .replace(/\.[A-Za-z0-9]+$/, "")
      .normalize("NFKD")
      .replace(/\p{M}+/gu, "")
      .replace(/[^\w-]+/g, "_")
      .replace(/_+/g, "_")
      .replace(/^[_-]+|[_-]+$/g, "")
      .slice(0, 100) || "file";
  return `${stem}.${ext}`;
}

const FOLDER = /^[a-f0-9]{32}$/;
const RANDOM = /^[A-Za-z0-9]{12}$/;
const PATH = /^([a-f0-9]{32})\/([A-Za-z0-9]{12})-([A-Za-z0-9_-]{1,100})\.(pdf|docx|xlsx|pptx|png|jpg)$/;

/** <author's folder>/<random>-<clean name>. Null when the folder or random part is not acceptable. */
export function buildPath(folder: string, random: string, name: string): string | null {
  if (!FOLDER.test(folder) || !RANDOM.test(random)) return null;
  return `${folder}/${random}-${sanitiseName(name)}`;
}

/** A path this app made, or null. Never contains '..' or an extra folder. */
export function parsePath(path: unknown): { folder: string; ext: string } | null {
  if (typeof path !== "string" || path.length > 200) return null;
  const m = PATH.exec(path);
  return m ? { folder: m[1], ext: m[4] } : null;
}

/**
 * The list a browser sends with a submission, checked: at most 5, each a path
 * in the author's own folder, no repeats. The names and sizes it claims are
 * replaced by what the server measures before anything is saved.
 */
export function requestedFiles(input: unknown, folder: string): { path: string; name: string }[] {
  if (input === undefined || input === null) return [];
  if (!Array.isArray(input)) throw new Error("The attached files could not be read. Reload the page and try again.");
  if (input.length > AI_TRAINING_MAX_FILES) throw new Error(`Attach ${AI_TRAINING_MAX_FILES} files at most.`);
  const seen = new Set<string>();
  return input.map((raw) => {
    const item = (raw ?? {}) as { path?: unknown; name?: unknown };
    const parsed = parsePath(item.path);
    if (!parsed || parsed.folder !== folder || seen.has(item.path as string)) {
      throw new Error("The attached files could not be read. Reload the page and try again.");
    }
    seen.add(item.path as string);
    const name = typeof item.name === "string" && item.name.trim() ? item.name.trim().slice(0, 200) : (item.path as string).split("-").slice(1).join("-");
    return { path: item.path as string, name };
  });
}

/** The files a stored row holds (a row written before this change has none). */
export function storedFiles(value: unknown): SubmissionFile[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((raw) => {
    const f = (raw ?? {}) as Partial<SubmissionFile>;
    return typeof f.path === "string" && typeof f.name === "string" ? [{ name: f.name, path: f.path, size: Number(f.size) || 0 }] : [];
  });
}
