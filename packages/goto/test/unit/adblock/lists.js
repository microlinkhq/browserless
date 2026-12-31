'use strict'

const { spawnSync } = require('child_process')
const { gunzipSync } = require('zlib')
const { default: test } = require('ava')
const { PuppeteerBlocker, Request, fullLists } = require('@ghostery/adblocker-puppeteer')
const fs = require('fs')
const http = require('http')
const os = require('os')
const path = require('path')

const {
  HAGEZI_MULTI_PRO_URLS,
  createFetch,
  fetch,
  fetchEngineSource,
  toThirdPartyRules
} = require('../../../scripts/build-engine')
const { parseEngine } = require('../../../src/engine')

const HAGEZI_LIST = [
  '[Adblock Plus]',
  '! Title: HaGeZi fixture',
  '||tracker.example^',
  '  ||telemetry.vendor.example^  ',
  ''
].join('\n')

const engine = PuppeteerBlocker.parse(toThirdPartyRules(HAGEZI_LIST).join('\n'))

const isBlocked = (url, sourceUrl, type = 'script') =>
  engine.match(Request.fromRawDetails({ url, type, sourceUrl })).match

test('keeps only domain rules and scopes them to third party requests', t => {
  t.deepEqual(toThirdPartyRules(HAGEZI_LIST), [
    '||tracker.example^$third-party',
    '||telemetry.vendor.example^$third-party'
  ])
})

test('blocks a listed domain loaded by another site', t => {
  t.true(isBlocked('https://tracker.example/t.js', 'https://news.example.org/'))
  t.true(isBlocked('https://telemetry.vendor.example/v1', 'https://news.example.org/', 'xhr'))
})

test('allows a listed domain on its own site', t => {
  t.false(isBlocked('https://tracker.example/app.js', 'https://tracker.example/'))
  t.false(
    isBlocked('https://tracker.example/app.css', 'https://www.tracker.example/', 'stylesheet')
  )
  t.false(isBlocked('https://telemetry.vendor.example/app.js', 'https://vendor.example/'))
})

test('builds the engine from every ghostery list, its resources, and third-party hagezi rules', async t => {
  const ghostery = '[Adblock Plus]\n! Title: a header\n||ads.example^$script'
  const resources = JSON.stringify({
    redirects: [
      { name: 'noop.js', aliases: [], body: 'void 0', contentType: 'application/javascript' }
    ],
    scriptlets: []
  })
  const urls = []
  const fetchImpl = url => {
    urls.push(url)
    let body = ghostery
    if (HAGEZI_MULTI_PRO_URLS.includes(url)) body = '||tracker.example^'
    else if (url.endsWith('/ublock-origin/resources.json')) body = resources
    return Promise.resolve({ text: () => Promise.resolve(body) })
  }

  const engine = parseEngine(await fetchEngineSource(fetchImpl))
  const match = (url, sourceUrl, type) =>
    engine.match(Request.fromRawDetails({ url, sourceUrl, type })).match
  const resourcesUrl = urls.find(url => url.endsWith('/ublock-origin/resources.json'))

  t.deepEqual([...urls].sort(), [...fullLists, HAGEZI_MULTI_PRO_URLS[0], resourcesUrl].sort())
  t.true(match('https://ads.example/a.js', 'https://news.example.org/', 'script'))
  t.false(match('https://ads.example/a.png', 'https://news.example.org/', 'image'))
  t.true(match('https://tracker.example/t.js', 'https://news.example.org/', 'script'))
  t.false(match('https://tracker.example/app.js', 'https://tracker.example/', 'script'))
  t.is(engine.resources.checksum, String(resources.length))
  t.deepEqual(
    engine.resources.resources.map(resource => resource.body),
    ['void 0']
  )
})

const FIRST_ATTEMPT_FAILURES = {
  'cut short of its content length': res => {
    res.writeHead(200, { 'content-length': 100 })
    res.write('||ads', () => res.socket.end())
  },
  'dropped before the response': res => res.socket.destroy()
}

