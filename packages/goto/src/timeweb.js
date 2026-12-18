'use strict'

const { readFileSync } = require('fs')

const SEEK_TIMEOUT = 500
const ROUNDING_MS = 0.001

const HELPERS = `
  var exportReportError = exportObject.reportError.bind(exportObject);
  var exportScrollTimeline = exportObject.ScrollTimeline;
  var ExportPromise = exportObject.Promise;
  var ExportDOMException = exportObject.DOMException;
  var isNativelyPaused = Object.getOwnPropertyDescriptor(
    exportObject.HTMLMediaElement.prototype,
    'paused'
  ).get;
  var HAVE_FUTURE_DATA = 3;

  function runPageCallback(callback) {
    try {
      callback();
    } catch (error) {
      exportReportError(error);
    }
  }

  function runClockStep(step) {
    try {
      return step();
    } catch (_) {}
  }

  function callableDate(VirtualDate) {
    var date = new Proxy(VirtualDate, {
      apply: function () {
        return new VirtualDate().toString();
      }
    });
    VirtualDate.prototype.constructor = date;
    return date;
  }

  function isScrollDriven(animation) {
    return Boolean(exportScrollTimeline) && animation.timeline instanceof exportScrollTimeline;
  }
`

const MEDIA_HELPERS = `var pendingSeeked;
    var seekTimedOut = false;
    var clockPauses = 0;
    var pendingPlays = [];

    function pauseForClock() {
      if (!isNativelyPaused.call(node)) clockPauses++;
      node._timeweb_oldPause();
    }

    function settlePlays(settle) {
      var plays = pendingPlays;
      pendingPlays = [];
      plays.forEach(settle);
    }

    function rejectPlays(name, message) {
      settlePlays(function (play) {
        play.reject(new ExportDOMException(message, name));
      });
    }

    var isStarting = false;
    var isAnnouncing = false;
    var announcement = 0;

    function resolvePlays() {
      settlePlays(function (play) { play.resolve(); });
    }

    function announcePlaying() {
      isStarting = false;
      isAnnouncing = true;
      var ticket = ++announcement;
      realtimeSetTimeout(function () {
        if (ticket !== announcement) return;
        isAnnouncing = false;
        if (paused) return;
        var announcing = pendingPlays;
        pendingPlays = [];
        node.dispatchEvent(new CustomEvent('playing', { detail: timewebEventDetail }));
        announcing.forEach(function (play) { play.resolve(); });
      }, 0);
    }

    function interruptPlays() {
      announcement++;
      isAnnouncing = false;
      rejectPlays('AbortError', 'The play() request was interrupted by a new load request.');
    }

    function restart() {
      ended = false;
      precisionTime = 0;
      node._timeweb_oldCurrentTime = 0;
    }

    function queuePlay() {
      return new ExportPromise(function (resolve, reject) {
        pendingPlays.push({ resolve: resolve, reject: reject });
      });
    }

    function continuePlays() {
      if (pendingPlays.length === 0) return;
      if (node.error) {
        rejectPlays('NotSupportedError', 'The element has no supported sources.');
      } else if (node.readyState >= HAVE_FUTURE_DATA) {
        if (isStarting) announcePlaying();
        else if (!isAnnouncing) resolvePlays();
      } else {
        node.preload = 'auto';
      }
    }

    node.addEventListener('canplay', continuePlays);
    node.addEventListener('error', continuePlays);
    node.addEventListener('emptied', function () {
      precisionTime = node._timeweb_oldCurrentTime * 1000;
      lastUpdated = virtualNow();
      ended = false;
      clockPauses = 0;
      seekTimedOut = false;
      if (pendingSeeked) {
        pendingSeeked();
        pendingSeeked = null;
      }
    });

    var nativeLoad = node.load;
    node.load = function () {
      interruptPlays();
      return nativeLoad.call(node);
    };`

const FOLLOW_SCROLL = `var anticipatedEndingTimeout;
    var isFollowingScroll = false;

    function followsScroll() {
      var shouldFollow = isScrollDriven(animation);
      if (shouldFollow === isFollowingScroll) return shouldFollow;
      isFollowingScroll = shouldFollow;
      if (shouldFollow) {
        virtualClearTimeout(anticipatedEndingTimeout);
        animation._timeweb_oldPlaybackRate = playbackRate;
        return true;
      }
      ended = false;
      animation._timeweb_oldPlaybackRate = 0;
      currentTime = typeof animation._timeweb_oldCurrentTime === 'number'
        ? animation._timeweb_oldCurrentTime
        : 0;
      lastUpdated = virtualNow();
      anticipateEnding();
      return true;
    }`

