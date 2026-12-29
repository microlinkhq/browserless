'use strict'

const isAbandoned = (page, signal) => page.isClosed() || signal.aborted

const onceAbandoned = (page, signal, onAbandoned) => {
  page.once('close', onAbandoned)
  signal.addEventListener('abort', onAbandoned, { once: true })
  return () => {
    page.off('close', onAbandoned)
    signal.removeEventListener('abort', onAbandoned)
  }
}

module.exports = { isAbandoned, onceAbandoned }
