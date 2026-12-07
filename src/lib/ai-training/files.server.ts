import "server-only";

import { createHash, randomBytes } from "node:crypto";

import { getSupabaseAdmin } from "@/lib/supabase/server";

import {
  AI_TRAINING_FILES_BUCKET,
  AI_TRAINING_FILE_MAX_BYTES,
  FILE_TYPES,
  buildPath,
  extensionOf,
  looksLike,
  parsePath,
  requestedFiles,
  validateAttachment,
  type SubmissionFile,
} from "./files";

/**
 * AI TRAINING ATTACHMENTS, SERVER SIDE. The bucket is private with no policies,
 * so only this module (the secret-key client) reaches it:
 *
 *   prepare  checks name, size and type, then mints a one-time upload address
 *            for exactly <author's folder>/<random>-<clean name>. The browser
 *            sends the bytes straight to Storage (a serverless request body is
 *            capped at 4.5 MB; a file may be 25 MB).
 *   check    reads the first 16 bytes and the real size of a stored object, and
 *            refuses one that does not look like its extension.
 *   open     signs a one-hour link, saved under the name the author attached.
 *
 * The author's folder is a hash of their sign-in subject, made here: a browser
 * never names a folder, so it can never point at someone else's file.
 */

type Storage = ReturnType<ReturnType<typeof getSupabaseAdmin>["storage"]["from"]>;
type RangeFetch = (url: string, init: { headers: Record<string, string> }) => Promise<{
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  arrayBuffer(): Promise<ArrayBuffer>;
}>;

export interface FileDeps {
  bucket: () => Pick<Storage, "createSignedUploadUrl" | "createSignedUrl">;
  fetcher: RangeFetch;
  random: () => string;
}

const DEFAULT_DEPS: FileDeps = {
  bucket: () => getSupabaseAdmin().storage.from(AI_TRAINING_FILES_BUCKET),
  fetcher: (url, init) => fetch(url, init),
  random: () => {
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
    return Array.from(randomBytes(12), (b) => alphabet[b % alphabet.length]).join("");
  },
};

/** The author's folder: 32 hex characters of a hash of their sign-in subject. */
export function folderFor(userSubject: string): string {
  return createHash("sha256").update(`ai-training-files:${userSubject}`).digest("hex").slice(0, 32);
}

export async function prepareAttachment(
  userSubject: string,
  input: { name: unknown; size: unknown },
  deps: FileDeps = DEFAULT_DEPS,
): Promise<{ path: string; token: string }> {
  const bad = validateAttachment(input?.name, input?.size);
  if (bad) throw new Error(bad);
  const path = buildPath(folderFor(userSubject), deps.random(), input.name as string);
  if (!path) throw new Error("The file could not be read. Reload the page and try again.");
  const { data, error } = await deps.bucket().createSignedUploadUrl(path);
  if (error || !data?.token) throw new Error("The file could not be uploaded just now. Nothing was saved; try again in a moment.");
  return { path, token: data.token };
}

/** The stored object, checked: it exists, is at most 25 MB, and starts like its extension says. */
export async function checkAttachment(
  userSubject: string,
  input: { path: unknown; name: unknown },
  deps: FileDeps = DEFAULT_DEPS,
): Promise<SubmissionFile> {
  const [wanted] = requestedFiles([input], folderFor(userSubject));
  const ext = parsePath(wanted.path)!.ext;
  const claimed = extensionOf(wanted.name);
  if (!claimed || FILE_TYPES[claimed]?.ext !== ext) throw new Error("The file type does not match its name.");
  const notReceived = `"${wanted.name}" was not received. Attach it again.`;
  let head: Uint8Array;
  let size: number;
  try {
    const signed = await deps.bucket().createSignedUrl(wanted.path, 60);
    if (signed.error || !signed.data?.signedUrl) throw new Error(notReceived);
    const res = await deps.fetcher(signed.data.signedUrl, { headers: { Range: "bytes=0-15" } });
    if (!res.ok) throw new Error(notReceived);
    head = new Uint8Array(await res.arrayBuffer()).slice(0, 16);
    // "bytes 0-15/12345": the stored object's real size, not what the browser claimed.
    size = Number(/\/(\d+)\s*$/.exec(res.headers.get("content-range") ?? "")?.[1]);
    if (!Number.isFinite(size) || size <= 0) size = head.length;
  } catch (error) {
    if (error instanceof Error && error.message === notReceived) throw error;
    throw new Error(`"${wanted.name}" could not be checked just now. Try again in a moment.`);
  }
  if (size > AI_TRAINING_FILE_MAX_BYTES) throw new Error(`"${wanted.name}" is larger than 25 MB.`);
  if (!looksLike(ext, head)) throw new Error(`"${wanted.name}" does not look like a real ${ext.toUpperCase()} file, so it was not attached.`);
  return { name: wanted.name, path: wanted.path, size };
}

/** Every file a submission is saved with, checked again on the server (the browser's word is not taken). */
export async function checkAttachments(userSubject: string, input: unknown, deps: FileDeps = DEFAULT_DEPS): Promise<SubmissionFile[]> {
  const wanted = requestedFiles(input, folderFor(userSubject));
  const out: SubmissionFile[] = [];
  for (const file of wanted) out.push(await checkAttachment(userSubject, file, deps));
  return out;
}

/** A one-hour link to one attached file, downloaded under the name the author gave it. */
export async function openAttachment(file: SubmissionFile, deps: FileDeps = DEFAULT_DEPS): Promise<string> {
  const { data, error } = await deps.bucket().createSignedUrl(file.path, 3600, { download: file.name });
  if (error || !data?.signedUrl) throw new Error("The file could not be opened just now. Try again in a moment.");
  return data.signedUrl;
}
