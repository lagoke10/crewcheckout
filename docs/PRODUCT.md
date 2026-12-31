# CrewCheckout on Stellar Testnet

## Add CrewCheckout to a store

Open `/developers` on your deployment. To sell event tickets from a static site, paste a public event URL into the button generator. For a custom cart, download [the Node.js SDK](../public/sdk/crewcheckout.mjs) and optional [TypeScript declarations](../public/sdk/crewcheckout.d.mts). No npm package installation is required.

1. In `/sandbox#developer`, verify the receiving wallet and generate a seven-day Testnet key. Keep it in the store's server environment as `CREW_TEST_KEY`. Set `CREW_ORIGIN` to your trusted CrewCheckout origin. Use HTTPS or localhost.
2. Create an order from your own server-side cart. Persist the returned ID, reference and decimal USDC total before redirecting the buyer to the private URL. Use the same reference and terms on a network retry. Never post the private URL as a public product link.

```js
import { createCrewCheckout } from './crewcheckout.mjs'
const crew = createCrewCheckout({
  origin: process.env.CREW_ORIGIN,
  apiKey: process.env.CREW_TEST_KEY,
})
const order = await crew.createCheckout({
  reference: 'LAG-1042', seller: 'Courtyard Live',
  title: 'Lagos weekend booking', total: '120.00', minutes: 30,
})
```

3. Call `crew.getPayment(savedOrder.reference)` on the server. Require `canFulfill` and match the saved ID and total. Enforce one delivery per order in your database. Recheck pending payments with backoff. Closed orders may have no checkout URL.
4. Rotate or revoke the key from the same wallet. Existing buyer links remain valid. Keys can only create checkouts and read SDK order status for that merchant. Payments, refunds, delivery and ticket admission still use the hosted wallet flow.

Authenticated merchant keys share their wallet’s allowance of 60 checkout creations and 240 status requests per minute. Space out polling across open orders and back off on HTTP 429. Each verified buyer can request 15 ticket holds per minute and each organizer can create 30 personal links per minute. Browser and system-wide safeguards may limit requests earlier.

The SDK calls `POST /api/v1/checkout` with `X-Crew-Key`. Payment status uses polling. There are no webhooks. Run `CHROME_PATH=/path/to/chromium node scripts/combined-testnet.mjs 3000 sdk` against a local sandbox to verify key issuance, order replay, split settlement, receipt and revocation.

## Event tickets

1. Open `/sandbox#tickets` with a Testnet receiving wallet. Add the organizer, venue, local start date and time, venue time zone, public contact and up to five ticket types (1–100 admissions each). Publish and share the **public event link**. Use **View my events** to retrieve it.
2. Buyers choose a type and verify their wallet to hold **one admission for 15 minutes**. Choose **Pay in full** or **Split with friends**. Splitting changes who pays, not how many people can enter. The hold moves no funds.
3. After payment, the checkout leader shows the order reference and private admission code. Reopen the event with the reserving wallet and choose **Find my tickets** to recover the checkout.
4. At entry, choose **Check in guests** on the event or open `/sandbox#checkin`. Paste the ticket reference, verify the organizer wallet and enter the buyer’s code. Admit one person only when the app confirms check-in. Reusing a code or presenting a fully refunded ticket fails.

Published listings are fixed. New holds close 15 minutes before the local event start or at the earlier deadline the organizer chooses. One buyer wallet may hold one active ticket per event. Open **Find my tickets** to recover an existing reservation. An expired, unpaid hold requires a new reservation. Unpaid, unsigned holds expire. Unresolved transactions keep their place until reconciliation. A settled ticket stays off sale even after a refund. No assigned seating or bundled ticket quantities are supported.

**Upgrade notes.** Apply `edge/drizzle/0003_ticket_inventory.sql` to existing Cloudflare D1 deployments before switching workers. SQLite and PostgreSQL install their indexes automatically. Older listings without a confirmed start time are closed to new reservations. Their receipts and check-ins remain available. When republishing, subtract existing commitments from the new capacity and share the new public URL.

Run the local Testnet browser command below with `ticket` for a split or `ticket-solo` for a single payer.

## Personal payment links

Open `/sandbox#split` and connect your Testnet wallet. Choose where the money goes.

- **Pay someone together** lets 2–5 people pay a third party directly. The organizer can take a share. Confirm the recipient’s Stellar address independently. The account must accept the full amount in test USDC without a memo.
- **Collect contributions** lets 1–5 other people pay the organizer’s wallet. The organizer cannot also be a payer.

Set equal or custom shares and send each person their own private invitation. Keep the organizer link private. Reopen **My splits** with the same wallet to resume. Once everyone joins, start signing. Each payer reviews the destination and signs the same transaction. Organizers can choose **Cancel split** from the checkout or **My splits** and sign with the original wallet. Existing signatures remain valid. Wait for reconciliation before creating a replacement if payment is still being checked. Personal payments have no in-app refund option.

For browser verification, append `personal` or `collection` to the Testnet command below. Each mode checks the recipient, payment amounts and receipt after reload.

## Combine assets and refund a merchant order

A payer can choose **Combine assets** with two or three spendable assets, review the exact limits and sign one shared payment transaction. Joining separately verifies wallet ownership. Conversion depends on available liquidity. Keep enough XLM for reserves and fees. A price increase above a limit stops the whole payment.

After confirmed settlement, the merchant can choose **Start refund**, review a full or partial USDC amount, then sign once. Refunds go to the original wallets in proportion to their remaining refundable shares. Each wallet needs an authorized test USDC trustline with space for its refund, including wallets that paid in XLM. Conversion back to the original payment asset is not included. If a refund is pending, wait for ledger verification before trying again.

## Run a checkout with disposable Testnet wallets

Start a local sandbox with `CREW_ENVIRONMENT=sandbox CREW_MAINNET_LIVE=0 npm run dev`. In another terminal, run the following command from the repository root. Replace the executable path with your local Chromium binary.

```sh
CHROME_PATH=/path/to/chromium node scripts/combined-testnet.mjs 3000 merchant
```

Replace `merchant` with `personal`, `collection`, `ticket`, `ticket-solo` or `sdk` to exercise the other flows. These tests use independent browser sessions, disposable SDK signers, Friendbot and real Testnet transactions. They need Horizon access and a liquid XLM to test USDC route. They do not test a physical device or an installed wallet extension.
