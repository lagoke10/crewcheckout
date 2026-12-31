import { ArrowRight, Code2, Play, Store, Ticket, UsersRound } from 'lucide-react'
import { Logo, Records } from './ui'
import './sandbox.css'

export function SandboxHome() {
  return (
    <div className="lab">
      <header>
        <a href="/">
          <Logo />
        </a>
        <div className="labNav">
          <a href="/start">Choose mode</a>
          <a href="#activity">My activity</a>
          <a href="#wallet">Wallet</a>
          <a href="/mainnet">Mainnet</a>
        </div>
      </header>
      <main>
        <small>Stellar Testnet · Free test funds</small>
        <h1>Stellar Testnet</h1>
        <p>
          Real Testnet transactions with Passkey or Varial wallets. Pick what you
          want to test.
        </p>
        <div className="labChoices labFour">
          <section>
            <Store aria-hidden="true" />
            <h2>Merchant checkout</h2>
            <p>
              Create a payment link, accept split payments in USDC, and issue
              proportional refunds.
            </p>
            <a className="primary" href="#setup">
              Create payment link <ArrowRight />
            </a>
            <a href="#overview">Manage payments →</a>
          </section>
          <section>
            <UsersRound aria-hidden="true" />
            <h2>Split with friends</h2>
            <p>
              Pay a third-party wallet together or collect contributions into
              your own wallet.
            </p>
            <a className="primary" href="#split">
              Split a payment <ArrowRight />
            </a>
            <a href="#splits">My splits →</a>
          </section>
          <section>
            <Ticket aria-hidden="true" />
            <h2>Event tickets</h2>
            <p>
              Publish ticket tiers, let buyers split one admission, and check in
              with a private code.
            </p>
            <a className="primary" href="#tickets">
              Sell tickets <ArrowRight />
            </a>
            <div className="labSubLinks">
              <a href="#events">Browse events →</a>
              <a href="#checkin">Check in guests →</a>
            </div>
          </section>
          <section>
            <Code2 aria-hidden="true" />
            <h2>Developer SDK</h2>
            <p>
              Generate a 7-day server API key or copy an embeddable ticket
              button for your site.
            </p>
            <a className="primary" href="/developers">
              Developer guide <ArrowRight />
            </a>
            <a href="#developer">Manage API key →</a>
          </section>
        </div>
        <div className="labDemoStrip" role="region" aria-label="Interactive demo">
          <div>
            <strong>
              <Play aria-hidden="true" /> No wallet? Try the simulation demo
            </strong>
            <p>
              Offline browser preview — no wallet, no blockchain transaction.
            </p>
          </div>
          <div className="labDemoLinks">
            <a href="#demo/2">Checkout demo →</a>
            <a href="#demo/ticket">Ticket demo →</a>
            <a href="#demo/personal">Personal split demo →</a>
          </div>
        </div>
        <details>
          <summary>Reference: recorded Testnet proof transactions</summary>
          <Records />
        </details>
      </main>
    </div>
  )
}
