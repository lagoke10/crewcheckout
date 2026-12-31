import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH })
try {
  for (const width of [320, 390, 1366]) {
    const p = await b.newPage({
      viewport: { width, height: width === 390 ? 844 : 720 },
      reducedMotion: 'reduce',
    })
    p.setDefaultTimeout(4500)
    await p.goto(pathToFileURL('CrewCheckout-Preview.html').href)
    for (const name of [
      'Try demo',
      'Next, open as customer',
      'Split 4 USDC + 6 USDC',
      'Next, open the invite for Ada',
      'Simulate joining in USDC as Ada',
      'Next, open the invite for Tobi',
      'Simulate joining in XLM as Tobi',
      'Start signing',
      'Simulate signing as Ada',
      'Simulate signing as Tobi',
    ]) {
      const target = p.getByRole('button', { name, exact: true })
      await target.waitFor()
      let n = 0
      while (!(await target.evaluate((e) => document.activeElement === e))) {
        assert(++n <= 42, 'Keyboard cannot reach ' + name)
        await p.keyboard.press('Tab')
      }
      await p.waitForTimeout(180)
      assert(
        await target.evaluate((e) => {
          const r = e.getBoundingClientRect()
          return e.contains(
            document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2),
          )
        }),
        name + ' obscured at ' + width,
      )
      await p.keyboard.press('Enter')
    }
    await p.getByText(/Demo complete/).waitFor()
    console.log(width, 'tab-only checkout passed')
    await p.close()
  }
} finally {
  await b.close()
}
