'use strict'

const { readFileSync } = require('fs')

const SEEK_TIMEOUT = 500

const HELPERS = `
  var exportReportError = exportObject.reportError.bind(exportObject);
  var exportScrollTimeline = exportObject.ScrollTimeline;

  function runPageCallback(callback) {
    try {
      callback();
    } catch (error) {
      exportReportError(error);
    }
  }

  function isScrollDriven(animation) {
    return Boolean(exportScrollTimeline) && animation.timeline instanceof exportScrollTimeline;
  }
`

const EXPORT_OBJECT = "var exportObject = typeof window !== 'undefined' ? window : self;"
const INTERVAL_STRING = `though it's not recommended
        globalEval(fn);`
const MEDIA_ELAPSED = `var elapsedTime = virtualNow() - lastUpdated;
        var p;`
const MEDIA_SEEK = `p = new Promise(function (resolve) {
              pendingSeeked = resolve;
            });`

const PATCHES = {
  helpers: [EXPORT_OBJECT, `${EXPORT_OBJECT}\n${HELPERS}`],
  timeout: [
    'block.fn.apply(exportObject, block.args);',
    'runPageCallback(function () { block.fn.apply(exportObject, block.args); });'
  ],
  interval: [
    'fn.apply(exportObject, args);',
    'runPageCallback(function () { fn.apply(exportObject, args); });'
  ],
  intervalString: [
    INTERVAL_STRING,
    INTERVAL_STRING.replace('globalEval(fn);', 'runPageCallback(function () { globalEval(fn); });')
  ],
  animationFrame: [
    'block.fn(virtualNow());',
    'runPageCallback(function () { block.fn(virtualNow()); });'
  ],
  scrollAnimation: [
    'if (!shouldBeProcessed(animation)) {',
    'if (!shouldBeProcessed(animation) || isScrollDriven(animation)) {'
  ],
  scrollAnimationStep: [
    "if (animation.playState !== 'paused') {",
    "if (animation.playState !== 'paused' && !isScrollDriven(animation)) {"
  ],
  mediaWithoutData: [
    MEDIA_ELAPSED,
    `if (node.readyState === 0) {
          lastUpdated = virtualNow();
          return;
        }
        if (seekTimedOut && node.seeking) {
          return;
        }
        seekTimedOut = false;
        ${MEDIA_ELAPSED}`
  ],
  mediaState: ['var pendingSeeked;', 'var pendingSeeked;\n    var seekTimedOut = false;'],
  mediaSeek: [
    MEDIA_SEEK,
    `p = new Promise(function (resolve) {
              pendingSeeked = resolve;
              realtimeSetTimeout(function () {
                if (pendingSeeked !== resolve) return;
                pendingSeeked = null;
                seekTimedOut = true;
                resolve();
              }, ${SEEK_TIMEOUT});
            });`
  ]
}

const patchTimeweb = source =>
  Object.entries(PATCHES).reduce((patched, [name, [from, to]]) => {
    const matches = patched.split(from).length - 1
    if (matches !== 1) {
      throw new Error(`The timeweb patch \`${name}\` matches ${matches} times instead of once.`)
    }
    return patched.replace(from, () => to)
  }, source)

const readTimeweb = () => readFileSync(require.resolve('timeweb/dist/timeweb.js'), 'utf8')

module.exports = { TIMEWEB: patchTimeweb(readTimeweb()), patchTimeweb }
