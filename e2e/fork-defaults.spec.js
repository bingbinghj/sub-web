import { test, expect } from '@playwright/test'

const source = 'https://source.example/sub?token=abc'
const fullConfig = 'https://raw.githubusercontent.com/bingbinghj/Rule/refs/heads/main/Full.ini'

// 不覆盖 config.js，以生产构建中的真实 fork 默认值验证控件和生成行为。
test.beforeEach(async ({ page, baseURL }) => {
  await page.route(url => !url.href.startsWith(baseURL), route => {
    if (route.request().url() === 'https://api.chihui.de/version') {
      return route.fulfill({ body: 'subconverter v0.9.9-test backend' })
    }
    return route.abort()
  })
  await page.goto('/')
})

for (const width of [1280, 375]) {
  test(`默认基础模式、中文标题和 Full.ini（${width}px）`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await expect(page).toHaveTitle('订阅转换')
    await expect(page.locator('.el-card__header')).toContainText('订阅转换')
    await expect(page.getByRole('radio', { name: '基础模式' })).toBeChecked()
    await expect(page.locator('.backend-selector')).toBeHidden()
    await page.getByPlaceholder('支持订阅或ss/ssr/vmess链接').fill(source)
    await page.getByRole('button', { name: '生成订阅链接' }).click()
    const input = page.locator('.el-form-item', { hasText: '定制订阅:' }).locator('input')
    const url = new URL(await input.inputValue())
    expect(url.origin + url.pathname).toBe('https://api.chihui.de/sub')
    expect(url.searchParams.get('config')).toBe(fullConfig)
    expect(url.searchParams.get('url')).toBe(source)
    await page.getByText('进阶模式', { exact: true }).click()
    await expect(page.locator('.backend-selector .el-select__selected-item').filter({ hasText: 'api.chihui.de' })).toHaveText('api.chihui.de')
    await expect(page.getByRole('combobox', { name: '远程配置:' })).toHaveValue('')
    await expect(page.locator('.el-form-item', { hasText: '远程配置:' }).locator('.el-select__placeholder')).toHaveText('请选择（留空使用 Full.ini）')
    const sizes = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth])
    expect(sizes[0]).toBeLessThanOrEqual(sizes[1])
  })
}

test('选择其他远程配置，清空后恢复 Full.ini，仍可使用自定义后端', async ({ page }) => {
  await page.getByText('进阶模式', { exact: true }).click()
  await page.getByPlaceholder('支持订阅或ss/ssr/vmess链接').fill(source)
  const remote = page.locator('.el-form-item', { hasText: '远程配置:' }).locator('.el-select')
  await remote.click()
  await page.getByRole('option', { name: 'Basic(仅GEOIP CN + Final)', exact: true }).click()
  await page.getByRole('button', { name: '生成订阅链接' }).click()
  const output = page.locator('.el-form-item', { hasText: '定制订阅:' }).locator('input')
  expect(new URL(await output.inputValue()).searchParams.get('config')).toContain('special/basic.ini')
  await remote.hover()
  await remote.locator('.el-select__clear').click()
  await page.getByRole('button', { name: '生成订阅链接' }).click()
  expect(new URL(await output.inputValue()).searchParams.get('config')).toBe(fullConfig)
  const backend = page.locator('.backend-selector input')
  await backend.click()
  await backend.fill('https://custom.example/')
  await page.getByRole('option', { name: 'https://custom.example/', exact: true }).click()
  await page.getByRole('button', { name: '生成订阅链接' }).click()
  expect(new URL(await output.inputValue()).origin + new URL(await output.inputValue()).pathname).toBe('https://custom.example/sub')
})
