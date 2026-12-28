# The Leadership Hub's People page changes this app's accounts

- **In both apps, same code** (`src/lib/partner/hub-users*.ts`, `/api/partner/hub-users`): the signed route that lists,
  invites, edits and disables accounts through this app's own user directory, as the acting administrator. Only the area
  list and the salon/store scope level differ. The third copy of the signature is the Hub's
  `src/lib/people/app-users-signature.ts`; one shared vector pins all three.
- Off until `HUB_USERS_SECRET` is set (the route answers 404).
- AI can read it: not needed, because it is a server-to-server admin route, not a page or figure in this app.
