import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * ATTACHING A FILE TO A LESSON SUBMISSION (7 Dec 2026). A manager wrote to her
 * reviewer, word for word:
 *
 *   "I was not able to upload my lesson 4 through the new leadership hub."
 *   "I can see the option to submit, but I cannot attach a document."
 *
 * The submit form took a written response and a link only, here, in the
 * sibling app and in the Leadership Hub. It now takes up to 5 files as well.
 * The person below is invented (the repository is public).
 */

const AUTHOR = { subject: "u-dana", email: "dana.whitlock@example.com", displayName: "Dana Whitlock", role: "manager", scope: {}, verified: true };
const COLLEAGUE = { subject: "u-ellis", email: "ellis.marsh@example.com", displayName: "Ellis Marsh", role: "manager", scope: {}, verified: true };
const REVIEWER = { subject: "u-rev", email: "reviewer.one@example.com", displayName: "Reviewer One", role: "manager", scope: {}, verified: true };
let identity: typeof AUTHOR = AUTHOR;

const LESSON_ID = "11111111-1111-4111-8111-111111111111";
const SUBMISSION_ID = "22222222-2222-4222-8222-222222222222";
const createSubmission = vi.fn();
const updateOwnSubmission = vi.fn();
const getSubmissionFiles = vi.fn();

/** What Storage holds: path -> bytes. */
const stored = new Map<string, Uint8Array>();
const createSignedUploadUrl = vi.fn(async (path: string) => ({ data: { signedUrl: `https://storage.test/upload/${path}`, token: "tok", path }, error: null }));
const createSignedUrl = vi.fn(async (path: string, _expires: number, options?: { download?: string }) => ({
  data: { signedUrl: `https://storage.test/object/${path}${options?.download ? `?download=${encodeURIComponent(options.download)}` : ""}` },
  error: null,
}));

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth/server", () => ({ authorizeRequest: async () => ({ identity }) }));
vi.mock("@/lib/supabase/server", () => ({
  getSupabaseAdmin: () => ({ storage: { from: (bucket: string) => (bucket === "ai-training-files" ? { createSignedUploadUrl, createSignedUrl } : null) } }),
}));
vi.mock("@/lib/ai-training/repository", () => ({
  canSeeLessonTrack: async () => true,
  getLessonById: async () => ({ id: LESSON_ID, title: "Claude Lesson 4: Build Something", status: "published" }),
  createSubmission: (...args: unknown[]) => createSubmission(...args),
  updateOwnSubmission: (...args: unknown[]) => updateOwnSubmission(...args),
  getSubmissionFiles: (...args: unknown[]) => getSubmissionFiles(...args),
}));
vi.mock("@/lib/notifications/repository", () => ({ createNotifications: vi.fn(async () => undefined) }));

const { submitLessonResponse, editMySubmission, prepareSubmissionFile, finishSubmissionFile, openSubmissionFile } = await import("./actions");

const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, ...new Array(2000).fill(0x20)]);
const NOT_A_PDF = new TextEncoder().encode("just some text, renamed to .pdf");

/** What the browser does: ask for an address, then send the bytes there. */
async function upload(name: string, bytes: Uint8Array) {
  const prepared = await prepareSubmissionFile({ name, size: bytes.length });
  if (!prepared.ok) return prepared;
  stored.set(prepared.value!.path, bytes);
  return prepared;
}

