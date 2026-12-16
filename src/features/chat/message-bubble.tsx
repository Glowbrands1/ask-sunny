"use client";

import { ReminderProposalCard } from "@/features/calendar/reminder-card";
import * as React from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, FilePlus2, FileText, Loader2, RotateCcw, Settings2, UserRound } from "lucide-react";

import { SunMark } from "@/components/brand-mark";
import { RichText } from "@/components/rich-text";
import { usePageLinks } from "@/lib/navigation/page-links-context";
import { SourceList } from "@/components/source-list";
import { VideoSuggestionCard } from "@/components/video-card";
import { Badge } from "@/components/ui/badge";
import { salonById } from "@/data/salons";
import { Button } from "@/components/ui/button";
import { Label, Select } from "@/components/ui/field";
import { ANSWER_MODE_LABEL } from "@/data/answer-modes";
import { Notice } from "@/components/ui/feedback";
import { useVideoLookup } from "@/lib/videos/use-video-lookup";
import { useSession } from "@/lib/session/session-context";
import { cn } from "@/lib/utils/cn";
import { formatChatTime } from "@/lib/chat/history-time";
import { askerFor, authorFromSession } from "@/lib/chat/message-author";
import { formsFetch } from "@/features/forms/forms-fetch";
import { isProposalSuperseded } from "@/lib/forms/proposal-continuation";
import type { ChatFormInstanceRef, ChatFormProposal, ChatMessage } from "@/types";
import { chatErrorTitle } from "./chat-error";
import { FormPicker } from "./form-picker";
import { CardChangePanel } from "./card-change-panel";
import { logTurnEvent } from "@/lib/analytics/telemetry";
import { reusedDraftNotice } from "@/lib/forms/reused-draft-notice";

import { DRAFT_FAILED_WARNING, createAnswerLimited, createFailureMessage, createInlineForm } from "./create-inline-form";
import { sendClientFormEvent } from "./client-form-telemetry";
import { createFailureKind } from "@/lib/analytics/client-form-events";
import { InlineForm, type PrefillState } from "./inline-form";
import { FormRevisionsMount } from "@/form-revisions/form-revisions-mount";

