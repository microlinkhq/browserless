/* eslint-disable no-new-func */

'use strict'

const { spawnSync } = require('child_process')
const { default: test } = require('ava')

const template = require('../src/template')

test('use a simplified template if page is not used', t => {
  {
    const code = () => {
      function isStrict () {
        return !this
      }
      return isStrict()
    }

    t.is(template(code.toString()).includes('puppeteer'), false)
  }
  {
    const code = () => ({ page: 'title' })
    t.is(template(code.toString()).includes('puppeteer'), false)
  }
  {
    const code = () => 'page'
    t.is(template(code.toString()).includes('puppeteer'), false)
  }
})

test('a strict target miss disconnects the browser', t => {
  const source = template('({ page }) => page.title()')
  const tryAt = source.indexOf('try {')
  const throwAt = source.indexOf('if (strictTarget) throw')
  const finallyAt = source.lastIndexOf('finally')
  t.true(tryAt !== -1 && tryAt < throwAt && throwAt < finallyAt)
  t.regex(
    source.slice(finallyAt),
    /finally\s*\{\s*await timed\('disconnect', \(\) => browser\.disconnect\(\)\)/
  )
})

test('require puppeteer if page is used', t => {
  {
    const code = ({ page }) => page.title()
    t.is(template(code.toString()).includes('puppeteer'), true)
  }
  {
    const code = ({ page: p }) => p.title()
    t.is(template(code.toString()).includes('puppeteer'), true)
  }
  {
    const code = obj => obj.page.title()
    t.is(template(code.toString()).includes('puppeteer'), true)
  }
  {
    const code = obj => (() => obj.page.title())()
    t.is(template(code.toString()).includes('puppeteer'), true)
  }
  {
    const code = ({ ...page }) => page.title
    t.is(template(code.toString()).includes('puppeteer'), true)
  }
  {
    const code = obj => obj.page.title()
    t.is(template(code.toString()).includes('puppeteer'), true)
  }
})

test('non-page template reconstructs response methods from _response', async t => {
  const code = '({ response }) => ({ status: response.status(), ok: response.ok() })'
  const source = template(code)
  const fn = new Function(`return (${source})`)()
  const result = await fn('https://example.com', undefined, {
    _response: { status: 200, ok: true }
  })
  t.deepEqual(result, { status: 200, ok: true })
})

test('response is undefined when _response is absent', async t => {
  const code = '({ response }) => response'
  const source = template(code)
  const fn = new Function(`return (${source})`)()
  const result = await fn('https://example.com', undefined, {})
  t.is(result, undefined)
})

test('_response is not leaked to user function opts', async t => {
  const code = '(opts) => Object.keys(opts).sort()'
  const source = template(code)
  const fn = new Function(`return (${source})`)()
  const result = await fn('https://example.com', undefined, {
    _response: { status: 200 },
    query: { foo: 'bar' }
  })
  t.deepEqual(result, ['query', 'response', 'url'])
})

test('`args` is spread into the user function opts, not passed as a key', async t => {
  const code = '(opts) => opts'
  const fn = new Function(`return (${template(code)})`)()
  const result = await fn('https://example.com', undefined, {
    args: { code: 'abc', foo: 1 },
    device: 'iPhone'
  })
  t.deepEqual(result, {
    code: 'abc',
    foo: 1,
    response: undefined,
    device: 'iPhone',
    url: 'https://example.com'
  })
})

test('`args` cannot replace `response`', async t => {
  const fn = new Function(`return (${template('({ response }) => response.status()')})`)()
  t.is(
    await fn('https://example.com', undefined, {
      _response: { status: 200 },
      args: { response: 1 }
    }),
    200
  )
})

test('`args` cannot replace the stub `page`', async t => {
  const source = template('async ({ page }) => page.html()', {
    usesPage: true,
    needsBrowser: false,
    extendPage: { html: '<p>hi</p>' }
  })
  const fn = new Function(`return (${source})`)()
  t.is(
    await fn('https://example.com', undefined, {
      pageValues: { html: '<p>hi</p>' },
      args: { page: 2 }
    }),
    '<p>hi</p>'
  )
})

test('`args` win over flat options, the runtime wins over `args`', async t => {
  const fn = new Function(`return (${template('(opts) => opts')})`)()
  const result = await fn('https://example.com', undefined, {
    foo: 1,
    device: 'iPhone',
    args: { foo: 2, device: 'evil', url: 'https://evil.test' }
  })
  t.deepEqual(result, {
    foo: 2,
    device: 'iPhone',
    response: undefined,
    url: 'https://example.com'
  })
})

test('`args` cannot supply a `device` the runtime did not set', async t => {
  const fn = new Function(`return (${template('({ device }) => device')})`)()
  t.is(await fn('https://example.com', undefined, { args: { device: 'fake' } }), undefined)
})

test('`args.page` reaches a function that does not use a page', async t => {
  const fn = new Function(`return (${template('(opts) => opts')})`)()
  const result = await fn('https://example.com', undefined, { args: { page: 'fake' } })
  t.is(result.page, 'fake')
})

test('`args` keep the key order of flat options', async t => {
  const fn = new Function(`return (${template('(opts) => Object.keys(opts)')})`)()
  const flat = await fn('https://example.com', undefined, { name: 1, headers: 1 })
  const withArgs = await fn('https://example.com', undefined, { args: { name: 1, headers: 1 } })
  t.deepEqual(withArgs, flat)
})

test('without `args` the function input is unchanged', async t => {
  const fn = new Function(`return (${template('(opts) => Object.keys(opts)')})`)()
  const result = await fn('https://example.com', undefined, { device: 'iPhone', foo: 1 })
  t.deepEqual(result, ['response', 'device', 'foo', 'url'])
})

test('`args` cannot replace `url`', async t => {
  const fn = new Function(`return (${template('({ url }) => url')})`)()
  t.is(
    await fn('https://example.com', undefined, { args: { url: 'https://evil.test' } }),
    'https://example.com'
  )
})

test('non-page template passes url to the user function', async t => {
  const code = '({ url }) => url'
  const source = template(code)
  const fn = new Function(`return (${source})`)()
  const result = await fn('https://example.com', undefined, {})
  t.is(result, 'https://example.com')
})

test('stub-page template passes url to the user function', async t => {
  const code = 'async ({ page, url }) => ({ url, html: await page.html() })'
  const source = template(code, {
    usesPage: true,
    needsBrowser: false,
    extendPage: { html: '<p>hi</p>' }
  })
  t.true(source.includes('toInput({ page: stackedPage, response })'))
  t.false(source.includes('puppeteer'))
  const fn = new Function(`return (${source})`)()
  t.deepEqual(
    await fn('https://example.com', undefined, {
      pageValues: { html: '<p>hi</p>' }
    }),
    { url: 'https://example.com', html: '<p>hi</p>' }
  )
})

const runStub = (code, extendPage) => {
  const source = template(code, { usesPage: true, needsBrowser: false, extendPage })
  return new Function(`return (${source})`)()('https://example.com', undefined, {})
}

test('a getter on an object the page returns stays readable', async t => {
  t.deepEqual(
    await runStub(
      'async ({ page }) => { const box = await page.box(); Error.stackTraceLimit = 0; return { accessibility: box.accessibility, limit: box.snap() } }',
      {
        box () {
          return Object.create({
            get accessibility () {
              return 7
            },
            snap () {
              return Error.stackTraceLimit
            }
          })
        }
      }
    ),
    { accessibility: 7, limit: 10 }
  )
})

test('a string the page returns leaves String.prototype in place', async t => {
  t.true(
    await runStub(
      'async ({ page }) => { const before = String.prototype.slice; await page.label(); return String.prototype.slice === before }',
      { label: () => 'hello' }
    )
  )
})

test('a method on a returned object can return a primitive', async t => {
  t.deepEqual(
    await runStub(
      `async ({ page }) => {
        const box = await page.box()
        return {
          text: box.text(),
          count: box.count(),
          flag: box.flag(),
          big: typeof box.big(),
          sym: typeof box.sym()
        }
      }`,
      {
        box () {
          return {
            text () {
              return 'hello'
            },
            count () {
              return 4
            },
            flag () {
              return true
            },
            big () {
              return 1n
            },
            sym () {
              return Symbol('s')
            }
          }
        }
      }
    ),
    { text: 'hello', count: 4, flag: true, big: 'bigint', sym: 'symbol' }
  )
})

test('a data property on a returned prototype stays that value', async t => {
  t.is(
    await runStub('async ({ page }) => (await page.box()).label', {
      box () {
        return Object.create({ label: 'kept' })
      }
    }),
    'kept'
  )
})

test('a data property on a returned object stays that value', async t => {
  t.is(
    await runStub('async ({ page }) => (await page.box()).label', {
      box () {
        return { label: 'kept' }
      }
    }),
    'kept'
  )
})

test('a builtin the page returns leaves that builtin prototype in place', async t => {
  const result = await runStub(
    `async ({ page }) => {
        const collect = () => {
          const found = []
          const seen = new Set()
          const visit = value => {
            if (!value || (typeof value !== 'object' && typeof value !== 'function') || seen.has(value)) return
            seen.add(value)
            found.push(value)
            if (typeof value === 'function') {
              try {
                if (value.prototype) visit(value.prototype)
              } catch {}
            }
            let keys
            try {
              keys = Reflect.ownKeys(value)
            } catch {
              return
            }
            for (const key of keys) {
              let desc
              try {
                desc = Object.getOwnPropertyDescriptor(value, key)
              } catch {
                continue
              }
              if (!desc) continue
              if (desc.get) {
                try {
                  const next = desc.get.call(value)
                  if (next && typeof next.then === 'function') next.then(() => {}, () => {})
                  visit(next)
                } catch {}
                continue
              }
              if ('value' in desc) visit(desc.value)
            }
          }
          visit(globalThis)
          return found
        }
        const before = []
        const save = holder => {
          let proto = holder
          while (proto && !before.some(entry => entry[0] === proto)) {
            let keys = []
            try {
              keys = Reflect.ownKeys(proto)
            } catch {
              keys = []
            }
            before.push([
              proto,
              keys.map(key => {
                try {
                  return [key, Object.getOwnPropertyDescriptor(proto, key)]
                } catch {
                  return [key, undefined]
                }
              })
            ])
            try {
              proto = Object.getPrototypeOf(proto)
            } catch {
              proto = null
            }
          }
        }
        for (const sample of collect()) save(sample)
        const returned = await page.samples()
        const changed = []
        for (const [proto, entries] of before) {
          for (const [key, desc] of entries) {
            if (!desc) continue
            let now
            try {
              now = Object.getOwnPropertyDescriptor(proto, key)
            } catch {
              now = undefined
            }
            if (!now || (typeof desc.value === 'function' && now.value !== desc.value) || now.get !== desc.get || now.set !== desc.set) {
              changed.push(typeof key === 'string' ? key : 'symbol')
            }
          }
        }
        return { count: returned.length, changed }
      }`,
    {
      samples () {
        const found = []
        const seen = new Set()
        const visit = value => {
          if (
            !value ||
            (typeof value !== 'object' && typeof value !== 'function') ||
            seen.has(value)
          ) {
            return
          }
          seen.add(value)
          found.push(value)
          if (typeof value === 'function') {
            try {
              if (value.prototype) visit(value.prototype)
            } catch {}
          }
          let keys
          try {
            keys = Reflect.ownKeys(value)
          } catch {
            return
          }
          for (const key of keys) {
            let desc
            try {
              desc = Object.getOwnPropertyDescriptor(value, key)
            } catch {
              continue
            }
            if (!desc) continue
            if (desc.get) {
              try {
                const next = desc.get.call(value)
                if (next && typeof next.then === 'function') {
                  next.then(
                    () => {},
                    () => {}
                  )
                }
                visit(next)
              } catch {}
              continue
            }
            if ('value' in desc) visit(desc.value)
          }
        }
        visit(globalThis)
        return found
      }
    }
  )
  t.true(result.count > 20)
  t.deepEqual(result.changed, [])
})

test('a method on an array subclass prototype raises the stack limit', async t => {
  t.is(
    await runStub(
      'async ({ page }) => { Error.stackTraceLimit = 0; return (await page.box()).extra() }',
      {
        box () {
          class Items extends Array {
            extra () {
              return Error.stackTraceLimit
            }
          }
          return new Items()
        }
      }
    ),
    10
  )
})

test('a function the page returns leaves Function.prototype in place', async t => {
  t.true(
    await runStub(
      'async ({ page }) => { const before = Function.prototype.call; await page.box(); return Function.prototype.call === before }',
      {
        box () {
          return function later () {
            return 1
          }
        }
      }
    )
  )
})

test('a custom thenable catch raises the stack limit while it runs', async t => {
  t.is(
    await runStub(
      'async ({ page }) => { const pending = (await page.box()).rejects(); Error.stackTraceLimit = 0; return pending.catch(error => error) }',
      {
        box () {
          return {
            rejects () {
              return {
                then (resolve, reject) {
                  reject(1)
                },
                catch (onRejected) {
                  return onRejected(Error.stackTraceLimit)
                }
              }
            }
          }
        }
      }
    ),
    10
  )
})

test('a method on an object property of a thenable raises the stack limit', async t => {
  t.is(
    await runStub(
      'async ({ page }) => { const pending = (await page.box()).later(); Error.stackTraceLimit = 0; return pending.nested.mark() }',
      {
        box () {
          return {
            later () {
              return {
                then (resolve) {
                  resolve(1)
                },
                nested: {
                  mark () {
                    return Error.stackTraceLimit
                  }
                }
              }
            }
          }
        }
      }
    ),
    10
  )
})

test('a frozen method does not stop the next method on that prototype from being wrapped', async t => {
  t.is(
    await runStub(
      'async ({ page }) => { Error.stackTraceLimit = 0; return (await page.box()).later() }',
      {
        box () {
          const proto = {}
          Object.defineProperty(proto, 'frozen', {
            value () {
              return 3
            },
            writable: false,
            configurable: false
          })
          proto.later = function later () {
            return Error.stackTraceLimit
          }
          return Object.create(proto)
        }
      }
    ),
    10
  )
})

test('a constructor that requires new still constructs after the page returns the object', async t => {
  t.true(
    (
      await runStub('async ({ page }) => new (await page.box()).constructor()', {
        box () {
          return Object.create({
            constructor: function Box () {
              if (!new.target) throw new Error('need new')
              this.ok = true
            }
          })
        }
      })
    ).ok
  )
})

test('a wrapped method that returns nothing still returns it', async t => {
  t.deepEqual(
    await runStub(
      'async ({ page }) => { const box = await page.box(); return { empty: box.empty(), missing: box.missing() } }',
      {
        box () {
          return Object.create({
            empty () {
              return undefined
            },
            missing () {
              return null
            }
          })
        }
      }
    ),
    { empty: undefined, missing: null }
  )
})

test('overlapping page calls restore the stack limit', async t => {
  t.is(
    await runStub(
      'async ({ page }) => { Error.stackTraceLimit = 0; await Promise.all([page.slow(), page.slow()]); return Error.stackTraceLimit }',
      { slow: () => new Promise(resolve => setTimeout(resolve, 20)) }
    ),
    0
  )
})

test('a thenable without finally still resolves and restores the stack limit', async t => {
  t.deepEqual(
    await runStub(
      'async ({ page }) => { Error.stackTraceLimit = 0; const value = await (await page.box()).later(); return { value, limit: Error.stackTraceLimit } }',
      {
        box () {
          return Object.create({
            later () {
              return {
                then (resolve) {
                  resolve(4)
                }
              }
            }
          })
        }
      }
    ),
    { value: 4, limit: 0 }
  )
})

test('a then getter that throws still restores the stack limit', async t => {
  t.is(
    await runStub(
      'async ({ page }) => { const box = await page.box(); Error.stackTraceLimit = 0; try { await box.later() } catch (error) {} await page.limit(); return Error.stackTraceLimit }',
      {
        box () {
          return Object.create({
            later () {
              return {
                get then () {
                  throw new Error('bad then')
                }
              }
            }
          })
        },
        limit () {
          return Error.stackTraceLimit
        }
      }
    ),
    0
  )
})

test('a cyclic array returned by a wrapped method stays an array', async t => {
  t.deepEqual(
    await runStub(
      `async ({ page }) => {
        const box = await page.box()
        const later = await box.later()
        const sync = box.sync()
        const promise = await box.promise()
        return { later: later.length, sync: sync.length, promise: promise.length }
      }`,
      {
        box () {
          const cyclic = () => {
            const value = []
            value.push(value)
            return value
          }
          return Object.create({
            later () {
              return {
                then (resolve) {
                  resolve(cyclic())
                }
              }
            },
            sync () {
              return cyclic()
            },
            promise () {
              return Promise.resolve(cyclic())
            }
          })
        }
      }
    ),
    { later: 1, sync: 1, promise: 1 }
  )
})

test('a discarded thenable starts only when it is assimilated', async t => {
  t.deepEqual(
    await runStub(
      `async ({ page }) => {
        const box = await page.box()
        Error.stackTraceLimit = 0
        const pending = box.later()
        await new Promise(resolve => setTimeout(resolve, 20))
        const startedBefore = box.started()
        const limitBefore = Error.stackTraceLimit
        const value = await pending
        return { startedBefore, limitBefore, value, startedAfter: box.started(), limitAfter: Error.stackTraceLimit }
      }`,
      {
        box () {
          let started = 0
          return Object.create({
            later () {
              return {
                then (resolve) {
                  started++
                  resolve(4)
                }
              }
            },
            started () {
              return started
            }
          })
        }
      }
    ),
    { startedBefore: 0, limitBefore: 0, value: 4, startedAfter: 1, limitAfter: 0 }
  )
})

test('a returned thenable assimilated twice still resolves once', async t => {
  t.deepEqual(
    await runStub(
      'async ({ page }) => { const pending = (await page.box()).later(); return { first: await pending, second: await pending } }',
      {
        box () {
          return Object.create({
            later () {
              let calls = 0
              return {
                then (resolve, reject) {
                  calls++
                  if (calls === 1) resolve(calls)
                  else reject(new Error('second then'))
                }
              }
            }
          })
        }
      }
    ),
    { first: 1, second: 1 }
  )
})

test('a custom thenable keeps the properties it already has', async t => {
  t.deepEqual(
    await runStub(
      `async ({ page }) => {
        const pending = (await page.box()).later()
        return {
          extra: pending.extra,
          label: pending.label(),
          tagged: pending[Symbol.for('tag')],
          value: await pending
        }
      }`,
      {
        box () {
          return Object.create({
            later () {
              return Object.create({
                label () {
                  return 'kept'
                },
                then (resolve) {
                  resolve(4)
                },
                get extra () {
                  return 7
                },
                [Symbol.for('tag')]: 'yes'
              })
            }
          })
        }
      }
    ),
    { extra: 7, label: 'kept', tagged: 'yes', value: 4 }
  )
})

test('an own method on an object the page returns raises the stack limit', async t => {
  t.is(
    await runStub(
      'async ({ page }) => { Error.stackTraceLimit = 0; return (await page.box()).later() }',
      {
        box () {
          return {
            later () {
              return Error.stackTraceLimit
            }
          }
        }
      }
    ),
    10
  )
})

test('an own constructor that requires new still constructs', async t => {
  t.true(
    (
      await runStub('async ({ page }) => new (await page.box()).constructor()', {
        box () {
          return {
            constructor: function Box () {
              if (!new.target) throw new Error('need new')
              this.ok = true
            }
          }
        }
      })
    ).ok
  )
})

test('a frozen own method does not stop the next own method from being wrapped', async t => {
  t.is(
    await runStub(
      'async ({ page }) => { Error.stackTraceLimit = 0; return (await page.box()).later() }',
      {
        box () {
          const value = {}
          Object.defineProperty(value, 'frozen', {
            value () {
              return 3
            },
            writable: false,
            configurable: false
          })
          value.later = function later () {
            return Error.stackTraceLimit
          }
          return value
        }
      }
    ),
    10
  )
})

test('an own method on an array the page returns raises the stack limit', async t => {
  t.is(
    await runStub(
      'async ({ page }) => { Error.stackTraceLimit = 0; return (await page.box()).mark() }',
      {
        box () {
          const value = []
          value.mark = function mark () {
            return Error.stackTraceLimit
          }
          return value
        }
      }
    ),
    10
  )
})

test('a function item on an array the page returns stays that function', async t => {
  t.deepEqual(
    await runStub(
      'async ({ page }) => { const fn = (await page.box())[0]; return { tag: fn.tag, value: fn() } }',
      {
        box () {
          const kept = function kept () {
            return 4
          }
          kept.tag = 1
          return [kept]
        }
      }
    ),
    { tag: 1, value: 4 }
  )
})

test('a method on a function prototype the page returns raises the stack limit', async t => {
  t.is(
    await runStub(
      'async ({ page }) => { Error.stackTraceLimit = 0; return (await page.box()).mark() }',
      {
        box () {
          const fn = function later () {}
          Object.setPrototypeOf(fn, {
            mark () {
              return Error.stackTraceLimit
            }
          })
          return fn
        }
      }
    ),
    10
  )
})

test('an own method on a thenable the page returns raises the stack limit', async t => {
  t.is(
    await runStub(
      'async ({ page }) => { const pending = (await page.box()).later(); Error.stackTraceLimit = 0; return pending.mark() }',
      {
        box () {
          return {
            later () {
              return {
                then (resolve) {
                  resolve(1)
                },
                mark () {
                  return Error.stackTraceLimit
                }
              }
            }
          }
        }
      }
    ),
    10
  )
})

test('a getter that returns a function raises the stack limit when that function runs', async t => {
  t.is(
    await runStub(
      'async ({ page }) => { Error.stackTraceLimit = 0; return (await page.box()).mark() }',
      {
        box () {
          return {
            get mark () {
              return function mark () {
                return Error.stackTraceLimit
              }
            }
          }
        }
      }
    ),
    10
  )
})

test('a prototype getter that returns a function raises the stack limit when that function runs', async t => {
  t.is(
    await runStub(
      'async ({ page }) => { Error.stackTraceLimit = 0; return (await page.box()).mark() }',
      {
        box () {
          return Object.create({
            get mark () {
              return function mark () {
                return Error.stackTraceLimit
              }
            }
          })
        }
      }
    ),
    10
  )
})

test('a frozen getter does not stop the next own method from being wrapped', async t => {
  t.is(
    await runStub(
      'async ({ page }) => { Error.stackTraceLimit = 0; const box = await page.box(); return box.later() }',
      {
        box () {
          const value = {}
          Object.defineProperty(value, 'frozen', {
            get () {
              return 1
            },
            configurable: false
          })
          value.later = function later () {
            return Error.stackTraceLimit
          }
          return value
        }
      }
    ),
    10
  )
})

test('an own method on a function the page returns raises the stack limit', async t => {
  t.is(
    await runStub(
      'async ({ page }) => { Error.stackTraceLimit = 0; return (await page.box()).later().mark() }',
      {
        box () {
          return {
            later () {
              const fn = function later () {}
              fn.mark = function mark () {
                return Error.stackTraceLimit
              }
              return fn
            }
          }
        }
      }
    ),
    10
  )
})

test('a custom thenable keeps a catch or finally that is not a function', async t => {
  t.deepEqual(
    await runStub(
      `async ({ page }) => {
        const pending = (await page.box()).later()
        return { caught: pending.catch, finished: pending.finally, value: await pending }
      }`,
      {
        box () {
          return Object.create({
            later () {
              return {
                then (resolve) {
                  resolve(4)
                },
                catch: 9,
                finally: 8
              }
            }
          })
        }
      }
    ),
    { caught: 9, finished: 8, value: 4 }
  )
})

test('a custom thenable still runs the catch and finally it already has', async t => {
  t.deepEqual(
    await runStub(
      `async ({ page }) => {
        const box = await page.box()
        const caught = await box.rejects().catch(error => error)
        const finished = await box.later().finally(() => {})
        return { caught, finished, catchMark: box.catchMark(), finallyMark: box.finallyMark() }
      }`,
      {
        box () {
          let catchMark = 0
          let finallyMark = 0
          return Object.create({
            rejects () {
              return {
                then (resolve, reject) {
                  reject(3)
                },
                catch (onRejected) {
                  catchMark = 1
                  return Promise.resolve(onRejected(8))
                }
              }
            },
            later () {
              return {
                then (resolve) {
                  resolve(4)
                },
                finally (onFinally) {
                  finallyMark = 1
                  return Promise.resolve(onFinally()).then(() => 4)
                }
              }
            },
            catchMark () {
              return catchMark
            },
            finallyMark () {
              return finallyMark
            }
          })
        }
      }
    ),
    { caught: 8, finished: 4, catchMark: 1, finallyMark: 1 }
  )
})

test('a thenable assimilated with catch raises the stack limit while it runs', async t => {
  t.is(
    await runStub(
      'async ({ page }) => { Error.stackTraceLimit = 0; return (await page.box()).later().catch(error => error.limit) }',
      {
        box () {
          return Object.create({
            later () {
              return {
                then (resolve, reject) {
                  reject({ limit: Error.stackTraceLimit })
                }
              }
            }
          })
        }
      }
    ),
    10
  )
})

test('a thenable assimilated with finally raises the stack limit while it runs', async t => {
  t.is(
    await runStub(
      'async ({ page }) => { Error.stackTraceLimit = 0; return (await page.box()).later().finally(() => {}) }',
      {
        box () {
          return Object.create({
            later () {
              return {
                then (resolve) {
                  resolve(Error.stackTraceLimit)
                }
              }
            }
          })
        }
      }
    ),
    10
  )
})

test('a thenable raises the stack limit while it runs', async t => {
  t.is(
    await runStub(
      'async ({ page }) => { Error.stackTraceLimit = 0; return (await page.box()).later() }',
      {
        box () {
          return Object.create({
            later () {
              return {
                then (resolve) {
                  resolve(Error.stackTraceLimit)
                }
              }
            }
          })
        }
      }
    ),
    10
  )
})

test('a then getter that throws on the second read still restores the stack limit', async t => {
  t.is(
    await runStub(
      'async ({ page }) => { const box = await page.box(); Error.stackTraceLimit = 0; try { await box.later() } catch (error) {} await page.limit(); return Error.stackTraceLimit }',
      {
        box () {
          return Object.create({
            later () {
              let reads = 0
              return {
                get then () {
                  reads++
                  if (reads > 1) throw new Error('second then')
                  return resolve => resolve(1)
                }
              }
            }
          })
        },
        limit () {
          return Error.stackTraceLimit
        }
      }
    ),
    0
  )
})

test('a throwing Promise.resolve during thenable setup restores the stack limit', async t => {
  t.deepEqual(
    await runStub(
      `async ({ page }) => {
        const box = await page.box()
        Error.stackTraceLimit = 0
        const pending = box.later()
        const original = Promise.resolve
        Promise.resolve = () => { throw new Error('resolve boom') }
        try { await pending } catch (error) {}
        Promise.resolve = original
        await page.limit()
        return Error.stackTraceLimit
      }`,
      {
        box () {
          return Object.create({
            later () {
              return {
                then (resolve) {
                  resolve(1)
                }
              }
            }
          })
        },
        limit () {
          return Error.stackTraceLimit
        }
      }
    ),
    0
  )
})

test('a throwing Promise.resolve during promise setup restores the stack limit', async t => {
  t.is(
    await runStub(
      `async ({ page }) => {
        Error.stackTraceLimit = 0
        const original = Promise.resolve
        Promise.resolve = () => { throw new Error('resolve boom') }
        try { page.slow() } catch (error) {}
        Promise.resolve = original
        await page.limit()
        return Error.stackTraceLimit
      }`,
      {
        slow: () => 1,
        limit () {
          return Error.stackTraceLimit
        }
      }
    ),
    0
  )
})

test('a returned thenable is assimilated once', async t => {
  t.is(
    await runStub('async ({ page }) => (await page.box()).later()', {
      box () {
        return Object.create({
          later () {
            let calls = 0
            return {
              then (resolve, reject) {
                calls++
                if (calls === 1) resolve(calls)
                else reject(new Error('second then'))
              }
            }
          }
        })
      }
    }),
    1
  )
})

test('a stack limit set while a page call is pending is kept', async t => {
  t.is(
    await runStub(
      'async ({ page }) => { const pending = page.slow(); Error.stackTraceLimit = 0; await pending; return Error.stackTraceLimit }',
      { slow: () => new Promise(resolve => setTimeout(resolve, 20)) }
    ),
    0
  )
})

test('a later page call raises the stack limit again after it was cleared', async t => {
  t.deepEqual(
    await runStub(
      'async ({ page }) => { const pending = page.slow(); Error.stackTraceLimit = 0; const during = await page.limit(); await pending; return { during, after: Error.stackTraceLimit } }',
      {
        slow: () => new Promise(resolve => setTimeout(resolve, 20)),
        limit: () => Error.stackTraceLimit
      }
    ),
    { during: 10, after: 0 }
  )
})

test('a returned object whose then is not a function stays an object', async t => {
  t.deepEqual(
    await runStub(
      'async ({ page }) => { Error.stackTraceLimit = 0; const value = (await page.box()).plain(); return { then: value.then, ok: value.ok, limit: Error.stackTraceLimit } }',
      {
        box () {
          return Object.create({
            plain () {
              return { then: 1, ok: true }
            }
          })
        }
      }
    ),
    { then: 1, ok: true, limit: 0 }
  )
})

test('a page that is not an object is passed through without wrapping', async t => {
  for (const page of ['1', 'null']) {
    const source = template(`({ page }) => page === ${page}`, {
      usesPage: true,
      needsBrowser: false
    }).replace('const page = {}', `const page = ${page}`)
    const fn = new Function(`return (${source})`)()
    t.true(await fn('https://example.com', undefined, {}))
  }
})

test('a full build does not recompile the function when require is missing', async t => {
  const source = template("() => { throw new Error('marked') }", {
    usesPage: false,
    fullBuild: true
  })
  const fn = new Function('require', `return (${source})`)(undefined)
  const error = await t.throwsAsync(fn('https://example.com', undefined, {}))
  t.false(error.stack.includes('eval at markUserFunction'))
})

test('a full build does not recompile a value that is not a function', async t => {
  const source = template('({ toString () { return "() => 7" } })', {
    usesPage: false,
    fullBuild: true
  })
  const fn = new Function('require', `return (${source})`)(() => {})
  await t.throwsAsync(fn('https://example.com', undefined, {}), {
    message: 'markUserFunction(...) is not a function'
  })
})

test('a synchronous throw from a wrapped method restores the stack limit', async t => {
  t.is(
    await runStub(
      'async ({ page }) => { const box = await page.box(); Error.stackTraceLimit = 0; try { box.boom() } catch (error) {} return Error.stackTraceLimit }',
      {
        box () {
          return Object.create({
            boom () {
              throw new Error('sync boom')
            }
          })
        }
      }
    ),
    0
  )
})

test('stub-page target url wins over opts.url', async t => {
  const code = '({ page, url }) => url'
  const source = template(code, {
    usesPage: true,
    needsBrowser: false,
    extendPage: { html: '<p>hi</p>' }
  })
  const fn = new Function(`return (${source})`)()
  t.is(
    await fn('https://example.com', undefined, {
      url: 'https://other.example',
      pageValues: { html: '<p>hi</p>' }
    }),
    'https://example.com'
  )
})

test('target url wins over opts.url', async t => {
  const code = '({ url }) => url'
  const source = template(code)
  const fn = new Function(`return (${source})`)()
  const result = await fn('https://example.com', undefined, {
    url: 'https://other.example'
  })
  t.is(result, 'https://example.com')
})

test('a page template passes the url and the response to the function', async t => {
  const source = template('({ page, url, response }) => [url, response.status()]', {
    usesPage: true,
    needsBrowser: false
  })
  const fn = new Function(`return (${source})`)()
  const result = await fn('https://example.com', undefined, { _response: { status: 200 } })
  t.deepEqual(result, ['https://example.com', 200])
})

test('needsBrowser is true when page access is not a stub', t => {
  t.true(template.needsBrowser('({ page }) => page.content()'))
  t.true(template.needsBrowser('({ page }) => page.url()'))
  t.true(template.needsBrowser('({ page }) => page.title()'))
  t.true(template.needsBrowser('({ page }) => "ok"'))
  t.true(template.needsBrowser('({ page, response }) => response.status()'))
})

test('needsBrowser treats extendPage keys as stubs', t => {
  t.false(template.needsBrowser('({ page }) => page.ping()', { ping: 'pong' }))
  t.false(template.needsBrowser('({ page: p }) => p.ping()', { ping: 'pong' }))
  t.false(template.needsBrowser('({ page }) => page.html()', { html: '<p>hi</p>' }))
  t.false(template.needsBrowser('({ page }) => page.url()', { url: 'https://example.com' }))
  t.true(template.needsBrowser('({ page }) => page.title()', { ping: 'pong' }))
})

test('extendPage JSON values become async getters on a stub page', async t => {
  const code = '({ page }) => page.ping()'
  const source = template(code, {
    usesPage: true,
    needsBrowser: false,
    extendPage: { ping: 'pong' }
  })
  t.false(source.includes('puppeteer'))
  const fn = new Function(`return (${source})`)()
  t.is(await fn('https://example.com', undefined, { pageValues: { ping: 'pong' } }), 'pong')
})

test('extendPage url and html are stub methods', async t => {
  const code = 'async ({ page }) => ({ url: await page.url(), html: await page.html() })'
  const source = template(code, {
    usesPage: true,
    needsBrowser: false,
    extendPage: { url: 'https://example.com', html: '<p>hi</p>' }
  })
  const fn = new Function(`return (${source})`)()
  t.deepEqual(
    await fn('https://other.example', undefined, {
      pageValues: { url: 'https://example.com', html: '<p>hi</p>' }
    }),
    { url: 'https://example.com', html: '<p>hi</p>' }
  )
})

test('extendPage method shorthand with an arrow in the body still inlines', async t => {
  const code = '({ page }) => page.echo()'
  const source = template(code, {
    usesPage: true,
    needsBrowser: false,
    extendPage: {
      html: '<h1>ok</h1>',
      echo () {
        const pick = () => this.html()
        return pick()
      }
    }
  })
  t.true(source.includes('async function ('))
  const fn = new Function(`return (${source})`)()
  t.is(
    await fn('https://example.com', undefined, { pageValues: { html: '<h1>ok</h1>' } }),
    '<h1>ok</h1>'
  )
})

test('extendPage method shorthand is inlined as a function expression', async t => {
  const code = '({ page }) => page.echo()'
  const source = template(code, {
    usesPage: true,
    needsBrowser: false,
    extendPage: {
      html: '<h1>ok</h1>',
      echo () {
        return this.html()
      }
    }
  })
  t.false(source.includes('puppeteer'))
  t.true(source.includes('async function ('))
  const fn = new Function(`return (${source})`)()
  t.is(
    await fn('https://example.com', undefined, { pageValues: { html: '<h1>ok</h1>' } }),
    '<h1>ok</h1>'
  )
})

test('extendPage quoted method keys inline as anonymous functions', async t => {
  const code = '({ page }) => page["cache-status"]()'
  const source = template(code, {
    usesPage: true,
    needsBrowser: false,
    extendPage: {
      'cache-status' () {
        return 'ok'
      }
    }
  })
  t.true(source.includes('async function ('))
  t.false(source.includes("function 'cache-status'"))
  const fn = new Function(`return (${source})`)()
  t.is(await fn('https://example.com', undefined, {}), 'ok')
})

test('extendPage arrows cannot use this', t => {
  t.throws(
    () =>
      template('({ page }) => page.echo()', {
        usesPage: true,
        needsBrowser: false,
        extendPage: {
          echo: () => this.html()
        }
      }),
    { message: /cannot use `this`/ }
  )
})

test('extendPage arrows without this stay arrows', async t => {
  const code = '({ page }) => page.echo()'
  const source = template(code, {
    usesPage: true,
    needsBrowser: false,
    extendPage: {
      echo: () => 'pong'
    }
  })
  t.true(source.includes('async () =>'))
  const fn = new Function(`return (${source})`)()
  t.is(await fn('https://example.com', undefined, {}), 'pong')
})

test('extendPage methods can await', async t => {
  const code = '({ page }) => page.delay(1)'
  const source = template(code, {
    usesPage: true,
    needsBrowser: false,
    extendPage: {
      delay: async (...args) => {
        await new Promise(resolve => setTimeout(resolve, ...args))
        return args[0]
      }
    }
  })
  t.true(source.includes('async ('))
  const fn = new Function(`return (${source})`)()
  t.is(await fn('https://example.com', undefined, {}), 1)
})

test('extendPage functions can read stub page.html', async t => {
  const code = '({ page }) => page.echo()'
  const source = template(code, {
    usesPage: true,
    needsBrowser: false,
    extendPage: {
      html: '<h1>ok</h1>',
      echo: async function echo () {
        return this.html()
      }
    }
  })
  t.false(source.includes('puppeteer'))
  const fn = new Function(`return (${source})`)()
  t.is(
    await fn('https://example.com', undefined, { pageValues: { html: '<h1>ok</h1>' } }),
    '<h1>ok</h1>'
  )
})

test('pageValues is not leaked to user function opts', async t => {
  const code = '(opts) => Object.keys(opts).sort()'
  const source = template(code)
  const fn = new Function(`return (${source})`)()
  const result = await fn('https://example.com', undefined, {
    pageValues: { ping: 'pong' },
    query: { foo: 'bar' }
  })
  t.deepEqual(result, ['query', 'response', 'url'])
})

test('reuse page usage analysis to avoid parsing code twice', t => {
  const templatePath = require.resolve('../src/template')
  const script = `
    const Module = require('module')
    const originalLoad = Module._load
    let parseCalls = 0

    Module._load = function (request, parent, isMain) {
      if (request === 'acorn') {
        const acorn = originalLoad(request, parent, isMain)
        return {
          ...acorn,
          parse (...args) {
            parseCalls += 1
            return acorn.parse(...args)
          }
        }
      }
      return originalLoad(request, parent, isMain)
    }

    const template = require(${JSON.stringify(templatePath)})
    const code = '({ page }) => page.title()'
    const usesPage = template.isUsingPage(code)
    template(code, usesPage)
    process.stdout.write(String(parseCalls))
  `

  const { status, stdout, stderr } = spawnSync(process.execPath, ['-e', script], {
    encoding: 'utf8'
  })

  t.is(status, 0, stderr)
  t.is(stdout.trim(), '1')
})

test('a builtin the shell builder does not keep needs a full build', t => {
  t.true(template.needsFullBuild("() => require('assert')"))
  t.false(template.needsFullBuild("() => require('fs')"))
  t.false(template.needsFullBuild("() => require('node:fs')"))
  t.true(template.needsFullBuild("async () => { await import('node:fs') }"))
  t.true(template.needsFullBuild('() => import.meta.url'))
  t.true(template.needsFullBuild('() => require(1)'))
  t.true(template.needsFullBuild('() => DEFINED', { define: { DEFINED: '1' } }))
  t.true(template.needsFullBuild('() => 1', { flag: Symbol('x') }))
  t.true(template.needsFullBuild('() => 1', { plugin: function plugin () {} }))
  const circular = {}
  circular.self = circular
  t.true(template.needsFullBuild('() => 1', circular))
  t.false(template.needsFullBuild('not valid !!!'))
  t.true(template.needsFullBuild('async function () { require("lodash") }'))
  t.true(template.needsFullBuild('function () { require("lodash") }'))
  t.true(template.needsFullBuild('function* () { require("lodash") }'))
  t.true(template.needsFullBuild('class { m () { require("lodash") } }'))
})

test('full builds follow the shell builder for every Node builtin', t => {
  const path = require('path')
  const { builtinModules } = require('module')
  const shells = require(path.join(
    path.dirname(require.resolve('isolated-function')),
    'compile/shells.js'
  ))
  const names = new Set(['ffi', 'node:ffi', ...builtinModules])
  for (const name of builtinModules) {
    names.add(name.startsWith('node:') ? name.slice(5) : `node:${name}`)
  }
  for (const name of names) {
    const code = `() => require(${JSON.stringify(name)})`
    t.is(template.needsFullBuild(code), shells.needsFullBuild(code), name)
  }
})

test('parse errors do not reuse a previous AST', t => {
  t.true(template.isUsingPage('({ page }) => page.title()'))
  t.throws(() => template.isUsingPage('not valid !!!'), { instanceOf: SyntaxError })
  t.throws(() => template.isUsingPage('not valid !!!'), { instanceOf: SyntaxError })
})

test('inspect is exported from the package', t => {
  t.is(require('..').inspect, template.inspect)
})

test('inspect collects page.extract methods and nested keys', t => {
  const { methods, calls } = template.inspect(
    "({ page }) => page.extract({ version: { evaluate: 'window.next.version' } })"
  )
  t.deepEqual([...methods], ['extract'])
  t.is(calls.length, 1)
  t.is(calls[0].method, 'extract')
  t.false('arguments' in calls[0])
  t.true(calls[0].keys.has('version'))
  t.true(calls[0].keys.has('evaluate'))
})

test('inspect follows renamed page and quoted access', t => {
  t.true(
    template
      .inspect("({ page: p }) => p.extract({ version: { evaluate: 'x' } })")
      .methods.has('extract')
  )
  t.true(
    template
      .inspect("({ page }) => page['extract']({ version: { evaluate: 'x' } })")
      .methods.has('extract')
  )
  t.true(
    template
      .inspect('({ page }) => page["extract"]({ version: { evaluate: "x" } })')
      .methods.has('extract')
  )
  t.true(
    template
      .inspect('obj => obj.page.extract({ title: { selector: "h1" } })')
      .methods.has('extract')
  )
})

test('inspect does not treat a later evaluate key as part of extract', t => {
  const { calls } = template.inspect(
    '({ page }) => page.extract({ title: { selector: "h1" } }) && ({ evaluate: 1 })'
  )
  t.is(calls[0].method, 'extract')
  t.false(calls[0].keys.has('evaluate'))
  t.true(calls[0].keys.has('title'))
})

test('inspect does not see evaluate on a rules identifier', t => {
  const { calls } = template.inspect(
    "({ page }) => { const rules = { evaluate: 'x' }; return page.extract(rules) }"
  )
  t.is(calls[0].method, 'extract')
  t.false(calls[0].keys.has('evaluate'))
})

test('inspect records page.metadata without a call argument', t => {
  const { methods, calls } = template.inspect('({ page }) => page.metadata()')
  t.true(methods.has('metadata'))
  t.is(calls[0].method, 'metadata')
  t.is(calls[0].keys.size, 0)
})

const loadResolvePage = () => new Function(`${template.RESOLVE_PAGE}; return resolvePage`)()

const knownPage = ({ targetId, sessionFails = false } = {}) => {
  const page = { sessions: 0 }
  page.target = () => ({ _targetId: targetId })
  page.mainFrame = () => ({ _id: targetId })
  page.createCDPSession = async () => {
    page.sessions++
    if (sessionFails) throw new Error('session refused')
    return {
      send: async () => ({ targetInfo: { targetId } }),
      detach: async () => {}
    }
  }
  return page
}

const fakePage = ({ targetId, sendFails = false } = {}) => {
  const page = { detached: 0 }
  page.createCDPSession = async () => ({
    send: async () => {
      if (sendFails) throw new Error('lookup unavailable')
      return { targetInfo: { targetId } }
    },
    detach: async () => {
      page.detached++
    }
  })
  return page
}

test('resolvePage returns the page whose target matches', async t => {
  const resolvePage = loadResolvePage()
  const other = fakePage({ targetId: 'other' })
  const wanted = fakePage({ targetId: 'wanted' })

  t.is(await resolvePage([other, wanted], 'wanted'), wanted)
  t.is(other.detached, 1)
  t.is(wanted.detached, 1)
})

test('resolvePage detaches the session when the lookup throws', async t => {
  const resolvePage = loadResolvePage()
  const broken = fakePage({ sendFails: true })
  const wanted = fakePage({ targetId: 'wanted' })

  t.is(await resolvePage([broken, wanted], 'wanted'), wanted)
  t.is(broken.detached, 1)
})

test('resolvePage returns undefined when nothing matches', async t => {
  const resolvePage = loadResolvePage()
  const page = fakePage({ targetId: 'other' })

  t.is(await resolvePage([page], 'wanted'), undefined)
  t.is(page.detached, 1)
})

test('resolvePage matches a page that carries its target id, without a session', async t => {
  const resolvePage = loadResolvePage()
  const other = knownPage({ targetId: 'other' })
  const wanted = knownPage({ targetId: 'wanted' })

  t.is(await resolvePage([other, wanted], 'wanted'), wanted)
  t.is(other.sessions, 0)
  t.is(wanted.sessions, 0)
})

test('resolvePage is unaffected by a neighbour that refuses a session', async t => {
  const resolvePage = loadResolvePage()
  const hostile = knownPage({ targetId: 'other', sessionFails: true })
  const wanted = knownPage({ targetId: 'wanted' })

  t.is(await resolvePage([hostile, wanted], 'wanted'), wanted)
  t.is(hostile.sessions, 0)
})

test('resolvePage asks over the session when the id is not carried', async t => {
  const resolvePage = loadResolvePage()
  const carried = knownPage({ targetId: 'other' })
  const wanted = fakePage({ targetId: 'wanted' })

  t.is(await resolvePage([carried, wanted], 'wanted'), wanted)
  t.is(wanted.detached, 1)
})

test('the browser path names every span but the snippet', t => {
  const source = template('CODE', { usesPage: true, needsBrowser: true })

  for (const name of ['require', 'connect', 'pages', 'resolve', 'disconnect']) {
    t.true(source.includes(`timed('${name}'`), name)
  }
})

test('nothing on the browser path is left untimed', t => {
  const source = template('CODE', { usesPage: true, needsBrowser: true })
  const body = source.slice(source.indexOf('browserWSEndpoint, opts) => {'))

  t.false(/\n\s+(const \w+ = )?await (?!timed\()/.test(body), 'an await outside a span')
  t.false(
    /require\('@cloudflare\/puppeteer'\)(?!\))/.test(body.replace(/timed\('require'[^\n]*/, ''))
  )
})

test('a stub page never reaches the spans', t => {
  const source = template('({ page }) => page.content()', {
    usesPage: true,
    needsBrowser: false,
    extendPage: { content: '' }
  })

  t.false(source.includes("timed('connect'"))
})

const loadPageOfTarget = () => new Function(`${template.PAGE_OF_TARGET}; return pageOfTarget`)()

const fakeTarget = ({ targetId, type = 'page', page = {} }) => ({
  _targetId: targetId,
  type: () => type,
  page: async () => page
})

test('pageOfTarget returns the page the id names, without enumerating', async t => {
  const pageOfTarget = loadPageOfTarget()
  const wanted = { marker: 'wanted' }
  const browser = {
    targets: () => [
      fakeTarget({ targetId: 'other' }),
      fakeTarget({ targetId: 'ours', page: wanted })
    ],
    pages: () => t.fail('pages() must not be called')
  }

  t.is(await pageOfTarget(browser, 'ours'), wanted)
})

test('pageOfTarget ignores a target of another type carrying the id', async t => {
  const pageOfTarget = loadPageOfTarget()
  const browser = {
    targets: () => [fakeTarget({ targetId: 'ours', type: 'service_worker' })]
  }

  t.is(await pageOfTarget(browser, 'ours'), undefined)
})

test('pageOfTarget gives up quietly when the registry has no such id', async t => {
  const pageOfTarget = loadPageOfTarget()
  const browser = { targets: () => [fakeTarget({ targetId: 'other' })] }

  t.is(await pageOfTarget(browser, 'ours'), undefined)
})

test('pageOfTarget gives up quietly when the registry is unavailable', async t => {
  const pageOfTarget = loadPageOfTarget()
  const browser = {
    targets () {
      throw new Error('no registry here')
    }
  }

  t.is(await pageOfTarget(browser, 'ours'), undefined)
})

test('the browser path tries the target before enumerating', t => {
  const source = template('CODE', { usesPage: true, needsBrowser: true })
  const targetAt = source.indexOf("timed('target'")
  const pagesAt = source.indexOf("timed('pages'")

  t.true(targetAt !== -1 && pagesAt !== -1)
  t.true(targetAt < pagesAt, 'the lookup must come first')
  t.true(source.includes("timed('resolve'"), 'the scan stays as a fallback')
})
