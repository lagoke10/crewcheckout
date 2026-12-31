# CrewCheckout

### One checkout. Multiple wallets. One complete payment.

**Why should one person need 300 USDC when three friends each have 100?**

CrewCheckout lets people pay together from separate wallets. A business can accept a group order, sell tickets or add split payments to its own store. Friends can also start a checkout themselves. Stellar settles every share together, so the recipient gets the full USDC amount or none of the purchase.

[Live app](https://crew-checkout.vercel.app/) · [Try the wallet-free demo](https://crew-checkout.vercel.app/#demo/2) · [Watch the walkthrough](judge/CrewCheckout-Demo.mp4) · [Developer SDK](https://crew-checkout.vercel.app/developers) · [Run locally](#run-locally)

**Stellar Testnet only · Mainnet disabled** · [All 11 verified transaction hashes](#stellar-testnet-proof) · [Inspect a two-wallet payment](https://stellar.expert/explorer/testnet/tx/27881f2405a4286dc846945b92121095b5e41bdff89560801ee8129a2b019bd8)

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

| Friend | What they approve | What the host receives |
| --- | --- | ---: |
| You | 100 USDC from your wallet | 100 USDC |
| Ada | XLM up to her chosen limit | 100 USDC |
| Tobi | 40 USDC plus enough XLM to cover the remaining 60 | 100 USDC |
| **One Stellar transaction** | **Three independent approvals** | **300 USDC** |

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

## What we built

| Feature | What it does | Explore |
| --- | --- | --- |
| Atomic multi-wallet checkout | Accept one payer or split equally or by custom amounts across two to five wallets. | [Settlement proof](#stellar-testnet-proof) |
| Personal payment links | Pay a third party together or collect contributions into the organizer’s wallet. | [Create a split](https://crew-checkout.vercel.app/sandbox#split) |
| Merchant dashboard | Create orders, track confirmed USDC totals and record delivery. | [Create an order](https://crew-checkout.vercel.app/sandbox#create) |
| Tickets and admission | Publish up to five tiers, manage capacity, recover tickets and check in each guest once. | [Create an event](https://crew-checkout.vercel.app/sandbox#tickets) · [Check in](https://crew-checkout.vercel.app/sandbox#checkin) |
| Node.js SDK and API | Create orders from a server and verify payment before fulfillment. | [Integration guide](https://crew-checkout.vercel.app/developers) |
| Embeddable ticket button | Connect a static website to a hosted event listing. | [Generate HTML](https://crew-checkout.vercel.app/developers#events) |
| Universal Payment Routing | Combine two or three supported assets for one share, with a spending cap per conversion. | [See the operations](#two-wallets-three-operations-one-payment) |
| Smart Refunds | Return full or partial merchant payments proportionally to original wallets. | [Refund evidence](#smart-refunds-on-the-same-10-usdc-purchase) |
| Passkey wallets | Create a wallet on a compatible device, check balances and send or receive test assets. | [Wallet](https://crew-checkout.vercel.app/sandbox#wallet) |
| Varial | Connect an existing desktop extension wallet on Stellar Testnet. | [Sandbox](https://crew-checkout.vercel.app/sandbox) |
| Payment recovery and receipts | Reconcile pending submissions and revisit payment history. | [My activity](https://crew-checkout.vercel.app/sandbox#activity) |
| Wallet-free demo | Try the merchant, group leader and payer roles on one device. | [Try demo](https://crew-checkout.vercel.app/#demo/2) |

## Try it in the browser

[Watch the captioned walkthrough](judge/CrewCheckout-Demo.mp4) · [Original demo on X](https://x.com/crewcheckout/status/2137673386616603045) · [Judge guide](judge/README.md)

Open the [guided demo](https://crew-checkout.vercel.app/#demo/2). It simulates a smaller 10 USDC order on one device. No wallet or funds are required.

1. Open the merchant link as the customer. Split the order into 4 USDC for Ada and 6 USDC for Tobi.
2. Join as Ada with USDC. In Tobi’s invitation, choose **Simulate a price above my limit**. His 4 XLM cap blocks the payment. Choose **Refresh quote** and join within the limit.
3. Start signing. Sign as Ada and check that the seller is still waiting. Sign as Tobi to see the full receipt. Delivery is a separate merchant action.

**Joining moves no funds and reserves no balance.** In the [sandbox](https://crew-checkout.vercel.app/sandbox), use distinct Testnet wallets. The group leader sends a private link or QR code to each payer. Keep the leader link private. A name labels a share. A wallet signature proves control.

The weekend is an illustrative story. The walkthrough simulates checkout. The ledger records below come from separate Stellar Testnet runs.

## Stellar Testnet proof

CrewCheckout uses **classic Stellar transactions with multiple source accounts**. The checkout requires no custom contract, so the transaction hashes below are the evidence of settlement and rollback. Click a hash to open Stellar Expert or use Horizon to inspect the network record.

**Verified on 31 December 2026.** All 11 hashes were recomputed from the transaction envelopes using the Stellar Testnet network passphrase and matched against Horizon. Ten transactions succeeded. One failed by design. The example below uses 10 test USDC.

### Two wallets. Three operations. One payment.

**What if Ada has enough money, but it’s spread across two assets?**

In a verified 10 USDC Testnet checkout, Ada’s share was 5 USDC. She paid 2 USDC directly and covered the remaining 3 with XLM. Tobi covered his entire 5 with XLM. The seller received USDC throughout.

| Wallet | What left the wallet for the purchase | What reached the seller |
| --- | --- | ---: |
| A | 2 USDC | 2 USDC |
| A | 2.1848291 XLM | 3 USDC |
| B | 3.6413820 XLM | 5 USDC |
| **Two payers** | **One Stellar transaction** | **10 USDC** |

**Universal Payment Routing** · Ledger 6,531,063 · [Horizon](https://horizon-testnet.stellar.org/transactions/27881f2405a4286dc846945b92121095b5e41bdff89560801ee8129a2b019bd8) · [Operations](https://horizon-testnet.stellar.org/transactions/27881f2405a4286dc846945b92121095b5e41bdff89560801ee8129a2b019bd8/operations)

Compare the source accounts under Operations. One wallet appears twice, the other once. All three operations pay the same destination. Names are illustrative and amounts exclude network fees.

[`27881f2405a4286dc846945b92121095b5e41bdff89560801ee8129a2b019bd8`](https://stellar.expert/explorer/testnet/tx/27881f2405a4286dc846945b92121095b5e41bdff89560801ee8129a2b019bd8)

**Atomic rollback · expected failure** · Ledger 6,373,011 · [Horizon](https://horizon-testnet.stellar.org/transactions/6b832d01fab0114666ca6c3b4fd67ebad5049d4f48ab222ef9abc6037fa036a0) · [Operations](https://horizon-testnet.stellar.org/transactions/6b832d01fab0114666ca6c3b4fd67ebad5049d4f48ab222ef9abc6037fa036a0/operations)

The final conversion exceeded its spending cap. Stellar returned `pathPaymentStrictReceiveOverSendmax`. All three contributions rolled back. The recipient received zero and the network charged 300 stroops. This separate failure test used CREWUSD.

[`6b832d01fab0114666ca6c3b4fd67ebad5049d4f48ab222ef9abc6037fa036a0`](https://stellar.expert/explorer/testnet/tx/6b832d01fab0114666ca6c3b4fd67ebad5049d4f48ab222ef9abc6037fa036a0)

### Smart Refunds on the same 10 USDC purchase

**Partial refund** · Ledger 6,531,065 · [Horizon](https://horizon-testnet.stellar.org/transactions/4e4b39479c003835e9326af4f2ab7c695e59d439d65712db669dbc674a81be5d) · [Operations](https://horizon-testnet.stellar.org/transactions/4e4b39479c003835e9326af4f2ab7c695e59d439d65712db669dbc674a81be5d/operations)

The merchant returned 2 USDC. Each original wallet received 1 USDC, including the wallet that paid entirely in XLM.

[`4e4b39479c003835e9326af4f2ab7c695e59d439d65712db669dbc674a81be5d`](https://stellar.expert/explorer/testnet/tx/4e4b39479c003835e9326af4f2ab7c695e59d439d65712db669dbc674a81be5d)

**Remaining balance refunded** · Ledger 6,531,067 · [Horizon](https://horizon-testnet.stellar.org/transactions/b2b3fb2f5a75422de2e5f6a5a836c3caa889c7b7ed6e1e32bf9a4c842285b189) · [Operations](https://horizon-testnet.stellar.org/transactions/b2b3fb2f5a75422de2e5f6a5a836c3caa889c7b7ed6e1e32bf9a4c842285b189/operations)

The merchant returned another 8 USDC, split 4 and 4. Together the two refunds returned the full purchase amount to the original payers.

[`b2b3fb2f5a75422de2e5f6a5a836c3caa889c7b7ed6e1e32bf9a4c842285b189`](https://stellar.expert/explorer/testnet/tx/b2b3fb2f5a75422de2e5f6a5a836c3caa889c7b7ed6e1e32bf9a4c842285b189)

### Ticketing, personal links and SDK checkouts

The [browser run records](docs/checkout-runs.json) identify which checkout created each payment. Stellar records the wallets, amounts and outcome. Admission and delivery are tracked in the app.

**Solo ticket** · Ledger 6,531,057 · [Horizon](https://horizon-testnet.stellar.org/transactions/e2cfcf3a9f5c5d0c3cfada2394de601fb6e499d571e191c9c2f65b5daa7ad4f6) · [Operations](https://horizon-testnet.stellar.org/transactions/e2cfcf3a9f5c5d0c3cfada2394de601fb6e499d571e191c9c2f65b5daa7ad4f6/operations)

One wallet spent 7.2827627 XLM for a 10 USDC ticket.

[`e2cfcf3a9f5c5d0c3cfada2394de601fb6e499d571e191c9c2f65b5daa7ad4f6`](https://stellar.expert/explorer/testnet/tx/e2cfcf3a9f5c5d0c3cfada2394de601fb6e499d571e191c9c2f65b5daa7ad4f6)

**Split ticket** · Ledger 6,531,150 · [Horizon](https://horizon-testnet.stellar.org/transactions/bce09d17f408da028d2955fe50fdcc6f3b3eef1c31501cfb4cd949fdee415fa3) · [Operations](https://horizon-testnet.stellar.org/transactions/bce09d17f408da028d2955fe50fdcc6f3b3eef1c31501cfb4cd949fdee415fa3/operations)

Two wallets funded one 10 USDC admission.

[`bce09d17f408da028d2955fe50fdcc6f3b3eef1c31501cfb4cd949fdee415fa3`](https://stellar.expert/explorer/testnet/tx/bce09d17f408da028d2955fe50fdcc6f3b3eef1c31501cfb4cd949fdee415fa3)

**Personal link · pay someone together** · Ledger 6,531,150 · [Horizon](https://horizon-testnet.stellar.org/transactions/2c337baec900b5723e84cce27d1a652d0eb9612496787aecbb33ccfb8527e96c) · [Operations](https://horizon-testnet.stellar.org/transactions/2c337baec900b5723e84cce27d1a652d0eb9612496787aecbb33ccfb8527e96c/operations)

Two wallets sent a combined 10 USDC directly to a third wallet.

[`2c337baec900b5723e84cce27d1a652d0eb9612496787aecbb33ccfb8527e96c`](https://stellar.expert/explorer/testnet/tx/2c337baec900b5723e84cce27d1a652d0eb9612496787aecbb33ccfb8527e96c)

**Personal link · collect contributions** · Ledger 6,531,064 · [Horizon](https://horizon-testnet.stellar.org/transactions/4f3dbe31a5b297e7476c6fe12f083338ae1f1d8113f5f89dbc1e9da9de99d03c) · [Operations](https://horizon-testnet.stellar.org/transactions/4f3dbe31a5b297e7476c6fe12f083338ae1f1d8113f5f89dbc1e9da9de99d03c/operations)

Two contributors paid 10 USDC in total to the organizer’s wallet.

[`4f3dbe31a5b297e7476c6fe12f083338ae1f1d8113f5f89dbc1e9da9de99d03c`](https://stellar.expert/explorer/testnet/tx/4f3dbe31a5b297e7476c6fe12f083338ae1f1d8113f5f89dbc1e9da9de99d03c)

**Node.js SDK checkout** · Ledger 6,531,053 · [Horizon](https://horizon-testnet.stellar.org/transactions/459465712c5361e5a09c0a647930d7aebc0b2824a876e778a9a914f900b6c3ea) · [Operations](https://horizon-testnet.stellar.org/transactions/459465712c5361e5a09c0a647930d7aebc0b2824a876e778a9a914f900b6c3ea/operations)

A server-created order settled for 10 USDC from two wallets in three operations.

[`459465712c5361e5a09c0a647930d7aebc0b2824a876e778a9a914f900b6c3ea`](https://stellar.expert/explorer/testnet/tx/459465712c5361e5a09c0a647930d7aebc0b2824a876e778a9a914f900b6c3ea)

### Two earlier mixed-asset settlements

**USDC and XLM payment** · Ledger 6,494,720 · [Horizon](https://horizon-testnet.stellar.org/transactions/182f8315e4edb3324421146ab8c7b0009da34efbdc8ed6238e52366161ce85d0) · [Operations](https://horizon-testnet.stellar.org/transactions/182f8315e4edb3324421146ab8c7b0009da34efbdc8ed6238e52366161ce85d0/operations)

One wallet sent 4 USDC. Another spent 3.7937724 XLM to deliver the remaining 6 USDC.

[`182f8315e4edb3324421146ab8c7b0009da34efbdc8ed6238e52366161ce85d0`](https://stellar.expert/explorer/testnet/tx/182f8315e4edb3324421146ab8c7b0009da34efbdc8ed6238e52366161ce85d0)

**Archived browser checkout** · Ledger 6,399,099 · [Horizon](https://horizon-testnet.stellar.org/transactions/c56a8dacb1272faaf8fac019422f0152058fc1bfdcc4c8c1f714feaef86757e4) · [Operations](https://horizon-testnet.stellar.org/transactions/c56a8dacb1272faaf8fac019422f0152058fc1bfdcc4c8c1f714feaef86757e4/operations)

A 4 USDC payment and 2.8825897 XLM converted to 6 USDC settled together. See the [recorded run](docs/filmed-run.json).

[`c56a8dacb1272faaf8fac019422f0152058fc1bfdcc4c8c1f714feaef86757e4`](https://stellar.expert/explorer/testnet/tx/c56a8dacb1272faaf8fac019422f0152058fc1bfdcc4c8c1f714feaef86757e4)

[Payment, rollback and refund records](docs/testnet-proof.json) · [Checkout runs](docs/checkout-runs.json)

## Using CrewCheckout

### Personal links

**Pay someone together** supports two to five payers, including the organizer if they choose. Confirm the recipient’s address independently. The wallet must accept the full test USDC amount without a memo. **Collect contributions** accepts one to five other payers. The organizer receives the money and cannot pay into the same collection.

Reopen [My splits](https://crew-checkout.vercel.app/sandbox#splits) with the organizer wallet to resume or cancel. Cancellation cannot invalidate existing signatures. Wait for pending transactions to resolve before replacing an order. Personal links have no in-app refund.

### Merchant checkout

Every role sees only the controls and information needed for its step. **Joining** proves wallet ownership and reserves your spot in the split—no funds move. **Signing** authorizes the frozen Stellar transaction once everyone has joined.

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

## Developer SDK and ticket buttons

**Keep your storefront. Add a way to pay together.** A club can start with a single HTML link. A booking platform can keep its cart, pricing and order database.

- **For a website with no backend**, paste a public event link into the [ticket button generator](https://crew-checkout.vercel.app/developers#events). Copy the generated HTML into the event page. Buyers choose their tickets on CrewCheckout.
- **For a store with a backend**, use the [Node.js SDK](public/sdk/crewcheckout.mjs) and optional [TypeScript declarations](public/sdk/crewcheckout.d.mts). Your server sets the price and reference. CrewCheckout handles private invitations, wallet approvals and settlement. Your store decides when to fulfill the order.

![The developer guide offers a server integration and a ticket button](docs/screenshots/developer-guide.png)

<details>
<summary>See the Node.js integration and fulfillment check</summary>

### Create a checkout from your server

Download the SDK, [generate a Testnet key](https://crew-checkout.vercel.app/sandbox#developer) with the receiving wallet and keep the key on your server. The standalone SDK runs on Node.js 22+ without runtime dependencies.

```js
import { createCrewCheckout } from './crewcheckout.mjs'

const crew = createCrewCheckout({
  origin: 'https://crew-checkout.vercel.app',
  apiKey: process.env.CREW_TEST_KEY,
})

const order = await crew.createCheckout({
  reference: 'LAG-1042',
  seller: 'Coastline Stays',
  title: 'Weekend in Lagos',
  total: '300.00',
  minutes: 30,
})
```

Save the returned ID, reference, merchant address and normalized total against your purchase. Send only the buyer to `order.url` when present. Retrying the same reference and terms returns the same order. Changed terms return a conflict.

### Verify before handing over the keys

```js
// In a later server request, load saved from your own database.
const payment = await crew.getPayment(saved.reference)
if (payment.canFulfill &&
    payment.id === saved.id &&
    payment.total === saved.total &&
    payment.merchant === saved.merchant) {
  await fulfillOnce(saved.id, payment.hash)
}
```

Implement `fulfillOnce` in your store with a unique record per purchase. A redirect or screenshot cannot verify payment. Poll for status from your server and back off on failures. Keys expire after seven days and can be rotated or revoked. A checkout key cannot sign a payment or issue a refund.

</details>

[Integration guide](docs/PRODUCT.md) · [SDK checkout on Testnet](https://stellar.expert/explorer/testnet/tx/459465712c5361e5a09c0a647930d7aebc0b2824a876e778a9a914f900b6c3ea) · [SDK tests](tests/sdk.test.mjs)

## Universal Payment Routing

**Combine assets** supports two or three assets for one share. Stellar’s `pathPaymentStrictReceive` fixes the USDC output and caps the input with `sendMax`. The buyer reviews the route and maximum spend before signing. A quote does not reserve liquidity. Only supported assets with an available route can convert.

## Smart Refunds

The merchant opens the paid order, chooses a full or partial refund and reviews each destination before signing. CrewCheckout calculates the proportional amounts and returns USDC to the original payer wallets. The group leader never has to redistribute the refund.

Refunds are new merchant-authorized transactions. Each wallet needs an authorized USDC trustline with enough room, including buyers who originally paid in XLM.

## Wallets and recovery

Create a passkey wallet on a compatible device or connect the Varial desktop extension. The built-in wallet supports receiving by address or QR code, checking balances and payment history, and sending assets with an optional memo. Each payer needs a distinct wallet. [My activity](https://crew-checkout.vercel.app/sandbox#activity) lets buyers revisit their own receipts.

## Why Stellar

Each payment operation can have a different source account. CrewCheckout builds one transaction with a common deadline, collects signatures over the same transaction body and submits it to Stellar. Direct USDC payments and `pathPaymentStrictReceive` operations can coexist. The latter fixes the USDC output while `sendMax` limits the buyer’s input. Conversion depends on available liquidity.

Stellar applies all operations together. CrewCheckout never pools contributions or takes custody. No custom escrow contract is required. If submission times out, the coordinator checks the original hash before allowing replacement or fulfillment. A signed envelope can remain valid until expiry.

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

| Layer | Implementation |
| --- | --- |
| Checkout | Next.js, React, TypeScript, passkeys and Varial |
| Coordination | Node.js, wallet challenges, private invitations, versioned orders and pending submission recovery |
| Settlement | Stellar SDK, Horizon, payment and strict-receive path operations |
| Storage | PostgreSQL on Neon for Vercel, SQLite locally, separate Cloudflare D1 fallback |

**Boundaries.** A wallet proof does not verify the seller’s reputation. Check the receiving address and terms. Signing has a deadline of up to five minutes, bounded by order expiry. A pending result can outlive the checkout timer. Wait for reconciliation before delivering or retrying. Keep private links and API keys out of public posts.

## How group payments compare

| Question | Pay upfront and settle later | Send separate transfers | CrewCheckout group order |
| --- | --- | --- | --- |
| Who covers the full amount upfront? | One buyer | Nobody | Nobody |
| What does the seller reconcile? | One payment | A transfer per person | One transaction for the full order |
| What if one person drops out? | The buyer may be left covering the gap | Earlier transfers may need refunds | An incomplete group cannot settle |
| What if a payer has the wrong asset? | Arrange repayment separately | Agree on an asset or swap first | Convert supported assets within the approved limit |

## Run locally

Use Node.js 24.2+ and npm 11+. No hosted credentials are needed for local SQLite.

```sh
git clone https://github.com/lagoke10/crewcheckout.git
cd crewcheckout
npm ci
npm run dev
```

Open [localhost](http://localhost:3000) and choose **Try demo**. To test wallets, open [the sandbox](http://localhost:3000/sandbox). Use a compatible passkey device or Varial on desktop. Each recipient needs an authorized test USDC trustline with enough capacity. The fee payer also needs test XLM.

```sh
node --test tests/*.test.mjs wallet/*.test.mjs
npm run test:edge
npm run build
```

**Release scope** — Stellar Testnet only. Mainnet is disabled. Automated browser checks used independent SDK signers. Physical cross-device wallet testing and an independent security review remain open. Regular payment links do not reserve external inventory or guarantee delivery.

[Product and SDK instructions](docs/PRODUCT.md) · [Architecture](docs/ARCHITECTURE.md) · [Security notes](docs/SECURITY.md) · [Vercel and Neon](docs/VERCEL.md) · [Judge guide](judge/README.md) · [MIT license](LICENSE)

<details>
<summary>Reproduce a Testnet checkout with disposable SDK signers</summary>

With a local sandbox running on port 3000, run the command below in a second terminal. The test uses Friendbot, Chromium and an available XLM to test USDC route.

```sh
CHROME_PATH=/path/to/chromium node scripts/combined-testnet.mjs 3000 ticket
```

Replace `ticket` with `ticket-solo`, `personal`, `collection`, `sdk` or `merchant` for the other flows. [See setup and migration notes](docs/PRODUCT.md).

</details>

## What comes next

The ticketing flow, personal links, payment routing, merchant refunds and server SDK are available on Testnet today. The next validation steps are independent device trials and a merchant pilot. Webhooks remain future work. Store integrations currently poll for status.

[Stellar Hacks Full Orbit](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail) · [CrewCheckout on X](https://x.com/crewcheckout)
