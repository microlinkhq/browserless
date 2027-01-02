'use strict'

const { getBrowserContext, runServer } = require('@browserless/test')
const sharp = require('sharp')
const { default: test } = require('ava')

const createScreenshot = require('..')
const createSettle = require('../src/settle')

const TIMEOUT = 33000
const STEP_BUDGET = TIMEOUT / 11

const noisePng = () =>
  sharp({
    create: {
      width: 200,
      height: 80,
      channels: 3,
      noise: { type: 'gaussian', mean: 128, sigma: 60 }
    }
  })
    .png()
    .toBuffer()

// 24px stays under the 32px pending threshold, so only decode() can hold the shot.
const page = (markup, add) => `<!doctype html>
<html>
  <body style="margin:0;background:#0c0">
    <h1>Ready</h1>
    ${markup}
    <script>
      window.addEventListener('load', () => {
        const add = (parent, attrs) => {
          const src = attrs.indexOf('src=') === 0 ? '' : 'src="/stalled.png" '
          parent.insertAdjacentHTML('beforeend', '<img alt="" ' + src + attrs + '>')
        }
        ${add}
      })
    </script>
  </body>
</html>`

const hidden = page(
  `<div id="menu" style="display:none"></div>
    <div id="slide" style="visibility:hidden"></div>
    <div id="fold" style="content-visibility:hidden"></div>`,
  `add(document.getElementById('menu'), '')
        add(document.body, 'style="display:block;width:0;height:24px"')
        add(document.body, 'style="display:block;width:24px;height:0"')
        add(document.body, 'width="24" height="24" style="display:block;visibility:hidden"')
        add(document.body, 'width="24" height="24" style="display:block;content-visibility:hidden"')
        add(document.body, 'width="200" height="80" style="display:block;visibility:hidden"')
        add(document.body, 'width="200" height="80" style="display:block;content-visibility:hidden"')
        add(document.body, 'src="/quiet.png" width="200" height="80" style="display:block;content-visibility:hidden"')
        add(document.getElementById('slide'), 'width="24" height="24" style="display:block"')
        add(document.getElementById('fold'), 'width="24" height="24" style="display:block"')`
)

const shown = page(
  '<div id="shown"></div>',
  'add(document.getElementById(\'shown\'), \'width="24" height="24" style="display:block"\')'
)

const faded = page(
  '<div id="shown"></div>',
  'add(document.getElementById(\'shown\'), \'width="24" height="24" style="display:block;opacity:0"\')'
)

const fadedEdge = page(
  '',
  'add(document.body, \'style="display:block;opacity:0;position:fixed;left:0;bottom:-100px;width:400px;height:200px"\')'
)

const noVisibilityApi = page(
  '<div id="shown"></div>',
  'add(document.getElementById(\'shown\'), \'width="24" height="24" style="display:block"\')'
)

const noVisibilityApiHidden = page(
  '',
  'add(document.body, \'width="200" height="80" style="display:block;content-visibility:hidden"\')'
)

const dropCheckVisibility = async page => {
  const client = page.mainFrame().client
  const names = []
  const onContext = event => {
    if (event.context.name) names.push(event.context.name)
  }
  client.on('Runtime.executionContextCreated', onContext)
  await client.send('Runtime.enable')
  await page.goto('about:blank')
  await page
    .mainFrame()
    .isolatedRealm()
    .evaluate(() => 1)
  client.off('Runtime.executionContextCreated', onContext)
  const worldName = names.find(name => name.startsWith('__puppeteer_utility_world__'))
  if (!worldName) throw new Error('missing puppeteer isolated world')
  await client.send('Page.addScriptToEvaluateOnNewDocument', {
    source: 'delete Element.prototype.checkVisibility',
    worldName
  })
}

const trackViewportImageWaits = (goto, waits) => {
  const tracked = (...args) => goto(...args)
  Object.assign(tracked, goto)
  tracked.run = async task => {
    const result = await goto.run(task)
    if (typeof task.debug === 'string' && task.debug.includes('waitForViewportImages')) {
      waits.push({ debug: task.debug, result })
    }
    return result
  }
  return tracked
}

