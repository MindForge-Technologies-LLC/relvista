# Relvista

**The open-source CRM for small service teams.** Accounts, contacts and leads, pipelines with a stage editor, a
weighted forecast with an Overdue row, a weekly sales review, team task boards, lead forms, custom fields, saved and
scheduled reports, mail and calendar sync, a scoped API and signed webhooks.

Built with Next.js 16, React 19, Tailwind 4 and PostgreSQL. Tenant isolation is enforced in the database with forced
row-level security, not only in application code.

## Two ways to use it

| | **Self-hosted** (this repository) | **Relvista Cloud** |
|---|---|---|
| Price | Free, AGPL v3 | Free for up to 3 editors; paid plans above that. Viewers are free. |
| Workspaces | One workspace per install | As many as you like |
| Features | All of them, no editor limit | By plan |
| Runs on | Your server: Docker (e.g. a DigitalOcean droplet) or your Cloudflare account | Us: <https://relvista.mindforgetech.net> |
| Updates, backups, uptime | You | Us |

## Self-hosting with Docker (DigitalOcean, any VPS)

You need a server with Docker (a 2 GB DigitalOcean droplet with the Docker image is enough), a free
[Clerk](https://clerk.com) application for sign-in, and optionally a domain.

```sh
git clone https://github.com/<org>/relvista.git && cd relvista
cp docker/relvista.env.example .env      # fill it in: passwords, Clerk keys, your URL, two secrets
docker compose up -d --build             # http://<server-ip>:3000
```

With a domain pointed at the server, set `RELVISTA_DOMAIN` and `NEXT_PUBLIC_SITE_URL=https://<domain>` in `.env`
and start with HTTPS (Caddy fetches the certificate):

```sh
docker compose --profile https up -d --build
```

What runs: PostgreSQL (with the two roles the app expects, created on first start), a one-off migration step, the
app, and a scheduler for background work (emails, reminders, digests, mailbox sync). Data lives in Docker volumes
`db` and `attachments`; back them up. To update: `git pull && docker compose up -d --build` — migrations run on start.

The first person to sign in creates the workspace and becomes its owner. Everyone else joins by invitation
(Settings → Members). Outgoing email needs a [Resend](https://resend.com) key; without it, invitations are shown as
links to copy instead of being emailed.

## Self-hosting on Cloudflare Workers

The same app deploys to your own Cloudflare account, with [Neon](https://neon.tech) for PostgreSQL (Workers can
only reach Postgres through Neon's driver).

1. Create a Neon database and run the migrations as a migrator role: `MIGRATE_URL=postgresql://… node docker/migrate.mjs`.
   Create the `crm_runtime` role as `docker/init-roles.sh` does: no superuser, no `BYPASSRLS`.
2. In `wrangler.jsonc`, replace the placeholder `vars` (Clerk publishable key, `NEXT_PUBLIC_SITE_URL`, support email),
   the R2 bucket names, and add `"RELVISTA_SELF_HOSTED": "true"`.
3. Set secrets with `wrangler secret put`: `DATABASE_URL` (as `crm_runtime`), `CLERK_SECRET_KEY`,
   `CRM_ENCRYPTION_KEY`, `CRM_JOB_SECRET`, and any optional provider keys (`.dev.vars.example` lists them all).
4. `npm run build && npx wrangler deploy`.

## Settings for your install

| Variable | What it does |
|---|---|
| `RELVISTA_SELF_HOSTED=true` | One free workspace, every feature, no plans or billing pages (set by the Docker image) |
| `RELVISTA_OPERATOR_NAME`, `RELVISTA_OPERATOR_URL` | Who runs this install: shown on Help, the invitation page and in emails |
| `NEXT_PUBLIC_SUPPORT_EMAIL` | Where people write for help |
| `RELVISTA_PRIVACY_URL`, `RELVISTA_TERMS_URL` | Your own policies; `/privacy` and `/terms` redirect there |
| `NEXT_PUBLIC_GA_MEASUREMENT_ID` | Google Analytics on public pages. Off unless set. |

## Local development

Use the Node version in `.nvmrc`, PostgreSQL and npm:

```sh
npm ci
npm run db:start
npm run db:migrate
PGDATABASE=salescrm_test npm run db:migrate
npm run dev:local
```

The local database listens on port 5434. The app uses `crm_runtime`; migrations
use `crm_migrator`. `dev:local` explicitly clears `DATABASE_URL` so a remote
connection from your environment cannot be selected accidentally. Configure
Clerk keys in `.env.local` to sign in; never commit keys or connection strings.
Use `npm run db:seed` for local sample data after reviewing its target.

## Verification

```sh
npm run lint
npx tsc --noEmit
npm test
DATABASE_URL=postgres://crm_runtime:dev@127.0.0.1:5434/salescrm_test npm run release:check
npm run build
```

Tests clear `DATABASE_URL` and use the local `salescrm_test` database. They
truncate fixtures: never override their connection settings to target customer
data. `build` creates the OpenNext Cloudflare Worker artifact; it does not deploy.

Every tenant table has forced row-level security. The runtime owns nothing,
holds no bypass privileges and has no DELETE grants. Audit and activity history
cannot be rewritten by the application. Money uses integer minor units, and
counts and pipeline values are derived. Read `AGENTS.md` for the full constraints.

## Workspaces and team work

Settings let an owner or admin rename the workspace and teams, choose the time
zone used for task overdue checks, and save the preferred first day of the week.
Slugs remain stable. Members, roles, invitations and billing are linked from
settings. Teams organize work within the workspace; they do not restrict visibility.

The task board filters by team, sprint/backlog, assignee, search, overdue and
archive state. Open a task to change status, priority, account, assignment,
sprint or the deal it advances. A team task's assignee must be a team member.
Viewers and workspaces with expired billing cannot edit. A due task produces one
in-app notification per task/assignee/due date and one email, queued to the
outbox and sent by the scheduler rather than by a board visit. A reassigned,
completed or archived task cancels its queued reminder before it is leased.

Owners/admins plan and start sprints, with one active sprint per team. Complete
unfinished tasks or move them to the backlog before finishing a sprint. A
completed sprint's tasks cannot be edited, moved, archived or reopened through
the app. Sprint history includes tasks moved out of the sprint. History views
show the most recent 100 events; the admin audit log supports older-event paging.

Contacts support URL filters, sorting, detail/edit/history, archive/restore and
CSV export of up to 10,000 matching rows. Larger exports require narrower filters.
New deal imports appear as a batch in the activity feed while per-deal entries
remain intact. Existing imports are not rewritten or retroactively grouped.


## Contributing

Issues and pull requests are welcome; read [CONTRIBUTING.md](CONTRIBUTING.md) and [AGENTS.md](AGENTS.md) (the
database rules there are not optional). Report security problems privately: [SECURITY.md](SECURITY.md).

## Licence

Relvista is licensed under the [GNU Affero General Public License v3.0](LICENSE). If you run a modified version as a
network service, you must offer its source to your users. "Relvista" and its logo are trademarks of MindForge
Technologies LLC and are not covered by the licence: see [TRADEMARKS.md](TRADEMARKS.md). Third-party notices are in
[NOTICE](NOTICE).
