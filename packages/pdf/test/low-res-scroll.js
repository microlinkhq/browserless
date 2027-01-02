'use strict'

const { getBrowserContext, runServer } = require('@browserless/test')
const { default: test } = require('ava')

const createPdf = require('..')

const METRICS_OVERRIDE = 'Emulation.setDeviceMetricsOverride'
const TIMEOUT = 30000
const HEIGHT = 20000
const SECTION_EVERY_PX = 2000
const SECTIONS = Math.floor((HEIGHT - 1) / SECTION_EVERY_PX)
const STRIPES = 'repeating-linear-gradient(0deg,#c84,#c84 40px,#26c 40px,#26c 80px)'

const html = `<!doctype html>
<html>
  <title>Lazy sections</title>
  <body style="margin:0;position:relative;height:${HEIGHT}px;background:${STRIPES}">
    ${Array.from(
      { length: SECTIONS },
      (_, index) =>
        `<div class="section" style="position:absolute;top:${
          (index + 1) * SECTION_EVERY_PX
        }px;width:600px;height:400px"></div>`
    ).join('')}
    <script>
      const observer = new IntersectionObserver(entries => {
        for (const { isIntersecting, target } of entries) if (isIntersecting) target.textContent = 'Loaded'
      })
      for (const section of document.querySelectorAll('.section')) observer.observe(section)
    </script>
  </body>
</html>`

const withoutDates = pdf =>
  Buffer.from(pdf)
    .toString('latin1')
    .replace(/\/(CreationDate|ModDate) \(.*?\)/g, '')

const print = async (t, opts) => {
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end(html)
  })
  const browserless = await getBrowserContext(t)
  return browserless.withPage((page, goto) => async () => {
    const client = page._client()
    const send = client.send.bind(client)
    const scales = []
    client.send = (method, params, ...rest) => {
      if (method === METRICS_OVERRIDE && params.scale !== undefined) scales.push(params.scale)
      return send(method, params, ...rest)
    }
    const pdf = await createPdf({ goto })(page)(url, { adblock: false, timeout: TIMEOUT, ...opts })
    const loaded = await page.evaluate(
      () => [...document.querySelectorAll('.section')].filter(node => node.textContent).length
    )
    return { loaded, pdf: withoutDates(pdf), scales }
  })()
}

for (const waitUntil of ['auto', 'load']) {
  test(`with lowResScroll a pdf that waits until ${waitUntil} is the same as without it`, async t => {
    const full = await print(t, { waitUntil })
    const lowRes = await print(t, { waitUntil, lowResScroll: true })

    t.deepEqual(full.scales, [])
    t.deepEqual(lowRes.scales, [0.1, 1], 'drawn small once, and in full before the print')
    t.is(lowRes.loaded, SECTIONS)
    t.is(full.loaded, SECTIONS)
    t.true(lowRes.pdf === full.pdf, 'the two PDFs are equal')
  })
}
