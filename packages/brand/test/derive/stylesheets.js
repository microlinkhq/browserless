'use strict'

const { default: test } = require('ava')

const {
  analyzeStylesheets,
  parseBreakpoints,
  parseFontFaces,
  parseMotion
} = require('../../src/derive/stylesheets')
const { assertLinear } = require('../_linear')

test('breakpoints read px, em and range syntax, deduplicated and ascending', t => {
  const css = `
    @media (min-width: 1024px) { a { color: red } }
    @media screen and (max-width: 40em) { a { color: red } }
    @media (width >= 1440px) { a { color: red } }
    @media (600px <= width) { a { color: red } }
    @media (min-width: 1024px) and (prefers-color-scheme: dark) { a { color: red } }
    @media print { a { color: red } }`
  t.deepEqual(parseBreakpoints([css]), [600, 640, 1024, 1440])
})

test('a max-width one pixel below a min-width folds into it', t => {
  const css = `
    @media (max-width: 767.98px) { a { color: red } }
    @media (max-width: 1023px) { a { color: red } }
    @media (min-width: 1024px) { a { color: red } }`
  t.deepEqual(parseBreakpoints([css]), [768, 1024])
})

test('a width no screen reaches is a hack, not a breakpoint', t => {
  t.deepEqual(
    parseBreakpoints([
      '@media (min-width: 768px) {} @media (min-width: 8192px) {} @media (max-width: 19455px) {}'
    ]),
    [768]
  )
})

test('breakpoints merge every stylesheet', t => {
  t.deepEqual(
    parseBreakpoints(['@media (min-width: 640px) {}', '@media (min-width: 1280px) {}']),
    [640, 1280]
  )
})

test('font faces resolve relative urls against their stylesheet and skip data urls', t => {
  const text = `
    @font-face { font-family: "Brand Sans"; src: url(../fonts/brand.woff2) format("woff2"), url('/fonts/brand.woff'); font-weight: 100 900; }
    @font-face { font-family: Inline; src: url(data:font/woff2;base64,AAAA) format("woff2"); }`
  t.deepEqual(parseFontFaces([{ text, url: 'https://cdn.example.com/css/site.css' }]), [
    {
      family: 'Brand Sans',
      url: 'https://cdn.example.com/fonts/brand.woff2',
      format: 'woff2',
      weight: '100 900',
      style: 'normal',
      unicodeRange: null
    },
    {
      family: 'Brand Sans',
      url: 'https://cdn.example.com/fonts/brand.woff',
      format: 'woff',
      weight: '100 900',
      style: 'normal',
      unicodeRange: null
    }
  ])
})

test('motion counts transition durations and easings, ignoring 0s', t => {
  const css = `
    a { transition: color .15s ease, background-color 150ms ease; }
    b { transition: opacity 0.3s cubic-bezier(.25, 1, .5, 1); }
    i { transition-duration: 0s; }
    u { transition: transform 800ms linear; }`
  t.deepEqual(parseMotion([css]), {
    durations: [150, 300, 800],
    easings: ['ease', 'cubic-bezier(.25, 1, .5, 1)', 'linear']
  })
})

test('motion is null without transitions', t => {
  t.is(parseMotion(['a { color: red }']), null)
})

test('media queries inside comments and strings are not breakpoints', t => {
  const css = `/* @media (min-width: 9999px) { */
    a::before { content: "@media (min-width: 4242px) {" }
    @media (min-width: 768px) { a { color: red } }`
  t.deepEqual(parseBreakpoints([css]), [768])
})

test('a media query list counts unless every query in it is print-only', t => {
  const css = [
    '@media print, screen and (min-width: 600px) { a { color: red } }',
    '@media print, only print and (min-width: 700px) { a { color: red } }',
    '@media not print and (min-width: 800px) { a { color: red } }'
  ].join(' ')
  t.deepEqual(parseBreakpoints([css]), [600, 800])
})

