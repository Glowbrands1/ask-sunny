# Live QA of the EPP offer: "looks like", the offer record

Live QA (26 Dec 2026) of the 24 Dec chat, with the real model playing every turn. In both apps, same commit on each side.

- **"sure, lets see what that looks like" is not "look like <C>'s form".** The other-person's-format guard read the whole
  chat for "look(s) like", then refused any card naming a roster person (the trainer, the DM). It now needs the words to
  point at something, in a message that names that person (`namedAsFormat`). A format request that names nobody, with the
  other form pasted in a separate message, no longer sets the guard off.
- **An offer is recorded, not read back from its wording.** The new loop tool `offer_form` saves which form a reply offers
  and for whom (`slots.agent_loop.form_offers`, one-way keys). `replyOffersFormFor` stays as the fallback. The other two
  conditions are unchanged: the manager named the person in the open request, and the answer names no one else.

Ask Bubbles only: its rules book lists which EPP goes with which role, from `EPP_ROLE_TEMPLATES`. Its model offered the
Assistant General Manager plan for someone moving into a general manager role. Ask Sunny's picked the SDIT EPP each time.
