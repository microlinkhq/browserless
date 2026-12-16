'use strict'

const { spawnSync } = require('child_process')
const { default: test } = require('ava')

const PAGE_URL = 'data:text/html,<title>retry</title>'

const countAttempts = fnOpts => {
  const script = `
    const Module = require('module')
    const originalLoad = Module._load
    const { protocolError } = require(${JSON.stringify(require.resolve('@browserless/errors'))})

    let attempts = 0
    Module._load = function (request, parent, isMain) {
      if (request === 'isolated-function') {
        return () => {
          const instance = () => async () => {
            attempts += 1
            return { isFulfilled: false, value: protocolError({ message: 'Target closed' }) }
          }
          instance.teardown = async () => {}
          return instance
        }
      }
      return originalLoad(request, parent, isMain)
    }

    const browser = require(${JSON.stringify(require.resolve('browserless'))})()
    const browserlessFunction = require(${JSON.stringify(require.resolve('..'))})()
    const fn = browserlessFunction(({ page }) => page.title(), {
      getBrowserless: () => browser,
      ...${JSON.stringify(fnOpts)}
    })

    fn(${JSON.stringify(PAGE_URL)})
      .catch(error => error)
      .then(async outcome => {
        await browser.close()
        process.stdout.write(JSON.stringify({ attempts, code: outcome.code }))
      })
  `
  const { status, stdout, stderr } = spawnSync(process.execPath, ['-e', script], {
    encoding: 'utf8'
  })
  if (status !== 0) throw new Error(stderr)
  return JSON.parse(stdout)
}

test('retry: 0 runs a page function once on the default path', t => {
  t.deepEqual(countAttempts({ retry: 0 }), { attempts: 1, code: 'EPROTOCOL' })
})

test('retry bounds the attempts on the default path', t => {
  t.deepEqual(countAttempts({ retry: 1 }), { attempts: 2, code: 'EPROTOCOL' })
})

test('the default path retries twice when retry is not set', t => {
  t.deepEqual(countAttempts({}), { attempts: 3, code: 'EPROTOCOL' })
})