test('a font file with no extension and no declared format has no format', t => {
  const text =
    '@font-face { font-family: a; src: url(/fonts/a?v=1), url(/fonts/b.WOFF2#x), url(/fonts/c) format("woff"), url(/fonts.v2/d) }'
  t.deepEqual(
    parseFontFaces([{ text, url: 'https://cdn.example.com/css/site.css' }]).map(
      ({ url, format }) => [url, format]
    ),
    [
      ['https://cdn.example.com/fonts/a?v=1', null],
      ['https://cdn.example.com/fonts/b.WOFF2#x', 'woff2'],
      ['https://cdn.example.com/fonts/c', 'woff'],
      ['https://cdn.example.com/fonts.v2/d', null]
    ]
  )
})

test('only a max-width folds into the min-width above it', t => {
  const css = `
    @media (min-width: 901px) { a { color: red } }
    @media (min-width: 902px) { a { color: red } }
    @media (max-width: 767px) { a { color: red } }
    @media (min-width: 768px) { a { color: red } }`
  t.deepEqual(parseBreakpoints([css]), [768, 901, 902])
})

test('a data url in src keeps the other sources', t => {
  const text =
    '@font-face { font-family: F; src: url(data:font/woff2;base64,AAAA) format("woff2"), url(/f.woff); unicode-range: U+0000-00FF; }'
  const [face] = parseFontFaces([{ text, url: 'https://x.com/a.css' }])
  t.like(face, { url: 'https://x.com/f.woff', format: 'woff', unicodeRange: 'U+0000-00FF' })
})

test('transition delays, prefixed duplicates and custom properties are not durations', t => {
  const css = `
    a { transition: opacity 200ms ease 1s; }
    b { -webkit-transition: color 300ms; transition: color 300ms; --transition: 999ms; }
    c { -webkit-transition: color 400ms; }`
  t.deepEqual(parseMotion([css]), { durations: [200, 300, 400], easings: ['ease'] })
})

test('a width inside a print query of a mixed list is not a breakpoint', t => {
  t.deepEqual(
    parseBreakpoints([
      '@media print and (min-width: 600px), screen and (min-width: 900px) { a { color: red } }',
      '@media only print and (max-width: 500px), (width >= 1200px) { a { color: red } }'
    ]),
    [900, 1200]
  )
})

test('print-only media queries are not breakpoints', t => {
  const css =
    '@media print and (max-width: 600px) { a { color: red } } @media screen and (min-width: 768px) { a { color: red } }'
  t.deepEqual(parseBreakpoints([css]), [768])
})

test('a width nested inside a print-only query is not a breakpoint, and the queries after it are', t => {
  const css = `
    @media print { @media (min-width: 600px) { a { color: red } } }
    @media only print { @supports (display: grid) { @media (min-width: 650px) { a { color: red } } } }
    @media print { a { color: red } }
    @media (min-width: 700px) { @media print { @media (min-width: 750px) { a { color: red } } } }
    @media print, screen { @media (min-width: 800px) { a { color: red } } }
    @media print { @media print { a { color: red } } @media (min-width: 850px) { a { color: red } } }
    print { @media (min-width: 870px) { a { color: red } } }
    @media (min-width: 900px) { a { color: red } }`
  t.deepEqual(parseBreakpoints([css]), [700, 800, 870, 900])
})

test('a query cut short for length is still judged on its whole list', t => {
  const text = `@media print${' '.repeat(
    1000
  )}, screen { a { transition: color 200ms linear } @media (min-width: 640px) { a { color: red } } }`
  const { motion } = analyzeStylesheets([{ text, url: 'https://example.com/' }])
  t.deepEqual(motion, { durations: [200], easings: ['linear'] })
})

test('font faces and transitions inside a print-only query count for nothing', t => {
  const text = `
    @media print {
      @font-face { font-family: Printed; src: url(printed.woff2) format('woff2') }
      a { transition: color 900ms ease-in }
    }
    @font-face { font-family: Shown; src: url(shown.woff2) format('woff2') }
    a { transition: color 200ms linear }`
  const { fontFaces, motion } = analyzeStylesheets([{ text, url: 'https://example.com/site.css' }])
  t.deepEqual(
    fontFaces.map(face => face.family),
    ['Shown']
  )
  t.deepEqual(motion, { durations: [200], easings: ['linear'] })
})

const WIDTH_SHEET = px => `@media (min-width: ${px}px) { a { color: red } }`

