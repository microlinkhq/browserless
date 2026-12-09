'use strict'

// sec-fetch-* headers are per-request metadata the browser computes
// automatically (same-origin vs cross-site, navigation vs subresource, etc.).
// setExtraHTTPHeaders would stamp a single static value on every request,
// overriding Chrome's correct per-request values for cross-origin sub-resources.
const isPerRequestMetadata = name => name.startsWith('sec-fetch-')

const withDeviceUserAgent = (rawHeaders, deviceUserAgent) =>
  deviceUserAgent && !rawHeaders['user-agent']
    ? { ...rawHeaders, 'user-agent': deviceUserAgent }
    : rawHeaders

const splitHeaders = (rawHeaders, deviceUserAgent) => {
  const headers = withDeviceUserAgent(rawHeaders, deviceUserAgent)
  const { cookie, 'user-agent': userAgent } = headers
  const extra = {}
  for (const name of Object.keys(headers)) {
    if (isPerRequestMetadata(name) || (name === 'cookie' && cookie)) continue
    extra[name] = headers[name]
  }
  return { cookie, userAgent, extra }
}

const hasExtraHeaders = ({ cookie, userAgent, extra }) => {
  const coveredByUserAgentOverride = !cookie && userAgent ? 1 : 0
  return Object.keys(extra).length > coveredByUserAgentOverride
}

module.exports = { splitHeaders, hasExtraHeaders }
