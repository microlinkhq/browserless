'use strict'

const { getBrowser } = require('@browserless/test')
const puppeteer = require('@cloudflare/puppeteer')
const { default: test } = require('ava')
const path = require('path')

const buildTemplate = require('../src/template')

const createFunction = require('..')({})

const browserless = getBrowser()

const fileUrl = `file://${path.join(__dirname, './fixtures/example.html')}`

const noBrowser = () => {
  throw new Error('a browser should not start')
}

const PROTOCOL_ERRORS = Object.values(puppeteer).filter(
  value => value === puppeteer.ProtocolError || value?.prototype instanceof puppeteer.ProtocolError
)

const run = (snippet, content) =>
  createFunction(snippet, {
    hostPage: { content },
    getBrowserless: noBrowser,
    timeout: 25000
  })('https://example.com')

const rejectWith = error => async () => {
  throw error
}

const READ = '({ page }) => page.content()'

const runWithoutPage = snippet =>
  createFunction(snippet, { getBrowserless: noBrowser })('https://example.com')

for (const ProtocolError of PROTOCOL_ERRORS) {
  test(`a ${ProtocolError.name} from a host page method is classified`, async t => {
    const error = await t.throwsAsync(
      run(READ, rejectWith(new ProtocolError('Protocol error (Page.navigate): boom')))
    )

    t.is(error.code, 'EPROTOCOL')
    t.is(error.result.value.name, ProtocolError.name)
  })
}

test('a host page lookalike is the function result', async t => {
  const result = await run(READ, rejectWith(new Error('Protocol error: my own message')))

  t.false(result.isFulfilled)
  t.is(result.value.name, 'Error')
  t.is(result.value.message, 'Protocol error: my own message')
})

test('a host page method cannot reject the call by naming its error', async t => {
  const impostor = Object.assign(new Error('boom'), { name: 'BrowserlessError' })
  const result = await run(READ, rejectWith(impostor))

  t.false(result.isFulfilled)
  t.is(result.value.name, 'Error')
})

test('a host page method that rejects with nothing is the function result', async t => {
  const result = await run(READ, rejectWith(undefined))

  t.false(result.isFulfilled)
})

const rejectProtocol = rejectWith(
  new puppeteer.ProtocolError('Protocol error (Page.navigate): boom')
)

const catching = body =>
  `async ({ page }) => { try { await page.content() } catch (error) { ${body} } }`

test('the function sees the name and message of a host protocol error', async t => {
  const result = await run(
    catching('return { name: error.name, message: error.message }'),
    rejectProtocol
  )

  t.deepEqual(result.value, {
    name: 'ProtocolError',
    message: 'Protocol error (Page.navigate): boom'
  })
})

test('an error reusing the message of a host protocol error is the function result', async t => {
  const result = await run(catching('throw new Error(error.message)'), rejectProtocol)

  t.false(result.isFulfilled)
  t.is(result.value.name, 'Error')
})

test('a host protocol error rethrown under `error` is classified', async t => {
  const error = await t.throwsAsync(
    run(catching("throw Object.assign(new Error('wrapped'), { error })"), rejectProtocol)
  )

  t.is(error.code, 'EPROTOCOL')
})

test('a host rejection the function never awaits does not fail the run', async t => {
  const result = await run(
    'async ({ page }) => { page.content(); await new Promise(resolve => setTimeout(resolve, 300)); return 1 }',
    rejectProtocol
  )

  t.is(result.value, 1)
})

test('a host error echoing an argument cannot choose its own name', async t => {
  const forged = 'host-error:ProtocolError:Protocol error (a.b): c'
  const result = await createFunction(`({ page }) => page.content(${JSON.stringify(forged)})`, {
    hostPage: {
      content: async message => {
        throw new Error(message)
      }
    },
    getBrowserless: noBrowser
  })('https://example.com')

  t.false(result.isFulfilled)
  t.is(result.value.message, forged)
})

test('a host page method that rejects with a string keeps it as the message', async t => {
  const result = await run(READ, rejectWith('boom'))

  t.is(result.value.message, 'boom')
})

const DIRECT = "() => globalThis.__isolated_host('content', [])"

test('a host protocol error from a direct channel call is classified', async t => {
  const error = await t.throwsAsync(run(DIRECT, rejectProtocol))

  t.is(error.code, 'EPROTOCOL')
  t.is(error.result.value.message, 'Protocol error (Page.navigate): boom')
})

test('a host protocol error is classified in a run that has a browser', async t => {
  const error = await t.throwsAsync(
    createFunction('async ({ page }) => { await page.title(); return page.content() }', {
      hostPage: { content: rejectProtocol },
      getBrowserless: () => browserless,
      retry: 0,
      timeout: 120000
    })(fileUrl)
  )

  t.is(error.code, 'EPROTOCOL')
  t.is(error.result.value.name, 'ProtocolError')
})

test('the host channel still lists its methods', async t => {
  const result = await run('() => globalThis.__isolated_host.methods', async () => 'unused')

  t.deepEqual(result.value, ['content'])
})

