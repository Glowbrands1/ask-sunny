# District Managers see and edit the Corrective Actions HR has (1 Jan 2027)

The same change is made in Ask Bubbles, in one pull request each (`districtManagerReadsWithHr` in `src/lib/forms/hr-approval-rules.ts`).

- A District Manager could not see a Corrective Action from the moment it was sent to HR until HR approved it. That was
  the 23 Nov 2026 rule (only the creator, the sender and HR know a waiting form exists). Pau, 1 Jan 2027: "ALL district
  manager should see".
- Now every District Manager of the form's salon lists, opens, downloads and edits it while it is waiting, sent back or
  rejected, on Form Monitoring and in chat. HR is told of the edit.
- Unchanged: HR's notes, deleting the form, private creators' forms, every other form, Regional Managers and other managers.