test('a stylesheet loaded for print only is not read', t => {
  const sheet = (px, media) => ({ text: WIDTH_SHEET(px), url: 'https://example.com/', media })
  const { breakpoints } = analyzeStylesheets([
    sheet(500, 'print'),
    sheet(550, 'only print'),
    sheet(600, ' PRINT '),
    sheet(650, 'print,'),
    sheet(700, 'print, screen'),
    sheet(800, 'not print'),
    sheet(900, ''),
    sheet(1000, 'screen and (min-width: 10px)'),
    { text: WIDTH_SHEET(1100), url: 'https://example.com/' }
  ])
  t.deepEqual(breakpoints, [700, 800, 900, 1000, 1100])
})

test('a stylesheet imported for print only is not read, nor what it imports', t => {
  const base = 'https://example.com/css/'
  const imported = (file, px, text = WIDTH_SHEET(px)) => ({
    text,
    url: base + file,
    imported: true
  })
  const { breakpoints } = analyzeStylesheets([
    imported('nested.css', 300),
    imported('printed.css', 400, `@import url(nested.css); ${WIDTH_SHEET(450)}`),
    imported('quoted.css', 500),
    imported('layered.css', 550),
    imported('quoted-paren.css', 560),
    imported('single-paren.css', 565),
    imported('escaped-paren.css', 570),
    imported('shown.css', 600),
    imported('both.css', 700),
    { text: WIDTH_SHEET(800), url: base + 'printed.css' },
    {
      text: `@charset "utf-8";
        @import url("printed.css") print;
        @import 'quoted.css' only print;
        @import url(layered.css) layer(base) supports(selector(:has(a))) print;
        @import "quoted-paren.css" supports(font-family: "a)") print;
        @import "single-paren.css" supports(font-family: 'a)') print;
        @import "escaped-paren.css" supports(font-family: a\\)) print;
        @import url(shown.css) screen;
        @import "both.css" print, screen;
        "stray.css" print;
        a { @import url(nested-rule.css) print; }
        ${WIDTH_SHEET(900)}`,
      url: base + 'site.css'
    },
    imported('stray.css', 950),
    imported('nested-rule.css', 1000)
  ])
  t.deepEqual(breakpoints, [600, 700, 800, 900, 950, 1000])
})

test('a stylesheet imported for print and for screen is read, and so is what it imports', t => {
  const base = 'https://example.com/css/'
  const imported = (file, px, text = WIDTH_SHEET(px)) => ({
    text,
    url: base + file,
    imported: true
  })
  const { breakpoints } = analyzeStylesheets([
    imported('shared.css', 600, `@import url(deep.css); ${WIDTH_SHEET(600)}`),
    imported('deep.css', 650),
    imported('printed.css', 700, `@import url(shared.css); ${WIDTH_SHEET(700)}`),
    imported('orphan.css', 750, `@import url(orphan-print.css) print; ${WIDTH_SHEET(750)}`),
    imported('orphan-print.css', 760, `@import url(orphan-deep.css); ${WIDTH_SHEET(760)}`),
    imported('orphan-deep.css', 770),
    imported('from-print.css', 780),
    imported('a-deep.css', 790),
    imported('b-print.css', 795, `@import url(a-deep.css); ${WIDTH_SHEET(795)}`),
    imported('z-orphan.css', 799, `@import url(b-print.css) print; ${WIDTH_SHEET(799)}`),
    { text: '@import url(from-print.css);', url: base + 'print.css', media: 'print' },
    {
      text: `@import url(printed.css) print; @import url(shared.css) screen; ${WIDTH_SHEET(800)}`,
      url: base + 'site.css'
    }
  ])
  t.deepEqual(breakpoints, [600, 650, 750, 799, 800])
})

test('hostile stylesheets parse in linear time', t => {
  const hostile = [
    ['@media ', 40000],
    ['@font-face{', 40000],
    ['/* ', 40000],
    ['(', 300000],
    ['"', 300000]
  ]
  for (const [unit, count] of hostile) {
    assertLinear(
      t,
      scale => {
        const text = unit.repeat(count * scale)
        return () => {
          parseBreakpoints([text])
          parseFontFaces([{ text, url: 'https://example.com/' }])
          parseMotion([text])
        }
      },
      unit
    )
  }
})