const ANIMATION_REPLAY = `animation.finish = endAnimation;

  function isAtItsEnd() {
    var time = animation._timeweb_oldCurrentTime;
    if (playbackRate > 0) return time >= getAnimationDuration(animation) - ${ROUNDING_MS};
    return time <= ${ROUNDING_MS};
  }

  function retake(wasRunning) {
    animation._timeweb_oldPlaybackRate = playbackRate;
    if (animation.playState === 'idle' || !animation.effect || isAtItsEnd()) return;
    var time = animation._timeweb_oldCurrentTime;
    if (!wasRunning || time !== currentTime) {
      currentTime = time;
      lastUpdated = virtualNow();
    }
    ended = false;
    animation._timeweb_oldPlaybackRate = 0;
    removeAnimation(animation);
    animations.push({ goToTime: goToTime, animation: animation });
    anticipateEnding();
  }

  function onClock(rate, act) {
    if (isFollowingScroll) {
      act();
      playbackRate = rate;
      return;
    }
    var wasRunning = animation.playState === 'running';
    if (animation.effect && rate !== playbackRate) goToTime();
    animation._timeweb_oldPlaybackRate = playbackRate;
    try {
      act();
      playbackRate = rate;
    } finally {
      retake(wasRunning);
    }
  }

  function rewindIfAtItsEnd() {
    if (animation.effect && isAtItsEnd()) animation._timeweb_oldCurrentTime = 0;
  }

  function followEffectTiming() {
    var effect = animation.effect;
    if (!effect) return;
    var isFollowed = Boolean(effect._timeweb_retime);
    effect._timeweb_retime = function (retime) {
      if (animation.effect === effect) onClock(playbackRate, retime);
      else retime();
    };
    if (isFollowed) return;
    var updateTiming = effect.updateTiming;
    effect.updateTiming = function () {
      var args = arguments;
      effect._timeweb_retime(function () { updateTiming.apply(effect, args); });
    };
  }

  var NEXT_RATES = {
    play: function () {
      rewindIfAtItsEnd();
      return playbackRate;
    },
    reverse: function () { return -playbackRate; },
    updatePlaybackRate: function (rate) { return +rate; }
  };

  Object.keys(NEXT_RATES).forEach(function (name) {
    var native = animation[name];
    animation[name] = function () {
      var args = arguments;
      onClock(NEXT_RATES[name].apply(null, args), function () {
        native.apply(animation, args);
      });
    };
  });

  ['startTime', 'effect'].forEach(function (name) {
    var native = Object.getOwnPropertyDescriptor(Animation.prototype, name);
    Object.defineProperty(animation, name, {
      get: function () {
        return native.get.call(animation);
      },
      set: function (value) {
        onClock(playbackRate, function () { native.set.call(animation, value); });
        if (name === 'effect') followEffectTiming();
      }
    });
  });

  followEffectTiming();`

const ANIMATION_SEEK = `set: function (time) {
        lastUpdated = virtualNow();
        currentTime = time;
        animation._timeweb_oldCurrentTime = time;
      }`

const EXPORT_OBJECT = "var exportObject = typeof window !== 'undefined' ? window : self;"
const INTERVAL_STRING = `though it's not recommended
        globalEval(fn);`
const MEDIA_ELAPSED = `var elapsedTime = virtualNow() - lastUpdated;
        var p;`
const MEDIA_SEEK = `p = new Promise(function (resolve) {
              pendingSeeked = resolve;
            });`

const MEDIA_PLAY = `node.play = function () {
      lastUpdated = virtualNow();
      paused = false;
      node.dispatchEvent(new CustomEvent('play', { detail: timewebEventDetail }));`
