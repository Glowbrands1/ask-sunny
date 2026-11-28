import {
  exitReadbackJobTitleEnabled,
  jobTitleAppositionEnabled,
  jobTitleCaseEnabled,
  jobTitleFromWordsEnabled,
  jobTitleReadbackCaseEnabled,
  titleInitialismCaseEnabled,
  titleSpelledOutEnabled,
} from "@/lib/config/chat-quality-flags";

import type { AskRequest, AskResponse } from "./types";

/**
 * JOB_TITLE_FROM_WORDS_ENABLED (ported from Ask Bubbles, QA item 3, 27 Oct
 * 2026): "<name> was a <title> at <salon> location" left the exit form's Job
 * Title empty when the title is not one of this company's — the title reader
 * knows only those. With the flag on, a title the manager typed in "<who> is /
 * was a <title>" or "position is <title>" is the card's Job Title, as typed.
 * (Ask Bubbles also asks for the position once; this app has no position
 * question, so only the fill is ported.)
 *
 * Only an empty Job Title is filled: a title from the directory or this
 * company's list stays as the card has it. After the reply is built, outside
 * the proposal flow.
 */

/** Ends in a word that names a job, so "was a no call no show" is not a title. */
const ROLE_NOUN =
  /\b(?:associate|consultant|lead|manager|director|maker|member|cashier|supervisor|keyholder|key\s+holder|trainee|specialist|assistant|clerk|representative|rep|coordinator|stylist|technician|attendant|host|agent|trainer)$/i;
const IS_A = (who: string) =>
  new RegExp(`\\b(?:she|he|they|${who})\\s+(?:is|was|works\\s+as|worked\\s+as)\\s+(?:an?|our|the)\\s+((?:[a-z][a-z'’-]*\\s+){0,3}[a-z][a-z'’-]*)`, "gi");
/** JOB_TITLE_APPOSITION_ENABLED: "<name>, tan consultant at manhattan", the title set off by a comma right after the name (QA S12). */
const APPOSITION = (who: string) =>
  new RegExp(`\\b(?:${who}),\\s+((?:[a-z][a-z'’-]*\\s+){0,3}[a-z][a-z'’-]*)`, "gi");