export function MessageBubble({
  message,
  conversation,
  onSuggestion,
  onChooseForm,
  consumePickerChoice,
  onRetry,
  onFormCreated,
  onStartAnother,
  ownedBySignedIn = true,
}: {
  message: ChatMessage;
  /**
   * Whether the thread is the signed-in person's own — on their account, or
   * a draft they are typing now. False for a thread that exists only in this
   * shared browser, whose unstamped questions then get a neutral avatar
   * instead of somebody else's initials. See `askerFor`.
   */
  ownedBySignedIn?: boolean;
  /**
   * The turns this message sits among, for resolving a proposal's
   * `sourceMessageIds` back into the manager's own words.
   */
  conversation?: ChatMessage[];
  /** False when the turn was not sent (an answer is still in flight). */
  onSuggestion: (value: string) => boolean | void;
  /**
   * Choosing a form CARD, as opposed to a follow-up chip.
   *
   * Separate from `onSuggestion` because the two mean different things to the
   * next turn: a chip is a question, and a card is a decision the manager has
   * already made about which document they want. See `chosenFromPicker`.
   */
  onChooseForm?: (phrase: string) => void;
  /** Reads and clears "the last turn came from a form card". */
  consumePickerChoice?: () => boolean;
  onRetry?: (question: string) => void;
  /** Persists the created form's id onto this message. */
  onFormCreated?: (messageId: string, reference: ChatFormInstanceRef) => void;
  /** Begins a fresh form request in the same thread. Never reuses an instance. */
  onStartAnother?: () => void;
}) {
  // Pau, 28 Nov 2026: a page the answer sends them to is a link (`page-links.ts`), to the pages their sidebar shows.
  const pageLinks = usePageLinks();
  const { user, isAdmin, managerDisplayName } = useSession();
  /*
   * BEFORE ANY EARLY RETURN. The lookup is a hook, so it has to run on
   * every render of this component or the hook order changes between
   * the error branch and the normal one.
   */
  const videoLookup = useVideoLookup();

  if (message.role === "user") {
    const asker = askerFor(
      message,
      authorFromSession(user, managerDisplayName),
      ownedBySignedIn,
    );
    /*
     * ONE SIDE BUBBLED AND ONE SIDE NOT.
     *
     * The Marquee Chat artifact's fifth item, and the reason is scanning rather
     * than decoration: "Sunny's reply sits directly on the peach ground at a
     * 78-character measure. Only the manager's own message gets a bubble — one
     * side bubbled and one side not is what makes a thread scannable."
     *
     * So the question is a white card on the peach, capped at 44 characters so
     * it stays visibly a question rather than spreading into the width an
     * answer uses. It was the yellow-tinted primary-soft, which put the
     * manager's own typing in the brand's emphasis colour.
     */
    return (
      <div className="flex items-start justify-end gap-3">
        {/* CLAY: the manager's question is a yellow pillow, as in the mockup. */}
        <div className="clay-bubble-user max-w-[44ch] rounded-[26px] px-[18px] py-3.5">
          <p className="text-[14px] leading-relaxed font-semibold whitespace-pre-wrap">
            {message.content}
          </p>
          {/* The files sent with this question, by name (their bytes are not kept: `features/chat/attachments.ts`). */}
          {message.attachments && message.attachments.length > 0 ? (
            <ul aria-label="Attached files" className="mt-2 flex flex-wrap gap-1.5">
              {message.attachments.map((file, index) => (
                <li
                  key={`${file.filename}-${index}`}
                  data-testid="sent-chat-attachment"
                  className="inline-flex max-w-full items-center gap-1 rounded-full bg-white/70 px-2.5 py-1 text-[11.5px] font-semibold"
                >
                  <FileText aria-hidden className="size-3.5 shrink-0" />
                  <span className="truncate">{file.filename}</span>
                </li>
              ))}
            </ul>
          ) : null}
          <p className="mt-1.5 text-[9.5px] text-gold-deep">
            {formatChatTime(message.createdAt)}
          </p>
        </div>
        {/* The warm neutral, not the grey: the manager's initials on the peach
            ground need a tint that belongs to it. */}
        <span
          title={asker ? asker.name : "Asked on this device — who asked was not recorded"}
          className="mt-0.5 flex size-[30px] shrink-0 items-center justify-center rounded-full bg-border-strong text-[10px] font-black text-primary-soft-foreground"
        >
          {asker ? (
            asker.initials
          ) : (
            <UserRound aria-label="Unknown asker" className="size-3.5" />
          )}
        </span>
      </div>
    );
  }

  // A failed turn is rendered as a failure, never inside an answer bubble.
  // Nothing about it should read as something Sunny said.
  if (message.error) {
    return <ChatErrorBubble message={message} onRetry={onRetry} isAdmin={isAdmin} />;
  }

  const videos = (message.recommendedVideoIds ?? [])
    .map((id) => videoLookup(id))
    .filter((video): video is NonNullable<typeof video> => Boolean(video));

  return (
    /*
     * THE ANSWER IS NOT A CARD.
     *
     * It sat in a white bordered bubble with a shadow, the same object as the
     * question above it. The artifact puts it straight on the peach at a
     * 78-character measure — long enough for a policy answer to read as a
     * document and short enough that the eye returns to the right place — and
     * gives the identity line the display face with a yellow mode tag, so
     * "SUNNY · STANDARD" reads as a byline rather than as a card header.
     */
    <div className="flex gap-3">
      {/*
        THE YELLOW DISC IS THE AVATAR, SO THE SUN INVERTS ONTO IT. Drawn with
        `onDark` the disc and rays are the same yellow as the circle behind
        them and only the lenses survive — the smudge this codebase already hit
        once on the empty state. `onBrand` swaps the two inks.
      */}
      <span className="mt-0.5 grid size-[30px] shrink-0 place-items-center rounded-full bg-brand-yellow">
        <SunMark className="size-[19px]" onBrand />
      </span>
      {/* CLAY: Sunny's answer sits on a puffy warm card, as in the mockup. */}
      <div className="clay-bubble-sunny min-w-0 max-w-[78ch] flex-1 rounded-[26px] px-5 py-4">
        <div>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <span className="display text-[16px] text-foreground">Sunny</span>
            {message.mode ? (
              <span className="rounded-[var(--radius-xs)] bg-brand-yellow px-2 py-[3px] text-[8.5px] font-black tracking-[0.08em] uppercase text-brand-yellow-foreground">
                {ANSWER_MODE_LABEL[message.mode]}
              </span>
            ) : null}
            <span className="text-[10px] text-muted-foreground">
              {formatChatTime(message.createdAt)}
            </span>
          </div>

          <RichText content={message.content} pageLinks={pageLinks} />

          {/*
            NO FORM WAS NAMED, so the choices are cards rather than a list in
            the prose above. Choosing one sends the request through the composer
            — the same path a typed request takes.
          */}
          {message.formSelection ? (
            <FormPicker
              selection={message.formSelection}
              onChoose={onChooseForm ?? onSuggestion}
            />
          ) : null}

          {message.reminderProposal ? <ReminderProposalCard proposal={message.reminderProposal} refId={`r-${message.id}`} /> : null}

          {message.formProposal ? (
            <FormProposalCard
              proposal={message.formProposal}
              instanceRef={message.formInstanceRef ?? null}
              conversation={conversation ?? []}
              consumePickerChoice={consumePickerChoice}
              onCreated={(reference) => onFormCreated?.(message.id, reference)}
              onStartAnother={onStartAnother}
            />
          ) : message.formInstanceRef ? (
            /*
              A FORM ALREADY ON FILE, OPENED BY THIS TURN — "edit the exit
              form for Lacey Morrow", or the new draft of a finalized one. No
              proposal: the form existed before this answer. The card is the
              same live editor a created form gets.
            */
            <FormRevisionsMount
              reference={message.formInstanceRef}
              onReplaced={(reference) => onFormCreated?.(message.id, reference)}
            >
              <InlineForm
                reference={message.formInstanceRef}
                prefill={OPENED_PREFILL}
                onReplaced={(reference) => onFormCreated?.(message.id, reference)}
                onStartAnother={onStartAnother}
              />
            </FormRevisionsMount>
          ) : null}
          <CardChangePanel proposal={message.formProposal} created={Boolean(message.formInstanceRef)} conversation={conversation ?? []} placeLabel="Salon" onSend={onSuggestion} />

          {/*
            A CONVERSATION FROM BEFORE PHASE 2.
            Chat lives in the browser's IndexedDB, so a manager can still scroll
            back to a turn carrying a `formHandoff` — a drafted set of field
            values produced by the prototype flow, with the employee, the
            incident and the follow-up date defaulted where nothing had been
            said. It used to render an "Open in Create a Form" button that
            carried those values across.

            THE BUTTON IS GONE AND IS NOT REPLACED. Re-opening one of those
            drafts today would take values that were never facts and put them in
            front of somebody about to file an HR record. The turn stays
            readable as the prose it always was, with a line saying why it no
            longer leads anywhere.
          */}
          {message.formHandoff && !message.formProposal ? (
            <p className="mt-4 rounded-[var(--radius-md)] border border-border bg-surface-muted px-3 py-2 text-xs leading-relaxed text-muted-foreground">
              This draft came from an earlier version of Ask Sunny, which filled
              in details nobody had given it, so it can no longer be opened. Ask
              Sunny again to create the form here in the conversation.
            </p>
          ) : null}
        </div>

        {message.coverage === "insufficient" ? (
          <Notice tone="neutral" className="mt-3">
            <span className="font-semibold text-foreground">
              Not covered by the knowledge base
            </span>
            <p className="mt-0.5">
              Sunny found no company document that answers this, so there are no
              sources to show. Anything above is general guidance, not{" "}
              company policy — check with your manager before acting on it.
            </p>
          </Notice>
        ) : null}

        {/*
          THE DOCUMENTS BEHIND THIS ANSWER, AND EACH ONE OPENS.

          An earlier pass removed this block outright; the current Marquee Chat
          artifact brings it back as a rule and numbered rows rather than as the
          bordered cards that were objected to. It is the SHARED component now —
          see `components/source-list.tsx` — because a near-copy lived on the
          Overview's answer sheet, only that one was clickable, and this one
          having lost its links was a reported regression.
        */}
        <SourceList citations={message.citations ?? []} className="mt-4" />

        {videos.length > 0 ? (
          <div className="mt-3">
            <p className="eyebrow mb-2">
              {videos.length === 1
                ? "Here is a training video that may help"
                : "Training that may help"}
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {videos.map((video) => (
                <VideoSuggestionCard key={video.id} video={video} />
              ))}
            </div>
          </div>
        ) : null}

        {message.followUpSuggestions && message.followUpSuggestions.length > 0 ? (
          <div className="mt-4 flex flex-wrap gap-2">
            {message.followUpSuggestions.map((suggestion) => {
              /*
               * ONE CORAL CHIP, AND IT BUILDS THE FORM.
               *
               * The artifact's seventh item: "The follow-up that starts a
               * coaching form is outlined in coral. Everything else stays
               * neutral, so coral still means one thing: act here."
               *
               * OUTLINED, NEVER FILLED. A filled coral chip would be a coral
               * button, and pressing must not look like alarming — the same
               * rule that keeps the alarm bar's own action near-black.
               */
              const buildsForm = /\bform\b/i.test(suggestion);
              return (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => onSuggestion(suggestion)}
                  className={cn(
                    "rounded-[22px] border bg-surface px-3.5 py-[7px] text-left text-[11.5px] font-bold shadow-chip transition-[color,background-color,transform] hover:-translate-y-px",
                    buildsForm
                      ? "border-measure-data text-measure-flagged-foreground hover:bg-followup-attention-soft"
                      : "border-border-strong text-foreground hover:border-brand-yellow",
                  )}
                >
                  {suggestion}
                </button>
              );
            })}
          </div>
        ) : null}

        {/*
          NO FEEDBACK PANEL UNDER THE ANSWER, AND THAT IS THE CHANGE.

          One sat here under every answer — "How helpful was this answer? / Give
          feedback / Required before your next question" — and it meant it: the
          composer and every form action were held until a rating arrived. A
          thread of six answers drew six of them.

          Rating is now ONE passive control at the foot of the conversation, in
          `ChatScreen`, and it is the same component saving through the same
          endpoint to the same table. What changed is when somebody is asked:
          only when they choose to be. See `conversation-rating.tsx`.
        */}
      </div>
    </div>
  );
}