test('nested rules keep their media prelude', t => {
  const css =
    '@media (min-width: 1024px) { @supports (display: grid) { .a { transition: color 120ms } } }'
  t.deepEqual(parseBreakpoints([css]), [1024])
  t.deepEqual(parseMotion([css]).durations, [120])
})

test('escaped characters in selectors do not open strings or blocks', t => {
  const css = String.raw`.content-\[\'\'\]{content:''} .w-\(--x\)\{{width:1px} @media (min-width: 900px) { .a { transition: color 90ms } }`
  t.deepEqual(parseBreakpoints([css]), [900])
  t.deepEqual(parseMotion([css]).durations, [90])
})

test('an unterminated string ends at its line and an unterminated comment at the end of the sheet', t => {
  const css =
    'a { content: "oops\n} @media (min-width: 700px) { a { transition: color 70ms } } /* b { transition: color 900ms } }'
  t.deepEqual(parseBreakpoints([css]), [700])
  t.deepEqual(parseMotion([css]).durations, [70])
})

test('a comment opener inside a string or an unquoted url is not a comment', t => {
  const css =
    'a::before { content: "/*" } b { background: url(/img/*.png) } @media (min-width: 768px) { a { transition: color 80ms } }'
  t.deepEqual(parseBreakpoints([css]), [768])
  t.deepEqual(parseMotion([css]).durations, [80])
})

test('any run of whitespace before an unquoted url keeps its comment opener inside the url', t => {
  for (const space of ['', ' ', '  ', '\n\t  ']) {
    const css = `b { background: url(${space}/img/*.png) } @media (min-width: 768px) { a { transition: color 80ms } }`
    t.deepEqual(parseBreakpoints([css]), [768], JSON.stringify(space))
    t.deepEqual(parseMotion([css]).durations, [80], JSON.stringify(space))
  }
})

test('whitespace before a quoted url still lets the quote hide a comment opener', t => {
  const css =
    'b { background: url(  "/a).png") } /* @media (min-width: 999px) {} */ @media (min-width: 768px) {}'
  t.deepEqual(parseBreakpoints([css]), [768])
})

test('a real comment after a url with only whitespace inside is still stripped', t => {
  const css =
    'b { background: url(   ) } /* @media (min-width: 999px) {} */ @media (min-width: 768px) {}'
  t.deepEqual(parseBreakpoints([css]), [768])
})

test('urls opened over long whitespace runs parse in linear time', t => {
  assertLinear(t, scale => {
    const text = `a{background:url(${' '.repeat(1024 * 1024 * scale)}/*`.repeat(4)
    return () => parseBreakpoints([text])
  })
})

test('comma-heavy values, digit runs and long preludes parse in linear time', t => {
  const inputs = {
    commas: scale => `a{transition:${','.repeat(4 * 1024 * 1024 * scale)}}`,
    digits: scale =>
      Array.from(
        { length: 8000 * scale },
        (_, index) => `@media ${String(index).padStart(990, '9')}{}`
      ).join(''),
    parentheses: scale => `@media ${'('.repeat(200000 * scale)}{}`,
    letters: scale => `a{transition:${'x'.repeat(4 * 1024 * 1024 * scale)}}`
  }
  for (const [name, input] of Object.entries(inputs)) {
    assertLinear(
      t,
      scale => {
        const text = input(scale)
        return () => {
          parseBreakpoints([text])
          parseMotion([text])
        }
      },
      name
    )
  }
})

test('a media feature past the prelude cap is not read', t => {
  const css = `@media screen and ${'(hover: hover) and '.repeat(
    60
  )}(min-width: 900px) { a { color: red } } @media (min-width: 500px) { a { color: red } }`
  t.deepEqual(parseBreakpoints([css]), [500])
})

test('a declaration longer than the cap is dropped', t => {
  const css = `a { transition: color 100ms, ${'opacity 1ms, '.repeat(
    200
  )}x 1ms } b { transition: color 300ms }`
  t.deepEqual(parseMotion([css]).durations, [300])
})

