'use strict'

const { getBrowserContext, runServer } = require('@browserless/test')
const { registerHooks } = require('module')

const createLighthouse = require('../..')

const LIGHTHOUSE_MODULE = /\/node_modules\/lighthouse\//

const PAGE = `<!doctype html>
<html lang="en">
  <head><meta charset="utf-8"><title>lighthouse fixture</title></head>
  <body><main><h1>Lighthouse fixture</h1></main></body>
</html>`

const recordLighthouseModules = () => {
  const loaded = []
  registerHooks({
    load: (url, context, nextLoad) => {
      if (LIGHTHOUSE_MODULE.test(url)) loaded.push(url)
      return nextLoad(url, context)
    }
  })
  return loaded
}

module.exports = async (t, { auditWorker, beforeRun = () => {} }) => {
  const loaded = recordLighthouseModules()
  const url = await runServer(t, ({ res }) => {
    res.setHeader('content-type', 'text/html')
    res.end(PAGE)
  })
  await beforeRun()
  const loadedBeforeRun = loaded.length
  const report = await createLighthouse(() => getBrowserContext(t), { auditWorker })(url, {
    onlyAudits: ['document-title']
  })
  return { report, loadedByRun: loaded.slice(loadedBeforeRun), loadedBeforeRun }
}
