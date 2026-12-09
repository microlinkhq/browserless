import createBrowser from '../index.js'
import type { HTTPResponse, Page } from 'puppeteer'

declare function onExit (handler: (code: number | null | undefined, signal: NodeJS.Signals | null) => true | void): void

async function check () {
  const browser = createBrowser({ timeout: 25000, headless: true, args: ['--no-sandbox'] })
  // @ts-expect-error the factory returns the instance, not a promise
  void browser.then

  onExit(() => { browser.close() })

  const context = await browser.createContext({
    retry: 2,
    proxyServer: 'http://localhost:8080',
    downloadBehavior: { policy: 'deny' }
  })

  const buffer: Buffer = await context.screenshot('https://example.com', {
    type: 'png',
    element: '#hero',
    waitUntil: 'auto'
  })
  const pdf: Uint8Array = await context.pdf('https://example.com', { format: 'A4', margin: { top: '1cm' } })
  const pdfWithMargin: Uint8Array = await context.pdf('https://example.com', { margin: '1cm' })
  const html: string = await context.html('https://example.com')
  const text: string = await context.text('https://example.com', { waitUntil: 'load' })
  const base64: string = await context.screenshot('https://example.com', { encoding: 'base64' })
  const binary: Buffer = await context.screenshot('https://example.com', { encoding: 'binary' })
  const encoding = Math.random() > 0.5 ? 'base64' as const : 'binary' as const
  // @ts-expect-error an encoding only known at run time can produce a base64 string
  const unknownEncoding: Buffer = await context.screenshot('https://example.com', { encoding })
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
  const { viewport: partialViewport } = context.getDevice({ viewport: { width: 10 } })
  // @ts-expect-error a viewport without a matching device is returned as given
  const height: number = partialViewport!.height
  const hardware = await context.report({ benchmark: true })
  const cores: number = hardware.cpu.cores

  await context.respawn()
  await browser.respawn({ force: true })
  await context.destroyContext()
  await browser.close()
  const closed: boolean = browser.isClosed()

  void [buffer, base64, binary, unknownEncoding, height, pdf, pdfWithMargin, html, text, title, firstName, userAgent, width, cores, closed]
}

void check
