# Review CrewCheckout

[Try the demo](https://crew-checkout.vercel.app/#demo/2) · [Watch the 1:43 walkthrough](CrewCheckout-Demo.mp4) · [Read captions](CrewCheckout-Demo.srt) · [Inspect ledger results](../docs/testnet-proof.json)

## What to check in two minutes

1. In the simulation, split the 10 USDC example between Ada and Tobi. Join as Ada. In Tobi’s invitation, simulate a price above his limit. His join button should be unavailable until he refreshes the quote or raises his limit.
2. After both join, start signing. Ada’s signature alone leaves the order unpaid. Add Tobi’s signature to see the receipt. All steps in this demo are simulated.
3. In the [separate Testnet payment](https://horizon-testnet.stellar.org/transactions/27881f2405a4286dc846945b92121095b5e41bdff89560801ee8129a2b019bd8/operations), compare the three amounts and the source and destination accounts. In the [failed run](https://horizon-testnet.stellar.org/transactions/6b832d01fab0114666ca6c3b4fd67ebad5049d4f48ab222ef9abc6037fa036a0), check that successful is false. A failed transaction’s listed operations describe attempts, not settled transfers.

## Video chapters

- 00:00 — Three friends in Lagos
- 00:11 — Wallet-free checkout and private invitations
- 00:32 — Spending limit and recovery
- 00:42 — Signing and the merchant receipt
- 01:01 — Separate Testnet payment, rollback and refunds
- 01:22 — Personal links, tickets and developer tools

The film uses edited app captures with captions and graphic summaries of ledger data. SDK test signers ran in separate browser sessions. Physical-device testing remains open. The older HTML files in this directory are historical snapshots. Use the hosted demo for current behavior.

[Reproduce the tests](../docs/PRODUCT.md) · [Architecture](../docs/ARCHITECTURE.md)
