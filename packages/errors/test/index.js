'use strict'

const { default: test } = require('ava')
const errors = require('..')

test('avoid parse ensureError twice', t => {
  const error = errors.ensureError({
    message: 'Protocol error (Runtime.callFunctionOn): Target closed.'
  })
  t.true(error.__parsed)
})

test('ensureError returns an error marked as processed as it is', t => {
  const error = new Error('Session closed. Most likely the page has been closed.')
  t.is(errors.markAsProcessed(error), error)
  t.is(errors.ensureError(error), error)
})

test('protocolError', t => {
  const parsedError = errors.ensureError({
    message: 'Protocol error (Page.printToPDF): Printing failed'
  })

  t.true(parsedError instanceof Error)
  t.is(parsedError.name, 'BrowserlessError')
  t.is(parsedError.code, 'EPROTOCOL')
  t.is(parsedError.message, 'EPROTOCOL, Printing failed')

  const error = errors.protocolError({ message: 'Printing failed' })
  t.true(error instanceof Error)
  t.is(error.name, 'BrowserlessError')
  t.is(error.code, 'EPROTOCOL')
  t.is(error.message, 'EPROTOCOL, Printing failed')
})

test('browserTimeout', t => {
  const error = errors.browserTimeout({ timeout: 50 })

  t.true(error instanceof Error)
  t.is(error.name, 'BrowserlessError')
  t.is(error.code, 'EBRWSRTIMEOUT')
  t.is(error.message, 'EBRWSRTIMEOUT, Promise timed out after 50 milliseconds')
})

test('evaluationFailed', t => {
  {
    const parsedError = errors.ensureError({
      message: "Evaluation failed: TypeError: Cannot read property 'bar' of undefined"
    })

    t.true(parsedError instanceof Error)
    t.is(parsedError.name, 'BrowserlessError')
    t.is(parsedError.code, 'EINVALEVAL')
    t.is(parsedError.message, "EINVALEVAL, Cannot read property 'bar' of undefined")

    const error = errors.evaluationFailed("Cannot read property 'bar' of undefined")

    t.true(error instanceof Error)
    t.is(error.name, 'BrowserlessError')
    t.is(error.code, 'EINVALEVAL')
    t.is(error.message, "EINVALEVAL, Cannot read property 'bar' of undefined")
  }
  {
    const parsedError = errors.ensureError({
      message: "Cannot read properties of undefined (reading 'versoin')"
    })

    t.true(parsedError instanceof Error)
    t.is(parsedError.name, 'BrowserlessError')
    t.is(parsedError.code, 'EINVALEVAL')

    t.is(parsedError.message, "EINVALEVAL, Cannot read properties of undefined (reading 'versoin')")

    const error = errors.evaluationFailed("Cannot read properties of undefined (reading 'versoin')")

    t.true(error instanceof Error)
    t.is(error.name, 'BrowserlessError')
    t.is(error.code, 'EINVALEVAL')
    t.is(error.message, "EINVALEVAL, Cannot read properties of undefined (reading 'versoin')")
  }
  {
    const parsedError = errors.ensureError({
      message: 'version is not defined'
    })

    t.true(parsedError instanceof Error)
    t.is(parsedError.name, 'BrowserlessError')
    t.is(parsedError.code, 'EINVALEVAL')

    t.is(parsedError.message, 'EINVALEVAL, version is not defined')

    const error = errors.evaluationFailed('version is not defined')

    t.true(error instanceof Error)
    t.is(error.name, 'BrowserlessError')
    t.is(error.code, 'EINVALEVAL')
    t.is(error.message, 'EINVALEVAL, version is not defined')
  }
})

test('contextDisconnected from Runtime.evaluate Target closed', t => {
  const error = errors.ensureError({
    message: 'Protocol error (Runtime.evaluate): Protocol error (Runtime.evaluate): Target closed'
  })

  t.true(error instanceof Error)
  t.is(error.name, 'BrowserlessError')
  t.is(error.code, 'EBRWSRCONTEXTCONNRESET')
})

