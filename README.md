<div align="center">

<img src=".github/assets/banner.png" alt="Relvista: the open-source CRM for small service teams" width="100%" />

<h1>Relvista</h1>

<p><strong>The open-source CRM for small service teams.</strong><br/>
Pipelines, a forecast you can trust, and a weekly review that keeps every deal moving.</p>

<p>
<a href="LICENSE"><img alt="License: AGPL-3.0" src="https://img.shields.io/badge/license-AGPL--3.0-4124FB?style=flat-square" /></a>
<a href="https://github.com/MindForge-Technologies-LLC/relvista/stargazers"><img alt="GitHub stars" src="https://img.shields.io/github/stars/MindForge-Technologies-LLC/relvista?style=flat-square&color=4124FB" /></a>
<a href="https://github.com/MindForge-Technologies-LLC/relvista/commits/main"><img alt="Last commit" src="https://img.shields.io/github/last-commit/MindForge-Technologies-LLC/relvista?style=flat-square" /></a>
<a href="https://github.com/MindForge-Technologies-LLC/relvista/discussions"><img alt="Discussions" src="https://img.shields.io/github/discussions/MindForge-Technologies-LLC/relvista?style=flat-square" /></a>
<img alt="Next.js 16" src="https://img.shields.io/badge/Next.js-16-000000?style=flat-square&logo=nextdotjs" />
<img alt="PostgreSQL" src="https://img.shields.io/badge/PostgreSQL-RLS-336791?style=flat-square&logo=postgresql&logoColor=white" />
<img alt="Docker" src="https://img.shields.io/badge/self--host-Docker-2496ED?style=flat-square&logo=docker&logoColor=white" />
</p>

<p>
<a href="https://relvista.mindforgetech.net"><strong>Relvista Cloud</strong></a> ·
<a href="#-self-host-with-docker"><strong>Self-host</strong></a> ·
<a href="#-features"><strong>Features</strong></a> ·
<a href="https://github.com/MindForge-Technologies-LLC/relvista/discussions"><strong>Discussions</strong></a> ·
<a href="CONTRIBUTING.md"><strong>Contributing</strong></a>
</p>

<img src=".github/assets/onboarding.gif" alt="Relvista onboarding: name the workspace, pick a focus, and land in a working pipeline" width="100%" />

<sub>First run, recorded on a self-hosted install with sample data. <a href=".github/assets/onboarding.mp4">Watch in full quality (MP4)</a>.</sub>

</div>

<br/>

## Why Relvista

Most CRMs are built for sales departments with an admin to run them. Small agencies, studios and consultancies need
something else: one place where every deal has an owner, a value, a close date and a next step, and a short weekly
ritual that catches what is slipping before the quarter ends.

Relvista is that, and it is **free and open source**. Run it on your own server with one `docker compose` command,
or let us host it for you.

- **Know what is slipping.** Overdue deals get their own row in the forecast, not a quiet spot in this month.
- **Review the pipeline in 15 minutes.** The weekly review lists deals with no next step, no close date, or a date that
  keeps moving, with one button to fix each.
- **Everyone sees the numbers.** Viewers are free, so finance and the founder can watch the pipeline without a seat.
- **Your data stays isolated.** Every table is protected by PostgreSQL row-level security, enforced in the database,
  not only in application code.

## ✨ Features

<table>
<tr>
<td width="50%" valign="top">

### Deals board

Drag deals across stages you define. Each card shows the value, the win probability and the close date, and every
column totals open and weighted value.

</td>
<td width="50%"><img src=".github/assets/screen-deals-light.png" alt="Deals board" /></td>
</tr>
<tr>
<td width="50%"><img src=".github/assets/screen-companies-light.png" alt="Companies list" /></td>
<td width="50%" valign="top">

### Companies, contacts and leads

Accounts with owners, segments and stages, pipeline value and activity trend. Filter, sort, import from CSV, export,
and edit in bulk. Hosted lead forms drop enquiries straight into a lead inbox.

</td>
</tr>
<tr>
<td width="50%" valign="top">

### A record that tells you where you stand

Open any company for pipeline health by stage, the activity trend and the people behind it, with full history.

</td>
<td width="50%"><img src=".github/assets/screen-company-light.png" alt="Company record" /></td>
</tr>
<tr>
<td width="50%"><img src=".github/assets/screen-forecast-light.png" alt="Forecast" /></td>
<td width="50%" valign="top">

### Forecast

Open, weighted, closed-won and projected value by month, against targets you set, with an **Overdue** row for deals
past their close date and a **No close date** row at the bottom.

</td>
</tr>
<tr>
<td width="50%" valign="top">

### Weekly review

Missing close dates, overdue next steps, deals that keep slipping and stage changes from the last seven days, on one
screen, each with the fix one click away.

</td>
<td width="50%"><img src=".github/assets/screen-review-light.png" alt="Weekly review" /></td>
</tr>
</table>

**And also:** team task boards and sprints, a calendar of tasks, close dates and renewals, email sequences, saved
and scheduled reports, custom fields, Google and Microsoft mail and calendar sync, an audit log, a scoped API with
signed webhooks, and a dark mode.

