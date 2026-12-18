'use strict'

const createGoto = require('@browserless/goto')

const { createCapture, SCREENSHOT_DEFAULT_OPTS } = require('@browserless/screenshot')

const PDF_DEFAULT_OPTS = {
  margin: '0.35cm',
  scale: 0.65,
  printBackground: true,
  waitUntil: 'auto',
  isPageReady: SCREENSHOT_DEFAULT_OPTS.isPageReady
}

const getMargin = unit => {
  if (!unit) return unit
  if (typeof unit === 'object') return unit
  return {
    top: unit,
    right: unit,
    bottom: unit,
    left: unit
  }
}

const printOpts = ({
  margin = PDF_DEFAULT_OPTS.margin,
  scale = PDF_DEFAULT_OPTS.scale,
  printBackground = PDF_DEFAULT_OPTS.printBackground,
  ...opts
}) => ({ ...opts, margin: getMargin(margin), printBackground, scale })

const printStep = (page, opts) => ({
  expand: true,
  take: () => {
    const printing = printOpts(opts)
    delete printing.path
    return page.pdf(printing)
  }
})

const prepareOpts = ({
  waitUntil = PDF_DEFAULT_OPTS.waitUntil,
  isPageReady = PDF_DEFAULT_OPTS.isPageReady,
  ...opts
}) => ({ ...opts, waitUntil, isPageReady })

const PREPARE_CONTROL = { document: true, readyBudget: 'load' }

module.exports = ({ goto, ...gotoOpts } = {}) => {
  goto = goto || createGoto(gotoOpts)
  const capture = createCapture(goto)

  const pdf =
    page =>
      (url, opts = {}) =>
        capture(page, url, prepareOpts(opts), {
          ...PREPARE_CONTROL,
          render: (prepared, output) => output(printStep(page, opts))
        })

  pdf.prepare = (page, url, opts = {}) =>
    capture.prepare(page, url, prepareOpts(opts), PREPARE_CONTROL)
  pdf.render = (page, opts = {}) => {
    const printing = { ...opts }
    return capture.output(page, printStep(page, printing), printing)
  }
  return pdf
}

module.exports.DEFAULT_OPTS = PDF_DEFAULT_OPTS
