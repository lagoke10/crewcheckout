# CrewCheckout

### One checkout. Multiple wallets. One complete payment.

**Why should one person need 300 USDC when three friends each have 100?**

CrewCheckout lets people pay together from separate wallets. A business can accept a group order, sell tickets or add split payments to its own store. Friends can also start a checkout themselves. Stellar settles every share together, so the recipient gets the full USDC amount or none of the purchase.

[Live app](https://crew-checkout.vercel.app/) · [Try the wallet-free demo](https://crew-checkout.vercel.app/#demo/2) · [Watch the walkthrough](judge/CrewCheckout-Demo.mp4) · [Developer SDK](https://crew-checkout.vercel.app/developers) · [Run locally](#run-locally)

**Stellar Testnet only · Mainnet disabled** · [All 11 verified transaction hashes](#stellar-testnet-proof) · [Inspect a two-wallet payment](https://stellar.expert/explorer/testnet/tx/27881f2405a4286dc846945b92121095b5e41bdff89560801ee8129a2b019bd8)

---

## The Problem

Checkout was built for one wallet, not a group:

- **One person has to pay upfront.** Even when everyone can afford their share, someone still needs the full amount and ends up chasing friends afterward.
- **Merchants get stuck with partial payments.** Separate transfers leave bookings half-paid, forcing manual follow-ups and refunds.
- **People hold different assets.** Asking every friend to manually swap into USDC before a timer expires stalls group purchases.

## The Solution

**CrewCheckout lets a group pay together before anyone spends upfront.**

- **One link, up to 5 wallets:** Works for merchant orders, event tickets, store checkouts (Node.js SDK), or personal splits started by friends.
- **One atomic Stellar transaction:** Each payer approves their own share from their own wallet (Passkey or Varial) using USDC, XLM, or 2–3 combined supported assets. The merchant receives the full USDC total — or nothing settles.
- **Non-custodial & reversible by merchants:** CrewCheckout never holds funds. Merchants verify settlement on-chain and can sign one proportional USDC refund back to the original wallets.

---

## One weekend in Lagos

It’s Tobi’s birthday. You and Ada have planned a weekend in Lagos with him. For once, everyone in the group chat agrees on the apartment, the concert and Sunday’s restaurant.

Then the first payment link arrives.

### Friday · The apartment costs 300 USDC

You have your 100 in USDC. Ada has hers in XLM. Tobi has 40 USDC and enough XLM to cover the other 60. Between you, you can afford the apartment. The booking site still wants one person to pay 300.

“Pay now, we’ll send you our share” only works if somebody has the other 200.

The host has a problem too. If two transfers arrive and the third never does, should she turn away another guest or start sending refunds?

![A Lagos apartment booking split three ways](docs/screenshots/landing-hero.png)

With CrewCheckout, the booking site offers **Split with friends** beside **Pay in full**. Its developer uses the [Node.js SDK](https://crew-checkout.vercel.app/developers) to turn the existing reservation into one checkout. A host taking bookings over WhatsApp can create the same order in the [merchant dashboard](https://crew-checkout.vercel.app/sandbox#create) and send a private link.

You choose three equal shares. Ada opens her private invitation and connects Varial. Tobi uses a passkey wallet on a compatible device. Each invitation identifies a share. Each wallet proves who controls it.

| Friend                      | What they approve                                 | What the host receives |
| --------------------------- | ------------------------------------------------- | ---------------------: |
| You                         | 100 USDC from your wallet                         |               100 USDC |
| Ada                         | XLM up to her chosen limit                        |               100 USDC |
| Tobi                        | 40 USDC plus enough XLM to cover the remaining 60 |               100 USDC |
| **One Stellar transaction** | **Three independent approvals**                   |           **300 USDC** |

Tobi chooses **Combine assets**. Universal Payment Routing finds a conversion within his limit, so he can use both balances without leaving checkout. Joining moves no funds. Once everyone has joined, you select **Start signing**. Each of you reviews and signs the same transaction.

If the final signature never arrives, nobody has paid for part of an apartment. If Stellar confirms the transaction, the booking site checks the order ID, merchant and total before releasing the booking confirmation. The host sees one paid order.

### Saturday · Two friends buy one birthday ticket

You and Ada want to surprise Tobi with a VIP ticket. You’re happy to split the price. The person at the entrance still needs to know exactly **how many people that purchase admits**.

The promoter has a website but no ticketing backend. She creates an event, sets prices and capacity for each tier, then pastes a [ticket button](https://crew-checkout.vercel.app/developers#events) onto the site. She can share the same public event link on social media.

![Choosing a ticket tier for a Lagos event](docs/screenshots/ticket-tiers.png)

You select VIP and hold one available ticket for 15 minutes while you and Ada split the payment. Other guests can pay in full. Once your payment clears, you get one private admission code. At the door you show the reference and code for Tobi. The organizer checks him in once. A second attempt fails.

**What if the promoter cancels the show?** With **Smart Refunds**, she opens the paid order and chooses **Start refund**. The app calculates how much each original wallet should receive. She reviews and signs one full or partial refund. You and Ada get your respective amounts back in USDC, even if Ada paid in XLM. Nobody has to redistribute the refund.

### Sunday · The restaurant has never heard of CrewCheckout

The bill is 60 USDC. The restaurant accepts Stellar USDC and shows you its receiving address. There’s no group checkout button, no integration and no reason for the waiter to open an account.

This time **you create the checkout**. Open [Personal payment links](https://crew-checkout.vercel.app/sandbox#split), choose **Pay someone together**, verify the restaurant’s address and send Ada and Tobi their private invitations. You each approve a 20 USDC share. The restaurant receives 60 directly.

If Ada already picked up the bill, she can instead choose **Collect contributions**. She leaves out her own 20 and asks you and Tobi for 20 each. The 40 goes to her wallet.

![Setting up a personal collection for dinner](docs/screenshots/personal-collection.png)

What if Tobi closes his tab before the confirmation appears? He can reopen **My activity** with the same wallet. If the network response was interrupted, CrewCheckout checks the original transaction hash before allowing a replacement. Nobody needs to send another payment just to find out whether the first one worked.

**On Friday the store started checkout. On Saturday the promoter sold admission. On Sunday the friends started it themselves.** In each case, the group could pay together without handing its money to CrewCheckout.

---

## What we built

| Feature                       | What it does                                                                             | Explore                                                                                                                            |
| ----------------------------- | ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Atomic multi-wallet checkout  | Accept one payer or split equally or by custom amounts across two to five wallets.       | [Settlement proof](#stellar-testnet-proof)                                                                                         |
| Personal payment links        | Pay a third party together or collect contributions into the organizer’s wallet.         | [Create a split](https://crew-checkout.vercel.app/sandbox#split)                                                                   |
| Merchant dashboard            | Create orders, track confirmed USDC totals and record delivery.                          | [Create an order](https://crew-checkout.vercel.app/sandbox#create)                                                                 |
| Tickets and admission         | Publish up to five tiers, manage capacity, recover tickets and check in each guest once. | [Create an event](https://crew-checkout.vercel.app/sandbox#tickets) · [Check in](https://crew-checkout.vercel.app/sandbox#checkin) |
| Node.js SDK and API           | Create orders from a server and verify payment before fulfillment.                       | [Integration guide](https://crew-checkout.vercel.app/developers)                                                                   |
| Embeddable ticket button      | Connect a static website to a hosted event listing.                                      | [Generate HTML](https://crew-checkout.vercel.app/developers#events)                                                                |
| Universal Payment Routing     | Combine two or three supported assets for one share, with a spending cap per conversion. | [See the operations](#two-wallets-three-operations-one-payment)                                                                    |
| Smart Refunds                 | Return full or partial merchant payments proportionally to original wallets.             | [Refund evidence](#smart-refunds-on-the-same-10-usdc-purchase)                                                                     |
| Passkey wallets               | Create a wallet on a compatible device, check balances and send or receive test assets.  | [Wallet](https://crew-checkout.vercel.app/sandbox#wallet)                                                                          |
| Varial                        | Connect an existing desktop extension wallet on Stellar Testnet.                         | [Sandbox](https://crew-checkout.vercel.app/sandbox)                                                                                |
| Payment recovery and receipts | Reconcile pending submissions and revisit payment history.                               | [My activity](https://crew-checkout.vercel.app/sandbox#activity)                                                                   |
| Wallet-free demo              | Try the merchant, group leader and payer roles on one device.                            | [Try demo](https://crew-checkout.vercel.app/#demo/2)                                                                               |

---

## How group payments compare

| Question | Pay upfront and settle later | Send separate transfers | CrewCheckout group order |
| --- | --- | --- | --- |
| Who covers the full amount upfront? | One buyer | Nobody | Nobody |
| What does the seller reconcile? | One payment | A transfer per person | One transaction for the full order |
| What if one person drops out? | The buyer may be left covering the gap | Earlier transfers may need refunds | An incomplete group cannot settle |
| What if a payer has the wrong asset? | Arrange repayment separately | Agree on an asset or swap first | Convert supported assets within the approved limit |

---

## Try it in the browser

[Watch the captioned walkthrough](judge/CrewCheckout-Demo.mp4) · [Original demo on X](https://x.com/crewcheckout/status/2137673386616603045) · [Judge guide](judge/README.md)

Open the [guided demo](https://crew-checkout.vercel.app/#demo/2). It simulates a smaller 10 USDC order on one device. No wallet or funds are required.

1. Open the merchant link as the customer. Split the order into 4 USDC for Ada and 6 USDC for Tobi.
2. Join as Ada with USDC. In Tobi’s invitation, choose **Simulate a price above my limit**. His 4 XLM cap blocks the payment. Choose **Refresh quote** and join within the limit.
3. Start signing. Sign as Ada and check that the seller is still waiting. Sign as Tobi to see the full receipt. Delivery is a separate merchant action.

**Joining moves no funds and reserves no balance.** In the [sandbox](https://crew-checkout.vercel.app/sandbox), use distinct Testnet wallets. The group leader sends a private link or QR code to each payer. Keep the leader link private. A name labels a share. A wallet signature proves control.

The weekend is an illustrative story. The walkthrough simulates checkout. The ledger records below come from separate Stellar Testnet runs.

---

## Stellar Testnet proof

CrewCheckout uses **classic Stellar transactions with multiple source accounts** — no custom escrow contract required.

> **11 verified Testnet transactions** (31 December 2026): **10 settled**, **1 rolled back by design**.  
> Every hash was recomputed from its transaction envelope and matched against Horizon.

### Two wallets. Three operations. One payment.

In this 10 test USDC checkout, Ada pays 2 USDC directly and converts XLM for the remaining 3. Tobi converts XLM for his full 5. The seller receives exactly 10 USDC in one transaction *(amounts exclude network fees; names are illustrative)*.

| Wallet | Left the wallet | Reached the seller |
| --- | --- | ---: |
| A | 2 USDC | 2 USDC |
| A | 2.1848291 XLM | 3 USDC |
| B | 3.6413820 XLM | 5 USDC |
| **Total (2 payers)** | **1 Stellar transaction** | **10 USDC** |

| Proof | Ledger | Result | Links |
| --- | ---: | --- | --- |
| **Universal Payment Routing** | 6,531,063 | 3 ops (2 from A, 1 from B) → 10 USDC | [Explorer](https://stellar.expert/explorer/testnet/tx/27881f2405a4286dc846945b92121095b5e41bdff89560801ee8129a2b019bd8) · [Horizon](https://horizon-testnet.stellar.org/transactions/27881f2405a4286dc846945b92121095b5e41bdff89560801ee8129a2b019bd8) · [Ops](https://horizon-testnet.stellar.org/transactions/27881f2405a4286dc846945b92121095b5e41bdff89560801ee8129a2b019bd8/operations) |
| **Atomic rollback** *(expected failure)* | 6,373,011 | `pathPaymentStrictReceiveOverSendmax` — 0 paid, 300 stroops fee *(CREWUSD test)* | [Explorer](https://stellar.expert/explorer/testnet/tx/6b832d01fab0114666ca6c3b4fd67ebad5049d4f48ab222ef9abc6037fa036a0) · [Horizon](https://horizon-testnet.stellar.org/transactions/6b832d01fab0114666ca6c3b4fd67ebad5049d4f48ab222ef9abc6037fa036a0) · [Ops](https://horizon-testnet.stellar.org/transactions/6b832d01fab0114666ca6c3b4fd67ebad5049d4f48ab222ef9abc6037fa036a0/operations) |

### Smart Refunds on the same 10 USDC purchase

| Refund | Ledger | What returned | Links |
| --- | ---: | --- | --- |
| **Partial refund** | 6,531,065 | 2 USDC total (1 USDC to each wallet, including the XLM payer) | [Explorer](https://stellar.expert/explorer/testnet/tx/4e4b39479c003835e9326af4f2ab7c695e59d439d65712db669dbc674a81be5d) · [Horizon](https://horizon-testnet.stellar.org/transactions/4e4b39479c003835e9326af4f2ab7c695e59d439d65712db669dbc674a81be5d) · [Ops](https://horizon-testnet.stellar.org/transactions/4e4b39479c003835e9326af4f2ab7c695e59d439d65712db669dbc674a81be5d/operations) |
| **Remaining balance** | 6,531,067 | 8 USDC total (4 USDC to each wallet) — purchase fully refunded | [Explorer](https://stellar.expert/explorer/testnet/tx/b2b3fb2f5a75422de2e5f6a5a836c3caa889c7b7ed6e1e32bf9a4c842285b189) · [Horizon](https://horizon-testnet.stellar.org/transactions/b2b3fb2f5a75422de2e5f6a5a836c3caa889c7b7ed6e1e32bf9a4c842285b189) · [Ops](https://horizon-testnet.stellar.org/transactions/b2b3fb2f5a75422de2e5f6a5a836c3caa889c7b7ed6e1e32bf9a4c842285b189/operations) |

<details>
<summary><strong>View 7 more verified Testnet runs (tickets, personal links, SDK & earlier checkouts)</strong></summary>

#### Ticketing, personal links and SDK checkouts

The [browser run records](docs/checkout-runs.json) link each payment below to its checkout flow. Admission and delivery are tracked in the app.

| Flow | Ledger | Summary | Links |
| --- | ---: | --- | --- |
| **Solo ticket** | 6,531,057 | 7.2827627 XLM → 10 USDC ticket | [Explorer](https://stellar.expert/explorer/testnet/tx/e2cfcf3a9f5c5d0c3cfada2394de601fb6e499d571e191c9c2f65b5daa7ad4f6) · [Horizon](https://horizon-testnet.stellar.org/transactions/e2cfcf3a9f5c5d0c3cfada2394de601fb6e499d571e191c9c2f65b5daa7ad4f6) · [Ops](https://horizon-testnet.stellar.org/transactions/e2cfcf3a9f5c5d0c3cfada2394de601fb6e499d571e191c9c2f65b5daa7ad4f6/operations) |
| **Split ticket** | 6,531,150 | 2 wallets → 1 admission (10 USDC) | [Explorer](https://stellar.expert/explorer/testnet/tx/bce09d17f408da028d2955fe50fdcc6f3b3eef1c31501cfb4cd949fdee415fa3) · [Horizon](https://horizon-testnet.stellar.org/transactions/bce09d17f408da028d2955fe50fdcc6f3b3eef1c31501cfb4cd949fdee415fa3) · [Ops](https://horizon-testnet.stellar.org/transactions/bce09d17f408da028d2955fe50fdcc6f3b3eef1c31501cfb4cd949fdee415fa3/operations) |
| **Pay someone together** | 6,531,150 | 2 wallets → 10 USDC to a third wallet | [Explorer](https://stellar.expert/explorer/testnet/tx/2c337baec900b5723e84cce27d1a652d0eb9612496787aecbb33ccfb8527e96c) · [Horizon](https://horizon-testnet.stellar.org/transactions/2c337baec900b5723e84cce27d1a652d0eb9612496787aecbb33ccfb8527e96c) · [Ops](https://horizon-testnet.stellar.org/transactions/2c337baec900b5723e84cce27d1a652d0eb9612496787aecbb33ccfb8527e96c/operations) |
| **Collect contributions** | 6,531,064 | 2 contributors → 10 USDC to organizer | [Explorer](https://stellar.expert/explorer/testnet/tx/4f3dbe31a5b297e7476c6fe12f083338ae1f1d8113f5f89dbc1e9da9de99d03c) · [Horizon](https://horizon-testnet.stellar.org/transactions/4f3dbe31a5b297e7476c6fe12f083338ae1f1d8113f5f89dbc1e9da9de99d03c) · [Ops](https://horizon-testnet.stellar.org/transactions/4f3dbe31a5b297e7476c6fe12f083338ae1f1d8113f5f89dbc1e9da9de99d03c/operations) |
| **Node.js SDK checkout** | 6,531,053 | Server-created order · 2 wallets, 3 ops → 10 USDC | [Explorer](https://stellar.expert/explorer/testnet/tx/459465712c5361e5a09c0a647930d7aebc0b2824a876e778a9a914f900b6c3ea) · [Horizon](https://horizon-testnet.stellar.org/transactions/459465712c5361e5a09c0a647930d7aebc0b2824a876e778a9a914f900b6c3ea) · [Ops](https://horizon-testnet.stellar.org/transactions/459465712c5361e5a09c0a647930d7aebc0b2824a876e778a9a914f900b6c3ea/operations) |

#### Earlier mixed-asset settlements

| Flow | Ledger | Summary | Links |
| --- | ---: | --- | --- |
| **USDC and XLM payment** | 6,494,720 | 4 USDC + 3.7937724 XLM → 10 USDC | [Explorer](https://stellar.expert/explorer/testnet/tx/182f8315e4edb3324421146ab8c7b0009da34efbdc8ed6238e52366161ce85d0) · [Horizon](https://horizon-testnet.stellar.org/transactions/182f8315e4edb3324421146ab8c7b0009da34efbdc8ed6238e52366161ce85d0) · [Ops](https://horizon-testnet.stellar.org/transactions/182f8315e4edb3324421146ab8c7b0009da34efbdc8ed6238e52366161ce85d0/operations) |
| **Archived browser checkout** | 6,399,099 | 4 USDC + 2.8825897 XLM → 10 USDC ([recorded run](docs/filmed-run.json)) | [Explorer](https://stellar.expert/explorer/testnet/tx/c56a8dacb1272faaf8fac019422f0152058fc1bfdcc4c8c1f714feaef86757e4) · [Horizon](https://horizon-testnet.stellar.org/transactions/c56a8dacb1272faaf8fac019422f0152058fc1bfdcc4c8c1f714feaef86757e4) · [Ops](https://horizon-testnet.stellar.org/transactions/c56a8dacb1272faaf8fac019422f0152058fc1bfdcc4c8c1f714feaef86757e4/operations) |

</details>

**Raw records:** [Payment, rollback and refund records](docs/testnet-proof.json) · [Checkout runs](docs/checkout-runs.json)

---

## Using CrewCheckout

### Personal links

**Pay someone together** supports two to five payers, including the organizer if they choose. Confirm the recipient’s address independently. The wallet must accept the full test USDC amount without a memo. **Collect contributions** accepts one to five other payers. The organizer receives the money and cannot pay into the same collection.

Reopen [My splits](https://crew-checkout.vercel.app/sandbox#splits) with the organizer wallet to resume or cancel. Cancellation cannot invalidate existing signatures. Wait for pending transactions to resolve before replacing an order. Personal links have no in-app refund.

### Merchant checkout

Every role sees only the controls needed for its step. **Joining** proves wallet ownership (no funds move). **Signing** authorizes the frozen transaction once everyone joins.

#### 1. Merchant

1. Connect Varial or create a Passkey wallet.
2. Enter what you are selling, the USDC total, and the expiry window.
3. Generate and share one private checkout link with your customer.
4. Wait for verified on-chain settlement, then record delivery.

#### 2. Group Leader

1. Open the merchant's link and choose **Pay in full** or **Split with friends**.
2. Assign equal or custom shares (2–5 people) and indicate whether you are paying too.
3. Share each friend's individual private link or QR code.
4. Once everyone has joined, click **Start signing** (available directly on your payment screen if you are also paying).

![Group Leader Split & Private Invitations](docs/screenshots/group-split-invites.png)

#### 3. Participant

1. Open your private invitation and review the merchant, order total, and your share.
2. Choose a supported payment asset (USDC, XLM, or another supported Stellar asset with available liquidity) and set your spending limit if converting.
3. Connect your wallet and **Join checkout** (no funds move yet).
4. Review the transaction when signing opens. Approve it and wait for confirmation. Reopen **My activity** to find your receipt.

<details>
<summary>See the payer, signing, delivery and receipt screens</summary>

![Participant Checkout Paying in XLM](docs/screenshots/participant-checkout-xlm.png)

![Ready for Signatures — Start Signing](docs/screenshots/group-ready-to-sign.png)

![Merchant Payment Received & Delivery Control](docs/screenshots/merchant-payment-received.png)

![Buyer Payment Confirmed & Receipt](docs/screenshots/buyer-receipt-confirmed.png)

</details>

### Ticket sales and admission

Share the public listing freely. Keep the buyer’s checkout and admission code private. The reserving wallet can reopen the event and choose **Find my tickets**. A split funds one admission. A fully refunded ticket cannot be checked in.

New holds close 15 minutes before the event or at the organizer’s earlier deadline. Unpaid holds expire, while unresolved submissions keep their place until reconciliation. [Read the inventory and check-in rules](docs/PRODUCT.md).

---

## Developer SDK and ticket buttons

**Keep your storefront. Add a way to pay together.** A club can start with a single HTML link. A booking platform can keep its cart, pricing and order database.

- **For a website with no backend**, paste a public event link into the [ticket button generator](https://crew-checkout.vercel.app/developers#events). Copy the generated HTML into the event page. Buyers choose their tickets on CrewCheckout.
- **For a store with a backend**, use the [Node.js SDK](public/sdk/crewcheckout.mjs) and optional [TypeScript declarations](public/sdk/crewcheckout.d.mts). Your server sets the price and reference. CrewCheckout handles private invitations, wallet approvals and settlement. Your store decides when to fulfill the order.

![The developer guide offers a server integration and a ticket button](docs/screenshots/developer-guide.png)

> **At a glance:** 7-day wallet-signed keys · server-only (`POST /api/v1/checkout`) · polling only (no webhooks).

<details>
<summary>See the Node.js integration and fulfillment check</summary>

### Create a checkout from your server

Download the SDK, [generate a Testnet key](https://crew-checkout.vercel.app/sandbox#developer) with the receiving wallet and keep the key on your server. The standalone SDK runs on Node.js 22+ without runtime dependencies.

```js
import { createCrewCheckout } from "./crewcheckout.mjs";

const crew = createCrewCheckout({
  origin: "https://crew-checkout.vercel.app",
  apiKey: process.env.CREW_TEST_KEY,
});

const order = await crew.createCheckout({
  reference: "LAG-1042",
  seller: "Coastline Stays",
  title: "Weekend in Lagos",
  total: "300.00",
  minutes: 30,
});
```

Save the returned ID, reference, merchant address and normalized total against your purchase. Send only the buyer to `order.url` when present. Retrying the same reference and terms returns the same order. Changed terms return a conflict.

### Verify before handing over the keys

```js
// In a later server request, load saved from your own database.
const payment = await crew.getPayment(saved.reference);
if (
  payment.canFulfill &&
  payment.id === saved.id &&
  payment.total === saved.total &&
  payment.merchant === saved.merchant
) {
  await fulfillOnce(saved.id, payment.hash);
}
```

Implement `fulfillOnce` in your store with a unique record per purchase. A redirect or screenshot cannot verify payment. Poll for status from your server and back off on failures. Keys expire after seven days and can be rotated or revoked. A checkout key cannot sign a payment or issue a refund.

</details>

[Integration guide](docs/PRODUCT.md) · [SDK checkout on Testnet](https://stellar.expert/explorer/testnet/tx/459465712c5361e5a09c0a647930d7aebc0b2824a876e778a9a914f900b6c3ea) · [SDK tests](tests/sdk.test.mjs)

---

## Key capabilities

| Capability | How it works |
| --- | --- |
| **Universal Payment Routing** | **Combine assets** splits one share across 2–3 supported assets using `pathPaymentStrictReceive`, fixing the USDC output and capping input with `sendMax`. Buyers review routes and limits before signing; quotes don’t reserve liquidity. |
| **Smart Refunds** | From a paid order, the merchant signs one full or partial refund that returns proportional USDC directly to the original payer wallets — including wallets that paid in XLM. Each recipient needs an authorized USDC trustline with enough room. |
| **Wallets and recovery** | Create a **Passkey wallet** on a compatible device or connect **Varial** on desktop. The built-in wallet supports receive/QR, balances, history, and sending with an optional memo. [My activity](https://crew-checkout.vercel.app/sandbox#activity) shows each buyer’s own receipts. |

---

## Why Stellar

Each payment operation in a classic Stellar transaction can carry its own source account. CrewCheckout combines direct USDC payments and `pathPaymentStrictReceive` conversions into one transaction with a shared deadline, collects independent signatures over the same frozen body, and submits it atomically — no pooled account and no custom escrow contract required.

If submission times out, the coordinator reconciles the original hash before allowing fulfillment or replacement. A signed envelope can remain valid until its expiry window closes.

---

## Architecture and trust

```mermaid
flowchart TD
    A[Merchant link, personal split, ticket or SDK order] --> B[Checkout coordinator]
    B --> C[Wallets review one transaction]
    C -->|Independent signatures| B
    B -->|Persist claim and submit| D[Stellar via Horizon]
    D -->|Ledger result and operations| E[Verify amount and destination]
    E -->|Confirmed| F[Receipt and fulfillment checks]
    E -->|Uncertain| G[Reconcile original hash]
```

| Layer        | Implementation                                                                                    |
| ------------ | ------------------------------------------------------------------------------------------------- |
| Checkout     | Next.js, React, TypeScript, passkeys and Varial                                                   |
| Coordination | Node.js, wallet challenges, private invitations, versioned orders and pending submission recovery |
| Settlement   | Stellar SDK, Horizon, payment and strict-receive path operations                                  |
| Storage      | PostgreSQL on Neon for Vercel, SQLite locally, separate Cloudflare D1 fallback                    |

**Boundaries.** A wallet proof does not verify the seller’s reputation. Check the receiving address and terms. Signing has a deadline of up to five minutes, bounded by order expiry. A pending result can outlive the checkout timer. Wait for reconciliation before delivering or retrying. Keep private links and API keys out of public posts.

---

## Run locally

Use **Node.js 24.2+** and **npm 11+**. Local development uses SQLite by default (`CREW_ENVIRONMENT=sandbox`, `CREW_MAINNET_LIVE=0`) — no database, API keys, or secrets required.

```sh
git clone https://github.com/lagoke10/crewcheckout.git
cd crewcheckout
npm ci
npm run dev
```

*(If port `3000` is busy, run `npm run dev -- -p 3001` and open port `3001` instead.)*

### Quick walkthrough

1. **No wallet needed:** Open `http://localhost:3000` and click **Try demo** to simulate the full merchant → split → sign → receipt flow.
2. **Testnet Sandbox:** Open `http://localhost:3000/sandbox`, create a **Passkey wallet** (or connect **Varial** on desktop), click **Get free test XLM** for a new wallet, then click **Enable USDC in my wallet**. Each payer needs a distinct wallet; the fee payer also needs test XLM.

### Verify builds and tests

```sh
# TypeScript, automated tests, Cloudflare Worker check, and production build (macOS / Linux)
npx tsc --noEmit
node --test tests/*.test.mjs wallet/*.test.mjs
npm run test:edge
npm run build
```

```powershell
# Automated tests on Windows PowerShell
npx.cmd tsc --noEmit
node --test (Get-ChildItem tests\*.test.mjs, wallet\*.test.mjs | ForEach-Object { $_.FullName })
npm.cmd run test:edge
npm.cmd run build
```

`npm run build` runs with no database configured and confirms all static and dynamic routes compile cleanly.

**Release scope** — Stellar Testnet only. Mainnet is disabled. Automated browser checks used independent SDK signers. Physical cross-device wallet testing and an independent security review remain open. Regular payment links do not reserve external inventory or guarantee delivery.

[Product and SDK instructions](docs/PRODUCT.md) · [Architecture](docs/ARCHITECTURE.md) · [Security notes](docs/SECURITY.md) · [Vercel and Neon](docs/VERCEL.md) · [Judge guide](judge/README.md) · [MIT license](LICENSE)

<details>
<summary>Reproduce a Testnet checkout with disposable SDK signers</summary>

With a local sandbox running on port `3000`, run this in a second terminal. It uses Friendbot, Chromium, and an available XLM → test USDC route.

```sh
# macOS / Linux
CHROME_PATH=/path/to/chromium node scripts/combined-testnet.mjs 3000 ticket
```

```powershell
# Windows PowerShell
$env:CHROME_PATH = "C:\path\to\chromium.exe"
node scripts/combined-testnet.mjs 3000 ticket
```

Replace `ticket` with `ticket-solo`, `personal`, `collection`, `sdk` or `merchant` for the other flows. [See setup and migration notes](docs/PRODUCT.md).

</details>

---

## What comes next

The ticketing flow, personal links, payment routing, merchant refunds and server SDK are available on Testnet today. The next validation steps are independent device trials and a merchant pilot. Webhooks remain future work. Store integrations currently poll for status.

[Stellar Hacks Full Orbit](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail) · [CrewCheckout on X](https://x.com/crewcheckout)
