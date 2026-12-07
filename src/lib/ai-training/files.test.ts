import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  AI_TRAINING_FILE_MAX_BYTES,
  buildPath,
  looksLike,
  parsePath,
  requestedFiles,
  sanitiseName,
  storedFiles,
  validateAttachment,
} from "./files";

/** The attachment rules (7 Dec 2026: "I can see the option to submit, but I cannot attach a document."). */
describe("AI Training attachment rules", () => {
  it("matches the bucket the migration creates (25 MB, the six types)", () => {
    const sql = readFileSync(new URL("../../../supabase/migrations/20261207001000_ai_training_submission_files.sql", import.meta.url), "utf8");
    expect(sql).toContain("'ai-training-files',\n  false,");
    expect(sql).toContain(`  ${AI_TRAINING_FILE_MAX_BYTES},`);
    expect(sql).toContain("jsonb_array_length(files) <= 5");
  });

  it("takes PDF, Word, Excel, PowerPoint, PNG and JPG", () => {
    for (const name of ["a.pdf", "a.docx", "a.xlsx", "a.pptx", "a.png", "a.jpg", "A.JPEG"]) expect(validateAttachment(name, 10)).toBeNull();
    expect(validateAttachment("a.doc", 10)).toMatch(/^Only PDF/);
    expect(validateAttachment("a.exe", 10)).toMatch(/^Only PDF/);
    expect(validateAttachment("a.pdf", 0)).toBe('"a.pdf" is empty.');
    expect(validateAttachment("../a.pdf", 10)).toMatch(/slashes/);
  });

  it("makes paths only inside one 32-character folder, and reads only those back", () => {
    const folder = "0123456789abcdef0123456789abcdef";
    const path = buildPath(folder, "AbCdEf123456", "Lesson 4 – café.JPEG");
    expect(path).toBe(`${folder}/AbCdEf123456-Lesson_4_cafe.jpg`);
    expect(parsePath(path)).toEqual({ folder, ext: "jpg" });
    expect(parsePath(`${folder}/../x/AbCdEf123456-a.pdf`)).toBeNull();
    expect(buildPath("../etc", "AbCdEf123456", "a.pdf")).toBeNull();
    expect(sanitiseName("???.pdf")).toBe("file.pdf");
    expect(() => requestedFiles([{ path: path!.replace(folder, "f".repeat(32)) }], folder)).toThrow();
    expect(requestedFiles(undefined, folder)).toEqual([]);
  });

  it("checks the first bytes", () => {
    expect(looksLike("pdf", new Uint8Array([0x25, 0x50, 0x44, 0x46]))).toBe(true);
    expect(looksLike("png", new Uint8Array([0x25, 0x50, 0x44, 0x46]))).toBe(false);
    expect(looksLike("jpg", new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe(true);
  });

  it("reads a submission made before files existed as having none", () => {
    expect(storedFiles(null)).toEqual([]);
    expect(storedFiles([{ name: "a.pdf", path: "p", size: "12" }, { bad: 1 }])).toEqual([{ name: "a.pdf", path: "p", size: 12 }]);
  });
});