test('Evaluation failed: Target closed stays EINVALEVAL', t => {
  const error = errors.ensureError({
    message: 'Evaluation failed: Target closed'
  })

  t.is(error.code, 'EINVALEVAL')
})

test('contextDisconnected from Runtime.callFunctionOn Target closed', t => {
  const error = errors.ensureError({
    message: 'Protocol error (Runtime.callFunctionOn): Target closed.'
  })

  t.true(error instanceof Error)
  t.is(error.name, 'BrowserlessError')
  t.is(error.code, 'EBRWSRCONTEXTCONNRESET')
})

test('contextDisconnected from ConnectionClosedError', t => {
  const error = errors.ensureError({
    name: 'ConnectionClosedError',
    message: 'Connection closed.'
  })

  t.true(error instanceof Error)
  t.is(error.name, 'BrowserlessError')
  t.is(error.code, 'EBRWSRCONTEXTCONNRESET')
})

test('contextDisconnected from "Session closed"', t => {
  const error = errors.ensureError({
    message: 'Session closed. Most likely the page has been closed.'
  })

  t.true(error instanceof Error)
  t.is(error.name, 'BrowserlessError')
  t.is(error.code, 'EBRWSRCONTEXTCONNRESET')
})

test('contextDisconnected from "Attempted to use detached Frame"', t => {
  const error = errors.ensureError({
    message: "Attempted to use detached Frame 'BF1FB34FC20107D5D21C354065F61277'."
  })

  t.true(error instanceof Error)
  t.is(error.name, 'BrowserlessError')
  t.is(error.code, 'EBRWSRCONTEXTCONNRESET')
})

test('contextDisconnected from "Execution context was destroyed"', t => {
  const error = errors.ensureError({
    message: 'Execution context was destroyed, most likely because of a navigation.'
  })

  t.true(error instanceof Error)
  t.is(error.name, 'BrowserlessError')
  t.is(error.code, 'EBRWSRCONTEXTCONNRESET')
})

test('contextDisconnected from a wait ended by a browser crash', t => {
  const error = errors.ensureError(new Error('waitForFunction failed: frame got detached.'))

  t.is(error.code, 'EBRWSRCONTEXTCONNRESET')
})

test('a page exception naming a detached frame stays an evaluation failure', t => {
  const error = errors.ensureError(new Error('Evaluation failed: frame got detached'))

  t.is(error.code, 'EINVALEVAL')
})

for (const message of [
  'Evaluation failed: waitForFunction failed: frame got detached.',
  'Evaluation failed: Waiting failed: Frame detached'
]) {
  test(`a quoted wait failure stays an evaluation failure: ${message}`, t => {
    t.is(errors.ensureError(new Error(message)).code, 'EINVALEVAL')
  })
}

test('a selector naming a detached frame is not a gone page', t => {
  t.false(errors.isPageGone(new Error('Element `waiting failed: frame detached` was not visible')))
})

test('contextDisconnected from a wait started on a closed page', t => {
  const error = errors.ensureError(new Error('Waiting failed: Frame detached'))

  t.is(error.code, 'EBRWSRCONTEXTCONNRESET')
})

test('isPageGone', t => {
  t.true(errors.isPageGone(new Error('Connection closed.')))
  t.true(errors.isPageGone(new Error('Waiting failed: Frame detached')))
  t.false(errors.isPageGone(new Error('Waiting failed: 500ms exceeded')))
})

