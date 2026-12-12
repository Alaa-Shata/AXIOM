import { expect, test, type Page } from '@playwright/test'

// Follows docs/DEMO.md. The tests share one backend and run in order.
test.describe.configure({ mode: 'serial' })

const PASSWORD = 'demo-Passphrase-42'
const SHOTS = process.env.SHOTS
let page: Page
const problems: string[] = []

const shot = async (name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }) }
const go = async (name: string) => {
  await page.getByRole('navigation').getByRole('link', { name }).click()
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
}
const logIn = async (username: string) => {
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Log in' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Command center' })).toBeVisible()
}
const logOut = () => page.getByRole('button', { name: 'Log out' }).click()

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage()
  page.on('pageerror', (e) => problems.push(e.message))
  page.on('console', (m) => m.type() === 'error' && !m.text().includes('the server responded with a status') && problems.push(m.text()))
})
test.afterAll(() => expect(problems).toEqual([]))

test('first start creates the administrator', async () => {
  await page.goto('/')
  await expect(page.getByText('There is no default password')).toBeVisible()
  await shot('login')
  await page.getByLabel('Username').fill('admin')
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Create administrator' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Command center' })).toBeVisible()
  await expect(page.getByText('HMAC-SHA256, replay protected')).toBeVisible()
})

test('the valve follows commands and the readings stay honest', async () => {
  await go('Valve control')
  await page.getByRole('button', { name: 'Open', exact: true }).click()
  await expect(page.getByText('acknowledged by the device')).toBeVisible()
  await expect(page.getByRole('img', { name: 'Valve target acknowledged at 90 degrees' })).toBeVisible()
  await page.getByLabel('Angle', { exact: true }).fill('35')
  await page.getByRole('button', { name: 'Move to 35°' }).click()
  await expect(page.getByRole('img', { name: 'Valve target acknowledged at 35 degrees' })).toBeVisible()
  await expect(page.getByText('the hardware has no position sensor')).toBeVisible()
  await shot('valve')
  await go('Command center')
  await shot('command-center')
})

test('the hardware view explains parts and follows the device', async () => {
  await go('Hardware view')
  await page.getByRole('button', { name: '2N2222A transistor' }).click()
  await expect(page.getByRole('heading', { name: '2N2222A transistor' })).toBeVisible()
  await expect(page.getByText('An electronic switch')).toBeVisible()
  await page.getByRole('button', { name: 'Green LED' }).press('Enter')
  await expect(page.getByRole('img', { name: /Inside the LED: no current/ })).toBeVisible()
  await page.getByRole('button', { name: 'Open', exact: true }).click()
  await expect(page.getByRole('img', { name: /Inside the LED: electrons/ })).toBeVisible()
  await shot('hardware')
})

test('the digital twin renders in 3D', async () => {
  await go('Digital twin')
  await expect(page.locator('canvas')).toBeVisible()
  await expect(page.getByRole('img', { name: /3D pipeline, valve at 90 degrees/ })).toBeVisible()
  await page.waitForTimeout(2500)
  await shot('twin')
})

test('attacks get through V2 but not V3', async () => {
  await go('Attack simulation')
  await page.getByRole('button', { name: 'Command tampering' }).click()
  await page.getByRole('button', { name: 'V2', exact: true }).click()
  await page.getByRole('button', { name: 'Run in the sandbox' }).click()
  await expect(page.getByText('Attack succeeded')).toBeVisible()
  await page.getByRole('button', { name: 'V3', exact: true }).click()
  await page.getByRole('button', { name: 'Run in the sandbox' }).click()
  await expect(page.getByText('Attack stopped')).toBeVisible()
  await expect(page.getByText('ERR BAD_MAC')).toBeVisible()
  await page.getByRole('button', { name: 'Run all attacks' }).click()
  await expect(page.getByText('stopped 8 of 8')).toBeVisible()
  await page.waitForTimeout(600)
  await shot('attacks')
})

