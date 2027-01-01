# District Managers review Corrective Action drafts before HR (1 Jan 2027)

The same change is made in Ask Bubbles, in one pull request each (`src/lib/forms/ca-draft-review.ts`, `mayNotSeeUnsentCa` in
`src/lib/forms/instance-scope.ts`).

- An unsent Corrective Action draft is read by its creator, the District Managers of its salon, HR and administrators.
  Regional Managers and other managers at the salon, who could read it until now, no longer can. Only while
  FORMS_HR_APPROVAL_ENABLED is on. Once HR approves it, everyone who could read it reads it as before.
- It is labelled "Draft (not sent to HR)" with who created it and who last edited it, on Form Monitoring and in chat.
- What somebody other than the creator changes is kept on the form for the creator, its senders, HR, administrators and
  District Managers. An edit to a draft notifies nobody.
- A District Manager cannot delete a Corrective Action draft they did not create, and is not offered Delete.
- Unchanged: who can press "Finalize and send for approval" (a District Manager can), and every other form type.
- QA of the previous change, same pull request: the phone layout of the forms list, the form page's wording for anyone who
  is not HR, and "Created by" shows a name.
