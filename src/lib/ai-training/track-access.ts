import type { TrainingCatalog } from "./types";

import { canEditAiTraining } from "./editors";

/**
 * THE CLAUDE TRACK IS FOR NAMED PEOPLE ONLY (Madeline, 23 Dec 2026: only the people she named may "have access to the
 * Claude training in sunny/ bubbles/ leadership hub").
 *
 * The rest of AI Training stays open to everyone with View AI training. This one track is for the emails in the server
 * variable `AI_TRAINING_CLAUDE_VIEWER_EMAILS` (comma or semicolon separated) and the AI Training editors, who maintain
 * it. Not written here: this repository is public and the list is real people's addresses. Unset or empty means the
 * editors only: it fails closed, never open. A role, admin included, does not open it.
 *
 * The Leadership Hub keeps its own list in its database (`ai_training.track_viewers`).
 */
export const NAMED_VIEWERS_TRACK = "claude";

type Viewer = { email?: string | null } | null | undefined;

export function claudeTrackViewerEmails(raw: string | undefined = process.env.AI_TRAINING_CLAUDE_VIEWER_EMAILS): string[] {
  return (raw ?? "")
    .split(/[,;\s]+/)
    .map((e) => e.trim().toLowerCase())
    .filter((e) => e.includes("@"));
}

/** Whether this person may see the track at all: its card, its lessons, their text, and submitting to them. */
export function canSeeTrack(trackSlug: string, viewer: Viewer): boolean {
  if (trackSlug !== NAMED_VIEWERS_TRACK) return true;
  const email = viewer?.email?.trim().toLowerCase();
  if (!email) return false;
  return claudeTrackViewerEmails().includes(email) || canEditAiTraining({ email });
}

/** The catalog without the tracks this person may not see, nor anything in them. */
export function withoutHiddenTracks(catalog: TrainingCatalog, viewer: Viewer): TrainingCatalog {
  const hidden = new Set(catalog.tracks.filter((t) => !canSeeTrack(t.slug, viewer)).map((t) => t.id));
  if (!hidden.size) return catalog;
  return {
    tracks: catalog.tracks.filter((t) => !hidden.has(t.id)),
    modules: catalog.modules.filter((m) => !hidden.has(m.trackId)),
    lessons: catalog.lessons.filter((l) => !hidden.has(l.trackId)),
  };
}
