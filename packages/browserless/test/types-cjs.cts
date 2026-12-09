import createBrowser = require('../index.js')

const browser: createBrowser.Browserless = createBrowser({ timeout: 1000 })
const driver: unknown = createBrowser.driver

void [browser, driver]
