import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { announcementNotifications, type AnnouncedLesson } from "./announce";
import { canSeeTrack, claudeTrackViewerEmails, withoutHiddenTracks } from "./track-access";
import type { TrainingCatalog } from "./types";

/**
 * Madeline, 23 Dec 2026: "can you please ensure only [the people she named] have access to the Claude training in
 * sunny/ bubbles/ leadership hub?" The Claude track only; the rest of AI Training stays open. Invented addresses.
 */
const CATALOG: TrainingCatalog = {
  tracks: [
    { id: "t1", slug: "chatgpt", title: "ChatGPT Training", sortOrder: 1 },
    { id: "t2", slug: "claude", title: "Claude Training", sortOrder: 2 },
  ],
  modules: [
    { id: "m1", trackId: "t1", slug: "m1", title: "Foundations", sortOrder: 1, adminOnly: false },
    { id: "m2", trackId: "t2", slug: "m2", title: "Making the Move", sortOrder: 1, adminOnly: false },
  ],
  lessons: [
    { id: "l1", trackId: "t1", moduleId: "m1", slug: "a", title: "Open lesson", summary: null, weekNumber: 1, sortOrder: 1, status: "published", publishedAt: null },
    { id: "l2", trackId: "t2", moduleId: "m2", slug: "b", title: "Claude lesson", summary: null, weekNumber: 1, sortOrder: 1, status: "published", publishedAt: null },
  ],
};

beforeEach(() => {
  vi.stubEnv("AI_TRAINING_CLAUDE_VIEWER_EMAILS", " Listed@Example.com; second@example.com");
  vi.stubEnv("AI_TRAINING_EDITOR_EMAILS", "editor@example.com");
});
afterEach(() => vi.unstubAllEnvs());

describe("the Claude track is for named people only", () => {
  it("opens for the listed people and the editors, whatever the case of the email", () => {
    expect(claudeTrackViewerEmails()).toEqual(["listed@example.com", "second@example.com"]);
    for (const email of ["LISTED@example.com ", "second@example.com", "editor@example.com"]) expect(canSeeTrack("claude", { email }), email).toBe(true);
  });

  it("is closed to everyone else, signed in or not", () => {
    for (const viewer of [{ email: "other@example.com" }, { email: "" }, { email: null }, null, undefined]) expect(canSeeTrack("claude", viewer)).toBe(false);
  });

  it("fails closed when the list is not set", () => {
    vi.stubEnv("AI_TRAINING_CLAUDE_VIEWER_EMAILS", "");
    expect(canSeeTrack("claude", { email: "listed@example.com" })).toBe(false);
    expect(canSeeTrack("claude", { email: "editor@example.com" })).toBe(true);
  });

  it("leaves the other tracks open to everyone", () => {
    expect(canSeeTrack("chatgpt", { email: "other@example.com" })).toBe(true);
  });

  it("takes the track, its modules and its lessons out of the catalog", () => {
    const other = withoutHiddenTracks(CATALOG, { email: "other@example.com" });
    expect([other.tracks, other.modules, other.lessons].map((rows) => rows.map((r) => r.id))).toEqual([["t1"], ["m1"], ["l1"]]);
    expect(withoutHiddenTracks(CATALOG, { email: "listed@example.com" })).toEqual(CATALOG);
  });

  it("rings only the listed people's bells for a new Claude lesson", () => {
    const lesson: AnnouncedLesson = { id: "l2", title: "Claude lesson", summary: null, href: "/ai-training/claude/b", trackSlug: "claude", module: null, moduleIsNew: false };
    const everyone = ["other@example.com", "listed@example.com"];
    expect(announcementNotifications({ lessons: [lesson], everyone, editors: [] }).map((r) => r.recipientEmail)).toEqual(["listed@example.com"]);
    expect(announcementNotifications({ lessons: [{ ...lesson, trackSlug: "chatgpt" }], everyone, editors: [] })).toHaveLength(2);
  });
});