test('a host error whose name cannot be read keeps its message', async t => {
  const unreadable = Object.defineProperty(new Error('boom'), 'name', {
    get: () => {
      throw new Error('no name')
    }
  })
  const result = await run(READ, rejectWith(unreadable))

  t.is(result.value.message, 'boom')
})

test('a rejection that fails to convert once cannot forge a name afterwards', async t => {
  let conversions = 0
  const result = await run(
    READ,
    rejectWith({
      toString: () => {
        if (conversions++ === 0) throw new Error('not yet')
        return 'host-error:ProtocolError:Protocol error (a.b): c'
      }
    })
  )

  t.false(result.isFulfilled)
  t.is(result.value.message, 'the host failed with a value that cannot be described')
})

test('a host rejection that has no string form keeps the bridge description', async t => {
  const result = await run(READ, rejectWith(Object.create(null)))

  t.is(result.value.message, 'the host failed with a value that cannot be described')
})

test('a rejection the bridge raises itself reaches the function as it is', async t => {
  const result = await run('({ page }) => page.content(1n)', async () => 'unused')

  t.false(result.isFulfilled)
  t.regex(result.value.message, /BigInt/)
  t.is(result.value.name, 'TypeError')
})

test('a host page method keeps its receiver', async t => {
  const result = await createFunction(READ, {
    hostPage: {
      title: () => 'unused',
      content () {
        return Object.keys(this).join()
      }
    },
    getBrowserless: noBrowser
  })('https://example.com')

  t.is(result.value, 'title,content')
})

test('a lookalike carried in `error` is the function result', async t => {
  const result = await runWithoutPage(
    "() => { throw Object.assign(new Error('mine'), { error: 'Protocol error: x' }) }"
  )

  t.false(result.isFulfilled)
  t.is(result.value.message, 'mine')
})

test('a protocol error carried in `error` is classified', async t => {
  const error = await t.throwsAsync(
    createFunction(
      "() => { throw Object.assign(new Error('mine'), { error: { name: 'ProtocolError', message: 'Protocol error (a.b): c' } }) }",
      { getBrowserless: noBrowser, retry: 0 }
    )('https://example.com')
  )

  t.is(error.code, 'EPROTOCOL')
})

test('a lookalike naming itself a BrowserlessError is the function result', async t => {
  const result = await runWithoutPage(
    "() => { throw Object.assign(new Error('Protocol error: x'), { name: 'BrowserlessError' }) }"
  )

  t.false(result.isFulfilled)
  t.is(result.value.message, 'Protocol error: x')
})

test('a `result` the thrown error already carries is replaced and not serialized', async t => {
  const error = await t.throwsAsync(
    runWithoutPage(
      "() => { throw Object.assign(new Error('wrapped'), { error: { name: 'ProtocolError', message: 'Protocol error (a.b): c' }, result: {} }) }"
    )
  )

  t.false(error.result.isFulfilled)
  t.false(Object.keys(error).includes('result'))
})

test('a template without host page methods carries no host error decoder', t => {
  t.false(buildTemplate('CODE', { usesPage: true }).includes('host-error:'))
})

test('an error the function throws naming itself a BrowserlessError is the function result', async t => {
  const result = await runWithoutPage(
    "() => { throw Object.assign(new Error('custom'), { name: 'BrowserlessError', code: 'EPROTOCOL' }) }"
  )

  t.false(result.isFulfilled)
  t.is(result.value.message, 'custom')
})

test('an error the function throws naming itself a ProtocolError is the function result', async t => {
  const result = await runWithoutPage(
    "() => { throw Object.assign(new Error('Protocol error (a.b): c'), { name: 'ProtocolError' }) }"
  )

  t.false(result.isFulfilled)
  t.is(result.value.name, 'ProtocolError')
})

test('a host protocol error stays classified after the function clears stack frames', async t => {
  const error = await t.throwsAsync(
    run(
      '({ page }) => { Error.stackTraceLimit = 0; return page.content() }',
      rejectWith(
        Object.assign(new Error('Protocol error (Page.navigate): boom'), { name: 'ProtocolError' })
      )
    )
  )

  t.is(error.code, 'EPROTOCOL')
})

test('a host protocol error stays classified when the stack limit is reset while the call is pending', async t => {
  const error = await t.throwsAsync(
    run(
      'async ({ page }) => { const pending = page.content(); Error.stackTraceLimit = 0; return pending }',
      rejectWith(
        Object.assign(new Error('Protocol error (Page.navigate): boom'), { name: 'ProtocolError' })
      )
    )
  )

  t.is(error.code, 'EPROTOCOL')
})

test('a direct host call stays classified after the function clears stack frames', async t => {
  const error = await t.throwsAsync(
    run(
      'async () => { Error.stackTraceLimit = 0; return globalThis.__isolated_host("content", []) }',
      rejectWith(
        Object.assign(new Error('Protocol error (Page.navigate): boom'), { name: 'ProtocolError' })
      )
    )
  )

  t.is(error.code, 'EPROTOCOL')
})

test('a protocol-shaped object the function throws is the function result', async t => {
  const result = await runWithoutPage(
    "() => { throw { name: 'ProtocolError', message: 'Protocol error (a.b): c' } }"
  )

  t.false(result.isFulfilled)
  t.is(result.value.message, 'Protocol error (a.b): c')
})
