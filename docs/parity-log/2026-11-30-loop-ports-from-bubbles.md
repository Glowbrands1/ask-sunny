# Eight Ask Bubbles fixes the agent loop reads: seven ported, one not needed

**Why (owner, 30 Nov 2026):** every chat in both apps runs on the agent loop. A test-run measurement of which
`*_ENABLED` flags Bubbles' loop actually reads found eight fixes that are on in Bubbles production and absent from
Sunny's main. The other Bubbles-only flags are read only by the old pipeline (report-context and pending-copy turns)
or by the forms endpoints, and are left for a later batch.

**Ported (default off, same flag names; each with a regression test that failed first and a loop replay case):**
TITLE_BEFORE_NAME, NEGATED_LATENESS_TOPIC, WORN_CLOTHING_IS_DRESS_CODE, HEADING_DISTINCTIVE_WORDS,
EXIT_NOTICE_STATED_ONLY, ADD_OUT_OF_OTHER_SECTIONS, PRIOR_ACTIONS_NO_COMMA.

**Not ported, PASTED_FORM_NAME_NOT_REQUEST_ENABLED:** `detectTemplateIntent("Make this:" + pasted notes)` still reads
"coaching" on Sunny's main, but the loop picks the form with its own reader. QA's sf-s22 turns, pressed Create after
each of turns 1–5, kept the Corrective Action card in 20 of 20 runs (flag off and on), and the old-pipeline case
`nov5-sf-s22-ca-not-coaching` already passes with production's flags (PASTED_REVIEW_NOT_ACCOUNT). Its Sunny original
(de201d57) was only ever on the unmerged branch `claude/b4-sf-s22-s25`.

**Sources only on unmerged Sunny branches:** PRIOR_ACTIONS_NO_COMMA began here (e1389cc1 on
`claude/prior-actions-no-comma-v2`; a re-implementation on `claude/new-session-vowi84-prior-actions-no-comma-2`). The
port takes Bubbles main's newer version; those two branches should be closed, not merged.

**Back to Bubbles:** WORN_CLOTHING_IS_DRESS_CODE needed a loop change here (`agent-loop/tools.ts`, `policy-fit.ts`):
the reader change alone left the loop's dress-code fit unchanged. Bubbles' loop likely has the same gap; to be checked
there.
