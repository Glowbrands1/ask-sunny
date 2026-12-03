# 2 Dec 2026 — a signed day is not the form's date (Sunny first; Bubbles to check)

Silent-failure scan, 2 Dec 2026: a manager's Corrective Action request ended "… she has the JBA Poicy manual signed
1/26/26 and Holiday grab and go kits coaching signed 11/24/26 on file for coaching" and the saved draft's Date was
1/26/2026, the day the manual was signed. Another chat's card was dated 11/18, the day of a signed coaching.

- Fix: `SIGNED_DAY_NOT_FORM_DATE_ENABLED` (default off). A day written after "signed", "received", "given", "issued",
  "coached", "previously" or "prior" counts among the prior actions' days in `propose_form`, so the fallback reading of
  the whole chat never dates the card with it. Replay cases: `dec2-silent-failure-scan-cases.ts`.
- Ask Bubbles: not checked in this session (the repository is not attached here). The mechanism is shared code;
  port it from Bubbles' `propose_form` the same way, with the flag default off.