test('font sources with parentheses, format hints and escaped family names', t => {
  const css = String.raw`@font-face { font-family: 'Brand\ Sans'; src: url("f(1).woff2") format("woff2 supports variations"), url('/f.ttf') format('truetype') }`
  t.deepEqual(
    parseFontFaces([{ text: css, url: 'https://example.com/css/site.css' }]).map(
      ({ family, url, format }) => [family, url, format]
    ),
    [
      ['Brand Sans', 'https://example.com/css/f(1).woff2', 'woff2'],
      ['Brand Sans', 'https://example.com/f.ttf', 'truetype']
    ]
  )
})

test('an uppercase @MEDIA is a breakpoint', t => {
  t.deepEqual(parseBreakpoints(['@MEDIA (min-width: 640px) { a { color: red } }']), [640])
})

test('a quote before a real comment does not hide the comment', t => {
  const css =
    'a::before { content: "/*" } /* ) b { transition: color 900ms } */ c { transition: color 90ms }'
  t.deepEqual(parseMotion([css]).durations, [90])
})

test('keywords match in any case and only print is not a breakpoint', t => {
  const css =
    '@MEDIA (MIN-WIDTH: 768PX) { A { TRANSITION: COLOR 120MS EASE-OUT } } @media only print and (min-width: 600px) { a { color: red } }'
  t.deepEqual(parseBreakpoints([css]), [768])
  t.deepEqual(parseMotion([css]), { durations: [120], easings: ['ease-out'] })
})

test('commas and parentheses inside quoted names or urls do not break the source list', t => {
  const css =
    '@font-face { font-family: Brand; src: local("Brand (Regular"), url("/brand,v2.woff2") format("woff2"), url(/brand.woff) format("woff") }'
  t.deepEqual(
    parseFontFaces([{ text: css, url: 'https://example.com/' }]).map(({ url }) => url),
    ['https://example.com/brand,v2.woff2', 'https://example.com/brand.woff']
  )
})

test('unclosed easing functions inside quoted transitions parse in linear time', t => {
  for (const opener of ['steps(', 'cubic-bezier(']) {
    const block = `a{transition:1s "${opener.repeat(Math.floor(1900 / opener.length))}"}`
    assertLinear(
      t,
      scale => {
        const text = block.repeat(Math.floor((2 * 1024 * 1024 * scale) / block.length))
        return () => parseMotion([text])
      },
      opener
    )
  }
})

test('breakpoints keep the 40 most used widths', t => {
  const rare = Array.from(
    { length: 100 },
    (_, index) => `@media (min-width: ${1000 + index}px) { a { color: red } }`
  ).join('')
  const common = Array.from(
    { length: 40 },
    (_, index) =>
      `@media (min-width: ${300 + index}px) { a { color: red } } @media screen and (min-width: ${
        300 + index
      }px) { b { color: red } }`
  ).join('')
  const breakpoints = parseBreakpoints([rare + common])
  t.is(breakpoints.length, 40)
  t.deepEqual(
    breakpoints,
    Array.from({ length: 40 }, (_, index) => 300 + index)
  )
})

test('past the breakpoint cap the most used widths stay, the smallest first on a tie', t => {
  const css = Array.from(
    { length: 41 },
    (_, index) => `@media (min-width: ${140 - index}px) { a { color: red } }`
  ).join(' ')
  t.deepEqual(
    parseBreakpoints([css]),
    Array.from({ length: 40 }, (_, index) => 100 + index)
  )
})

test('every CSS whitespace before a quoted font url is skipped', t => {
  const text = [' ', '\t', '\n', '\r', '\f']
    .map(
      (space, index) =>
        `@font-face { font-family: f${index}; src: url(${space}"/f${index}.woff2") }`
    )
    .join(' ')
  t.deepEqual(
    parseFontFaces([{ text, url: 'https://example.com/' }]).map(({ url }) => url),
    [0, 1, 2, 3, 4].map(index => `https://example.com/f${index}.woff2`)
  )
})

test('a prefixed property that is not a transition is not motion', t => {
  t.is(parseMotion(['d { -webkit-animation: spin 700ms linear; --transition-speed: none }']), null)
})
