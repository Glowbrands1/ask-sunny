## 25 Dec 2026: an accepted form offer is not asked who it is for

**Fixed in both apps in the same session, one pull request in each. Found in Ask Sunny (daily scan, chat of 24 Dec 2026).**

What was wrong: a manager built a training plan for one person, then gave its
details, naming that person's trainer and district manager. The app offered to
start the EPP form for the person, the manager said "sure, lets see what that
looks like", and the reply was "Who is this SDIT EPP for?".
`CARD_PERSON_THIS_REQUEST_ENABLED` ends a person's request when another roster
person is named, so the trainer's name made propose_form refuse the person the
app had just offered the form for (`person_not_named`).

Now the offer counts (`acceptsFormOfferedFor`, `replyOffersFormFor`) when the
reply just before offered this form for this person alone, the manager named them
in the chat, and the answer neither says no nor names someone else on the roster.
With no such offer the guard is unchanged: it still asks.

The replay case uses the SDIT EPP in Ask Sunny and the General Manager
Performance EPP in Ask Bubbles, where the SDIT EPP is hidden.
