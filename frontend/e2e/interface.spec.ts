import { expect, test, type Page } from '@playwright/test'

// The parts of the interface that demo.spec.ts does not cover. Runs after it on the same backend, or alone.
test.describe.configure({ mode: 'serial' })

const PASSWORD = 'demo-Passphrase-42'
const SIZES = [[1920, 1080], [1440, 900], [1280, 720], [768, 1024], [390, 844]] as const
const MODULES = ['command', 'valve', 'twin', 'range', 'hardware', 'attacks', 'threats', 'analytics', 'audit', 'users', 'system']
let page: Page

const title = (name: string) => page.getByRole('heading', { level: 1, name })
const modules = () => page.getByRole('navigation', { name: 'Modules' }).getByRole('link')
const logIn = async (username: string) => {
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.keyboard.press('Enter')
  await expect(title('Command center')).toBeVisible()
}

test.beforeAll(async ({ browser, playwright, baseURL }) => {
  const admin = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL! } })
  if (!(await admin.post('/api/setup', { data: { username: 'admin', password: PASSWORD } })).ok()) await admin.post('/api/login', { data: { username: 'admin', password: PASSWORD } })
  const made = await admin.post('/api/users', { data: { username: 'visitor', password: PASSWORD, role: 'guest' } })
  expect(made.ok()).toBe(true)
  await admin.dispose()
  page = await browser.newPage()
})

test('the form is on the first screen at every size, and the story scrolls normally', async () => {
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height })
    await page.goto('/')
    await expect(page.getByLabel('Username')).toBeFocused()
    await expect(page.getByRole('button', { name: 'Log in' })).toBeInViewport({ ratio: 1 })
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(page.getByRole('navigation')).toHaveCount(0) // nothing of the platform is shown before login
  await page.mouse.move(400, 400)
  await page.mouse.wheel(0, 2000)
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(2000)
  await expect(page.getByRole('button', { name: 'Log in' })).toBeInViewport({ ratio: 1 })
})

test('a guest finds only the modules a guest may open', async () => {
  await logIn('visitor')
  await expect(modules()).toHaveCount(7)
  await page.keyboard.press('Control+k')
  const find = page.getByRole('combobox', { name: 'Find a module' })
  await find.fill('audit')
  await expect(page.getByRole('option')).toHaveCount(0)
  await find.fill('')
  await expect(page.getByRole('option')).toHaveCount(7)
  await page.keyboard.press('Escape')
  await expect(find).toBeHidden()
  await expect(page.getByRole('button', { name: 'Emergency lockdown' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Log out' }).click()
})

test('the search opens a module with the keyboard alone', async () => {
  await logIn('admin')
  await expect(modules()).toHaveCount(11)
  await page.keyboard.press('Control+k')
  await page.keyboard.type('no such module')
  await expect(page.getByRole('option')).toHaveCount(0)
  await page.getByRole('combobox').fill('real hardware')
  await page.keyboard.press('Enter')
  await expect(title('Connection')).toBeVisible()
})

test('a narrow navigation keeps its names and stays narrow', async () => {
  await page.getByRole('button', { name: 'Narrow the navigation' }).click()
  await page.reload()
  await page.getByRole('link', { name: 'Audit log' }).click()
  await expect(title('Audit log')).toBeVisible()
  await page.getByRole('button', { name: 'Widen the navigation' }).click()
  await expect(page.getByRole('navigation', { name: 'Modules' }).getByText('Audit log')).toBeVisible()
})

test('the demonstration shows where it is and can be paused, moved and reset', async () => {
  await page.getByRole('link', { name: 'Industrial Cyber Range' }).click()
  await page.getByRole('button', { name: 'Start demonstration' }).click()
  const bar = page.getByRole('progressbar', { name: 'Progress of the demonstration' })
  await expect(bar).toHaveAttribute('aria-valuetext', /^Step 1 of 12/)
  await page.getByRole('button', { name: 'Pause' }).click()
  await expect(page.getByText('Paused', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(bar).toHaveAttribute('aria-valuenow', '2')
  await page.getByRole('button', { name: 'Reset' }).click()
  await expect(bar).toHaveCount(0)
})

test('no module is wider than the window, and the emergency stop is always in view', async () => {
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height })
    for (const id of MODULES) {
      await page.goto(`/#${id}`)
      await expect(page.locator(`nav a[href="#${id}"]`)).toHaveAttribute('aria-current', 'page')
      await expect(page.getByText(/^(Loading|Connecting)/)).toHaveCount(0)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${id} at ${width}`).toBeLessThanOrEqual(0)
      await page.evaluate(() => scrollTo(0, document.body.scrollHeight))
      await expect(page.getByRole('banner').getByRole('button', { name: 'Emergency lockdown' })).toBeInViewport({ ratio: 1 })
    }
  }
})

test('with reduced motion nothing keeps moving and everything can be read', async () => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.getByRole('button', { name: 'Log out' }).click()
  await expect(page.getByRole('button', { name: 'Log in' })).toBeVisible()
  await page.getByRole('heading', { name: 'What nobody measured is never shown as measured.' }).scrollIntoViewIfNeeded()
  const running = () => page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running' && a.effect?.getTiming().iterations === Infinity).length)
  await expect.poll(running).toBe(0)
  await page.emulateMedia({ reducedMotion: null })
})
