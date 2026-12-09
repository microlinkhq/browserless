'use strict'

const LIGHTHOUSE_PACKAGE = '@browserless/lighthouse'

const isInstalled = () => {
  try {
    require.resolve(LIGHTHOUSE_PACKAGE)
    return true
  } catch {
    return false
  }
}

if (!isInstalled()) {
  console.error(`The ${LIGHTHOUSE_PACKAGE} package is not installed.`)
  console.error(`Please install it by running: npm install -g ${LIGHTHOUSE_PACKAGE}`)
  process.exit(1)
}

const createLighthouse = require(LIGHTHOUSE_PACKAGE)

module.exports = async ({ url, browserless }) => {
  const lighthouse = createLighthouse(async teardown => {
    teardown(() => browserless.destroyContext())
    return browserless
  })

  const report = await lighthouse(url)

  return [JSON.stringify(report), JSON.stringify(report, null, 2)]
}
