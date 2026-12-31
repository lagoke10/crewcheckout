# How a booking becomes a payment

**Safety rule** • A seller should release one pass only after the exact signed transaction succeeds and its operations match the order. “Everyone joined”, two signatures and a submission response are each insufficient.

```mermaid
flowchart TD
    M["Merchant wallet"] -->|Proof of recipient control| U["React checkout"]
    L["Leader link holder"] -->|Shares and invitations| U
    B["Buyer wallets"] -->|Join proofs and signed copies| U
    U -->|Scoped requests| C["Checkout coordinator"]
    C -->|Unsigned transaction for review| U
    C <-->|Revision and pending claim| S["SQLite, PostgreSQL or D1"]
    C -->|Read balances and quotes| H["Horizon on Stellar testnet"]
    C -->|Combined transaction| N["Stellar network via Horizon"]
    N -->|Ledger result| H
    H -->|Hash and operation evidence| C
    C -->|Verified receipt or review| U
    U -->|Manual handoff| M
```

## Who can do what

| Boundary | Authority | What still needs trust |
| --- | --- | --- |
| Merchant | Proves control of the receiving account, sets one price, terms and booking reference. Records delivery. | A wallet proof cannot validate a business name, stock or a promised refund. |
| Leader | A bearer link permits split management and individual invitations. A leader who pays needs a separate share. | A leaked link can expose control. Use a trusted channel. |
| Buyer | Proves control of one eligible account per share. Reviews the full transaction and signs separately. | Names are labels. A forwarded open invite can go to its first eligible claimant. Restrict it to a known public key when needed. |
| Coordinator | Holds order state and collects signed copies. Can delay or withhold submission. | Protect links, sessions, signed envelopes and storage. A compromised web client can mislead a signer. Check the wallet prompt independently. |
| Stellar | Enforces source authorization, sequence, time bounds and all operations in the transaction. | Balances and liquidity can change before execution. Public ledger data reveals accounts and amounts. |

## From identity to settlement

1. [Identity checks](../service/identity.mjs) and [gateway](../service/gateway.mjs) scope access. A wallet message proves account control for the challenge. It does not pay. [Invitation UI](../app/invites.tsx) handles separate links.
2. [Order rules](../app/core.ts) and [provider](../service/stellar.mjs) check eligibility and exact shares. Allow one payer for a full order or 2–5 distinct payers for a split. The organizer can open an individual payment from the same checkout. The personal token stays in component memory and the original setup link stays in the address bar. Never forward that URL. The payer still needs independent wallet authorization. Quote freshness is 60 seconds. A quote reserves no liquidity. Start signing with at least 90 seconds remaining. Signing lasts up to five minutes, bounded by expiry.
3. The first payer accepts the fee and supplies the transaction sequence. Each payer is the source of one or more operations for their share. A direct payment delivers USDC. A strict-receive payment fixes the USDC output and caps the input asset via `sendMax`. The route depends on the selected asset and available liquidity. Allow only test USDC issued by `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`.
4. [Client consent](../app/consent.ts) and [signature verification](../prototype/signatures.mjs) constrain approval to the reviewed body. XDR is the serialized transaction. Signers receive the same body. Their signed envelopes can differ. A changed amount or destination requires new approval. There is no Soroban deployment or contract administrator.
5. [Storage](../service/store.mjs) protects against competing revisions. A durable pending claim precedes network submission. [Reconciliation](../service/stellar.mjs) checks the original hash, ledger result and payment details. A fee can apply to an included failure. A receipt confirms settlement, while delivery is a separate merchant action.

## When the answer is uncertain

- **Before signing** • Requote or fix the blocked account. An expired quote may prevent starting.
- **Already signed** • Stopping collection cannot recall exported signatures. An envelope with enough valid signatures may still settle within its validity window.
- **Submission timeout** • Keep the original reference. Block delivery and replacement payment. Reconcile by hash. An absent lookup alone proves nothing. After expiry, sufficiently fresh evidence of an unused source sequence can clear an unresolved attempt. An advanced sequence without a matching result can require investigation.
- **Ledger failure** • Verify the failed result. None of that transaction's transfers settle. Fees and sequence may still change. Resolve the original attempt before retrying.

## What changes by checkout type

- **Merchant orders** use one total and a merchant reference. A merchant can initiate a separate full or partial [refund](../service/refunds.mjs) to the original payers in USDC. Receipt verification and delivery are separate steps.
- **Personal links** distinguish the organizer from the destination. A group can pay an external wallet directly or contribute to the organizer. A personal organizer has no authority to refund from another wallet.
- **Event tickets** use [inventory records](../service/ticket-inventory.mjs) to track holds and sales. A hold covers one admission regardless of payer count. Confirmed settlement and the private code are required for check-in. An unresolved submission must be reconciled before releasing its slot.
- **SDK orders** use a scoped Testnet key on the merchant server. The [HTTP adapter](../service/integration-http.mjs) accepts creation and status requests. Match the order ID, reference and total and require `canFulfill`. Enforce one fulfillment per order in the merchant's own database.

## Storage and recovery

The [Next.js deployment](VERCEL.md) runs on Node.js with PostgreSQL. Its [runtime](../postgres/runtime.mjs) supports scheduled and visit-assisted reconciliation. A visit-assisted installation can need a visit to resume work. Local development uses SQLite with a separate installation key. Back up the database and key together. The optional Cloudflare Worker uses its own D1 database and migrations. Never mix credentials, links or pending orders between installations.

See the [product guide](PRODUCT.md) and [recorded Testnet results](testnet-proof.json). Testnet signers and a simulated demo do not establish Mainnet readiness.