const assertNoViewportImageWait = (t, waits) => {
  t.true(waits.length > 0, 'expected a viewport image check')
  for (const { debug, result } of waits) {
    t.false(result.isRejected, `${debug} waited for the decode budget`)
    t.false(result.value, `${debug} found a pending image`)
  }
}

const servePage = (t, html, stalled) =>
  runServer(t, ({ req, res }) => {
    if (req.url === '/stalled.png' || req.url === '/quiet.png') {
      res.setHeader('content-type', 'image/png')
      res.setHeader('content-length', String(stalled.length))
      if (req.url === '/quiet.png') return
      res.write(stalled.subarray(0, Math.floor(stalled.length / 2)))
      return
    }
    res.setHeader('content-type', 'text/html')
    res.end(html)
  })

const capture = async (t, html, { hideCheckVisibility = false } = {}) => {
  const stalled = await noisePng()
  const url = await servePage(t, html, stalled)
  const browserless = await getBrowserContext(t)
  const started = Date.now()
  const waits = []
  const png = await browserless.withPage((browserPage, goto) => async () => {
    if (hideCheckVisibility) await dropCheckVisibility(browserPage)
    return createScreenshot({ goto: trackViewportImageWaits(goto, waits) })(browserPage)(url, {
      adblock: false,
      timeout: TIMEOUT
    })
  })()
  return { png, duration: Date.now() - started, waits }
}

test('an image that draws nothing and never finishes loading does not hold the capture', async t => {
  const { png, waits } = await capture(t, hidden)
  t.true(png.length > 0)
  assertNoViewportImageWait(t, waits)
})

test('a rendered image that never finishes loading is still decoded', async t => {
  const { png, duration } = await capture(t, shown)
  t.true(png.length > 0)
  t.true(
    duration >= STEP_BUDGET,
    `took ${duration}ms, decode should spend the step budget of ${STEP_BUDGET}ms`
  )
})

test('an opacity-zero image that never finishes loading is still decoded', async t => {
  const { png, duration } = await capture(t, faded)
  t.true(png.length > 0)
  t.true(
    duration >= STEP_BUDGET,
    `took ${duration}ms, a fade-in should spend the step budget of ${STEP_BUDGET}ms`
  )
})

test('a page without checkVisibility still waits on a rendered image', async t => {
  const { png, duration } = await capture(t, noVisibilityApi, { hideCheckVisibility: true })
  t.true(png.length > 0)
  t.true(
    duration >= STEP_BUDGET,
    `took ${duration}ms, a rendered image should spend the step budget of ${STEP_BUDGET}ms`
  )
})

test('a page without checkVisibility still skips an image that draws nothing', async t => {
  const { png, waits } = await capture(t, noVisibilityApiHidden, { hideCheckVisibility: true })
  t.true(png.length > 0)
  assertNoViewportImageWait(t, waits)
})

test('hidden images do not hold the settle scan', async t => {
  const stalled = await noisePng()
  const url = await servePage(t, hidden, stalled)
  const browserless = await getBrowserContext(t)
  const result = await browserless.withPage(browserPage => async () => {
    await browserPage.goto(url, { waitUntil: 'load' })
    await browserPage.waitForFunction(() => document.images.length === 10)
    const scan = async () => {
      const settle = createSettle(browserPage)
      try {
        return await settle.wait()
      } finally {
        await settle.stop()
      }
    }
    const first = await scan()
    return first.symptoms.includes('sparse') ? first : scan()
  })()
  t.true(result.symptoms.includes('sparse'), `symptoms: ${result.symptoms.join(', ')}`)
  t.false(result.symptoms.includes('images'), `symptoms: ${result.symptoms.join(', ')}`)
})

test('an opacity-zero image across the viewport edge keeps the settle scan waiting', async t => {
  const { png, duration } = await capture(t, fadedEdge)
  t.true(png.length > 0)
  t.true(
    duration >= STEP_BUDGET,
    `took ${duration}ms, settle should spend the step budget of ${STEP_BUDGET}ms`
  )
})
