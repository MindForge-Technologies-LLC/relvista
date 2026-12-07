# Contributing

Thanks for helping. A few things make a pull request easy to merge:

1. **Read [AGENTS.md](AGENTS.md) first.** Every tenant table has forced row-level security, the app connects as
   `crm_runtime`, which owns nothing, and rows are soft-deleted. A change that weakens any of these will be declined
   however useful the feature is.
2. **Migrations are new files.** Never edit one that has been released.
3. **Run the checks** before opening the PR: `npm run lint`, `npx tsc --noEmit`, `npm test` (needs the local database:
   `npm run db:start`).
4. **One change per PR**, with a description of why. UI changes follow [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md); include
   a screenshot.
5. Open an issue before starting anything large, so we can agree on the shape first.

By contributing you agree that your contribution is licensed under the AGPL v3, the licence of this project.