<div align="center">
<img src=".github/assets/tour.gif" alt="A tour of Relvista: companies, a company record, the deals board, the forecast and the weekly review" width="100%" />
<sub>A tour of the main screens. <a href=".github/assets/tour.mp4">Watch in full quality (MP4)</a>.</sub>
<br/><br/>
<img src=".github/assets/screen-deals-dark.png" alt="Deals board in dark mode" width="100%" />
<sub>Dark mode.</sub>
</div>

## 🧭 Relvista Cloud or self-hosted

| | **Self-hosted** (this repository) | **[Relvista Cloud](https://relvista.mindforgetech.net)** |
|---|---|---|
| Price | Free, AGPL-3.0 | Free for up to 3 editors; paid plans above that. Viewers are free. |
| Workspaces | One per install | As many as you need |
| Features | All of them, no editor limit | By plan |
| Runs on | Your server (Docker) or your Cloudflare account | Our infrastructure |
| Updates, backups, uptime | You | Us |

## 🚀 Self-host with Docker

You need a server with Docker (a 2 GB DigitalOcean droplet with the Docker image is enough), a free
[Clerk](https://clerk.com) application for sign-in, and optionally a domain.

```sh
git clone https://github.com/MindForge-Technologies-LLC/relvista.git && cd relvista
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

### On Cloudflare Workers

The same app deploys to your own Cloudflare account, with [Neon](https://neon.tech) for PostgreSQL (Workers can
only reach Postgres through Neon's driver).

1. Create a Neon database and run the migrations as a migrator role: `MIGRATE_URL=postgresql://… node docker/migrate.mjs`.
   Create the `crm_runtime` role as `docker/init-roles.sh` does: no superuser, no `BYPASSRLS`.
2. In `wrangler.jsonc`, replace the placeholder `vars` (Clerk publishable key, `NEXT_PUBLIC_SITE_URL`, support email),
   the R2 bucket names, and add `"RELVISTA_SELF_HOSTED": "true"`.
3. Set secrets with `wrangler secret put`: `DATABASE_URL` (as `crm_runtime`), `CLERK_SECRET_KEY`,
   `CRM_ENCRYPTION_KEY`, `CRM_JOB_SECRET`, and any optional provider keys (`.dev.vars.example` lists them all).
4. `npm run build && npx wrangler deploy`.

### Settings for your install

| Variable | What it does |
|---|---|
| `RELVISTA_SELF_HOSTED=true` | One free workspace, every feature, no plans or billing pages (set by the Docker image) |
| `RELVISTA_OPERATOR_NAME`, `RELVISTA_OPERATOR_URL` | Who runs this install: shown on Help, the invitation page and in emails |
| `NEXT_PUBLIC_SUPPORT_EMAIL` | Where people write for help |
| `RELVISTA_PRIVACY_URL`, `RELVISTA_TERMS_URL` | Your own policies; `/privacy` and `/terms` redirect there |
| `NEXT_PUBLIC_GA_MEASUREMENT_ID` | Google Analytics on public pages. Off unless set. |

## 🧱 Built with

| | |
|---|---|
| App | [Next.js 16](https://nextjs.org) (App Router, Server Actions), [React 19](https://react.dev), [Tailwind CSS 4](https://tailwindcss.com) |
| Data | [PostgreSQL](https://www.postgresql.org) with forced row-level security on every tenant table; plain SQL migrations |
| Sign-in | [Clerk](https://clerk.com) |
| Runs on | Node.js in Docker, or [Cloudflare Workers](https://workers.cloudflare.com) via OpenNext |
| Optional | [Resend](https://resend.com) for email, Cloudflare R2 for attachments, Stripe (Relvista Cloud billing only) |

### How tenant isolation works

The application connects to the database as `crm_runtime`, a role that owns nothing, is not a superuser and cannot
bypass row-level security. Every tenant table has `ENABLE` and `FORCE` RLS and at least one policy, and a test
discovers tables from the catalogue so a new table without a policy fails the suite. Migrations run as a separate
`crm_migrator` role. Audit and activity history cannot be rewritten by the application. The full rules are in
[AGENTS.md](AGENTS.md).

## 🛠️ Development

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

### Checks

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

## 🤝 Contributing

Bug reports, ideas and pull requests are welcome.

- **Questions and ideas:** [GitHub Discussions](https://github.com/MindForge-Technologies-LLC/relvista/discussions)
- **Bugs:** [open an issue](https://github.com/MindForge-Technologies-LLC/relvista/issues/new) with steps to reproduce
- **Code:** read [CONTRIBUTING.md](CONTRIBUTING.md) and [AGENTS.md](AGENTS.md) first; the database rules there are not optional
- **Security problems:** report them privately, never in a public issue: [SECURITY.md](SECURITY.md)

## 📄 License

Relvista is licensed under the [GNU Affero General Public License v3.0](LICENSE). If you run a modified version as a
network service, you must offer its source to your users.

"Relvista" and its logo are trademarks of MindForge Technologies LLC and are not covered by the license: see
[TRADEMARKS.md](TRADEMARKS.md). Third-party notices are in [NOTICE](NOTICE).

## ⭐ Star history

<a href="https://star-history.com/#MindForge-Technologies-LLC/relvista&Date">
  <img src="https://api.star-history.com/svg?repos=MindForge-Technologies-LLC/relvista&type=Date" alt="Star history chart" width="600" />
</a>

<div align="center"><sub>Built by <a href="https://www.mindforgetech.net">MindForge Technologies</a>.</sub></div>
