'use strict'

const OFFLINE_HOST_RULES =
  '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost, EXCLUDE *.localhost'

const isOnline = () => process.env.BROWSERLESS_TEST_ONLINE === '1'

const withOfflineArgs = (opts = {}) => {
  if (isOnline()) return opts
  const args = opts.args ?? require('browserless').driver.defaultArgs
  return { ...opts, args: [...args, OFFLINE_HOST_RULES] }
}

module.exports = { withOfflineArgs }
