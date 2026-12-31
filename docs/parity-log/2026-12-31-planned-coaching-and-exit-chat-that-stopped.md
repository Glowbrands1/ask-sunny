# A planned coaching left off the card, and an exit chat that stopped answering — ported from Ask Bubbles

**Found in:** two Ask Bubbles production chats, 30 Dec 2026 (daily scan).

**Causes and changes (the agent loop, same code in both apps):**

- An earlier reply on one line that named a form field ("… last day worked is
  now saved as 12/27/2026. Just confirming: …") was read as a card line and
  removed from the history, leaving an empty message. Every later turn failed
  before reaching the model. A reply is now never emptied, and a blank turn is
  never sent. The failure log records the provider's own error.
- `edit_form` refused how the person left without saying which boxes the form
  has. A tick box is now accepted by its label or its key, and a refusal lists
  the boxes. Boxes the model never selects by label (involuntary separation,
  escalation options), the warning type and payroll deductions are excluded.
- "The same type of coaching for <B>" made a card with no account while the
  reply read one out. The card now tells the model the earlier card has one,
  an account the card lacks is never read back, and a waiting card is checked
  again when the reply is only the no-Create line.
- A coaching card with no account asks what the coaching covers, not "what
  happened". A coaching yet to be given is an account.

**Ask Bubbles:** fixed there first; ported here on 31 Dec 2026.
**Added the same day (Pau):** the AI never ticks the exit form's "Immediate
involuntary separation" on a draft from chat. `edit_form` refuses it and says the
manager ticks it on the form, and the one writer refuses it on every path where a
model chose the value. A termination the manager states when the form is made is
still ticked by code; the Type of Warning keeps its own lock. Same code in both
apps: fixed in Ask Bubbles first; ported here.

**Tests:** `form-write.test.ts`, and `dec31-planned-coaching-and-exit-saved-cases.ts` in both replay packs
(all fail on the old code), and `card-lines.test.ts`.