test('roles are enforced and repeated violations raise an alert', async () => {
  await go('Users')
  for (const role of ['guest', 'operator']) {
    await page.getByRole('button', { name: 'Add user' }).first().click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('Username').fill(role)
    await dialog.getByLabel('Role').selectOption(role)
    await dialog.getByLabel('New password').fill(PASSWORD)
    await dialog.getByRole('button', { name: 'Add user' }).click()
    await expect(dialog).toBeHidden()
  }
  await shot('users')
  await logOut()
  await logIn('guest')
  await expect(page.getByRole('link', { name: 'Audit log' })).toHaveCount(0)
  await go('Valve control')
  await expect(page.getByRole('button', { name: 'Open', exact: true })).toBeDisabled()
  // Skipping the interface does not help: the backend decides.
  const codes = await page.evaluate(async () => {
    const send = () => fetch('/api/valve', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"command":"OPEN"}' })
    return [(await send()).status, (await send()).status, (await send()).status]
  })
  expect(codes).toEqual([403, 403, 403])
  await go('Threat detection')
  await expect(page.getByText('Repeated access violations').first()).toBeVisible()
  await logOut()
})

test('an operator can lock down, only an administrator can recover', async () => {
  await logIn('operator')
  await page.getByRole('button', { name: 'Emergency lockdown' }).click()
  await expect(page.getByText('Emergency lockdown is active.').first()).toBeVisible()
  await expect(page.getByText('Waiting for an administrator')).toBeVisible()
  await shot('lockdown')
  await logOut()
  await logIn('admin')
  await page.getByRole('button', { name: 'Release lockdown' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Your password').fill('not-the-password')
  await dialog.getByRole('button', { name: 'Release lockdown' }).click()
  await expect(dialog.getByText('Password not accepted.')).toBeVisible()
  await dialog.getByLabel('Your password').fill(PASSWORD)
  await dialog.getByRole('button', { name: 'Release lockdown' }).click()
  await expect(page.getByRole('button', { name: 'Emergency lockdown' })).toBeVisible()
})

test('threats, analytics, audit log and connection pages work', async () => {
  await go('Threat detection')
  await page.getByRole('button', { name: 'Acknowledge' }).first().click()
  await expect(page.getByText('Seen by admin').first()).toBeVisible()
  await shot('threats')
  await go('Analytics')
  await expect(page.getByRole('heading', { name: 'Events by severity' })).toBeVisible()
  await shot('analytics')
  await go('Audit log')
  await page.getByRole('button', { name: 'Verify the log' }).click()
  await expect(page.getByText(/All \d+ events verified/)).toBeVisible()
  await page.getByLabel('Search events').fill('read-only')
  await expect(page.getByRole('cell', { name: 'the guest role is read-only' }).first()).toBeVisible()
  const download = page.waitForEvent('download')
  await page.getByRole('link', { name: 'Export CSV' }).click()
  expect((await download).suggestedFilename()).toBe('cyberguard-audit.csv')
  await shot('audit')
  await go('Connection')
  await page.getByRole('button', { name: 'Use V1' }).click()
  await page.getByRole('dialog').getByLabel('Your password').fill(PASSWORD)
  await page.getByRole('dialog').getByRole('button', { name: 'Use V1' }).click()
  await expect(page.getByRole('dialog')).toBeHidden()
  await page.getByRole('button', { name: 'Use V3' }).click()
  await expect(page.getByText('V3', { exact: true }).first()).toBeVisible()
  await shot('system')
})

test('every page fits a phone', async () => {
  await page.setViewportSize({ width: 390, height: 844 })
  for (const name of ['Command center', 'Valve control', 'Digital twin', 'Hardware view', 'Attack simulation', 'Threat detection', 'Analytics', 'Audit log', 'Users', 'Connection']) {
    await go(name)
    await page.waitForTimeout(400)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    expect(overflow, name).toBeLessThanOrEqual(0)
  }
  await go('Command center')
  await shot('phone')
})