beforeEach(() => {
  identity = AUTHOR;
  stored.clear();
  vi.stubEnv("AI_TRAINING_EDITOR_EMAILS", "reviewer.one@example.com");
  vi.stubEnv("AI_TRAINING_NOTIFY_EMAILS", "reviewer.one@example.com");
  createSubmission.mockReset().mockResolvedValue(undefined);
  updateOwnSubmission.mockReset().mockResolvedValue(true);
  getSubmissionFiles.mockReset();
  vi.stubGlobal("fetch", async (url: string, init: { headers: Record<string, string> }) => {
    const path = decodeURIComponent(url.replace("https://storage.test/object/", "").split("?")[0]);
    const bytes = stored.get(path);
    if (!bytes) return { ok: false, status: 400, headers: new Headers(), arrayBuffer: async () => new ArrayBuffer(0) };
    const end = Number(/bytes=0-(\d+)/.exec(init.headers.Range)?.[1] ?? bytes.length - 1);
    return {
      ok: true,
      status: 206,
      headers: new Headers({ "content-range": `bytes 0-${end}/${bytes.length}` }),
      arrayBuffer: async () => bytes.slice(0, end + 1).buffer,
    };
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('"I can see the option to submit, but I cannot attach a document."', () => {
  it('"I was not able to upload my lesson 4": a lesson can be submitted with only an attached document', async () => {
    const prepared = await upload("Lesson 4 - My build.pdf", PDF);
    expect(prepared.ok).toBe(true);
    const checked = await finishSubmissionFile({ path: prepared.ok ? prepared.value!.path : "", name: "Lesson 4 - My build.pdf" });
    expect(checked).toEqual({ ok: true, value: { name: "Lesson 4 - My build.pdf", path: expect.stringMatching(/^[a-f0-9]{32}\/[A-Za-z0-9]{12}-Lesson_4_-_My_build\.pdf$/), size: PDF.length } });

    const result = await submitLessonResponse({
      lessonId: LESSON_ID,
      title: "",
      body: "",
      linkUrl: "",
      files: [{ path: checked.ok ? checked.value!.path : "", name: "Lesson 4 - My build.pdf" }],
    });
    expect(result).toEqual({ ok: true, value: undefined });
    expect(createSubmission).toHaveBeenCalledWith(
      expect.objectContaining({ userSubject: "u-dana", body: "", linkUrl: null, files: [{ name: "Lesson 4 - My build.pdf", path: checked.ok ? checked.value!.path : "", size: PDF.length }] }),
    );
  });

  it("still asks for something when there is no response, no link and no file", async () => {
    const result = await submitLessonResponse({ lessonId: LESSON_ID, title: "", body: "", linkUrl: "", files: [] });
    expect(result).toEqual({ ok: false, message: "Write a response or attach a file." });
    expect(createSubmission).not.toHaveBeenCalled();
  });

  it("refuses a type it does not take, and a file over 25 MB, before anything is uploaded", async () => {
    expect(await prepareSubmissionFile({ name: "notes.txt", size: 10 })).toEqual({
      ok: false,
      message: "Only PDF, Word (docx), Excel (xlsx), PowerPoint (pptx), PNG and JPG files can be attached.",
    });
    expect(await prepareSubmissionFile({ name: "video.pdf", size: 30 * 1024 * 1024 })).toEqual({ ok: false, message: '"video.pdf" is larger than 25 MB (it is 30.0 MB).' });
    expect(createSignedUploadUrl).not.toHaveBeenCalledWith(expect.stringContaining("notes"));
  });

  it("refuses a file that is not what its name says", async () => {
    const prepared = await upload("Lesson 4.pdf", NOT_A_PDF);
    const result = await submitLessonResponse({ lessonId: LESSON_ID, title: "", body: "", linkUrl: "", files: [{ path: prepared.ok ? prepared.value!.path : "", name: "Lesson 4.pdf" }] });
    expect(result).toEqual({ ok: false, message: '"Lesson 4.pdf" does not look like a real PDF file, so it was not attached.' });
    expect(createSubmission).not.toHaveBeenCalled();
  });

  it("never saves a file from someone else's folder, or one that never arrived", async () => {
    identity = COLLEAGUE;
    const theirs = await upload("Theirs.pdf", PDF);
    identity = AUTHOR;
    const result = await submitLessonResponse({ lessonId: LESSON_ID, title: "", body: "x", linkUrl: "", files: [{ path: theirs.ok ? theirs.value!.path : "", name: "Theirs.pdf" }] });
    expect(result).toEqual({ ok: false, message: "The attached files could not be read. Reload the page and try again." });

    const prepared = await prepareSubmissionFile({ name: "Missing.pdf", size: 100 });
    const missing = await submitLessonResponse({ lessonId: LESSON_ID, title: "", body: "x", linkUrl: "", files: [{ path: prepared.ok ? prepared.value!.path : "", name: "Missing.pdf" }] });
    expect(missing).toEqual({ ok: false, message: '"Missing.pdf" was not received. Attach it again.' });
    expect(createSubmission).not.toHaveBeenCalled();
  });

  it("takes 5 files at most", async () => {
    const files = [];
    for (let i = 0; i < 6; i++) {
      const p = await upload(`Part ${i}.pdf`, PDF);
      files.push({ path: p.ok ? p.value!.path : "", name: `Part ${i}.pdf` });
    }
    const result = await submitLessonResponse({ lessonId: LESSON_ID, title: "", body: "", linkUrl: "", files });
    expect(result).toEqual({ ok: false, message: "Attach 5 files at most." });
  });

  it("lets the author keep, remove or add files when editing after changes are requested", async () => {
    const a = await upload("Draft.docx", new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]));
    const b = await upload("Screenshot.png", new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]));
    const result = await editMySubmission({
      id: SUBMISSION_ID,
      title: "Lesson 4",
      body: "",
      linkUrl: "",
      files: [{ path: b.ok ? b.value!.path : "", name: "Screenshot.png" }],
    });
    expect(result.ok).toBe(true);
    expect(updateOwnSubmission).toHaveBeenCalledWith(SUBMISSION_ID, "u-dana", expect.objectContaining({ files: [expect.objectContaining({ name: "Screenshot.png", size: 6 })] }));
    expect(a.ok).toBe(true);
  });
});

describe("opening an attached file", () => {
  const file = { name: "Lesson 4 - My build.pdf", path: "0123456789abcdef0123456789abcdef/AbCdEf123456-Lesson_4_-_My_build.pdf", size: 2008 };
  beforeEach(() => getSubmissionFiles.mockResolvedValue({ userSubject: "u-dana", files: [file] }));

  it("gives the author and the reviewers a one-hour link, saved under the name it was attached with", async () => {
    const own = await openSubmissionFile({ submissionId: SUBMISSION_ID, path: file.path });
    expect(own).toEqual({ ok: true, value: expect.stringContaining("download=Lesson%204%20-%20My%20build.pdf") });
    expect(createSignedUrl).toHaveBeenLastCalledWith(file.path, 3600, { download: "Lesson 4 - My build.pdf" });
    identity = REVIEWER;
    expect((await openSubmissionFile({ submissionId: SUBMISSION_ID, path: file.path })).ok).toBe(true);
  });

  it("refuses anyone else, and a path the submission does not list", async () => {
    identity = COLLEAGUE;
    expect(await openSubmissionFile({ submissionId: SUBMISSION_ID, path: file.path })).toEqual({ ok: false, message: "That file is not available." });
    identity = AUTHOR;
    expect(await openSubmissionFile({ submissionId: SUBMISSION_ID, path: "0123456789abcdef0123456789abcdef/Zz9999999999-Other.pdf" })).toEqual({
      ok: false,
      message: "That file is not available.",
    });
  });
});
