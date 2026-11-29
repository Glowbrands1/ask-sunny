# This morning's silent-failure scan (29 Nov 2026): a lost coaching answer, a lost second card, a refusal nobody could answer — ported to Ask Bubbles

**Report (QA's silent-failure scan, Ask Sunny production, 28 Nov 2026):** three problems; none in Bubbles' chats, but
Bubbles has the same code at every point below, so each is ported (same flags, default off).

1. **"how do I coach <P> who keeps showing up late" got no answer.** The agent loop answered (26 s, three model calls,
   the trace reads succeeded, the route logged `turn.close.succeeded`), but the conversation holds only her question: the
   browser never appended a reply, most likely because the page was reloaded or left while it waited. A minute later she
   retyped it in a new chat and got the answer. The text of the lost answer is not recoverable. Fix:
   `NEXT_PUBLIC_UNANSWERED_TURN_ASK_AGAIN_ENABLED` (`features/chat/unanswered-turn.ts`, `chat-screen.tsx`): a thread whose
   last turn is the manager's question, with nothing in flight, shows the chat's failed-turn notice with **Try again** —
   when the question was sent before this page loaded, or longer ago than the route's 120 s limit. Never stored.
2. **"coaching for <P> for closing duties on 11/24 and being late on 11/7 11/12", then "this is seperate"**: one turn
   proposed the closing-duties card and then the lateness card; a reply carries one card, so the second replaced the
   first ("And here's … lateness", the closing-duties card never shown). Fix: `ONE_CARD_PER_INCIDENT_ENABLED`
   (`agent-loop/tools.ts`): a second card this turn for the same person and form whose account shares none of the first
   card's dates is refused where the card is set; the first stays and the reply ends "Want me to make a separate Coaching
   Form for <P> for 11/7 and 11/12 next?". **Bubbles differs:** its kept account put the closing-duties account back on the
   lateness re-proposal, so the card lost its date instead; the check reads the model's own account, so it holds in both.
3. **An ASD's closing-duties card for 11/24 was refused at Create, three times, on the card** ("<P> already has a
   Coaching for 11/24 (finalized 11/27). Do you want to open that one, or is this a separate incident?"); she had made that
   form herself the day before. propose_form's same-incident check reads as Form Monitoring, which her saved permissions
   (24 Nov) do not include, so it saw nothing; Create's gate reads as the form's creator and found it. Her "it wont let me
   open it" / "when i push create draft it says there is one open already" reached a chat that knew nothing of the
   refusal; it said a draft was open and merged the two incidents. Fix: `SAME_INCIDENT_CREATOR_READ_ENABLED`
   (`chat-form-records.ts` `chatFormCreatorActor`, `same-incident.ts`, the instances route): the check reads as Create
   does, so the question is asked in the chat, and a role that may not open Form Monitoring is asked only "Is this a
   separate incident?". **Bubbles:** no role has that permission shape in its saved permissions today, so it is latent
   there; the replay case gives its assistant role Sunny's shape.
4. Same chat, first turn: "make me a coching document for <P> …" got "There's no \"coching document\" form in the
   library". Fix: `FORM_NAME_CLOSE_SPELLING_ENABLED` (`quoteNamesForm` reads a one-slip word of the form's own name with
   the shared `forms/typo-match.ts` reader).

5. **"The Coaching Form for <P> above (dated 11/28) is still open — press Create"**, a minute after she had created and
   finalized it, and later "you already have an open Coaching Form draft … only one draft per person/form can be open at
   a time", which is what steered her into merging two incidents. The loop's line named the open form by its id only.
   Fix: `OPEN_FORM_STATE_IN_LOOP_ENABLED` (`agent-loop/prompt.ts` openFormStateLine, read in `run.ts` through the same
   view check as the form itself): the line says the saved form's form, person, date and state (finalized: nothing to
   create, a change goes on a revising draft; a draft: already created) and that there is no one-draft-per-person rule.
6. **"make a seperate incident" rebuilt the closing-duties card ("… on 11/24/26") with "Dated today"**: the model left
   the date out and that turn started a new request with no date in it. Fix: `SEPARATED_CARD_KEEPS_DATE_ENABLED`
   (`agent-loop/tools.ts`): an undated incident card whose own account states exactly one date, which the manager typed
   in this chat and this person's earlier card in this chat carried (the card record), keeps it. A date said now, or
   several dates, are unchanged; with `FORM_DATE_IS_TODAY_ENABLED` on the form is dated today by design.

**Not changed, and why:** the date questions in these chats ("Which date goes on the form?", asked again after "this
is seperate") are today's rule; `FORM_DATE_IS_TODAY_ENABLED` (Pau, 24 Nov 2026, off in both apps) already dates the form
the day it is written and never asks. "seperate" was read correctly by the model; no word list changed.

**Tests:** replay `nov29-silent-failure-scan-cases.ts` (Sunny) / `nov29-sunny-silent-failure-scan-cases.ts` (Bubbles):
the open cases fail with production's flags and pass with their fix flag; unit `agent-loop/silent-failure-scan-nov29.test.ts`
and `features/chat/unanswered-turn.test.ts`. Every person invented and checked against both directories.
