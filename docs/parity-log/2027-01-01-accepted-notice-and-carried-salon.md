# Notice accepted effective immediately, and the earlier card's salon — ported from Ask Bubbles

**Found in:** the owner's QA on Ask Bubbles production, 1 Jan 2027.

**Causes and changes (same code in both apps):**

- "she put in a two week notice but we are accepting her resignation effective
  immediately" had no reading in the exit form's reader, so the model chose, and
  ticked "Did not fulfill required 14 day / 30 day notice". The reader now reads
  it as Immediate Voluntary Resignation and adds "Gave two-week notice;
  resignation accepted effective immediately." to Additional Details (after what
  is there, once; the length of notice is the manager's own). It holds on the
  card, at Create, and for an edit of the open draft, whatever box the model
  sends. An employee who refused, failed or stopped short of the notice by their
  own choice is still "Did not fulfill …". A question, an "if" or a "not" states
  nothing.
- "the same type of coaching for <B>" made a card with no salon: the first
  card's salon was picked on the card, so only its saved form held it. The
  second card now takes it from that form, and the reply says so. A salon the
  manager names, or the person's own on the staff list, still wins.

**Ask Bubbles: fixed there first; ported here on 1 Jan 2027.**

**Tests:** `exit-facts-accepted-notice.test.ts` and `jan1-accepted-notice-and-carried-salon-cases.ts` in the replay
pack. Two `dec31-…` cases about how a tick is sent now use words that leave the
box to the model, because their old words say the notice was accepted.
