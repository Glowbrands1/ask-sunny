## 25 Dec 2026: a training plan's wording, start date and form date

**Fixed in both apps in the same session, in the same pull request as "an accepted form offer is not asked who it is for". Found by the daily scan (chat of 24 Dec 2026).**

- **Name swapped in badly** (`reply-pronouns.ts`): "She'll read" became
  "<Name>'ll read", "side-by-side with her here" became "<Name>'s here", and "let
  her build true independence" became "let <Name>'s build". Now "<Name> will
  read", "with <Name> here" and "let <Name> build". "let her team know" is still
  the person's team.
- **Start date a year early** (`rules-book.ts`): "start date january 4th", said in
  December 2026, became January 4, 2026. The rules said every month and day with
  no year is the latest one already past. Now a date still to come (a start date,
  a training plan, a follow-up) is the next such day. A date that already happened
  is read as before.

- **EPP dated the training's start date** (`epp-form-date.ts`, `tools.ts`, one
  line in `rules-book.ts`): an EPP written on 23 December was dated 01/04/2027.
  Pau, 25 Dec 2026: an EPP is dated the day it is written unless the manager
  gives a date for the form itself; the start date stays in the plan. The other
  forms' dates are read as before, and `FORM_DATE_IS_TODAY_ENABLED` is unchanged.
