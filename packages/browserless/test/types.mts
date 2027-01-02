import createBrowser from '../index.js'
import type { HTTPResponse, Page, PDFMargin, Viewport } from 'puppeteer'

declare function onExit (handler: (code: number | null | undefined, signal: NodeJS.Signals | null) => true | void): void

type Declared<T, K extends string> = K extends keyof T ? (unknown extends T[K] ? false : true) : false
type DeclaresAll<T, K extends string> = false extends (K extends string ? Declared<T, K> : never) ? false : true
type Assert<T extends true> = T
type FirstArg<F extends (...args: any[]) => unknown> = NonNullable<Parameters<F>[0]>

export type DeclaredKeys = [
  Assert<DeclaresAll<createBrowser.BrowserlessOptions, 'timeout' | 'headless' | 'args' | 'executablePath' | 'mode' | 'proxyServer' | 'proxyBypassList'>>,
  Assert<DeclaresAll<createBrowser.ContextOptions, 'retry' | 'timeout' | 'proxyServer' | 'proxyBypassList' | 'downloadBehavior'>>,
  Assert<DeclaresAll<createBrowser.GotoOptions, 'waitUntil' | 'timeout' | 'headers' | 'device' | 'adblock' | 'hideBlockedFrames' | 'flattenShadowDOM'>>,
  Assert<DeclaresAll<createBrowser.ScreenshotOptions, 'type' | 'quality' | 'fullPage' | 'element' | 'clip' | 'omitBackground' | 'encoding' | 'codeScheme' | 'overlay'>>,
  Assert<DeclaresAll<createBrowser.PdfOptions, 'margin' | 'format' | 'waitUntil' | 'releaseBlankCanvases'>>,
  Assert<DeclaresAll<createBrowser.GotoResult, 'response' | 'device' | 'error'>>,
  Assert<DeclaresAll<createBrowser.Context, 'respawn' | 'context' | 'browser' | 'evaluate' | 'goto' | 'html' | 'page' | 'pdf' | 'screenshot' | 'text' | 'getDevice' | 'report' | 'destroyContext' | 'withPage'>>,
  Assert<DeclaresAll<createBrowser.Browserless, 'createContext' | 'respawn' | 'warmup' | 'browser' | 'close' | 'isClosed'>>,
  Assert<DeclaresAll<createBrowser.HardwareInfo, 'browser' | 'environment' | 'os' | 'cpu' | 'memory' | 'gpu' | 'performance'>>,
  Assert<DeclaresAll<createBrowser.WithPageOptions, 'timeout' | 'keepPage'>>,
  Assert<DeclaresAll<FirstArg<createBrowser.Context['getDevice']>, 'device' | 'headers' | 'viewport'>>,
  Assert<DeclaresAll<FirstArg<createBrowser.Context['report']>, 'benchmark'>>,
  Assert<DeclaresAll<FirstArg<createBrowser.Context['destroyContext']>, 'force'>>,
  Assert<DeclaresAll<FirstArg<createBrowser.Browserless['respawn']>, 'force'>>,
  Assert<DeclaresAll<FirstArg<createBrowser.Browserless['close']>, 'force' | 'signal'>>,
  Assert<DeclaresAll<NonNullable<Parameters<createBrowser.Context['evaluate']>[1]>, 'keepPage'>>
]

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false

export type AcceptedValues = [
  Assert<Equal<createBrowser.LaunchOptions['headless'], boolean | 'shell' | undefined>>,
  Assert<Equal<createBrowser.LaunchOptions['mode'], 'launch' | 'connect' | undefined>>,
  Assert<Equal<createBrowser.GotoOptions['waitUntil'], 'auto' | 'load' | 'domcontentloaded' | 'networkidle0' | 'networkidle2' | undefined>>,
  Assert<Equal<createBrowser.ScreenshotOptions['type'], 'png' | 'jpeg' | 'webp' | undefined>>,
  Assert<DeclaresAll<createBrowser.ScreenshotOptions, 'captureBeyondViewport' | 'fromSurface' | 'optimizeForSpeed' | 'path'>>,
  Assert<Equal<createBrowser.ScreenshotOptions['encoding'], 'binary' | 'base64' | undefined>>,
  Assert<Equal<createBrowser.ScreenshotOptions['codeScheme'], string | false | undefined>>,
  Assert<Equal<createBrowser.PdfOptions['margin'], PDFMargin | string | undefined>>,
  Assert<Equal<createBrowser.GotoResult['response'], HTTPResponse | null | undefined>>,
  Assert<Equal<createBrowser.GotoResult['error'], Error | undefined>>,
  Assert<Equal<createBrowser.Device['userAgent'], string | undefined>>,
  Assert<Equal<createBrowser.Device['viewport'], Partial<Viewport> | undefined>>,
  Assert<Equal<ReturnType<createBrowser.Browserless['respawn']>, false | Promise<unknown>>>,
  Assert<Equal<createBrowser.HardwareInfo['gpu']['type'], 'hardware' | 'software' | null>>
]

async function check () {
  const browser = createBrowser({ timeout: 25000, headless: 'shell', args: ['--no-sandbox'] })
  const headful = createBrowser({ headless: false })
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
  // @ts-expect-error pdf resolves to the Uint8Array Puppeteer returns, not a Buffer
  const pdfBuffer: Buffer = await context.pdf('https://example.com')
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
    await goto(page, { html: '<p>hello</p>' })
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
  await browser.close({ force: true, signal: 'SIGTERM' })
  const closed: boolean = browser.isClosed()
  const driver: unknown = createBrowser.driver

  void [buffer, base64, binary, unknownEncoding, height, pdfBuffer, pdf, pdfWithMargin, html, text, title, firstName, userAgent, width, cores, closed, driver, headful]
}

void check
