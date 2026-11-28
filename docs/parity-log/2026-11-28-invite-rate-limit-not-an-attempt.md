# Hourly mail limit is not an invitation attempt (Ask Sunny, 28 Nov 2026): not ported to Ask Bubbles

**Change in Ask Sunny.** Pau: "our Supabase has a limit of 2 invites per hour … Make sure that the apps check if it
was sent or not … the code or the app or the automation will resend the link once the cooldown period is over." The
hourly new-hire run already stopped at the first `email_rate_limited` and tried again the next hour, but
`employee_access_record_invite` counted each refusal as one of the person's three automatic attempts, so three hours of
other sends handed the person to an admin unsent. Migration `20261128003000_woven_invite_rate_limit_not_an_attempt`
records the refusal without counting it.

**Ask Bubbles: not needed because its invitation creates the account.** There, `inviteUser` throws
`email_rate_limited` before any account exists and nothing counts attempts, so the person stays waiting and the next
hourly run sends the link. A test in its words pins that down (`src/lib/admin/new-hire-invites.test.ts`, "refused for
the hourly limit this hour, the same person gets the link next hour").
