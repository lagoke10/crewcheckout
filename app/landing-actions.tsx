import { ArrowUpRight, Code2, Store, Ticket, UsersRound } from 'lucide-react'

const actions = [
  {
    route: 'split',
    icon: UsersRound,
    title: 'Split a payment',
    benefit: 'Pay someone together or collect contributions from friends.',
  },
  {
    route: 'create',
    icon: Store,
    title: 'Create a payment link',
    benefit: 'Let customers pay in full or split one order with friends.',
  },
  {
    route: 'tickets',
    icon: Ticket,
    title: 'Sell event tickets',
    benefit:
      'Publish ticket types, track availability and check guests in with a code.',
  },
  {
    route: 'developers',
    icon: Code2,
    title: 'Use the SDK',
    benefit:
      'Add checkout to your site or verify payments with the Node.js SDK.',
  },
]

export function LandingActions({ hosted }: { hosted: boolean }) {
  const base = hosted ? '/sandbox' : ''
  return (
    <section
      id="uses"
      className="frame landingActions"
      aria-labelledby="uses-title"
    >
      <h2 id="uses-title">What would you like to do?</h2>
      <div className="actionGrid">
        {actions.map(({ route, icon: Icon, title, benefit }) => (
          <a
            key={route}
            href={route === 'developers' ? '/developers' : `${base}#${route}`}
            data-route={`uses-${route}`}
          >
            <Icon aria-hidden="true" />
            <h3>{title}</h3>
            <p>{benefit}</p>
            <ArrowUpRight aria-hidden="true" />
          </a>
        ))}
      </div>
    </section>
  )
}
