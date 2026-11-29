# Ask Sunny — rules for every session

Ask Sunny (JB & Associates / Sun Tan City) has a sibling app, **Ask Bubbles**
(`Glowbrands1/Ask-bubbles`, Buff City Soap). Bubbles is a port of this app:
the chat, the forms intake, the Corrective Action engine, policy citation,
access and Woven sync are the same code with different company data. A bug
found in one app is almost always in the other.

## 1. Every fix is checked against Ask Bubbles

Before finishing any change to chat, forms, Corrective Action, policy
citation, access/auth, knowledge sync or Woven:

1. Check whether Ask Bubbles has the same bug. Ask for `Glowbrands1/Ask-bubbles`
   to be added to the session if it is not attached.
2. Either port the fix there in the same session (one commit per fix,
   `Port from Ask Sunny (<sha>): …`), or add an entry saying why it stays
   Sunny-only: one new file in `docs/parity-log/` (see its README; older
   entries are in `docs/parity-log.md`).
3. The pull request description says which: **Sibling app: ported in <PR> /
   not needed because …**.

Name mapping when porting: Sunny ↔ Bubbles, salon ↔ store, Form Monitoring ↔
Forms Register. Both apps cite the **JBA Policy Manual** (Bubbles reads it as
Buff City Soap) — never rename manual titles, retrieval depends on them.
Never copy one company's content (policies, job titles, salon/store names,
nicknames, Sun Tan City / Buff City Soap wording) into the other — port the
mechanism.

## 2. Every bug report becomes a test

When a manager, HR or QA reports a chat or form problem, add a regression test
that uses **their exact wording** (see `src/app/api/forms/hr-feedback-oct21-e2e.test.ts`
and `src/lib/ai/form-intake-qa-*.test.ts`). Prove it fails before the fix and
passes after.

Also add the report as a case in the replay pack
(`src/app/api/chat/replay-pack/`): it runs the real chat route with
production's flags (`src/config/production-flags.json`) and asserts
invariants, so a fix that misses the path production takes fails CI. When QA
flips a production flag, update that file in the same pull request.

Keep their wording, not their people. The repository is public: before
committing, swap every real employee or manager named in a production chat or
form (with typo, nickname and first-name-only variants) for an invented name,
used the same way in the test and every fixture it reads, and check the
invented name is not on the directory. `src/lib/security/no-real-people.test.ts`
says how to check a change against a local roster export.

## 3. Before pushing

```bash
npm run lint
npx tsc --noEmit -p .
npx vitest run <the test files you touched>
npm test            # full suite; CI runs it on every pull request
```

CI (`.github/workflows/ci.yml`) runs lint, typecheck and the tests on every
pull request. Don't merge a red pull request; don't skip or weaken a test to
get green — a test whose expectation changes on purpose says why in a comment.

## 4. Don't leave work on unmerged branches

Finish each session with its work merged or its pull request open. Fixes that
sat on unmerged branches (e.g. `claude/awesome-mayer-i0b5dj`,
`claude/jolly-keller-j1o4ad`) reached Ask Bubbles but not Ask Sunny's `main`.

**Spare the CI queue** (Pau, 28 Nov 2026). Both apps share about 20 CI jobs at
once. On 28 Nov about 50 pull requests waited 1–3 hours for a runner.
- Group related default-off fixes, and the ports of them, into one pull request
  per batch, not one pull request per fix.
- Open the pull request as a **draft** while you are still pushing. A draft runs
  lint and typecheck only, and "checks" stays red. Mark it "Ready for review"
  when it is done, and that runs every job.
- Don't close and re-open a pull request, or push an empty commit, just to
  re-trigger CI. Re-run the failed job instead.

## 5. Anything new in the app is readable by the AI

Sunny's AI (the agent loop and the chat) never looks at pages; it reads the
app only through its readers (`src/lib/ai/agent-loop/data-tools.ts`, the chat's
data blocks such as `google-reviews-chat-read.ts`, read_forms_on_file). A new
page, report, table, period or figure that a manager could ask about ships with
its reader in the same pull request:

1. The loop's tool (and the chat block) returns it, scoped by the same
   permission and salons as the page itself.
2. The tool's description and the rules book name it, so the model knows to ask
   for it (re-take the prompt fixtures).
3. A replay case asks for it in a manager's words and asserts the figures reach
   the model.

The pull request description says which: **AI can read it: yes (<tool>) / not
needed because …**. Pau, 20 Nov 2026: "how can we program this AI to read new
things added to the app? i need to always say it?" — no: the feature isn't done
until the AI can read it.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
