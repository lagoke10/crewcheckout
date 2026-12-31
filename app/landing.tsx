import { useState, useEffect } from 'react'
import {
  Link2,
  UsersRound,
  ReceiptText,
  ShieldCheck,
  Zap,
  ArrowLeftRight,
  Fingerprint,
  Undo2,
  Check,
  ArrowUpRight,
  Play,
  Plus,
  Minus,
  Menu,
  X,
  ChevronDown,
} from 'lucide-react'
import { Logo, Mark, Records, Dialog } from './ui'

import { LandingActions } from './landing-actions'
import { divide, units, money } from './core'

const questions = [
  [
    'Can I try CrewCheckout without a wallet?',
    'The demo simulates a checkout without a wallet. The sandbox uses Stellar Testnet wallets and test assets with no monetary value. Mainnet payments are disabled.',
  ],
  [
    'Which wallets can I use?',
    'Create a passkey wallet on a compatible device or connect the Varial browser extension on desktop. Each payer needs a separate wallet.',
  ],
  [
    'How do I split a merchant order?',
    'Open the merchant link and choose to pay in full or split with friends. The group leader sets equal or custom shares for up to five payers and sends each person a private invitation.',
  ],
  [
    'Can I split a payment without a merchant?',
    'Choose Pay someone together for two to five people to pay another wallet, or Collect contributions to receive funds from one to five others. Verify the recipient’s Stellar address before signing. Personal payments have no in-app refund option.',
  ],
  [
    'Why do I approve twice?',
    'Joining proves you control your wallet and moves no funds. Once everyone joins, the leader opens signing. Review the destination and your share, then sign within five minutes or before the order expires, whichever comes first.',
  ],
  [
    'Can I use more than one asset for my share?',
    'Choose Combine assets to use two or three supported assets. Stellar converts funds to the exact test USDC amount when a route is available within your spending limits. The designated fee payer also needs XLM for the network fee.',
  ],
  [
    'What happens if someone misses the deadline or a conversion exceeds my limit?',
    'The group payment settles in full or nobody’s share transfers. A failed transaction can still incur a network fee. If the result is pending, wait for confirmation before trying again.',
  ],
  [
    'Does splitting a ticket give everyone admission?',
    'Each event checkout holds one admission for 15 minutes, even when friends split the cost. After payment, the leader shows the order reference and private code at check-in. Regular merchant orders do not issue tickets or reserve seats.',
  ],
  [
    'How do merchant refunds work?',
    'After payment, the merchant can issue a full or partial refund. Each original wallet gets a proportional share in test USDC, even if it paid with another asset. Each wallet needs an authorized test USDC trustline with room for the refund.',
  ],
]
export default function Landing({
  start,
  offline,
  hosted,
}: {
  hosted: boolean
  start: (count: number) => void
  offline: boolean
}) {
  const [count, change] = useState(3)
  const [receipt, inspect] = useState(false)
  const [menu, expand] = useState(false)
  const [amount, setAmount] = useState('300')
  const shares = units(amount) >= BigInt(count) ? divide(amount, count) : []
  useEffect(() => {
    if (!menu) return
    const nav = document.getElementById('home-links')!
    const toggle = document.querySelector<HTMLButtonElement>('.navToggle')!
    nav.querySelector('button')?.focus({ preventScroll: true })
    function dismiss(event: Event) {
      if (
        event.target instanceof Node &&
        !nav.contains(event.target) &&
        !toggle.contains(event.target)
      )
        expand(false)
    }
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('focusin', dismiss)
    return () => {
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('focusin', dismiss)
    }
  }, [menu])
  // Cache only public landing-page positions. Private checkout URLs stay out of custom state.
  function markReturn(event: React.MouseEvent<HTMLDivElement>) {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
    const control = (event.target as HTMLElement).closest<HTMLElement>(
      'button[data-route],a[href^="#"]',
    )
    if (!control) return
    const from = menu ? 'menu' : control.dataset.route
    const landing = {
      from,
      y: window.scrollY,
      count,
      amount,
      open: Array.from(document.querySelectorAll('#questions details')).map(
        (el) => el.hasAttribute('open'),
      ),
    }
    try {
      history.replaceState({ ...history.state, landing }, '')
    } catch {}
  }
  useEffect(() => {
    function restore() {
      const saved = history.state?.landing
      if (
        !saved ||
        !['', '#home', '#steps', '#stellar', '#uses', '#questions'].includes(
          location.hash,
        )
      )
        return
      if (typeof saved.amount === 'string') setAmount(saved.amount)
      if (Number.isInteger(saved.count) && saved.count >= 2 && saved.count <= 5)
        change(saved.count)
      document
        .querySelectorAll<HTMLDetailsElement>('#questions details')
        .forEach((el, i) => {
          el.open = saved.open?.[i] === true
        })
    }
    restore()
    window.addEventListener('popstate', restore)
    return () => window.removeEventListener('popstate', restore)
  }, [])
  useEffect(() => {
    const sections = Array.from(
      document.querySelectorAll<HTMLElement>('.paperHome main > section'),
    )
    if (!sections.length) return
    if (
      typeof IntersectionObserver === 'undefined' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
      ['#steps', '#stellar', '#uses', '#questions'].includes(location.hash)
    ) {
      sections.forEach((el) => el.classList.add('inView'))
      return
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add('inView')
            observer.unobserve(entry.target)
          }
        }
      },
      { threshold: 0.12, rootMargin: '0px 0px -40px 0px' },
    )
    sections.forEach((el, i) => {
      if (i === 0) el.classList.add('inView')
      else observer.observe(el)
    })
    return () => observer.disconnect()
  }, [])
  function scroll(id: string) {
    expand(false)
    if (location.hash !== '#' + id) {
      location.hash = id
      return
    }
    const section = document.getElementById(id)
    if (section) {
      section.tabIndex = -1
      section.focus({ preventScroll: true })
      section.scrollIntoView()
    }
  }
  function records() {
    expand(false)
    if (menu) document.querySelector<HTMLButtonElement>('.navToggle')?.focus()
    inspect(true)
  }
  return (
    <div
      className="paperHome"
      onClickCapture={markReturn}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && menu) {
          expand(false)
          document.querySelector<HTMLButtonElement>('.navToggle')?.focus()
        }
      }}
    >
      <header className="mast">
        <div className="frame">
          <a
            href="#home"
            aria-label="CrewCheckout home"
            onClick={() => {
              expand(false)
              window.scrollTo(0, 0)
            }}
          >
            <Logo />
          </a>
          <nav
            className={menu ? 'shown' : ''}
            id="home-links"
            aria-label="Main"
          >
            <button data-route="walk" onClick={() => scroll('steps')}>
              How it works
            </button>
            <button data-route="stellar" onClick={() => scroll('stellar')}>
              Why Stellar
            </button>
            <button data-route="uses" onClick={() => scroll('uses')}>
              Use cases
            </button>
            {!offline && <a href="/developers">Developers</a>}
            <button data-route="faq" onClick={() => scroll('questions')}>
              FAQ
            </button>
            {hosted ? (
              <a href="/sandbox">
                Sandbox <ArrowUpRight />
              </a>
            ) : (
              <button onClick={records}>
                Sandbox <ArrowUpRight />
              </button>
            )}
          </nav>
          <a
            className="solid"
            href={offline ? '#create' : '/start'}
            data-route="start"
          >
            Get started
          </a>
          <button
            className="navToggle"
            data-route="menu"
            aria-controls="home-links"
            aria-expanded={menu}
            aria-label={menu ? 'Close menu' : 'Open menu'}
            onClick={() => expand(!menu)}
          >
            {menu ? <X /> : <Menu />}
          </button>
        </div>
      </header>
      <main>
        <section className="frame lead">
          <div>
            <div className="stellarPill">
              <Zap />
              {offline ? 'Practice mode' : 'Stellar Testnet · No real funds'}
            </div>
            <h1>
              One order.
              <br />
              <i>Everyone</i> pays.
            </h1>
            <p>
              Split a bill, sell tickets or add group payments to your store.
              Each person pays from their own wallet. The recipient gets one
              payment in USDC.
            </p>
            <div className="heroActions">
              <a
                className="solid"
                data-route="sell"
                href={offline ? '#create' : '/start'}
              >
                Get started
              </a>
              <button
                className="outline"
                data-route="demo"
                onClick={() => start(2)}
              >
                <Play /> Try demo
              </button>
            </div>
            <p className="networkNote">
              {offline ? (
                'No wallet or real funds needed'
              ) : (
                <>
                  <a
                    href={hosted ? '/sandbox#split' : '#split'}
                    data-route="split"
                  >
                    Split a payment with friends →
                  </a>
                </>
              )}
            </p>
          </div>
          <div
            className="papers"
            role="img"
            aria-label="Example receipt. Ada, Tobi and Zainab each paid 100 USDC for a 300 USDC stay."
          >
            {[0, 1].map((n) => (
              <div className="foil" key={n}>
                <svg
                  viewBox="0 0 160 280"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth=".55"
                  aria-hidden="true"
                >
                  {Array.from({ length: 48 }, (_, i) => (
                    <ellipse
                      key={i}
                      cx="80"
                      cy="140"
                      rx={40 + i * 0.75}
                      ry="121"
                      transform={'rotate(' + (i * 2 - 40) + ' 80 140)'}
                    />
                  ))}
                </svg>
                <div className="bars" />
              </div>
            ))}
            <div className="slip">
              <Mark />
              <strong>Weekend in Lagos</strong>
              <span>Coastline Stays</span>
              <div>
                {['Ada', 'Tobi', 'Zainab'].map((n) => (
                  <div key={n}>
                    {n}
                    <span>100 USDC</span>
                  </div>
                ))}
              </div>
              <b>
                Total <span>300 USDC</span>
              </b>
              <em>
                PAID <Check />
              </em>
              <div className="bars" />
            </div>
          </div>
        </section>
        {!offline && <LandingActions hosted={hosted} />}
        <section id="steps">
          <div className="frame thirds">
            <article>
              <Link2 />
              <h2>Send one link</h2>
              <p>
                Set a total for a purchase or a shared bill. Send the checkout
                link to the group leader.
              </p>
            </article>
            <article>
              <UsersRound />
              <h2>Choose shares</h2>
              <p>
                Pay in full or split equally or by amount. Send each friend a
                private invitation.
              </p>
            </article>
            <article>
              <ReceiptText />
              <h2>Sign and settle</h2>
              <p>
                Once everyone joins, the leader starts signing. Each payer
                approves the same transaction.
              </p>
            </article>
          </div>
        </section>
        <section id="stellar" className="stellarBand">
          <div className="frame stellarSplit">
            <div className="stellarHead">
              <span className="stellarEyebrow">Built on Stellar</span>
              <h2>
                Different wallets.
                <br />
                <i>One payment.</i>
              </h2>
              <p>
                Friends can pay with different assets. The recipient gets the
                full amount in USDC, without anyone collecting the money first.
              </p>
            </div>
            <div className="stellarGrid">
              <article>
                <ShieldCheck />
                <h3>All or nothing</h3>
                <p>
                  Up to five wallets sign one Stellar transaction. If any share
                  fails, none of the shares transfer.
                </p>
              </article>
              <article>
                <ArrowLeftRight />
                <h3>Combine assets</h3>
                <p>
                  Use USDC, XLM or up to three supported assets together. Review
                  the available conversion route and set spending limits.
                </p>
              </article>
              <article>
                <Undo2 />
                <h3>Smart refunds</h3>
                <p>
                  Merchants can refund all or part of an order. Each original
                  wallet gets its proportional share in USDC.
                </p>
              </article>
              <article>
                <Fingerprint />
                <h3>Sign with a passkey</h3>
                <p>
                  Create a wallet on a compatible device or connect the Varial
                  browser extension on desktop.
                </p>
              </article>
            </div>
          </div>
        </section>
        <section className="frame ideas" id={offline ? 'uses' : undefined}>
          <h2>Pick an example to split</h2>
          <div className="thirds">
            {['Group stays', 'Events', 'Shared dining'].map((name, i) => (
              <button
                key={name}
                onClick={() => {
                  setAmount(['300', '120', '90'][i])
                  change([3, 4, 5][i])
                  document.getElementById('splitAmount')?.focus()
                }}
              >
                <span className="photo" />
                {name} <ArrowUpRight />
              </button>
            ))}
          </div>
        </section>
        <section className="calc">
          <div className="frame">
            <div>
              <h2>Try a split</h2>
              <div className="knobs">
                <label>
                  <input
                    id="splitAmount"
                    aria-label="Total in USDC"
                    inputMode="decimal"
                    value={amount}
                    maxLength={20}
                    onChange={(e) => setAmount(e.target.value)}
                  />
                  USDC
                </label>
                <div>
                  <button
                    aria-label="Remove a person"
                    disabled={count === 2}
                    onClick={() => change(count - 1)}
                  >
                    <Minus />
                  </button>
                  {count} people
                  <button
                    aria-label="Add a person"
                    disabled={count === 5}
                    onClick={() => change(count + 1)}
                  >
                    <Plus />
                  </button>
                </div>
              </div>
            </div>
            <output aria-live="polite">
              {shares.length ? (
                <>
                  <span>
                    {shares.map((x, i) => (
                      <b key={i}>{x} USDC</b>
                    ))}
                  </span>
                  <strong>Total {money(amount)} USDC</strong>
                </>
              ) : (
                'Enter a positive amount for all shares.'
              )}
            </output>
          </div>
        </section>
        <section id="questions" className="frame answers">
          <h2>Before you start</h2>
          <div>
            {questions.map(([title, body]) => (
              <details key={title}>
                <summary>
                  {title}
                  <ChevronDown />
                </summary>
                <p>{body}</p>
              </details>
            ))}
          </div>
        </section>
        <section className="outro">
          <div className="frame">
            <h2>
              Ready to <i>pay together?</i>
            </h2>
            <a href={offline ? '#create' : '/start'} className="solid">
              Get started
            </a>
          </div>
        </section>
      </main>
      <footer className="frame">
        <a href="#home">
          <Logo />
        </a>
        <a href="#demo/2" data-route="demo-footer">
          Try demo
        </a>
        {!offline && (
          <a href={(hosted ? '/sandbox' : '') + '#activity'}>My activity</a>
        )}
        {hosted ? (
          <>
            <a href="/start">Choose mode</a>
            <a href="/mainnet">Mainnet status</a>
            <a href="/sandbox">Sandbox</a>
          </>
        ) : (
          <button onClick={records}>Testnet examples</button>
        )}
      </footer>
      {receipt && (
        <Dialog title="Sandbox" close={() => inspect(false)}>
          <p>
            Explore checkout without real funds. Practice on one device or use
            separate wallets on Stellar Testnet.
          </p>
          <a className="primary" href={hosted ? '/sandbox#create' : '#create'}>
            {offline ? 'Create a practice order' : 'Create a testnet order'}
          </a>
          <button className="sub" onClick={() => start(2)}>
            Practice without a wallet
          </button>
          <a className="text violet" href="#buyer">
            Try the buyer demo →
          </a>
          <details>
            <summary>Testnet examples</summary>
            <Records />
          </details>
        </Dialog>
      )}
    </div>
  )
}
