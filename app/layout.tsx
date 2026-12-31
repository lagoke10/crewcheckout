import './styles.css'
export const metadata = {
  title: 'CrewCheckout — Group Payments on Stellar',
  description:
    'Split a bill, collect contributions, sell event tickets or integrate group checkout with the Node.js SDK. Try payments from up to five wallets on Stellar Testnet.',
}
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body suppressHydrationWarning>{children}</body>
    </html>
  )
}