test('isContextDestroyed', t => {
  t.true(
    errors.isContextDestroyed({
      message: 'Execution context was destroyed, most likely because of a navigation.'
    })
  )
  t.true(
    errors.isContextDestroyed({ message: 'Session closed. Most likely the page has been closed.' })
  )
  t.true(errors.isContextDestroyed({ message: "Attempted to use detached Frame 'BF1'." }))
  t.true(
    errors.isContextDestroyed({
      message: 'Protocol error (Target.createTarget): Target closed'
    })
  )
  t.true(
    errors.isContextDestroyed({
      message: 'Protocol error (Runtime.evaluate): Protocol error (Runtime.evaluate): Target closed'
    })
  )
  t.true(
    errors.isContextDestroyed({
      message: 'Protocol error (Runtime.callFunctionOn): Target closed.'
    })
  )
  t.true(
    errors.isContextDestroyed(
      'Execution context was destroyed, most likely because of a navigation.'
    )
  )
  t.true(errors.isContextDestroyed({ error: { message: 'Execution context was destroyed' } }))
  // Chrome's other phrasing of a detached frame, carrying the frame URL — seen
  // in production on SPAs (app.oviond.com) that navigate to a sub-route mid-print.
  t.true(
    errors.isContextDestroyed({
      message:
        'Execution context is not available in detached frame or worker "https://app.oviond.com/pdf/x"'
    })
  )
  // The inverse race: an operation ran before the main frame attached.
  t.true(errors.isContextDestroyed({ message: 'Requesting main frame too early!' }))
  t.false(errors.isContextDestroyed({ message: 'Connection closed.' }))
  t.false(
    errors.isContextDestroyed({ name: 'ConnectionClosedError', message: 'Connection closed.' })
  )

  t.false(errors.isContextDestroyed({ message: 'Evaluation failed: Target closed' }))
  t.false(errors.isContextDestroyed({ message: 'Evaluation failed: boom' }))
  t.false(errors.isContextDestroyed({ message: 'Navigation timeout of 30000 ms exceeded' }))
  t.false(errors.isContextDestroyed('boom'))
  t.false(errors.isContextDestroyed(null))
})

test('pageRange', t => {
  const parsedError = errors.ensureError({
    message: 'Protocol error (Page.printToPDF): Page range exceeds page count'
  })

  t.true(parsedError instanceof Error)
  t.is(parsedError.name, 'BrowserlessError')
  t.is(parsedError.code, 'EPAGERANGE')
  t.is(parsedError.message, 'EPAGERANGE, Page range exceeds page count')

  const error = errors.pageRange()
  t.true(error instanceof Error)
  t.is(error.name, 'BrowserlessError')
  t.is(error.code, 'EPAGERANGE')
  t.is(error.message, 'EPAGERANGE, Page range exceeds page count')
})

test('imageSize', t => {
  const error = errors.imageSize({ width: 2560, height: 20000, limit: 16383, type: 'WebP' })

  t.true(error instanceof Error)
  t.true(errors.isBrowserlessError(error))
  t.is(error.code, 'EIMAGESIZE')
  t.is(
    error.message,
    'EIMAGESIZE, Screenshot is 2560x20000 pixels, over the 16383 pixel side limit of WebP'
  )
  t.is(errors.ensureError(error), error)
})

test('imageSize names a limit that is not per side', t => {
  const error = errors.imageSize({
    width: 17600,
    height: 17600,
    limit: 268402689,
    type: 'the overlay',
    measure: 'limit'
  })

  t.is(
    error.message,
    'EIMAGESIZE, Screenshot is 17600x17600 pixels, over the 268402689 pixel limit of the overlay'
  )
})

test('isPageRangeOvershoot', t => {
  t.true(
    errors.isPageRangeOvershoot({
      message: 'Protocol error (Page.printToPDF): Page range exceeds page count'
    })
  )
  t.true(errors.isPageRangeOvershoot('Page range exceeds page count'))
  t.true(errors.isPageRangeOvershoot({ error: { message: 'Page range exceeds page count' } }))
  t.true(
    errors.isPageRangeOvershoot(errors.protocolError({ message: 'Page range exceeds page count' }))
  )

  t.false(
    errors.isPageRangeOvershoot({ message: 'Protocol error (Page.printToPDF): Printing failed' })
  )
  t.false(errors.isPageRangeOvershoot({ message: 'Page is too large.' }))
  t.false(errors.isPageRangeOvershoot(null))
  t.false(errors.isPageRangeOvershoot({}))
})

