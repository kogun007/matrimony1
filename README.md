# Matrimony

A small, server-enforced implementation of the matrimony concept:

- Registration and login with hashed passwords and server sessions
- Dashboard after registration; bios after profile completion
- Contact details hidden until a UPI payment proof is approved
- Manual UPI screenshot upload with an admin review queue
- 90-day subscription starting on approval, 75 unique contact reveals
- Up to 3 profile photos per member
- No chat or messaging

The old static/client-only demo has been replaced. All rules live in `server.js`,
not in browser storage.

---

## Run locally and test

Requires Node 22 or newer. No `npm install` needed.

```bash
cd /Users/kogun/Desktop/matrimony
npm start
```

Open <http://localhost:4100> (set `PORT=3000` if that port is free and you prefer it).

```bash
npm run check   # syntax check
npm run smoke   # isolated end-to-end test on port 3100
```

`npm run smoke` starts its own temporary server, so it never touches your local
data. To reset the local demo, stop the server and delete `data/` and `uploads/`.

Local demo accounts:

| Role | Email | Password |
|---|---|---|
| Member | `demo@example.com` | `Demo@123` |
| Admin | `admin@local.test` | `Admin@123` |

Sample members use `Member@123`. These accounts and sample profiles are created
only in local mode; a live install starts with just the admin account.

### Check the flow by hand

1. Sign in as `demo@example.com`.
2. **Search** shows bios; **Reveal contact** is blocked until payment.
3. **Subscription**: submit a UPI reference and a small screenshot.
4. Sign in as `admin@local.test`, open **Admin**, approve the proof.
5. Sign back in as the member. The plan now shows 90 days and 75 reveals.
6. **My Profile**: contact fields are editable and up to 3 photos can be added.
7. **Search**: reveal contacts; repeat reveals of the same member are free.

---

## Make it live

See [DEPLOY.md](DEPLOY.md) for the short guide. In brief:

```bash
cp .env.example .env      # set ADMIN_EMAIL and a long ADMIN_PASSWORD
docker compose up -d --build
```

Use `NODE_ENV=production` (already set in the container), put HTTPS in front,
and keep the two named volumes. The admin password is never placed in the
frontend; if it is missing on a fresh install, the server generates one and
prints it once in the logs.

Product rules can be changed without editing HTML:

| Variable | Default |
|---|---|
| `MATRIMONY_PRICE` | `999` |
| `MATRIMONY_SUBSCRIPTION_DAYS` | `90` |
| `MATRIMONY_REVEAL_LIMIT` | `75` |

The pages read these through `/api/config`.

---

## Project structure

```text
server.js          Auth, pages, API, entitlement, admin review
public/            Simple, quiet frontend
  app.js           Shared fetch/nav/config helpers
  styles.css       Minimal styling (colours at the top of the file)
  *.html           Login, dashboard, profile, search, payment, recent, admin
data/store.json    Local store (created on first run)
uploads/           Private UPI proofs and profile photos (created on first run)
smoke-test.js      Automated local end-to-end check
Dockerfile         Single-container production image
docker-compose.yml Local production setup with persistent volumes
DEPLOY.md          Run / test / deploy notes
docs/              Flow chart, Mermaid source and prompt pack
```

## Documentation

| File | What it covers |
|---|---|
| [README.md](README.md) | Quick start, demo accounts, manual test flow, rules |
| [DEPLOY.md](DEPLOY.md) | Local run, tests, production setup, backup notes |
| [docs/README.md](docs/README.md) | Index for diagrams and prompts |
| [docs/project-flow.svg](docs/project-flow.svg) | Figma-ready flow chart with every component |
| [docs/project-flow.mmd](docs/project-flow.mmd) | Editable Mermaid source for the same flow |
| [docs/prompts.txt](docs/prompts.txt) | Copy/paste prompts from idea to text file |

Drag `docs/project-flow.svg` into Figma to edit it as layers.

## Rules enforced on the server

| Rule | Where |
|---|---|
| Password hashing | `hashPassword()` / `verifyPassword()` |
| Session identity | HttpOnly cookie; no `x-user-id` trust |
| Protected pages | `servePage()` redirects to login |
| Contact privacy | `/api/members` never returns phone/email/guardian |
| Reveal quota | `POST /api/members/:id/reveal`, 75 unique profiles per subscription |
| Expiry | `entitlementFor()` checks `ends_at`, set on payment approval |
| Admin-only routes | `requireAdmin()` on every `/api/admin/*` route |
| Profile photos | Max 3, 4 MB each, signed-in access only |
| Audit trail | Registrations, proofs, approvals, photos and reveals |

This build uses a JSON file so it can run with zero setup. It suits one instance
with a persistent disk (~1000 registered users is fine). If you later need
several instances, keep the API and move the store to Postgres/D1 and uploads to
S3/R2.
