import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const base = new URL('/', process.argv[2]).href
const destinations = [
  ['/sandbox#split', 'Split a payment'],
  ['/sandbox#create', 'Create a payment link'],
  ['/sandbox#tickets', 'Sell tickets'],
  ['/developers', 'Let customers pay together.'],
]

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
})
try {
  for (const width of [320, 390, 1366]) {
    const page = await browser.newPage({
      viewport: { width, height: 844 },
      reducedMotion: 'reduce',
    })
    page.setDefaultTimeout(8000)
    const actions = page.locator('.landingActions#uses')
    await page.goto(base)
    await actions.waitFor()
    await page.evaluate(() => document.fonts.ready)
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      `Homepage overflows at ${width}px`,
    )
    const links = actions.getByRole('link', { name: /\S/ })
    assert.equal(await links.count(), destinations.length)
    const pending = new Set(destinations.map(([href]) => href))
    for (let i = 0; i < 40 && pending.size; i++) {
      await page.keyboard.press('Tab')
      const focused = links.and(page.locator(':focus'))
      if (await focused.count())
        pending.delete(await focused.getAttribute('href'))
    }
    assert.equal(pending.size, 0, `Tab missed ${[...pending]} at ${width}px`)

    const faq = page.locator('#questions details').first()
    await faq.locator('summary').click()
    await faq.locator('p').waitFor()
    await page.locator('[data-route="demo"]').click()
    await page.getByRole('button', { name: /Next, open as customer/ }).waitFor()

    for (const [href, name] of destinations) {
      await page.goto(base)
      await actions.locator(`a[href="${href}"]`).click()
      await page.waitForURL(new URL(href, base).href)
      await page.getByRole('heading', { level: 1, name, exact: true }).waitFor()
    }
    console.log(
      width,
      'landing links, keyboard navigation, FAQ and demo passed',
    )
    await page.close()
  }
} finally {
  await browser.close()
}