const LABELED = /\b(?:job\s+title|position|title|role)\s*(?:is|was|:|-)\s*(?:an?\s+|the\s+)?((?:[a-z][a-z'’-]*\s+){0,3}[a-z][a-z'’-]*)/gi;
const STOP_AFTER = /\s+(?:at|in|for|from|on|and|who|that|with|since)\b.*$/i;

/**
 * TITLE_INITIALISM_CASE_ENABLED (QA, #207): an initialism in a typed title reads the same however it was typed, so
 * "an hr assistant" and "an HR assistant" are both "HR Assistant". Off, every word is Capitalized ("Hr Assistant").
 */
const TITLE_INITIALISM = /^(?:hr|it|dm|gm)$/i;

function titleCase(phrase: string): string {
  const initialisms = titleInitialismCaseEnabled();
  return phrase
    .split(/\s+/)
    .map((word) => (initialisms && TITLE_INITIALISM.test(word) ? word.toUpperCase() : word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()))
    .join(" ");
}

function escaped(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** The last job title the manager typed for this employee in their own turns, or null. */
export function typedJobTitle(turns: readonly string[], name: string): string | null {
  const parts = name.trim().split(/\s+/).map(escaped);
  const who = [parts.join("\\s+"), parts[0]].filter(Boolean).join("|");
  let found: string | null = null;
  for (const turn of turns) {
    for (const pattern of [IS_A(who), ...(jobTitleAppositionEnabled() ? [APPOSITION(who)] : []), LABELED]) {
      for (const match of turn.matchAll(pattern)) {
        const phrase = match[1]!.replace(STOP_AFTER, "").trim();
        if (ROLE_NOUN.test(phrase)) found = titleCase(phrase);
      }
    }
  }
  return found;
}

/**
 * EXIT_READBACK_JOB_TITLE_ENABLED (ported from Ask Bubbles, QA 27 Oct 2026):
 * the exit form's read-back is written before the title is filled, so it said
 * "Left blank for you to review: Job Title" while the card and the draft had
 * it. With the flag on, the read-back lists the Job Title under the Name and
 * leaves it off the blank list.
 */
export function withJobTitleReadBack(content: string, title: string): string {
  if (!/^\*\*Left blank for you to review:\*\* Job Title\b/m.test(content)) return content;
  return content
    .replace(/^(- \*\*Name:\*\* [^\n]+)$/m, (line) => `${line}\n- **Job Title:** ${title}`)
    .replace(/^(\*\*Left blank for you to review:\*\* )Job Title(?:, | and )/m, "$1");
}

type Turn = { readonly role: string; readonly content: string };

/**
 * JOB_TITLE_CASE_ENABLED (QA S1 live, 27 Oct 2026): "<name>, tan consultant
 * at manhattan" saved Job Title "tan consultant", in lower case as typed —
 * the live title reader keeps the words it read. A title in lower case only
 * is written the way the title list writes one ("Tan Consultant"); one with
 * any capital is left as typed.
 */
export function withJobTitleCase(response: AskResponse): AskResponse {
  const role = response.formProposal?.employeeRole;
  if (!jobTitleCaseEnabled() || !role || role !== role.toLowerCase()) return response;
  return { ...response, formProposal: { ...response.formProposal!, employeeRole: titleCase(role.trim()) } };
}

/**
 * JOB_TITLE_READBACK_CASE_ENABLED (QA live, conv_mvqd9oeo2x3lovu, 27 Oct
 * 2026): with JOB_TITLE_CASE the card and the draft say "Tan Consultant", but
 * the reply's "**Job title:** tan consultant" line kept the words as typed.
 * The read-back says the card's title.
 */
export function withJobTitleReadBackCase(response: AskResponse): AskResponse {
  const role = response.formProposal?.employeeRole;
  if (!jobTitleReadbackCaseEnabled() || !role) return response;
  const content = response.content.replace(/^(\*\*Job title:\*\* )(.+)$/gm, (line, label: string, said: string) =>
    said.trim().toLowerCase() === role.toLowerCase() && said.trim() !== role ? `${label}${role}` : line,
  );
  return content === response.content ? response : { ...response, content };
}

export function withJobTitleFromWords(response: AskResponse, request: AskRequest): AskResponse {
  if (!jobTitleFromWordsEnabled()) return response;
  const proposal = response.formProposal;
  if (!proposal?.employeeName || proposal.subject === "team" || proposal.employeeRole) return response;
  const history = (request.history ?? []) as readonly Turn[];
  const managerTurns = [...history.filter((turn) => turn.role === "user").map((turn) => turn.content), request.question];
  const title = typedJobTitle(managerTurns, proposal.employeeName);
  if (!title) return response;
  const content = exitReadbackJobTitleEnabled() ? withJobTitleReadBack(response.content, title) : response.content;
  return { ...response, content, formProposal: { ...proposal, employeeRole: title } };
}

/**
 * TITLE_SPELLED_OUT_ENABLED (Pau, 30 Oct 2026: "yeah i mean spell it out but
 * app must understand ASD meaning, its a shortcut for assistant salon
 * director"). The title list reads the shortcut and prints it as "ASD"; the
 * card and the reply's Job Title line print it the way the directory writes
 * it. The list itself, and what it understands, are unchanged.
 */
const SPELLED_OUT: Readonly<Record<string, string>> = {
  ASD: "Assistant Salon Director",
  // Pau, 30 Oct 2026: "the app should understand abbreviations of those"; spellings from the title list's own patterns.
  SDIT: "Salon Director in Training",
  TSD: "Training Salon Director",
  DMIT: "District Manager in Training",
  FTTC: "Full-Time Tanning Consultant",
};

/** A title shortcut as the directory writes it ("ASD" → "Assistant Salon Director"); others unchanged. Off, unchanged. */
export function spelledOutTitle(role: string): string {
  const full = titleSpelledOutEnabled() ? SPELLED_OUT[role.trim()] : undefined;
  return full ?? role;
}

/** JOB_TITLE_CASE: a title typed in lower case only is written as the title list writes one. Off, unchanged. */
export function titleCaseIfLower(role: string): string {
  return jobTitleCaseEnabled() && role === role.toLowerCase() ? titleCase(role.trim()) : role;
}

export function withSpelledOutTitle(response: AskResponse): AskResponse {
  const role = response.formProposal?.employeeRole?.trim();
  const full = role && titleSpelledOutEnabled() ? SPELLED_OUT[role] : undefined;
  if (!full) return response;
  const content = response.content.replace(/^(\s*(?:-\s*)?\*\*Job title:\*\*\s*)(\S[^\n]*)$/gim, (line, label: string, said: string) =>
    said.trim() === role ? `${label}${full}` : line,
  );
  return { ...response, content, formProposal: { ...response.formProposal!, employeeRole: full } };
}


export { jobTitleFromWordsEnabled };
