# Deploy CrewCheckout on Vercel

The production site is public when VERCEL_ENV is production. Visitors can use practice without signing in. Merchants and payers still verify their wallets. Protect individual invitation links.

The Next.js app runs on Node 24 with PostgreSQL. The existing Cloudflare Worker uses its own D1 database. Keep both URLs separate. Finish existing orders on the site that issued them. This deployment starts fresh and does not import Cloudflare data, sessions or links.

## Import and configure

1. Import `Expat-Q/CrewCheckout-V2` from `main`. If Vercel detects multiple projects, select **Import single project** beside **app (Next.js)**. Set the root to `./`, Node to 24.x and keep the default Next.js build and output settings. The wallet directory contains tests.
2. Create a dedicated empty Neon PostgreSQL database. Use a password-authenticated pooled connection string from Neon or connect the [Vercel integration](https://neon.com/docs/guides/vercel-managed-integration). The role needs permission to create tables, functions and triggers. Check that DATABASE_URL includes the database password. This adapter does not request OIDC tokens. Use a separate database and secrets for previews or leave them unconfigured.
3. Configure these server variables in Production. Leave Vercel system variables enabled. If you created the project before connecting Neon, redeploy after setting the variables.

| Variable | Value |
| --- | --- |
| DATABASE_URL | Neon pooled URL including its TLS settings. Keep it private. |
| CREW_ORDER_KEY | 64 lowercase hexadecimal characters. Back this up before first use and keep it stable across deployments. The database checks its fingerprint. |
| CREW_ENVIRONMENT | Required on Vercel: `sandbox` (Testnet only), `mainnet` (Mainnet only), or `dual` (both `/sandbox` and `/mainnet`). |
| CREW_MAINNET_LIVE | Set to `1` with `CREW_ENVIRONMENT=mainnet` or `dual` to unlock classic Mainnet merchant checkout (keep `0` by default). Tickets, personal splits, SDK, refunds, and Combine assets remain Testnet-only. |
| CREW_PILOT_PASSWORD | Only for private preview or local PostgreSQL testing. Ignored in production. Use 20–128 printable ASCII characters without spaces and username **crew**. |
| CRON_SECRET | A third random secret for Vercel's daily request to /api/cron. |
| CREW_VISIT_SWEEP | Set to 1 for recovery during visits. Defaults to 1 on Vercel. |

Run this locally twice for production, once for each independent secret, and save the outputs in your password manager. Never use a wallet secret or a NEXT_PUBLIC_ prefix.

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

## Verify before sharing

1. Visit /api/health on the new deployment. The first check installs [the schema](../postgres/schema.sql) automatically. Expect ready=true, storage=PostgreSQL and errors=0. initialized=false is normal before the first order. If a check fails, confirm the connection, role and original key. Do not reseed a live database.
2. In a fresh browser profile, open the production site and practice without entering a password. Check that the seller history requires wallet verification. Never post an invitation publicly.
3. Create a small Testnet order. Open My orders in a second profile with the same seller wallet. Verify that the order survived. Share the leader link, assign individual invites and sign with separate Testnet wallets. Match the receipt hash and exact merchant balance change before recording delivery.
4. Verify /api/cron rejects unauthenticated requests. [Vercel sends the configured bearer secret](https://vercel.com/docs/cron-jobs/manage-cron-jobs) on the daily production run. Check function logs for a successful run.

Open order views check outstanding payments. Successful checkout requests and health checks trigger additional maintenance at most once per UTC minute. The daily schedule is a backup. With no visits, recovery and expiry cleanup can be delayed. One pass checks up to 25 due orders, oldest first. Scheduled calls can run four passes within a shared 20-second start budget. A final network lookup and write may take longer. Reopen a pending order to check it before attempting any further payment.

## Local checks

Use Node 24. Run npm ci, npm test, npm run build and npm run test:edge. To test PostgreSQL concurrency, set CREW_TEST_DATABASE_URL to a disposable empty loopback PostgreSQL database and run node scripts/check-postgres.mjs. The script writes test rows and binds a random key. Discard that database after testing.

For browser testing, start the production build with the five settings above using a different empty local database. Set CHROME_PATH and the same CREW_PILOT_PASSWORD in the test shell. Run CREW_ORGANIZER=1 node scripts/browser-testnet.mjs 3000 against the trusted local app. This uses disposable SDK signers and Stellar Testnet. Test with actual wallet extensions separately.


## Unattended Testnet recovery

The checked-in Vercel job is daily. For minute-level polling without visits, configure one external timer. The optional standalone Cloudflare Worker in `scheduler/` calls only the fixed production HTTPS endpoint. It has no public HTTP handler, D1 access or wallet credentials. Its deployment is separate from the fallback application.

1. Confirm control of the exact hostname in `scheduler/worker.mjs` and check current plan quotas. From `scheduler/`, set the same Vercel secret using `npx wrangler secret put CRON_SECRET` via the interactive prompt. Never put it in source or command arguments.
2. Run `npx wrangler deploy` there. Alternatively schedule an authenticated GET to the same URL every minute from an existing trusted scheduler. Disable redirects.
3. With clients closed, verify successive successful calls in the Vercel logs, a recent lastSweep, zero errors and zero stale orders. Verify a pending Testnet receipt resolves exactly once. Alert on repeated failures or a lastSweep older than 180 seconds. A 503 may indicate stale claims requiring investigation. Never resubmit based on a timeout.
4. To revert, disable the external trigger. The existing daily fallback and visit-assisted checks remain active. Rotate the secret on both services together.

A Git push alone does not provision this timer.