/**
 * A form this turn opened rather than created — see `openedFormReference`.
 * Its prefill is long over (or never happened: a revision is a copy), so the
 * editor is told so rather than left guessing from the form's history.
 */
const OPENED_PREFILL: PrefillState = { kind: "complete" };

/**
 * ============================================================================
 * A FORM PROPOSAL — WHAT SUNNY WOULD CREATE, AND WHAT IT IS STILL MISSING
 * ============================================================================
 *
 * NOTHING HERE IS A FORM. There is no instance, no template version, no field
 * values, no follow-up date, no status. Which is why there is no Create
 * button, no Finalize, no Download PDF and no "start another": confirming a
 * proposal into a record is not built, and a control that looks like it works
 * is worse than an absent one.
 *
 * SO THE CARD IS ALL STATEMENT AND NO ACTION. It says which form, what Sunny
 * established, and — in the same list, at the same weight — what it could not.
 * A missing value reads as missing rather than as a blank that might fill
 * itself in.
 */
function FormProposalCard({
  proposal,
  instanceRef,
  conversation,
  consumePickerChoice,
  onCreated,
  onStartAnother,
}: {
  proposal: ChatFormProposal;
  instanceRef: ChatFormInstanceRef | null;
  conversation: ChatMessage[];
  /** Reads and clears "this proposal came from a card the manager clicked". */
  consumePickerChoice?: () => boolean;
  onCreated: (reference: ChatFormInstanceRef) => void;
  onStartAnother?: () => void;
}) {
  const { role, user } = useSession();
  const [creating, setCreating] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);
  /*
   * WHERE SUNNY'S PREFILL HAS GOT TO, for the editor below.
   *
   * `unknown` is the honest default: a card rendering an `instanceRef` that
   * came back from IndexedDB did not watch that prefill happen and cannot say
   * whether it finished. Only a create in THIS component moves it to `running`.
   */
  const [prefill, setPrefill] = React.useState<PrefillState>({ kind: "unknown" });
  /*
   * THE SAME ID THE PARENT IS BEING ASKED TO PERSIST, KEPT HERE TOO.
   *
   * `onCreated` writes the reference into the conversation, which is what makes
   * it survive a refresh. But the form exists the instant the create returns,
   * whether or not that write lands — and a card that went on offering "Create
   * draft" because a persist failed would let the manager file a second
   * disciplinary record for the same conversation.
   *
   * So the card stops offering the action on its own evidence. The durable copy
   * is still the conversation's; this one just closes the window between them.
   */
  const [created, setCreated] = React.useState<ChatFormInstanceRef | null>(null);
  /*
   * CREATE REOPENED THIS CHAT'S OPEN DRAFT (DRAFT_REUSE_SAME_CHAT_ONLY_ENABLED):
   * its date, said on the card so the manager knows no new draft was filed.
   * The server sends it only with the flag on.
   */
  const [reusedFrom, setReusedFrom] = React.useState<string | null>(null);
  /*
   * WHICH SALON, WHEN THE ACTOR COVERS SEVERAL.
   *
   * Ids, not names: there is no salon roster, and the only source of a display
   * name in this app is seeded demo data — see docs/chat-phase-3.md. Offering
   * the ids the scope actually proves is honest and answerable; offering
   * invented names would not be.
   *
   * Whatever is chosen is re-authorized against the AccessScope by
   * `POST /api/forms/instances`, so an edited list buys nothing.
   */
  const [salon, setSalon] = React.useState("");

  /*
   * ==========================================================================
   * ONE FORM PER PROPOSAL, AND THE HONEST LIMIT OF THAT CLAIM
   * ==========================================================================
   *
   * `creating` is checked and set in the same synchronous turn as the click,
   * before any await, so a double-click, an Enter-then-click race, or a
   * pointer-and-keyboard activation cannot both get past it. The button is
   * disabled for the duration too, but the ref is what actually guarantees it:
   * a disabled attribute is applied on the next render, which is one tick too
   * late for a genuine double activation.
   *
   * Once an instance exists the action is not rendered at all, so it cannot be
   * pressed a second time — not even after a refresh, because the reference is
   * stored on the message.
   *
   * WHAT THIS DOES NOT COVER, AND THERE IS NO PRETENDING OTHERWISE: a request
   * that reaches the server and whose RESPONSE is lost. The browser sees a
   * failure, the row exists, and pressing the button again would create a
   * second one. Closing that needs a uniqueness constraint on the proposal id,
   * which needs a migration, which this phase does not have. See
   * docs/chat-phase-3.md.
   */
  const inFlight = React.useRef(false);

  /*
   * f073 (QA, 20 Nov 2026): "Create draft" is pressable only once this card has mounted in the browser, so a button
   * drawn before React attached its click handler (server HTML, or a page still loading a new deploy's code) reads
   * "Loading…" and is disabled, never a button that does nothing.
   */
  const mounted = React.useSyncExternalStore(noSubscription, inBrowser, onServer);

  /*
   * ==========================================================================
   * A NEWER PROPOSAL MAKES THIS ONE READ-ONLY
   * ==========================================================================
   *
   * Production QA found the card from before a correction still offering
   * "Create draft" after the manager had corrected the employee — one press
   * would have filed the form for the person they had just said it was not
   * for. Once a later turn carries a different proposal, this card says so
   * and offers nothing; the server refuses it too (`checkProposalIsCurrent`).
   */
  const superseded = isProposalSuperseded(conversation, proposal.proposalId);

  /*
   * ==========================================================================
   * A FORM THE MANAGER PICKED BY NAME DOES NOT ASK THEM TO PICK IT AGAIN
   * ==========================================================================
   *
   * Clicking "SDIT EPP" in the picker IS the decision. Coming back with a
   * card that says "Create draft" asks for the same decision a second time,
   * which is the friction this workstream exists to remove.
   *
   * EVERY CONDITION HERE HAS TO HOLD. The turn came from a card
   * (`consumePickerChoice`, which clears itself so a re-render cannot make a
   * second form and the next ordinary turn cannot inherit the intent); the
   * proposal is READY, so the employee and the salon are settled; the
   * template supports being created here; no salon choice is outstanding; and
   * nothing has been created from this card already. A proposal missing any
   * of that still renders its button and still asks.
   *
   * THE SERVER IS UNCHANGED AND STILL DECIDES. `POST /api/forms/instances`
   * re-resolves the template, re-applies its own permission and re-authorises
   * the salon against the AccessScope. This removes a click, not a check.
   */
  React.useEffect(() => {
    if (!consumePickerChoice?.()) return;
    if (superseded) return;
    if (proposal.status !== "ready") return;
    if (!proposal.supportsInlineDraft) return;
    if (proposal.locationResolution === "needs_selection") return;
    if (instanceRef || created) return;
    void create();
    // Runs for this card's first render only; `consumePickerChoice` clears the
    // intent, so the guard cannot fire twice.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function create() {
    /*
     * f073: every press reaches the server log (`client-form-telemetry.ts`): the click, whether it started anything
     * and why not, the create leaving, and how it ended. Ids and timings only.
     */
    const clickedAt = performance.now();
    const proposalId = proposal.proposalId;
    const elapsed = () => Math.round(performance.now() - clickedAt);
    const ignored = inFlight.current ? "in_flight" : superseded ? "superseded" : null;
    sendClientFormEvent({ event: "form.create.clicked", proposalId, ...(ignored ? { ignored } : {}) });
    if (ignored) return;
    inFlight.current = true;
    setCreating(true);
    setProblem(null);

    /*
     * Whether the ROW got created, tracked locally because the catch below has
     * to tell two failures apart: one where nothing exists and trying again is
     * right, and one where a real HR record exists and trying again would file
     * a second. `created` state is async and cannot answer this synchronously.
     */
    let rowExists = false;

    try {
      // The create POST starts synchronously inside `createInlineForm`.
      sendClientFormEvent({ event: "form.create.sent", proposalId, elapsedMs: 0 });
      const result = await createInlineForm({
        proposal: salon ? { ...proposal, locationId: salon } : proposal,
        messages: conversation,
        /* f073: the create POST is given up after CREATE_ANSWER_MS, never left waiting on a stalled connection. */
        call: createAnswerLimited((url, init) => formsFetch(url, role, user.name, init)),
        /*
         * SYNCHRONOUS, THE MOMENT THE ROW EXISTS — not after this promise
         * settles. Drafting can run for up to two minutes, and for every
         * second of it a real HR record exists. Persisting it here is what
         * stops the card going on offering "Create draft" over a form that
         * has already been filed.
         */
        onCreated: (reference) => {
          rowExists = true;
          sendClientFormEvent({ event: "form.create.answered", proposalId, elapsedMs: elapsed() });
          setCreated(reference);
          onCreated(reference);
          /*
           * The row exists and drafting has begun. The editor renders from
           * here on — read-only, saying so — until this settles below.
           */
          setPrefill({ kind: "running" });
        },
      });
      /*
       * SETTLED. `complete` makes the editor re-read the canonical instance, so
       * what appears is what the server stored rather than what the drafting
       * response happened to return.
       */
      if (result.reusedFrom) setReusedFrom(result.reusedFrom);
      if (result.draftWarning) {
        /*
         * THE ROW EXISTS AND THE PREFILL DID NOT. Said on the card, and said in
         * the log too — "Sunny couldn't prefill the details" is what the manager
         * needs, and which template it happened on is what an operator needs.
         */
        logTurnEvent("form.draft.failed", {
          templateKey: proposal.templateKey,
          where: "FormProposalCard",
          reason: result.draftWarning,
        });
      }
      setPrefill(
        result.draftWarning
          ? { kind: "failed", message: result.draftWarning }
          : { kind: "complete", ...(result.draftNotice ? { notice: result.draftNotice } : {}) },
      );
    } catch (error) {
      if (!rowExists) sendClientFormEvent({ event: "form.create.failed", proposalId, elapsedMs: elapsed(), failure: createFailureKind(error) });
      const message = createFailureMessage(error);
      setProblem(message);
      /*
       * WHY THIS IS LOGGED AND NOT JUST SHOWN. The rollout reported "create a
       * form from this conversation" failing, and there was nothing anywhere to
       * say which half of the path gave way — the card showed a sentence to one
       * person on one screen and the server had already answered. `rowExists`
       * tells the two apart, and `reason` is the server's own refusal text,
       * which describes the template or the permission and never the record.
       */
      logTurnEvent("form.create.failed", {
        templateKey: proposal.templateKey,
        where: rowExists ? "FormProposalCard/draft" : "FormProposalCard/create",
        // The error's own name and words (f073: "CreateNoAnswerError", "TypeError: Load failed"), not the card's.
        reason: `${(error as Error)?.name ?? "Error"}: ${(error as Error)?.message ?? String(error)}`,
      });
      /*
       * Only a FAILED CREATE releases the guard — the form does not exist, so
       * trying again is right. A create that succeeded never releases it: the
       * row is real, and the card is about to stop offering the action.
       *
       * If the failure came AFTER the row existed, the editor must not be left
       * waiting on a prefill that will never settle.
       */
      if (rowExists) {
        // The row is real. Never release the guard, and never leave the editor
        // waiting on a prefill that will not settle.
        setPrefill({ kind: "failed", message: DRAFT_FAILED_WARNING });
      } else {
        inFlight.current = false;
      }
    } finally {
      setCreating(false);
    }
  }

  const closeMatch = proposal.wovenCloseMatch?.trim() || null;
  const closeMatchNote = closeMatch ? (
    <p data-testid="woven-close-match" className="mt-2 text-xs leading-relaxed text-muted-foreground">
      {closeMatch}
    </p>
  ) : null;

  const reusedNote = reusedFrom ? (
    <p data-testid="reused-draft-note" className="mt-2 text-xs leading-relaxed text-muted-foreground">
      {reusedDraftNotice(reusedFrom)}
    </p>
  ) : null;

  const reference = instanceRef ?? created;
  const replaced = (next: ChatFormInstanceRef) => {
    setCreated(next);
    onCreated(next);
  };
  if (reference) {
    return (
      <>
        {reusedNote}
        <FormRevisionsMount reference={reference} onReplaced={replaced}>
          <InlineForm
            reference={reference}
            prefill={prefill}
            onStartAnother={onStartAnother}
            /*
              "Edit as new draft" on a finalized form: the card now points at the
              new draft, persisted on this message the same way the created form
              was, so a refresh reopens the draft rather than the frozen original.
            */
            onReplaced={replaced}
          />
        </FormRevisionsMount>
        {closeMatchNote}
      </>
    );
  }

  return (
    <>
    <div className="mt-4 min-w-0 rounded-[var(--radius-md)] border border-border bg-surface-muted px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex size-7 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-surface text-muted-foreground">
          <FilePlus2 className="size-3.5" aria-hidden />
        </span>
        <p className="text-[13px] font-semibold text-foreground">{proposal.templateName}</p>
        <Badge tone="outline" size="sm">
          {superseded ? "Superseded — nothing created" : "Proposal — nothing created"}
        </Badge>
      </div>

      {superseded ? (
        <p className="mt-2 text-xs text-muted-foreground">
          The conversation changed after this proposal. Use the newer one below.
        </p>
      ) : null}

      <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-xs">
        <ProposalRow label="Employee">
          {proposal.employeeName ?? (
            <Missing>Not yet — tell Sunny who this form is about</Missing>
          )}
        </ProposalRow>
        <ProposalRow label="Salon">
          {salon ? (
            <SalonName id={salon} />
          ) : proposal.locationResolution === "not_applicable" ? (
            /*
             * NOT A GAP. A global actor is not assigned to a salon, and the
             * server permits a form that names none — so this is an answer, and
             * the card says which answer rather than asking a question with
             * nothing to pick from.
             */
            <Missing>Not recorded — your account covers every salon</Missing>
          ) : proposal.locationId ? (
            /*
             * THE VERIFIED ID, SHOWN BY ITS ROSTER NAME. Production feedback,
             * 20 Oct 2026: the card read "loc-0314" where the manager expected
             * "NE Omaha 144th and Center". The id is still what the server
             * verified and what the form is filed under; `PRODUCTION_SALONS`
             * only names it, and an id it does not know is shown as it is.
             */
            <SalonName id={proposal.locationId} />
          ) : (
            <Missing>
              {proposal.locationResolution === "needs_selection"
                ? "Not set — say which salon this is about"
                : "Not set — Ask Sunny could not verify one"}
            </Missing>
          )}
        </ProposalRow>
        {proposal.formDate ? <ProposalRow label="Date">{proposal.formDate}</ProposalRow> : null}
        {proposal.incidentTime ? <ProposalRow label="Time">{proposal.incidentTime}</ProposalRow> : null}
        {proposal.warningLevel ? (
          <ProposalRow label="Type of warning">
            {proposal.warningLevel === "verbal" ? "Verbal Warning" : "Written Warning"}
          </ProposalRow>
        ) : null}
        {proposal.priorActions ? (
          <ProposalRow label="Prior action">
            <span className="whitespace-pre-line">{proposal.priorActions}</span>
          </ProposalRow>
        ) : null}
        {proposal.payrollDeduct ? (
          <ProposalRow label="Payroll deduct">
            {proposal.payrollDeduct === "yes" ? "Yes" : "No"}
            {/* The amount the card carries, which Create sends (`create-inline-form.ts`); QA live-app, 14 Nov 2026: the face showed "Yes" without the $20. */}
            {proposal.payrollDeduct === "yes" && proposal.payrollDeductAmount ? ` — $${proposal.payrollDeductAmount.replace(/^\$/, "")}` : null}
          </ProposalRow>
        ) : null}
        {proposal.issue ? <ProposalRow label="What happened">{proposal.issue}</ProposalRow> : null}
      </dl>

      {/*
        THE ONLY CONTROL ON THIS CARD, AND ONLY WHEN IT WORKS.

        `supportsInlineDraft` is set server-side and is true only for a template
        the inline editor supports AND a proposal with nothing missing. A
        proposal still needing the employee or the salon gets no button — not a
        disabled one, because the gap is the reason it is not offered, and a
        greyed-out control invites the manager to hunt for what would enable it.

        There is no Finalize, no Download PDF, no Start another and no View in
        Form Monitoring. Those are Phase 4, and a dead Finalize would reproduce
        exactly the "Coming later" problem this workstream just removed.
      */}
      {/*
        THE ONE QUESTION THE CARD CAN ANSWER FOR ITSELF. Shown when the salon is
        still open and the choices are known: a manager assigned to several
        salons who has not named one of them, or one who named a salon outside
        their assignment (then even a single-salon manager confirms their own
        rather than having it substituted silently). Only their own salons are
        offered, and the server re-authorizes whichever is picked.
      */}
      {!superseded && proposal.authorizedLocationIds.length > 0 && !proposal.locationId ? (
        <div className="mt-4 min-w-0 space-y-1.5">
          <Label htmlFor={`salon-${proposal.proposalId}`}>Which salon is this about?</Label>
          <Select
            id={`salon-${proposal.proposalId}`}
            className="min-w-0"
            value={salon}
            onChange={(event) => setSalon(event.target.value)}
          >
            <option value="">Choose a salon…</option>
            {proposal.authorizedLocationIds.map((id) => (
              <option key={id} value={id}>
                {/* The roster's name for the id; the id itself only if the roster does not know it. */}
                {salonById(id)?.name ?? id}
              </option>
            ))}
          </Select>
        </div>
      ) : null}

      {!superseded && (proposal.supportsInlineDraft || (salon && proposal.status === "needs_location")) ? (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button size="sm" onClick={() => void create()} disabled={creating || !mounted}>
            {creating || !mounted ? <Loader2 className="animate-spin" /> : null}
            {creating ? "Creating…" : mounted ? "Create draft" : "Loading…"}
          </Button>
          {problem ? (
            <span className="text-xs text-status-attention">{problem}</span>
          ) : null}
        </div>
      ) : null}
    </div>
    {closeMatchNote}
    </>
  );
}

