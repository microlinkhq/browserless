'use strict'

const createGoto = require('@browserless/goto')

const releaseBlankCanvases = require('./release-blank-canvases')

const {
  claimOutputPath,
  createCapture,
  finishReservation,
  releaseOutputPath,
  reserveOutputClaim,
  resolveOutputPath,
  SCREENSHOT_DEFAULT_OPTS
} = require('@browserless/screenshot')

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

const printStep = (page, { releaseBlankCanvases: isReleasing = false, ...opts }) => ({
  expand: true,
  take: async () => {
    if (isReleasing) await releaseBlankCanvases(page)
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
      async (url, opts = {}) => {
        const printing = prepareOpts(opts)
        const reserved = printing.path ? reserveOutputClaim() : null
        let claim = null
        let failed = false
        let failure
        let result
        try {
          if (reserved) {
            const destination = await resolveOutputPath(printing.path)
            claim = claimOutputPath(destination, reserved)
            claim.publish = true
          }
          result = await capture(page, url, printing, {
            ...PREPARE_CONTROL,
            ...(claim ? { claim } : {}),
            render: (prepared, output) => output(printStep(page, opts))
          })
        } catch (error) {
          failed = true
          failure = error
          if (claim === null) finishReservation(reserved)
        }
        let publishError
        if (claim !== null) {
          try {
            await releaseOutputPath(claim.file, claim)
          } catch (error) {
            publishError = error
          }
        }
        if (failed) throw failure
        if (publishError !== undefined) throw publishError
        return result
      }

  pdf.prepare = (page, url, opts = {}) =>
    capture.prepare(page, url, prepareOpts(opts), PREPARE_CONTROL)
  pdf.render = (page, opts = {}) => {
    const printing = { ...opts }
    return capture.output(page, printStep(page, printing), printing)
  }
  return pdf
}

module.exports.DEFAULT_OPTS = PDF_DEFAULT_OPTS
