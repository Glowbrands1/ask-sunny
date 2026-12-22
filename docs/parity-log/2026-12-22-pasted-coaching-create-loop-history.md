## 22 Dec 2026: pasted coaching refused, Create loop, messages not saved after a reload

**Ported both ways in the same session, one pull request in each app.**

What was wrong (daily scan, 22 Dec 2026), the same in both apps unless said:

1. **A pasted account was read as a reword ask.** `REWORD_REQUEST` matched
   "sound professional" in "exercise sound professional judgment", so the
   account was refused with "I can't reword the whole account".
   `agent-loop/reword-ask.ts` now tells an ask from the account.
2. **"Separate incident" was forgotten on a card dated today.** Such a card
   carries no date, so propose_form compared nothing and never kept the answer,
   while Create saves it dated today and refused it every time. propose_form
   now checks, and keeps the answer for, the date Create will save.
3. **Messages after a reload were not saved for an account with over 1,000
   chats.** `ownHistoryState` read one unordered page (the database's API returns
   1,000 rows at most), so the newest chats were missing and the browser held
   the open chat back as an old local copy. It now reads every page, newest
   first, and the browser also trusts the chats the account itself returned.
4. **Offer letter asking for the candidate twice: Ask Sunny only.**
   `offer-letter-card.ts` read only the latest message, so the name typed before
   the role question was lost. It now takes the name the model read, when the
   manager typed it in the open request. Ask Bubbles already reads the whole
   request; it got a replay case only.