/* f073: false in the server's HTML and while it hydrates, true once the browser's code runs the card. */
const noSubscription = () => () => {};
const inBrowser = () => true;
const onServer = () => false;

function ProposalRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-subtle-foreground">{label}</dt>
      <dd className="min-w-0 text-foreground">{children}</dd>
    </>
  );
}

/** A salon by its roster name, falling back to the verified id when the roster has none. */
function SalonName({ id }: { id: string }) {
  const name = salonById(id)?.name;
  return name ? (
    <span className="text-foreground" title={id}>
      {name}
    </span>
  ) : (
    <span className="font-mono text-[11px] text-foreground">{id}</span>
  );
}

function Missing({ children }: { children: React.ReactNode }) {
  return <span className="text-muted-foreground italic">{children}</span>;
}

/**
 * A failed turn.
 *
 * Visually distinct from an answer on purpose: it carries no Sunny avatar copy
 * that could read as speech, it names what went wrong, and it offers "Try
 * again" only when trying again could actually help. Configuration problems
 * point an administrator at the admin screen instead of inviting a retry that
 * cannot succeed.
 */
function ChatErrorBubble({
  message,
  onRetry,
  isAdmin,
}: {
  message: ChatMessage;
  onRetry?: (question: string) => void;
  isAdmin: boolean;
}) {
  const router = useRouter();
  const error = message.error!;

  return (
    <div className="flex gap-3" role="alert">
      <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-status-attention-bg text-status-attention">
        <AlertTriangle className="size-4" aria-hidden />
      </span>
      <div className="min-w-0 max-w-[min(46rem,92%)] flex-1">
        <Notice tone="attention" title={chatErrorTitle(error.kind)}>
          <p>{error.message}</p>

          {error.missing && error.missing.length > 0 && isAdmin ? (
            <p className="mt-2">
              Not configured:{" "}
              <span className="font-mono text-xs">{error.missing.join(", ")}</span>
            </p>
          ) : null}

          <div className="mt-3 flex flex-wrap gap-2">
            {error.retryable && onRetry ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => onRetry(error.question)}
              >
                <RotateCcw />
                Try again
              </Button>
            ) : null}

            {error.kind === "not_configured" && isAdmin ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => router.push("/admin/integrations")}
              >
                <Settings2 />
                Open service configuration
              </Button>
            ) : null}
          </div>
        </Notice>

        <p className="mt-2 text-xs text-subtle-foreground">
          Nothing was answered from memory. Sunny does not guess when it cannot
          reach the knowledge base.
        </p>
      </div>
    </div>
  );
}

/** `status`: PR 6 item 5, the AI loop's short status while it works ("Looking up <name>…"); plain text, display only. */
export function ThinkingBubble({ status }: { status?: string | null } = {}) {
  return (
    <div className="flex gap-3" aria-live="polite">
      <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-primary-soft">
        <SunMark className="size-4" />
      </span>
      <div className="rounded-[var(--radius-lg)] rounded-tl-sm border border-border bg-surface px-4 py-3.5 shadow-soft">
        <span className="sr-only">Sunny is thinking</span>
        <span className="flex items-center gap-1.5" aria-hidden>
          {[0, 1, 2].map((index) => (
            <span
              key={index}
              className="size-1.5 rounded-full bg-primary"
              style={{
                animation: "sunny-pulse-dot 1.1s ease-in-out infinite",
                animationDelay: `${index * 0.16}s`,
              }}
            />
          ))}
        </span>
        {status ? <span className="mt-2 block text-sm text-muted-foreground" data-testid="thinking-status">{status}</span> : null}
      </div>
    </div>
  );
}
