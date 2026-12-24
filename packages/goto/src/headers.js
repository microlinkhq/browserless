'use strict'

// sec-fetch-* headers are per-request metadata the browser computes
// automatically (same-origin vs cross-site, navigation vs subresource, etc.).
// setExtraHTTPHeaders would stamp a single static value on every request,
// overriding Chrome's correct per-request values for cross-origin sub-resources.
const isPerRequestMetadata = name => name.startsWith('sec-fetch-')

const NOT_A_CREDENTIAL =
  /^(accept|accept-encoding|accept-language|cache-control|dnt|referer|user-agent|sec-gpc|sec-ch-.+)$/i

const withDeviceUserAgent = (rawHeaders, deviceUserAgent) =>
  deviceUserAgent && !rawHeaders['user-agent']
    ? { ...rawHeaders, 'user-agent': deviceUserAgent }
    : rawHeaders

const splitHeaders = (rawHeaders, deviceUserAgent) => {
  const headers = withDeviceUserAgent(rawHeaders, deviceUserAgent)
  const { cookie, 'user-agent': userAgent } = headers
  const extra = {}
  const credentials = {}
  for (const name of Object.keys(headers)) {
    if (headers[name] == null || isPerRequestMetadata(name)) continue
    if (name === 'cookie' && cookie) continue
    const group = NOT_A_CREDENTIAL.test(name) ? extra : credentials
    group[name] = headers[name]
  }
  return { cookie, userAgent, extra, credentials }
}

const countHeaders = ({ extra, credentials }) =>
  Object.keys(extra).length + Object.keys(credentials).length

const isUserAgentAlone = headers =>
  !headers.cookie && Boolean(headers.userAgent) && countHeaders(headers) === 1

const hasExtraHeaders = headers => countHeaders(headers) > 0 && !isUserAgentAlone(headers)

module.exports = { splitHeaders, hasExtraHeaders }
