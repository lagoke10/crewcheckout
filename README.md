# CrewCheckout

### One order. Everyone pays.

**Split a purchase before anyone pays upfront.** Friends pay from separate wallets. The seller receives one complete USDC payment on Stellar. Start with a personal link, sell tickets with built-in check-in, or add group payments to your store with the Node.js SDK.

[Live app](https://crew-checkout.vercel.app/) · [Try the wallet-free demo](https://crew-checkout.vercel.app/#demo/2) · [Watch the 1:43 walkthrough](judge/CrewCheckout-Demo.mp4) · [Developer SDK](https://crew-checkout.vercel.app/developers) · [Testnet proof](https://horizon-testnet.stellar.org/transactions/27881f2405a4286dc846945b92121095b5e41bdff89560801ee8129a2b019bd8/operations)

## Three friends can afford the apartment. None of them can book it.

Ada, Tobi and Zainab find a weekend apartment in Lagos for 300 USDC. Each has their 100 ready. The host sends a checkout link that asks one person for all 300.

**Where is Ada supposed to find the other 200?**

Put yourself in the host’s shoes. Ada and Tobi send 100 each. Zainab drops out. Do you turn down another booking while you wait, or send two refunds and start again?

An expense tracker can tell Ada who owes her money after she pays. **CrewCheckout changes who can pay at checkout.** The host sets one price. Each friend approves a share from their own wallet. All three transfers settle together or none do.

![Illustrative weekend booking in Lagos with three equal shares](docs/screenshots/landing-hero.png)

## What can you do with CrewCheckout?

| Start here | What you can do |
| --- | --- |
| [Sell event tickets](https://crew-checkout.vercel.app/sandbox#tickets) | Publish ticket types and capacity, offer solo or group payment, and check guests in with a private code. |
| [Add checkout to an existing store](https://crew-checkout.vercel.app/developers) | Generate a ticket button for a website or use the Node.js SDK to create orders and verify payment before delivery. |
| [Split a payment with friends](https://crew-checkout.vercel.app/sandbox#split) | Pay another Stellar wallet together or collect contributions yourself. The seller needs no CrewCheckout account. |
| [Accept a group order](https://crew-checkout.vercel.app/sandbox#create) | Set one USDC price, let buyers combine supported assets, track the result and refund each wallet its share if plans change. |

**Stellar Testnet only.** Use the simulation without a wallet or open the [sandbox](https://crew-checkout.vercel.app/sandbox) with a passkey wallet or Varial. Test assets have no monetary value. Mainnet is disabled.

![Four ways to start on the CrewCheckout homepage](docs/screenshots/get-started.png)

## Sell tickets from the event page to the door

Imagine a Lagos club selling regular, VIP and backstage tickets. The organizer needs to know how many places are left and whether the person at the door has already entered. A payment screenshot answers neither question.

With CrewCheckout, the organizer publishes **one public event link**. Buyers can see the available tiers and prices before connecting a wallet.

| Organizer | Buyer | At the door |
| --- | --- | --- |
| Set the venue, local start time, sales deadline, prices and capacity for up to five ticket types. | Choose an available tier, hold one ticket for 15 minutes, then pay alone or split the cost with friends. | The buyer shows the reference and private admission code. The organizer verifies the ticket and checks it in once. |

![Buyer selecting a VIP ticket in the app using a sample Lagos event](docs/screenshots/ticket-tiers.png)

**Splitting the price does not multiply the ticket.** If three friends contribute to one VIP ticket, the group buys one admission. The reserving wallet can reopen the event and choose **Find my tickets**. A second check-in or a fully refunded ticket is rejected.

[Publish an event](https://crew-checkout.vercel.app/sandbox#tickets) · [Check in guests](https://crew-checkout.vercel.app/sandbox#checkin) · [Solo ticket payment](https://stellar.expert/explorer/testnet/tx/e2cfcf3a9f5c5d0c3cfada2394de601fb6e499d571e191c9c2f65b5daa7ad4f6) · [Split ticket payment](https://stellar.expert/explorer/testnet/tx/bce09d17f408da028d2955fe50fdcc6f3b3eef1c31501cfb4cd949fdee415fa3)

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

## Personal payment links

Dinner is over. The restaurant accepts Stellar USDC and gives you its receiving address. Nobody at the table wants to collect money in their own wallet or keep track of who has paid.

**Pay someone together** lets an organizer enter the recipient’s address, set the total and send private shares to two to five payers. The organizer can join too. The restaurant receives the payment directly. Confirm the recipient independently and use a wallet that accepts test USDC without a memo.

**Collect contributions** serves a different situation. If Ada already covered dinner, she can request only what her friends owe. One to five other people pay her wallet. Ada leaves her own share out.

![Collecting 60 USDC for dinner using a sample personal payment link](docs/screenshots/personal-collection.png)

Reopen [My splits](https://crew-checkout.vercel.app/sandbox#splits) with the organizer wallet to resume or stop collection. Personal links have no in-app refund. An organizer cannot reverse a payment sent to someone else.

[Create a personal link](https://crew-checkout.vercel.app/sandbox#split) · [Direct split on Testnet](https://stellar.expert/explorer/testnet/tx/2c337baec900b5723e84cce27d1a652d0eb9612496787aecbb33ccfb8527e96c) · [Collection on Testnet](https://stellar.expert/explorer/testnet/tx/4f3dbe31a5b297e7476c6fe12f083338ae1f1d8113f5f89dbc1e9da9de99d03c)

## Universal Payment Routing

**What if Ada has enough money, but it’s spread across two assets?**

In a verified 10 USDC Testnet checkout, Ada’s share was 5 USDC. She paid 2 USDC directly and covered the remaining 3 with XLM. Tobi covered his entire 5 with XLM. The seller received USDC throughout.

| Wallet | What left the wallet for the purchase | What reached the seller |
| --- | --- | ---: |
| A | 2 USDC | 2 USDC |
| A | 2.1848291 XLM | 3 USDC |
| B | 3.6413820 XLM | 5 USDC |
| **Two payers** | **One Stellar transaction** | **10 USDC** |

[Inspect the three operations](https://horizon-testnet.stellar.org/transactions/27881f2405a4286dc846945b92121095b5e41bdff89560801ee8129a2b019bd8/operations). The table excludes the network fee. Names in the example are illustrative.

**Combine assets** supports two or three assets for one share. Stellar’s `pathPaymentStrictReceive` fixes the USDC output and caps the input with `sendMax`. The buyer reviews the route and maximum spend before signing. A quote does not reserve liquidity. Only supported assets with an available route can convert.

## Smart Refunds

**The event is cancelled. Who gets the money back?**

The merchant opens the paid order, chooses a full or partial refund and reviews each destination before signing. CrewCheckout calculates the proportional amounts and returns USDC to the original payer wallets. The group leader never has to redistribute the refund.

For the same 10 USDC order above, the merchant approved a [2 USDC refund](https://horizon-testnet.stellar.org/transactions/4e4b39479c003835e9326af4f2ab7c695e59d439d65712db669dbc674a81be5d/operations). Each wallet received 1 USDC. A [second refund for the remaining 8](https://horizon-testnet.stellar.org/transactions/b2b3fb2f5a75422de2e5f6a5a836c3caa889c7b7ed6e1e32bf9a4c842285b189/operations) returned another 4 to each wallet.

Refunds are new merchant-authorized transactions. Each wallet needs an authorized USDC trustline with enough room, including buyers who originally paid in XLM.

## How a merchant order works

Each private invitation belongs to a share. Names help the group recognize each other. A signed wallet message proves who controls the wallet for that share. Joining neither moves nor locks funds.

### 1. Merchant
1. Connect Varial or create a Passkey wallet.
2. Enter what you are selling, the USDC total, and the expiry window.
3. Generate and share one private checkout link with your customer.
4. Wait for verified on-chain settlement, then record delivery. A regular payment link does not reserve inventory or issue a ticket.

### 2. Group Leader
1. Open the merchant's link and choose **Pay in full** or **Split with friends**.
2. Assign equal or custom shares (2–5 people) and indicate whether you are paying too.
3. Share each friend's individual private link or QR code.
4. Once everyone has joined, click **Start signing** (available directly on your payment screen if you are also paying).

<details>
<summary>See the invitation screen</summary>

![Group Leader Split & Private Invitations](docs/screenshots/group-split-invites.png)

</details>

### 3. Participant
1. Open your private invitation and review the merchant, order total, and your share.
2. Choose a supported payment asset (USDC, XLM, or another supported Stellar asset with available liquidity) and set your spending limit if converting.
3. Connect your wallet and **Join checkout** (no funds move yet).
4. When signing opens, review the exact transaction details, approve with your wallet, and receive your personal receipt.

<details>
<summary>See the payer, signing and receipt screens</summary>

![Participant Checkout Paying in XLM](docs/screenshots/participant-checkout-xlm.png)

![Ready for Signatures — Start Signing](docs/screenshots/group-ready-to-sign.png)

![Merchant Payment Received & Delivery Control](docs/screenshots/merchant-payment-received.png)

![Buyer Payment Confirmed & Receipt](docs/screenshots/buyer-receipt-confirmed.png)

</details>

### Wallets and recovery

Create a passkey wallet on a compatible device or connect the Varial desktop extension. The built-in wallet supports receiving by address or QR code, checking balances and payment history, and sending assets with an optional memo. Each payer needs a distinct wallet. [My activity](https://crew-checkout.vercel.app/sandbox#activity) lets buyers revisit their own receipts.

## How the alternatives compare

| Question | Pay upfront and settle later | Send separate transfers | CrewCheckout group order |
| --- | --- | --- | --- |
| Who covers the full amount upfront? | One buyer | Nobody | Nobody |
| What does the seller reconcile? | One payment | A transfer per person | One transaction for the full order |
| What if one person drops out? | The buyer may be left covering the gap | Earlier transfers may need refunds | An incomplete group cannot settle |
| What if a payer has the wrong asset? | Arrange repayment separately | Agree on an asset or swap first | Convert supported assets within the approved limit |

## Judge walkthrough

[Watch the captioned walkthrough](judge/CrewCheckout-Demo.mp4) · [Original demo on X](https://x.com/crewcheckout/status/2137673386616603045) · [Judge guide](judge/README.md)

Open the [guided demo](https://crew-checkout.vercel.app/#demo/2). It simulates a smaller 10 USDC order on one device. No wallet or funds are required.

1. Open the merchant link as the customer. Split the order into 4 USDC for Ada and 6 USDC for Tobi.
2. Join as Ada with USDC. In Tobi’s invitation, choose **Simulate a price above my limit**. His 4 XLM cap blocks the payment. Choose **Refresh quote** and join within the limit.
3. Start signing. Sign as Ada and check that the seller is still waiting. Sign as Tobi to see the full receipt. Delivery is a separate merchant action.

**Joining moves no funds and reserves no balance.** In the [sandbox](https://crew-checkout.vercel.app/sandbox), use distinct Testnet wallets. The group leader sends a private link or QR code to each payer. Keep the leader link private. A name labels a share. A wallet signature proves control.

## Why Stellar

Each payment operation can have a different source account. CrewCheckout builds one transaction with a common deadline, collects signatures over the same transaction body and submits it to Stellar. Direct USDC payments and `pathPaymentStrictReceive` operations can coexist. The latter fixes the USDC output while `sendMax` limits the buyer’s input. Conversion depends on available liquidity.

Stellar applies all operations together. CrewCheckout never pools contributions or takes custody. No custom escrow contract is required. If submission times out, the coordinator checks the original hash before allowing replacement or fulfillment. A signed envelope can remain valid until expiry.

### What if the last operation fails?

In [ledger 6,373,011](https://horizon-testnet.stellar.org/transactions/6b832d01fab0114666ca6c3b4fd67ebad5049d4f48ab222ef9abc6037fa036a0), the final conversion exceeded the authorized maximum. The entire transaction failed. The seller received zero. Stellar still charged a 300-stroop network fee. This is a separate on-chain failure test from the demo’s blocked quote.

[Recorded payment, failure and refund results](docs/testnet-proof.json) · [Independent checkout runs](docs/checkout-runs.json)

The ledger proves transaction outcomes. The SDK, personal payment and ticket labels describe the browser flows used to produce them. Check-in and delivery are application records.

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

## Run locally

Use Node.js 24.2+ and npm 11+. No hosted credentials are needed for local SQLite.

```sh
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
