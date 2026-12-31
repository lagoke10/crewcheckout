// npm run preview, then run with CHROME_PATH. Local practice only.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
})
try {
  for (const width of [320, 390, 1366]) {
    const p = await browser.newPage({
      viewport: { width, height: width === 390 ? 844 : 768 },
    })
    const errors = []
    p.on('pageerror', (e) => errors.push(e.name))
    p.setDefaultTimeout(6000)
    await p.goto(pathToFileURL('CrewCheckout-Preview.html').href)
    async function press(name) {
      const button = p.getByRole('button', { name, exact: true })
      await button.waitFor()
      assert(await button.isEnabled(), name)
      assert(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      )
      await button.focus()
      await p.keyboard.press('Enter')
    }
    await press('Try demo')
    await press('Next, open as customer')
    await press('Split 4 USDC + 6 USDC')
    for (const name of ['Ada', 'Tobi']) {
      await press('Next, open the invite for ' + name)
      if (name === 'Tobi') {
        assert.equal(
          await p.getByLabel('Maximum spend in XLM').inputValue(),
          '4',
        )
        await press('Simulate a price above my limit')
        assert(
          await p
            .getByRole('button', { name: 'Simulate joining in XLM as Tobi' })
            .isDisabled(),
        )
        await press('Refresh quote')
      }
      const asset = name === 'Ada' ? 'USDC' : 'XLM'
      await press('Simulate joining in ' + asset + ' as ' + name)
    }
    await press('Start signing')
    await press('Simulate signing as Ada')
    await p.reload()
    await press('Simulate signing as Tobi')
    await p.getByText(/Demo complete/).waitFor()
    await p.reload()
    await p.getByText(/Demo complete/).waitFor()
    assert((await p.locator('body').innerText()).includes('3 XLM of 4 XLM'))
    await press('Mark as delivered')
    await p.getByRole('heading', { name: 'Delivered', exact: true }).waitFor()
    await press('Restart demo')
    await press('Next, open as customer')
    await press('Customize split')
    await p.getByLabel('Participant 1', { exact: true }).waitFor()
    assert.deepEqual(errors, [])
    console.log(
      width,
      'practice, adverse price, keyboard activation, reload, fulfillment, reset and custom edit passed',
    )
    await p.close()
  }
} finally {
  await browser.close()
}
