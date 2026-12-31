import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
const port = process.argv[2]
assert(/^\d+$/.test(port))
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
})
try {
  for (const width of [320, 390, 768, 1024, 1360]) {
    const p = await browser.newPage({ viewport: { width, height: 840 } })
    p.setDefaultTimeout(6000)
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    const fits = async () =>
      assert(
        await p.evaluate(() => document.body.scrollWidth <= window.innerWidth),
        'Overflow at ' + width + ' on ' + p.url(),
      )
    await p.goto('http://127.0.0.1:' + port + '/')
    await p.getByRole('heading', { name: /One order/ }).waitFor()
    await p.evaluate(() => document.fonts.ready)
    await fits()
    if (width < 981) await p.getByRole('button', { name: 'Open menu' }).click()
    await p.getByRole('button', { name: 'Use cases' }).click()
    await p.getByRole('button', { name: 'Events' }).click()
    const input = p.getByLabel('Total in USDC')
    assert.equal(await input.inputValue(), '120')
    await input.fill('10.01')
    await p.getByRole('button', { name: 'Remove a person' }).click()
    assert.deepEqual(await p.locator('.calc output b').allTextContents(), [
      '3.34 USDC',
      '3.34 USDC',
      '3.33 USDC',
    ])
    await input.fill('0')
    await p.getByText('Enter a positive amount for all shares.').waitFor()
    if (width < 981) await p.getByRole('button', { name: 'Open menu' }).click()
    await p
      .locator('header')
      .getByRole('link', { name: 'Sandbox', exact: true })
      .click()
    await p.getByRole('link', { name: 'Try demo' }).waitFor()
    await fits()
    assert.equal(new URL(p.url()).pathname, '/sandbox')
    for (const route of ['setup', 'overview', 'history', 'create', 'buyer']) {
      await p.goto('http://127.0.0.1:' + port + '/sandbox#' + route)
      await p.locator('.mode').waitFor()
      await p.locator('main h1').waitFor()
      await fits()
      assert(await p.locator('.mode').isVisible())
      if (route === 'setup')
        assert(
          await p.evaluate(() => {
            const nav = document
              .querySelector('header .workbar')
              .getBoundingClientRect()
            const title = document
              .querySelector('main h1')
              .getBoundingClientRect()
            return nav.bottom <= title.top || nav.right <= title.left
          }),
          'Navigation overlaps the setup heading at ' + width,
        )
    }
    assert.deepEqual(errors, [])
    await p.close()
    console.log(
      width,
      'landing, menu, calculator, sandbox, workspace and checkout passed',
    )
  }
} finally {
  await browser.close()
}
