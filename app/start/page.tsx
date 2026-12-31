import { ArrowRight, FlaskConical, ShieldCheck, Play } from 'lucide-react'
import {
  canUseMainnet,
  canUseTestnet,
  sandboxUrl,
} from '../../service/deployment.mjs'
import { Logo } from '../ui'
import './start.css'

export const dynamic = 'force-dynamic'

export default function StartPage() {
  const mainnetLive = canUseMainnet()
  const sandboxHref = canUseTestnet() ? '/sandbox' : sandboxUrl() || '/sandbox'

  return (
    <div className="startPage">
      <header className="startHeader">
        <a href="/" aria-label="CrewCheckout home">
          <Logo />
        </a>
        <nav aria-label="Onboarding navigation">
          <a href="/#steps">How it works</a>
          <a href="/#stellar">Why Stellar</a>
          <a href={sandboxHref}>Sandbox</a>
          <a href="/mainnet">Mainnet</a>
        </nav>
      </header>
      <main className="startMain">
        <span className="startEyebrow">Choose your environment</span>
        <h1>How would you like to start?</h1>
        <p className="startLead">
          Stellar Mainnet and Testnet Sandbox use separate wallets, USDC
          issuers, and databases so real funds and test funds never mix.
        </p>

        <div className="modeGrid">
          <section className="modeCard sandboxCard">
            <div className="modeTop">
              <FlaskConical aria-hidden="true" />
              <span className="pillSandbox">Testnet Sandbox · Free</span>
            </div>
            <h2>Testnet Sandbox</h2>
            <p>
              Test full end-to-end group payments, ticketing, personal splits,
              smart refunds, and the Node.js SDK with free test XLM and test
              USDC.
            </p>
            <div className="modeActions">
              <a className="primary" href={sandboxHref + '#setup'}>
                Continue to Testnet <ArrowRight />
              </a>
            </div>
          </section>

          <section className="modeCard mainnetCard">
            <div className="modeTop">
              <ShieldCheck aria-hidden="true" />
              <span className={mainnetLive ? 'pillLive' : 'pillLocked'}>
                {mainnetLive
                  ? 'Mainnet · Live USDC'
                  : 'Mainnet · Locked'}
              </span>
            </div>
            <h2>Stellar Mainnet</h2>
            <p>
              {mainnetLive
                ? 'Accept real Circle USDC merchant group payments on the Stellar Public Network.'
                : 'Real payments stay locked until CREW_MAINNET_LIVE=1 is enabled on this deployment.'}
            </p>
            <div className="modeActions">
              <a className="primary" href="/mainnet">
                {mainnetLive ? 'Continue to Mainnet' : 'View Mainnet status'}{' '}
                <ArrowRight />
              </a>
            </div>
          </section>
        </div>

        <section className="demoStrip" aria-label="Wallet-free simulation">
          <div>
            <strong>Just exploring? No wallet needed.</strong>
            <p>
              Preview merchant checkout, event ticketing, or a personal split
              using simulated balances on one device.
            </p>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            <a className="demoBtn" href={sandboxHref + '#demo/2'}>
              <Play aria-hidden="true" /> Checkout demo
            </a>
            <a className="demoBtn" href={sandboxHref + '#demo/ticket'}>
              <Play aria-hidden="true" /> Ticket demo
            </a>
            <a className="demoBtn" href={sandboxHref + '#demo/personal'}>
              <Play aria-hidden="true" /> Personal split demo
            </a>
          </div>
        </section>
      </main>
    </div>
  )
}
