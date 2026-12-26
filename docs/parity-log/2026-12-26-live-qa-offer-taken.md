# Live QA of the EPP offer: "looks like", the offer record

Live QA (26 Dec 2026) of the 24 Dec chat, with the real model playing every turn. In both apps, same commit on each side.

- **"sure, lets see what that looks like" is not "look like <C>'s form".** The other-person's-format guard read the whole
  chat for "look(s) like", then refused any card naming a roster person (the trainer, the DM). It now needs the words to
  point at something, in a message that names that person (`namedAsFormat`). A format request that names nobody, with the
  other form pasted in a separate message, no longer sets the guard off.
- **An offer is recorded, not read back from its wording.** The new loop tool `offer_form` saves which form a reply offers
  and for whom (`slots.agent_loop.form_offers`, one-way keys). `replyOffersFormFor` stays as the fallback. The other two
  conditions are unchanged: the manager named the person in the open request, and the answer names no one else.
- **A message naming the trainer is still the person's request once the offer is taken.** The model cited it as
  `request_evidence` and it was refused as the trainer's. From the manager's last message naming the person to the offer,
  the messages count as that person's (`offeredFrom`), under the same conditions as the offer itself.
- **The app works out a coming date's year.** With only the rules-book line, one plan in twelve still said "January 4, 2026".
  `comingDates` puts the next and last such day in the turn's own notes, for a date with no year whose next day is nearer.
- **An EPP's plan keeps its date and its details.** A past year the manager never typed comes off the card
  (`withoutPastYearNotSaid`), and the model is told the next such day (`plan_year_not_said`). A card proposed with none of
  the details the manager gave tells the model to put them on (`plan_details_missing`).

Ask Bubbles only: its rules book lists which EPP goes with which role, from `EPP_ROLE_TEMPLATES`. Its model offered the
Assistant General Manager plan for someone moving into a general manager role. Ask Sunny's picked the SDIT EPP each time.
