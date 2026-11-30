# Run locally, test, then go live

Nothing fancy here: one Node process, one data file, one folder for uploads.

## 1. Run locally (no install, no Docker)

Requires Node 22 or newer.

```bash
cd /Users/kogun/Desktop/matrimony
npm start
```

Open <http://localhost:4100> (override with `PORT=3000` if that port is free).

Local mode creates sample members so you can click through the whole flow:

```text
Member: demo@example.com / Demo@123
Admin:  admin@local.test / Admin@123
```

Sample profiles and demo credentials are **not** created when `NODE_ENV=production`.

## 2. Test locally

```bash
npm run check   # syntax check
npm run smoke   # starts an isolated server on port 3100 and runs the full flow
```

The smoke test covers: registration/login, protected pages, three-photo limit,
private photo serving, blocked contact reveal before payment, UPI proof upload,
admin approval, 90-day entitlement, contact unlock, the 75-reveal rule and
repeat-view behaviour. It uses its own temporary data folder, so your local
data is untouched.

To reset the local demo, stop the server, delete `data/` and `uploads/`, then run
`npm start` again.

## 3. Go live with Docker (recommended)

1. Copy the example environment file and edit it:

   ```bash
   cp .env.example .env
   ```

   Set `ADMIN_EMAIL` and a **long unique** `ADMIN_PASSWORD`. Do not commit `.env`.
   If you forget the password on a fresh install, the server generates one and
   prints it once in the logs.

2. Start the app:

   ```bash
   docker compose up -d --build
   ```

3. Put HTTPS in front of it. If the host already has Caddy, a minimal config is:

   ```text
   your-domain.com {
     reverse_proxy localhost:3000
   }
   ```

   In production the session cookie is automatically marked `Secure`.

4. Open the site, sign in with the admin account, and let members register
   themselves. Approve UPI screenshots from **Admin**.

The two named volumes (`matrimony-data`, `matrimony-uploads`) hold `store.json`
and the uploaded screenshots/photos. Keep them when you redeploy.

### Backup

```bash
docker run --rm -v matrimony-data:/data -v "$PWD":/backup alpine \
  tar czf /backup/data.tgz -C /data .
docker run --rm -v matrimony-uploads:/data -v "$PWD":/backup alpine \
  tar czf /backup/uploads.tgz -C /data .
```

Store those two archives somewhere safe. Restoring is the same command with
`tar xzf`.

## 4. Live without Docker

Any small Node host with a persistent disk works. Set the environment variables
below, install Node 22, and run `npm start` (or `node server.js`).

| Variable | Purpose | Default |
|---|---|---|
| `PORT` | HTTP port | `4100` locally, `3000` in Docker |
| `HOST` | Bind address | all interfaces |
| `NODE_ENV` | `production` hides demo accounts/data | unset (local demo) |
| `ADMIN_EMAIL` | Admin login on a fresh live database | `admin@local` |
| `ADMIN_PASSWORD` | Admin password on a fresh live database | generated once if empty |
| `MATRIMONY_PRICE` | UPI amount shown to members | `999` |
| `MATRIMONY_SUBSCRIPTION_DAYS` | Subscription length | `90` |
| `MATRIMONY_REVEAL_LIMIT` | Contact reveals per subscription | `75` |
| `MATRIMONY_DATA_DIR` | Folder for `store.json` | `./data` |
| `MATRIMONY_UPLOAD_DIR` | Folder for proofs and photos | `./uploads` |

The frontend reads the price and limits from `/api/config`, so changing the
server settings is enough — no HTML edits needed.

## Notes and limits

- This is designed for **one app instance**. That is plenty for ~1000 registered
  users on a small host. Do not run two copies against the same JSON file.
- UPI screenshots and profile photos are never in the public folder; only an
  admin can open payment proofs, and photos require a signed-in session.
- If you later need multiple instances, keep the same API and move `store.json`
  to Postgres/D1 and uploads to S3/R2.
- There is no chat, email, gateway webhook or auto-renew. Expiry is calculated
  from `ends_at` on every request, so it always takes effect on time.
