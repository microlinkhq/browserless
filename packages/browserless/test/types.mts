import createBrowser from '../index.js'
import type { HTTPResponse, Page } from 'puppeteer'

async function check () {
  const browser = createBrowser({ timeout: 25000, headless: true, args: ['--no-sandbox'] })
  // @ts-expect-error the factory returns the instance, not a promise
  void browser.then

  const context = await browser.createContext({ retry: 2 })

  const buffer: Buffer = await context.screenshot('https://example.com', {
    type: 'png',
    element: '#hero',
    waitUntil: 'auto'
  })
  const pdf: Uint8Array = await context.pdf('https://example.com', { format: 'A4', margin: { top: '1cm' } })
  const html: string = await context.html('https://example.com')
  const text: string = await context.text('https://example.com', { waitUntil: 'load' })
  const base64: string = await context.screenshot('https://example.com', { encoding: 'base64' })
  // @ts-expect-error screenshot takes a url, not a page
  await context.screenshot({} as Page)

  const getTitle = context.evaluate(
    async (page: Page, response: HTTPResponse | null | undefined, error: Error | undefined) => {
      void [response, error]
      return page.title()
    }
  )
  const title: string = await getTitle('https://example.com', { timeout: 10000 })

  const getCookies = context.withPage((page, goto) => async (url: string) => {
    const { response, device, error } = await goto(page, { url })
    void [response, device, error]
    return page.cookies()
  })
  const cookies = await getCookies('https://example.com')
  const firstName: string | undefined = cookies[0]?.name
  // @ts-expect-error withPage keeps the wrapped function's arguments
  await getCookies(42)

  const { userAgent, viewport } = context.getDevice({ device: 'iPad' })
  const width: number | undefined = viewport?.width
  const hardware = await context.report({ benchmark: true })
  const cores: number = hardware.cpu.cores

  await context.destroyContext()
  await browser.close()
  const closed: boolean = browser.isClosed()

  void [buffer, base64, pdf, html, text, title, firstName, userAgent, width, cores, closed]
}

void check