test('an overshoot is not classified as a retryable protocol error', t => {
  const overshoot = errors.ensureError({
    message: 'Protocol error (Page.printToPDF): Page range exceeds page count'
  })
  const printing = errors.ensureError({
    message: 'Protocol error (Page.printToPDF): Printing failed'
  })

  t.false(errors.isRetryable(overshoot))
  t.true(errors.isRetryable(printing))
})

test('isRetryable accepts a dropped context and a protocol error, and nothing else', t => {
  t.true(errors.isRetryable(errors.contextDisconnected()))
  t.true(errors.isRetryable(errors.protocolError({ message: 'boom' })))
  t.false(errors.isRetryable(errors.browserTimeout({ timeout: 1 })))
  t.false(errors.isRetryable(errors.evaluationFailed()))
  t.false(errors.isRetryable(new Error('boom')))
  t.false(errors.isRetryable(undefined))
})

test('isRetryable follows the classification of raw errors', t => {
  t.true(errors.isRetryable(errors.ensureError({ message: 'Connection closed.' })))
  t.true(errors.isRetryable(errors.ensureError({ message: 'Protocol error (X.y): boom' })))
  t.false(errors.isRetryable(errors.ensureError({ message: 'Evaluation failed: nope' })))
})

test('ensureError handles non-object input', t => {
  const errorFromString = errors.ensureError('boom')
  t.true(errorFromString instanceof Error)
  t.true(errorFromString.message.includes('boom'))

  const errorFromNull = errors.ensureError(null)
  t.true(errorFromNull instanceof Error)
  t.is(errorFromNull.message, 'null')

  const errorFromNestedString = errors.ensureError({ error: 'nested boom' })
  t.true(errorFromNestedString instanceof Error)
  t.true(errorFromNestedString.message.includes('nested boom'))
})

const FRAME_GONE = [
  'Execution context was destroyed, most likely because of a navigation.',
  'Execution context is not available in detached frame "about:blank"',
  'Navigating frame was detached',
  'Attempted to use detached Frame 0F1A2B3C.',
  'Protocol error (Page.captureScreenshot): Not attached to an active page',
  'Protocol error (Runtime.callFunctionOn): Cannot find context with specified id'
]

for (const message of FRAME_GONE) {
  test(`isFrameGone: ${message}`, t => {
    t.true(errors.isFrameGone(new Error(message)))
    t.true(errors.isFrameGone(message))
    t.true(errors.isContextDestroyed(new Error(message)))
    t.is(errors.ensureError(new Error(message)).code, 'EBRWSRCONTEXTCONNRESET')
  })
}

const CONTEXT_DESTROYED_NOT_FRAME_GONE = [
  'Protocol error (Page.captureScreenshot): Target closed',
  'Session closed. Most likely the page has been closed.',
  'Protocol error (Target.createTarget): Failed to find browser context with id 5C0F',
  'Requesting main frame too early!'
]

for (const message of CONTEXT_DESTROYED_NOT_FRAME_GONE) {
  test(`isFrameGone is false for a context that is not a gone frame: ${message}`, t => {
    t.false(errors.isFrameGone(new Error(message)))
    t.true(errors.isContextDestroyed(new Error(message)))
  })
}

test('isFrameGone is false for a closed connection or a missing message', t => {
  t.false(errors.isFrameGone(new Error('Connection closed.')))
  for (const rawError of [undefined, null, {}, { message: 42 }, new Error('')]) {
    t.false(errors.isFrameGone(rawError))
  }
})

test('ensureError classifies a string the same way as an error with that message', t => {
  for (const message of [
    'Protocol error (Page.printToPDF): Printing failed',
    'Evaluation failed: ReferenceError: foo is not defined',
    'Execution context was destroyed, most likely because of a navigation.'
  ]) {
    t.is(errors.ensureError(message).code, errors.ensureError(new Error(message)).code, message)
  }
})