const WITHOUT_RULES = '[Adblock Plus]\n! Title: only a header\n\n  ! an indented comment\n'

test('a list without rules is an error that names it', async t => {
  for (const emptyUrl of fullLists) {
    const fetchImpl = url =>
      Promise.resolve({ text: async () => (url === emptyUrl ? WITHOUT_RULES : '||ads.example^') })
    await t.throwsAsync(fetchEngineSource(fetchImpl), {
      message: `${emptyUrl} has no filter rules`
    })
  }
})

const UNUSABLE_SOURCES = {
  'answers with an error': () => Promise.reject(new Error('Response code 404 (Not Found)')),
  'breaks off the body': async () => ({ text: () => Promise.reject(new Error('aborted')) }),
  'has no rules': async () => ({ text: async () => WITHOUT_RULES }),
  'serves a web page': async () => ({ text: async () => '<!doctype html>\n<p>gone</p>' })
}

const fetchFromHagezi = async (unusable, answer) => {
  const requested = []
  const hageziFetchImpl = url => {
    requested.push(url)
    const index = HAGEZI_MULTI_PRO_URLS.indexOf(url)
    if (index < unusable) return answer()
    return Promise.resolve({ text: async () => `||source-${index}.example^` })
  }
  const fetchImpl = async () => ({ text: async () => '||ads.example^' })
  const source = fetchEngineSource(fetchImpl, hageziFetchImpl)
  return { source, requested }
}

test('hagezi is downloaded from the build mirror, then gitlab, then codeberg', t => {
  t.deepEqual(
    HAGEZI_MULTI_PRO_URLS.map(url => new URL(url).host),
    ['hagezi-mirror.dnsbunker.org', 'gitlab.com', 'codeberg.org']
  )
})

for (const [problem, answer] of Object.entries(UNUSABLE_SOURCES)) {
  for (const unusable of [0, 1, 2]) {
    test(`hagezi uses source ${unusable} when every one before it ${problem}`, async t => {
      const { source, requested } = await fetchFromHagezi(unusable, answer)
      const { filters } = await source
      t.true(filters.endsWith(`\n||source-${unusable}.example^$third-party`))
      t.deepEqual(requested, HAGEZI_MULTI_PRO_URLS.slice(0, unusable + 1))
    })
  }

  test(`the build fails when every hagezi source ${problem}`, async t => {
    const { source, requested } = await fetchFromHagezi(3, answer)
    const error = await t.throwsAsync(source)
    t.true(error.message.startsWith('every HaGeZi source failed'))
    for (const url of HAGEZI_MULTI_PRO_URLS) t.true(error.message.includes(`\n${url}: `))
    t.deepEqual(requested, HAGEZI_MULTI_PRO_URLS)
  })
}

test('a download gives up after the retries it was given', async t => {
  const server = await serveUnavailable(t, 7)
  await t.throwsAsync((await createFetch({ backoff: 1, retries: 2 })(server.url)).text())
  t.is(server.requests.length, 3)
})

for (const [failure, fail] of Object.entries(FIRST_ATTEMPT_FAILURES)) {
  test(`a download ${failure} is retried`, async t => {
    let requests = 0
    const server = http.createServer((req, res) => {
      if (++requests > 1) return res.end('||ads.example^')
      fail(res)
    })
    await new Promise(resolve => server.listen(0, resolve))
    t.teardown(() => server.close())
    const response = await fetch(`http://127.0.0.1:${server.address().port}`)
    t.is(await response.text(), '||ads.example^')
    t.is(requests, 2)
  })
}

const serveUnavailable = async (t, outages) => {
  const requests = []
  const server = http.createServer((req, res) => {
    if (requests.push(Date.now()) > outages) return res.end('||ads.example^')
    res.writeHead(503, { 'retry-after': '0' })
    res.end()
  })
  await new Promise(resolve => server.listen(0, resolve))
  t.teardown(() => server.close())
  return { url: `http://127.0.0.1:${server.address().port}`, requests }
}