const MEDIA_PAUSE = `media.goToTime(virtualNow());
      paused = true;
      node.dispatchEvent(new CustomEvent('pause', { detail: timewebEventDetail }));`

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
  scrollAnimationState: ['var anticipatedEndingTimeout;', FOLLOW_SCROLL],
  scrollAnimationStep: [
    "if (animation.playState !== 'paused') {",
    "if (animation.playState !== 'paused' && animation.playState !== 'idle' && !followsScroll()) {"
  ],
  scrollPlaybackRate: [
    'set: function (rate) {\n        goToTime();\n        playbackRate = rate;\n      }',
    `set: function (rate) {
        if (!isFollowingScroll) {
          onClock(+rate, function () { animation._timeweb_oldPlaybackRate = rate; });
          return;
        }
        goToTime();
        playbackRate = rate;
        var held = animation._timeweb_oldCurrentTime;
        animation._timeweb_oldPlaybackRate = rate;
        animation.currentTime = held;
      }`
  ],
  scrollAnimationFinish: [
    "animation.addEventListener('finish', remove);",
    `animation.addEventListener('finish', function () {
      if (!isFollowingScroll && animation._timeweb_oldPlaybackRate !== 0) remove();
    });`
  ],
  animationEnded: [
    `if (currentTime < duration) {
          ended = false;
        }`,
    ''
  ],
  animationStep: ['return animation.goToTime();', 'return runClockStep(animation.goToTime);'],
  animationReplay: ['animation.finish = endAnimation;', ANIMATION_REPLAY],
  animationSeek: [
    ANIMATION_SEEK,
    `set: function (time) {
        onClock(playbackRate, function () {
          lastUpdated = virtualNow();
          currentTime = time;
          animation._timeweb_oldCurrentTime = time;
        });
      }`
  ],
  animationCancel: [
    "animation.addEventListener('cancel', remove);",
    `animation.addEventListener('cancel', function () {
      if (animation.playState === 'idle') remove();
    });`
  ],
  animationDiscovery: [
    'getDocumentAnimations().forEach(processAnimation);',
    'getDocumentAnimations().forEach(function (animation) {\n      runClockStep(function () { processAnimation(animation); });\n    });'
  ],
  svgStep: ['node.goToTime();', 'runClockStep(node.goToTime);'],
  mediaRemoval: [
    'function removeMediaNode(node) {',
    'function removeMediaNode(node) {\n    if (node.isConnected) return;'
  ],
  mediaStep: ['return media.goToTime();', 'return runClockStep(media.goToTime);'],
  delay: [
    'if (isNaN(timeout) || timeout < minimumTimeout) {',
    'timeout = +timeout;\n    if (isNaN(timeout) || timeout < minimumTimeout) {'
  ],
  date: ['exportObject.Date = VirtualDate;', 'exportObject.Date = callableDate(VirtualDate);'],
  svgElement: [
    'var currentTime = node.getCurrentTime();',
    "if (typeof node.getCurrentTime !== 'function') return;\n    var currentTime = node.getCurrentTime();"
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
  mediaState: ['var pendingSeeked;', MEDIA_HELPERS],
  mediaFirstPause: [
    'mediaList.push(media);\n    node._timeweb_oldPause();',
    'mediaList.push(media);\n    pauseForClock();'
  ],
  mediaNativePlay: [
    'paused = false;\n        node._timeweb_oldPause();',
    'if (!isNativelyPaused.call(node)) paused = false;\n        pauseForClock();'
  ],
  mediaNativePause: [
    '// e.isTrusted checks whether the event is user generated\n      if (e.isTrusted) {',
    'if (e.isTrusted && clockPauses > 0) {\n        clockPauses--;\n        e.stopImmediatePropagation();\n      } else if (e.isTrusted) {'
  ],
  mediaLoad: [
    'set: function (src) {\n        node._timeweb_oldSrc = src;',
    `set: function (src) {
        interruptPlays();
        node._timeweb_oldSrc = src;`
  ],
  mediaPlay: [
    MEDIA_PLAY,
    `node.play = function () {
      var played = queuePlay();
      if (paused || ended) {
        if (ended && precisionTime / 1000 >= node.duration) restart();
        ended = false;
        lastUpdated = virtualNow();
        paused = false;
        isStarting = true;
        node.dispatchEvent(new CustomEvent('play', { detail: timewebEventDetail }));
      }
      continuePlays();
      return played;`
  ],
  mediaPause: [
    MEDIA_PAUSE,
    MEDIA_PAUSE.replace(
      'paused = true;',
      `paused = true;
      isStarting = false;
      pauseForClock();
      rejectPlays('AbortError', 'The play() request was interrupted by a call to pause().');`
    )
  ],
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
