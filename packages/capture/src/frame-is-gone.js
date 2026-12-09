'use strict'

module.exports = error => {
  const message = String(error && error.message)
  return (
    message.includes('Execution context was destroyed') ||
    message.includes('Execution context is not available in detached frame') ||
    message.includes('Frame was detached') ||
    message.includes('Attempted to use detached Frame') ||
    message.includes('Not attached to an active page')
  )
}