test('a download survives a 503 on every retry', async t => {
  const server = await serveUnavailable(t, 6)
  t.is(await (await createFetch({ backoff: 1 })(server.url)).text(), '||ads.example^')
  t.is(server.requests.length, 7)
})

test('a download fails once the 503 outlasts every retry', async t => {
  const server = await serveUnavailable(t, 7)
  const error = await t.throwsAsync((await createFetch({ backoff: 1 })(server.url)).text())
  t.is(error.response.statusCode, 503)
  t.is(server.requests.length, 7)
})

test('retries back off even when the server asks for none', async t => {
  const server = await serveUnavailable(t, 2)
  await (await fetch(server.url)).text()
  const [first, second, third] = server.requests
  t.true(second - first >= 990, `${second - first}ms`)
  t.true(third - second >= 1990, `${third - second}ms`)
})

test('fetch supplies every response method the adblocker declares', t => {
  const result = spawnSync(
    process.execPath,
    [
      '-r',
      path.join(__dirname, '../../fixtures/build-engine-hook.js'),
      path.join(__dirname, '../../fixtures/fetch-methods.js')
    ],
    {
      cwd: path.join(__dirname, '../../..'),
      env: process.env,
      encoding: 'utf8'
    }
  )
  t.is(result.status, 0, result.stderr)
  t.is(result.stdout.trim(), 'text:string,arrayBuffer:object,json:object')
})

const runBuild = (t, env) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adblock-engine-'))
  t.teardown(() => fs.rmSync(dir, { recursive: true, force: true }))
  const { status, stderr } = spawnSync(
    process.execPath,
    [
      '-r',
      path.join(__dirname, '../../fixtures/build-engine-hook.js'),
      path.join(__dirname, '../../../scripts/build-engine.js')
    ],
    {
      cwd: path.join(__dirname, '../../..'),
      env: { ...process.env, ENGINE_DIR: dir, ...env },
      encoding: 'utf8'
    }
  )
  return { dir, status, stderr }
}

test('running the build writes that engine and the source it came from', t => {
  const { dir, status, stderr } = runBuild(t)
  t.is(status, 0, stderr)
  const read = file => fs.readFileSync(path.join(dir, file))
  const engines = {
    prebuilt: PuppeteerBlocker.deserialize(new Uint8Array(read('engine.bin'))),
    parsed: parseEngine(JSON.parse(gunzipSync(read('engine-source.json.gz'))))
  }
  for (const [name, built] of Object.entries(engines)) {
    const match = (url, sourceUrl, type) =>
      built.match(Request.fromRawDetails({ url, sourceUrl, type })).match
    t.true(match('https://tracker.example/t.js', 'https://news.example.org/', 'script'), name)
    t.false(match('https://tracker.example/app.js', 'https://tracker.example/', 'script'), name)
    t.true(match('https://ads.example/a.js', 'https://news.example.org/', 'script'), name)
    t.false(match('https://ads.example/a.png', 'https://news.example.org/', 'image'), name)
  }
})

for (const list of ['ghostery', 'hagezi']) {
  test(`the build writes nothing when the ${list} rules are empty`, t => {
    const { dir, status, stderr } = runBuild(t, { EMPTY_LIST: list })
    t.is(status, 1)
    t.regex(stderr, /has no filter rules/)
    t.deepEqual(fs.readdirSync(dir), [])
  })
}

test('the build succeeds while only the last hagezi host is up', t => {
  const { status, stderr } = runBuild(t, { DOWN_HOSTS: 'hagezi-mirror.dnsbunker.org,gitlab.com' })
  t.is(status, 0, stderr)
  t.regex(stderr, /hagezi-mirror\.dnsbunker\.org is down/)
  t.regex(stderr, /gitlab\.com is down/)
})

test('the build writes nothing when every hagezi host is down', t => {
  const { dir, status, stderr } = runBuild(t, {
    DOWN_HOSTS: 'hagezi-mirror.dnsbunker.org,gitlab.com,codeberg.org'
  })
  t.is(status, 1)
  t.regex(stderr, /every HaGeZi source failed/)
  t.deepEqual(fs.readdirSync(dir), [])
})
