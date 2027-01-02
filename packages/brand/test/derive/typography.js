'use strict'

const { default: test } = require('ava')

const deriveTypography = require('../../src/derive/typography')
const { MAX_FAMILY_LENGTH } = require('../../src/limits')
const { raw, style } = require('./_fixture')
const { assertLinear } = require('../_linear')

test('font family names drop builder hashes, aliases and quotes', t => {
  t.is(deriveTypography.cleanFamily('__Inter_a1b2c3'), 'Inter')
  t.is(deriveTypography.cleanFamily('"wfont_1a2b3c_Brand"'), 'Brand')
  t.deepEqual(deriveTypography.splitStack('__Inter_a1b2c3, __Inter_Fallback_a1b2c3, sans-serif'), [
    'Inter',
    'sans-serif'
  ])
})

for (const [stack, names] of [
  ['"Foo, Inter", serif', ['Foo, Inter', 'serif']],
  ["'Foo, Inter', serif", ['Foo, Inter', 'serif']],
  ['"Foo\\", Inter", serif', ['Foo\\", Inter', 'serif']],
  ["'Foo\\', Inter', serif", ["Foo\\', Inter", 'serif']],
  ['"Foo\\\\, Inter", serif', ['Foo\\\\, Inter', 'serif']],
  ["'Foo\\\\, Inter', serif", ['Foo\\\\, Inter', 'serif']],
  ['Inter, "Foo, serif', ['Inter', 'Foo, serif']],
  ["Inter, 'Foo, serif", ['Inter', 'Foo, serif']],
  ['Inter,, serif', ['Inter', 'serif']]
]) {
  test(`the stack ${stack} has ${names.length} names`, t => {
    t.deepEqual(deriveTypography.splitStack(stack), names)
  })
}

test('a system stack reports system-ui', t => {
  const { scale } = deriveTypography(
    raw({
      textStyles: [[style({ family: '-apple-system, "Segoe UI", Roboto, sans-serif' }), 900]]
    })
  )
  t.is(scale.body.font, 'system-ui')
})

test('body is the style covering the most characters, not the first paragraph', t => {
  const lead = style({ size: 32, lineHeight: 36 })
  const body = style({ size: 16 })
  const { scale } = deriveTypography(
    raw({
      textStyles: [
        [body, 4000],
        [lead, 600]
      ],
      headings: { H1: style({ size: 48 }) }
    })
  )
  t.is(scale.body.size, 16)
  t.is(scale.lead.size, 32)
})

test('lead and small need at least 200 characters', t => {
  const { scale } = deriveTypography(
    raw({
      textStyles: [
        [style({ size: 16 }), 4000],
        [style({ size: 20 }), 150],
        [style({ size: 12 }), 250]
      ]
    })
  )
  t.is(scale.lead, null)
  t.is(scale.small.size, 12)
})

test('display is a style larger than h1', t => {
  const { scale } = deriveTypography(
    raw({
      textStyles: [
        [style({ size: 16 }), 4000],
        [style({ size: 96 }), 24]
      ],
      headings: { H1: style({ size: 48 }) }
    })
  )
  t.is(scale.display.size, 96)
})

test('the rendered family is the first loaded one in the stack', t => {
  const { scale } = deriveTypography(
    raw({
      textStyles: [[style({ family: 'Missing, "Brand Sans", sans-serif' }), 900]],
      fonts: [{ family: 'Brand Sans', weight: '400', style: 'normal', loaded: true }]
    })
  )
  t.is(scale.body.font, 'Brand Sans')
})

test('a face covering only a few characters is a patch, not the rendered family', t => {
  const { scale, fonts } = deriveTypography(
    raw({
      families: [['"Brand Sans", "Backtick Fix", sans-serif', 900]],
      textStyles: [[style({ family: '"Brand Sans", "Backtick Fix", sans-serif' }), 900]],
      fonts: [
        {
          family: 'Backtick Fix',
          weight: '400',
          style: 'normal',
          unicodeRange: 'U+60',
          loaded: true
        }
      ]
    })
  )
  t.is(scale.body.font, 'Brand Sans')
  t.deepEqual(
    fonts.map(({ family }) => family),
    ['Brand Sans']
  )
})

test('a subset face covering a whole script is not a patch', t => {
  const { scale } = deriveTypography(
    raw({
      textStyles: [[style({ family: '"Brand Sans", sans-serif' }), 900]],
      fonts: [
        {
          family: 'Brand Sans',
          weight: '400',
          style: 'normal',
          unicodeRange: 'U+0000-00FF, U+0131, U+2000-206F',
          loaded: true
        }
      ]
    })
  )
  t.is(scale.body.font, 'Brand Sans')
})

test('fonts report variable ranges, files, source and role', t => {
  const { fonts } = deriveTypography(
    raw({
      families: [
        ['"Brand Sans", sans-serif', 900],
        ['Menlo, monospace', 100]
      ],
      textStyles: [[style({ family: '"Brand Sans", sans-serif' }), 900]],
      code: style({ family: 'Menlo, monospace', size: 14 }),
      fonts: [{ family: 'Brand Sans', weight: '100 900', style: 'normal', loaded: true }]
    }),
    {
      fontFaces: [
        {
          family: 'Brand Sans',
          url: 'https://fonts.gstatic.com/s/brand.woff2',
          format: 'woff2',
          weight: '100 900',
          style: 'normal'
        }
      ]
    }
  )
  t.deepEqual(fonts[0], {
    family: 'Brand Sans',
    role: 'sans',
    fallbacks: ['sans-serif'],
    variable: true,
    weights: [100, 900],
    source: 'google',
    files: [
      {
        url: 'https://fonts.gstatic.com/s/brand.woff2',
        format: 'woff2',
        weight: '100 900',
        style: 'normal'
      }
    ]
  })
  t.like(fonts[1], { family: 'Menlo', role: 'mono', source: 'system' })
})

test('a family under 2% of the text is dropped unless it sets h1', t => {
  const heading = '"Display Face", serif'
  const { fonts } = deriveTypography(
    raw({
      families: [
        ['Inter, sans-serif', 9900],
        ['Embed, sans-serif', 50],
        [heading, 50]
      ],
      textStyles: [[style(), 9900]],
      headings: { H1: style({ family: heading, size: 48 }) }
    })
  )
  t.deepEqual(
    fonts.map(({ family, role }) => [family, role]),
    [
      ['Inter', 'sans'],
      ['Display Face', 'serif']
    ]
  )
})

test('weight keywords map to numbers', t => {
  const fonts = family => [
    { family, weight: 'bold', style: 'normal', loaded: true },
    { family, weight: 'normal', style: 'normal', loaded: true }
  ]
  const {
    fonts: [font]
  } = deriveTypography(
    raw({
      families: [['F, sans-serif', 1000]],
      textStyles: [[style({ family: 'F, sans-serif' }), 1000]],
      fonts: fonts('F')
    })
  )
  t.deepEqual(font.weights, [400, 700])
})

test('a web font that failed to load is not the rendered family', t => {
  const { scale } = deriveTypography(
    raw({
      textStyles: [[style({ family: 'Broken, Arial, sans-serif' }), 900]],
      fonts: [{ family: 'Broken', weight: '400', style: 'normal', loaded: false }]
    })
  )
  t.is(scale.body.font, 'Arial')
})

test('font files keep one latin file per weight and style', t => {
  const face = (weight, subset, unicodeRange) => ({
    family: 'Inter',
    url: `https://fonts.gstatic.com/s/inter-${weight}-${subset}.woff2`,
    format: 'woff2',
    weight,
    style: 'normal',
    unicodeRange
  })
  const fontFaces = ['400', '700'].flatMap(weight => [
    face(weight, 'cyrillic', 'U+0301, U+0400-045F'),
    face(weight, 'greek', 'U+0370-03FF'),
    face(weight, 'latin', 'U+0000-00FF, U+0131')
  ])
  const { fonts } = deriveTypography(
    raw({
      families: [['Inter, sans-serif', 1000]],
      textStyles: [[style(), 1000]],
      fonts: [{ family: 'Inter', weight: '400', style: 'normal', loaded: true }]
    }),
    { fontFaces }
  )
  t.deepEqual(
    fonts[0].files.map(({ url }) => url.split('/').pop()),
    ['inter-400-latin.woff2', 'inter-700-latin.woff2']
  )
})

test('display needs at least 20 characters', t => {
  const { scale } = deriveTypography(
    raw({
      textStyles: [
        [style({ size: 16 }), 4000],
        [style({ size: 200 }), 3]
      ],
      headings: { H1: style({ size: 48 }) }
    })
  )
  t.is(scale.display, null)
})

test('hashed next/font families match their font files', t => {
  const { fonts } = deriveTypography(
    raw({
      families: [['__Inter_a64ecd, __Inter_Fallback_a64ecd, sans-serif', 1000]],
      textStyles: [
        [style({ family: '__Inter_a64ecd, __Inter_Fallback_a64ecd, sans-serif' }), 1000]
      ],
      fonts: [{ family: '__Inter_a64ecd', weight: '100 900', style: 'normal', loaded: true }]
    }),
    {
      fontFaces: [
        {
          family: '__Inter_a64ecd',
          url: 'https://example.com/_next/static/media/inter.woff2',
          format: 'woff2',
          weight: '100 900',
          style: 'normal',
          unicodeRange: null
        }
      ]
    }
  )
  t.like(fonts[0], { family: 'Inter', variable: true, source: 'self-hosted' })
  t.is(fonts[0].files.length, 1)
})

test('font files are capped at twelve', t => {
  const fontFaces = Array.from({ length: 20 }, (_, index) => ({
    family: 'Inter',
    url: `https://example.com/inter-${index}.woff2`,
    format: 'woff2',
    weight: String((index + 1) * 50),
    style: 'normal',
    unicodeRange: null
  }))
  const { fonts } = deriveTypography(
    raw({
      families: [['Inter, sans-serif', 1000]],
      textStyles: [[style(), 1000]],
      fonts: [{ family: 'Inter', weight: '400', style: 'normal', loaded: true }]
    }),
    { fontFaces }
  )
  t.is(fonts[0].files.length, 12)
})

test('thousands of giant font stacks derive in linear time', t => {
  const stack = index => `${String(index).padStart(6, '0')}${', X'.repeat(10000)}, sans-serif`
  const inputOf = scale => {
    const families = Array.from({ length: 2000 * scale }, (_, index) => [stack(index), 10])
    const textStyles = families.map(([family]) => [style({ family }), 10])
    const fonts = families.map((_, index) => ({
      family: `${'F'.repeat(20000)}${index}`,
      weight: '400',
      style: 'normal',
      loaded: true
    }))
    return raw({ families, textStyles, fonts })
  }
  assertLinear(t, scale => {
    const input = inputOf(scale)
    return () => deriveTypography(input)
  })
  const { fonts } = deriveTypography(inputOf(1))
  t.true(fonts.every(({ fallbacks }) => fallbacks.join(', ').length <= 1000))
})

test('builder-hash-shaped family names clean in linear time', t => {
  const family = index => `__${'_'.repeat(490)}${'a'.repeat(490)}!${index}`
  assertLinear(t, scale => {
    const fontFaces = Array.from({ length: 1000 * scale }, (_, index) => ({
      family: family(index),
      url: `https://example.com/${index}.woff2`,
      format: 'woff2',
      weight: '400',
      style: 'normal',
      unicodeRange: null
    }))
    const fonts = fontFaces
      .slice(0, 200)
      .map(({ family }) => ({ family, weight: '400', style: 'normal', loaded: true }))
    return () => deriveTypography(raw({ fonts }), { fontFaces })
  })
})

test('thousands of giant stylesheet face families derive in linear time', t => {
  const input = raw({ families: [['Inter, sans-serif', 100]], textStyles: [[style(), 100]] })
  assertLinear(t, scale => {
    const fontFaces = Array.from({ length: 1000 * scale }, (_, index) => ({
      family: `${'F'.repeat(20000)}${index}`,
      url: `https://example.com/${index}.woff2`,
      format: 'woff2',
      weight: '400',
      style: 'normal',
      unicodeRange: null
    }))
    return () => deriveTypography(input, { fontFaces })
  })
})

test('the body font keeps its role when an inline code element is set in it', t => {
  const { fonts } = deriveTypography(
    raw({
      families: [['Inter, sans-serif', 900]],
      textStyles: [[style(), 900]],
      headings: { H1: style({ size: 48 }) },
      code: style({ family: 'Inter, sans-serif', size: 14 })
    })
  )
  t.is(fonts.find(font => font.family === 'Inter').role, 'sans')
})

test('a font stack with thousands of names only splits its first names', t => {
  const stack = ['Inter', ...Array.from({ length: 20000 }, (_, index) => `f${index}`)].join(',')
  const { fonts } = deriveTypography(
    raw({ families: [[stack, 100]], textStyles: [[style({ family: stack }), 100]] })
  )
  t.true(fonts[0].fallbacks.length < 16)
})

test('a builder prefix with a short or non-hex hash is a real family name', t => {
  t.is(deriveTypography.cleanFamily('__Inter_abc'), '__Inter_abc')
  t.is(deriveTypography.cleanFamily('__Inter_zzzzzz'), '__Inter_zzzzzz')
})

test('a loaded web font with no stylesheet file is still self-hosted', t => {
  const stack = 'Brand Sans, sans-serif'
  const { fonts } = deriveTypography(
    raw({
      families: [[stack, 500]],
      textStyles: [[style({ family: stack }), 500]],
      fonts: [{ family: 'Brand Sans', weight: '400', style: 'normal', loaded: true }]
    })
  )
  t.is(fonts[0].source, 'self-hosted')
})

test('a Latin file is kept over another subset of the same variant', t => {
  const stack = 'Brand Sans, sans-serif'
  const face = (url, unicodeRange) => ({
    family: 'Brand Sans',
    url,
    format: 'woff2',
    weight: '400',
    style: 'normal',
    unicodeRange
  })
  const { fonts } = deriveTypography(
    raw({
      families: [[stack, 500]],
      textStyles: [[style({ family: stack }), 500]],
      fonts: [{ family: 'Brand Sans', weight: '400', style: 'normal', loaded: true }]
    }),
    {
      fontFaces: [
        face('https://example.com/latin.woff2', 'U+0000-00FF'),
        face('https://example.com/cyrillic.woff2', 'U+0400-045F'),
        face('https://example.com/latin-again.woff2', 'U+0000-00FF')
      ]
    }
  )
  t.deepEqual(
    fonts[0].files.map(({ url }) => url),
    ['https://example.com/latin.woff2']
  )
})

test('a font stack past the length cap is cut at its last whole family', t => {
  const stack = `${'A'.repeat(10)}, ${'B'.repeat(2000)}`
  const { fonts } = deriveTypography(
    raw({ families: [[stack, 500]], textStyles: [[style({ family: stack }), 500]] })
  )
  t.is(fonts[0].family, 'A'.repeat(10))
  t.deepEqual(fonts[0].fallbacks, [])
})

test('the most used style stays the body when no style has 40 characters outside links', t => {
  const tiny = style({ size: 10 })
  const { scale } = deriveTypography(
    raw({
      textStyles: [
        [tiny, 4000, 4000],
        [style({ size: 16 }), 39]
      ]
    })
  )
  t.is(scale.body.size, 10)
})

for (const size of [14, 12, 11]) {
  test(`a ${size}px style that is entirely links yields the prose`, t => {
    const { scale } = deriveTypography(
      raw({
        textStyles: [
          [style({ size }), 4000, 4000],
          [style({ size: 18 }), 40]
        ]
      })
    )
    t.is(scale.body.size, 18)
  })
}

for (const [size, body] of [
  [11, 16],
  [12, 12]
]) {
  test(`${size}px text outside links ${
    body === size ? 'can' : 'cannot'
  } beat 16px link text`, t => {
    const { scale } = deriveTypography(
      raw({
        textStyles: [
          [style({ size: 16 }), 4000, 4000],
          [style({ size }), 400]
        ]
      })
    )
    t.is(scale.body.size, body)
  })
}

test('a short paragraph does not set the body over more copy outside links and paragraphs', t => {
  const { scale } = deriveTypography(
    raw({
      paragraphStyles: [[style({ size: 16, lineHeight: 22 }), 87]],
      textStyles: [
        [style({ size: 16, lineHeight: 22 }), 520, 433],
        [style({ size: 14, lineHeight: 20 }), 500, 91],
        [style({ size: 14, lineHeight: 20, weight: 700 }), 113, 66]
      ]
    })
  )
  t.is(scale.body.size, 14)
})

test('styles outside links are not added up by size, so split copy does not set the body', t => {
  const { scale } = deriveTypography(
    raw({
      textStyles: [
        [style({ size: 16, lineHeight: 22 }), 494, 407],
        [style({ size: 14, lineHeight: 20 }), 204, 91],
        [style({ size: 16, lineHeight: 22, weight: 700 }), 100],
        [style({ size: 14, lineHeight: 20, weight: 700 }), 97, 50]
      ]
    })
  )
  t.is(scale.body.size, 14)
})

test('24px prose outside links can set the body, as a 24px paragraph can', t => {
  const { scale } = deriveTypography(
    raw({
      textStyles: [
        [style({ size: 16 }), 800, 800],
        [style({ size: 24, lineHeight: 32 }), 100]
      ]
    })
  )
  t.is(scale.body.size, 24)
})

test('the prose that sets the body is at most 24px, as paragraphs are', t => {
  const { scale } = deriveTypography(
    raw({
      paragraphStyles: [[style({ size: 18, lineHeight: 25.2 }), 179]],
      textStyles: [
        [style({ size: 16 }), 809, 737],
        [style({ size: 28, weight: 500 }), 341],
        [style({ size: 18, lineHeight: 25.2 }), 179]
      ],
      headings: { H1: style({ size: 84 }) }
    })
  )
  t.is(scale.body.size, 18)
})

test('h1 is the h1 element even when a larger headline exists', t => {
  const { scale } = deriveTypography(
    raw({
      textStyles: [[style(), 900]],
      headings: { H1: style({ size: 32 }) },
      headline: style({ size: 80 })
    })
  )
  t.is(scale.h1.size, 32)
})

test('a page whose largest text is its body text has no h1', t => {
  const { scale } = deriveTypography(raw({ textStyles: [[style(), 900]], headline: style() }))
  t.is(scale.h1, null)
})

test('a loaded family is not renamed to another declared family that only differs in punctuation', t => {
  const face = (family, loaded) => ({
    family,
    weight: '400',
    style: 'normal',
    unicodeRange: 'U+0-10FFFF',
    loaded
  })
  const { scale, fonts } = deriveTypography(
    raw({
      textStyles: [[style({ family: 'AB, A-B, sans-serif' }), 900]],
      families: [['AB, A-B, sans-serif', 900]],
      fonts: [face('AB', false), face('A-B', true)]
    })
  )
  t.is(scale.body.font, 'A-B')
  t.deepEqual(fonts[0].fallbacks, ['AB', 'sans-serif'])
})

test('tiny unlinked prose that covers the page stays the body', t => {
  const { scale } = deriveTypography(
    raw({
      textStyles: [
        [style({ size: 10 }), 4000],
        [style({ size: 16 }), 300]
      ]
    })
  )
  t.is(scale.body.size, 10)
})

test('declared names that differ only in letter case are one family', t => {
  const face = (family, weight) => ({
    family,
    weight,
    style: 'normal',
    unicodeRange: 'U+0-10FFFF',
    loaded: true
  })
  const { fonts } = deriveTypography(
    raw({
      textStyles: [[style({ family: 'Brand, sans-serif' }), 900]],
      families: [['Brand, sans-serif', 900]],
      fonts: [face('Brand', '400'), face('brand', '700')]
    })
  )
  t.deepEqual(fonts[0].weights, [400, 700])
})

test('a stack spelling in another letter case takes the loaded declared face', t => {
  const { scale } = deriveTypography(
    raw({
      textStyles: [[style({ family: 'brand, sans-serif' }), 900]],
      fonts: [{ family: 'Brand', weight: '400', style: 'normal', unicodeRange: '', loaded: true }]
    })
  )
  t.is(scale.body.font, 'brand')
})

test('a family spelled two ways counts its text once, under one name', t => {
  const stacks = [
    ['Arial', 9700],
    ['Brand-Sans, Brand Sans, sans-serif', 150],
    ['Brand Sans, sans-serif', 150]
  ]
  const { fonts, scale } = deriveTypography(
    raw({
      textStyles: [
        [style({ family: 'Arial' }), 9700],
        [style({ family: 'Brand Sans, sans-serif', size: 14 }), 150]
      ],
      families: stacks,
      fonts: [
        { family: 'Brand Sans', weight: '400', style: 'normal', unicodeRange: '', loaded: true }
      ]
    })
  )
  t.deepEqual(
    fonts.map(({ family }) => family),
    ['Arial', 'Brand-Sans']
  )
  t.is(scale.small, null)
  t.is(scale.body.font, 'Arial')
})

test('a system stack does not name a loaded face after its system alias', t => {
  const { scale } = deriveTypography(
    raw({
      textStyles: [[style({ family: 'SystemUI, sans-serif' }), 900]],
      families: [
        ['system-ui, SystemUI, sans-serif', 900],
        ['SystemUI, sans-serif', 900]
      ],
      fonts: [
        { family: 'SystemUI', weight: '400', style: 'normal', unicodeRange: '', loaded: true }
      ]
    })
  )
  t.is(scale.body.font, 'SystemUI')
})

test('a family spelled with an underscore takes the spaced name in the stack', t => {
  const { scale } = deriveTypography(
    raw({
      textStyles: [[style({ family: 'Brand Sans, Brand_Sans, sans-serif' }), 900]],
      families: [['Brand Sans, Brand_Sans, sans-serif', 900]],
      fonts: [
        { family: 'Brand_Sans', weight: '400', style: 'normal', unicodeRange: '', loaded: true }
      ]
    })
  )
  t.is(scale.body.font, 'Brand Sans')
})

test('a headline family past the length cap is cut', t => {
  const { scale } = deriveTypography(
    raw({
      textStyles: [[style({ size: 16 }), 900]],
      headline: style({ family: 'A'.repeat(MAX_FAMILY_LENGTH + 1), size: 80 })
    })
  )
  t.is(scale.h1.font.length, MAX_FAMILY_LENGTH)
})

test('a style subtracts its own linked text however many larger linked styles there are', t => {
  const small = style({ size: 10 })
  const prose = style({ size: 16 })
  const { scale } = deriveTypography(
    raw({
      textStyles: [
        [small, 400, 300],
        [prose, 350, 0]
      ]
    })
  )
  t.is(scale.body.size, 16)
})

test('a face named after the system font does not become part of system-ui', t => {
  const { fonts } = deriveTypography(
    raw({
      textStyles: [[style({ family: 'system-ui, SystemUI, sans-serif' }), 900]],
      families: [['system-ui, SystemUI, sans-serif', 900]],
      fonts: [
        { family: 'SystemUI', weight: '700', style: 'normal', unicodeRange: '', loaded: true }
      ]
    })
  )
  t.deepEqual(fonts[0].fallbacks, ['SystemUI', 'sans-serif'])
  t.deepEqual(fonts[0].weights, [400])
})

const loadedFace = family => ({
  family,
  weight: '400',
  style: 'normal',
  unicodeRange: '',
  loaded: true
})

test('a web font named after the system font keeps the system name in its fallbacks', t => {
  const { fonts } = deriveTypography(
    raw({
      textStyles: [[style({ family: 'SystemUI, system-ui' }), 900]],
      families: [['SystemUI, system-ui', 900]],
      fonts: [loadedFace('SystemUI')]
    })
  )
  t.deepEqual(fonts[0].fallbacks, ['system-ui'])
})

test('a system stack does not choose the spelling of a loaded face', t => {
  const { scale } = deriveTypography(
    raw({
      textStyles: [[style({ family: 'Brand_Sans, BrandSans' }), 900]],
      families: [
        ['system-ui, Brand Sans, BrandSans', 900],
        ['Brand_Sans, BrandSans', 900]
      ],
      fonts: [loadedFace('BrandSans')]
    })
  )
  t.is(scale.body.font, 'Brand_Sans')
})

test('a family under another spelling is not its own fallback and keeps its stylesheet files', t => {
  const { fonts } = deriveTypography(
    raw({
      textStyles: [[style({ family: 'Brand Sans, BrandSans, sans-serif' }), 900]],
      families: [['Brand Sans, BrandSans, sans-serif', 900]],
      fonts: [loadedFace('BrandSans')]
    }),
    {
      fontFaces: [
        {
          family: 'BrandSans',
          url: 'https://example.com/brand.woff2',
          format: 'woff2',
          weight: '400',
          style: 'normal'
        }
      ]
    }
  )
  t.deepEqual(fonts[0].fallbacks, ['sans-serif'])
  t.deepEqual(
    fonts[0].files.map(({ url }) => url),
    ['https://example.com/brand.woff2']
  )
})

test('a heading font counted nowhere else is still listed', t => {
  const { fonts } = deriveTypography(
    raw({
      textStyles: [[style({ family: 'Inter' }), 900]],
      families: [['Inter', 900]],
      headline: style({ family: 'Display', size: 48 }),
      headings: { H2: style({ family: 'Inter', size: 30 }) }
    })
  )
  t.deepEqual(
    fonts.map(({ family }) => family),
    ['Inter', 'Display']
  )
})

test('a heading tag font counted nowhere else is still listed', t => {
  const { fonts } = deriveTypography(
    raw({
      textStyles: [[style({ family: 'Inter' }), 900]],
      families: [['Inter', 900]],
      headings: { H1: style({ family: 'Display', size: 48 }) }
    })
  )
  t.deepEqual(
    fonts.map(({ family }) => family),
    ['Inter', 'Display']
  )
})

test('a lower heading font counted nowhere else is listed while its level is in the scale', t => {
  const { fonts } = deriveTypography(
    raw({
      textStyles: [[style({ family: 'Inter' }), 900]],
      families: [['Inter', 900]],
      headings: {
        H1: style({ family: 'Inter', size: 48 }),
        H2: style({ family: 'Display', size: 32 })
      }
    })
  )
  t.deepEqual(
    fonts.map(({ family }) => family),
    ['Inter', 'Display']
  )
})

test('a rare or out of scale heading font stays off the font list', t => {
  const { fonts } = deriveTypography(
    raw({
      textStyles: [[style({ family: 'Inter' }), 9000]],
      families: [
        ['Inter', 9000],
        ['Rare', 10]
      ],
      headings: {
        H1: style({ family: 'Inter', size: 48 }),
        H2: style({ family: 'Rare', size: 32 }),
        H5: style({ family: 'Display', size: 14 })
      }
    })
  )
  t.deepEqual(
    fonts.map(({ family }) => family),
    ['Inter']
  )
})

test('two untallied spellings of one loaded face are one font', t => {
  const { fonts, scale } = deriveTypography(
    raw({
      textStyles: [[style({ family: 'Inter' }), 900]],
      families: [['Inter', 900]],
      fonts: [{ family: 'BrandSans', weight: '400', style: 'normal', loaded: true }],
      headings: {
        H1: style({ family: 'Brand Sans, BrandSans', size: 48 }),
        H2: style({ family: 'Brand-Sans, BrandSans', size: 32 })
      }
    })
  )
  t.is(fonts.length, 2)
  t.is(scale.h1.font, scale.h2.font)
})

test('a tallied spelling of a face wins over an untallied heading spelling', t => {
  const { scale } = deriveTypography(
    raw({
      textStyles: [[style({ family: 'Brand Sans, BrandSans' }), 900]],
      families: [['Brand Sans, BrandSans', 900]],
      fonts: [{ family: 'BrandSans', weight: '400', style: 'normal', loaded: true }],
      headings: { H1: style({ family: 'Brand-Sans, BrandSans', size: 48 }) }
    })
  )
  t.is(scale.h1.font, 'Brand Sans')
})

const paragraphsBody = (paragraphStyles, dominant = style({ size: 14 })) => {
  const { body } = deriveTypography(
    raw({ textStyles: [[dominant, 4000, 4000]], paragraphStyles })
  ).scale
  return body
}

test('the paragraphs set the body, not a longer list of links', t => {
  t.is(paragraphsBody([[style({ size: 18 }), 500]]).size, 18)
})

for (const [trait, mostUsed, other] of [
  ['lineHeight', 24, 28],
  ['weight', 400, 700],
  ['letterSpacing', 0, 0.5]
]) {
  test(`paragraphs of one font and size add up across every ${trait}`, t => {
    const body = paragraphsBody([
      [style({ size: 20 }), 300],
      [style({ size: 16, [trait]: mostUsed }), 250],
      [style({ size: 16, [trait]: other }), 200]
    ])

    t.is(body.size, 16)
    t.is(body[trait], mostUsed)
  })
}

test('paragraphs of one size in two fonts do not add up', t => {
  const body = paragraphsBody([
    [style({ size: 18, family: 'Brand' }), 400],
    [style({ size: 12, family: 'Brand' }), 250],
    [style({ size: 12, family: 'Mono' }), 250]
  ])

  t.is(body.size, 18)
})

for (const [size, expected] of [
  [24, 24],
  [25, 14]
]) {
  test(`paragraphs of ${size}px ${size === expected ? 'can' : 'cannot'} be the body`, t => {
    t.is(paragraphsBody([[style({ size }), 500]]).size, expected)
  })
}

for (const [characters, expected] of [
  [200, 18],
  [199, 14]
]) {
  test(`${characters} characters of paragraphs ${
    expected === 18 ? 'are' : 'are not'
  } enough to set the body`, t => {
    t.is(paragraphsBody([[style({ size: 18 }), characters]]).size, expected)
  })
}

for (const [characters, expected] of [
  [200, 18],
  [199, 12]
]) {
  test(`${characters} exposed characters ${
    expected === 18 ? 'win over' : 'do not win over'
  } a longer mockup`, t => {
    const { body } = deriveTypography(
      raw({
        textStyles: [[style({ size: 12 }), 2000, 0]],
        paragraphStyles: [
          [style({ size: 12 }), 2000],
          [style({ size: 18 }), characters]
        ],
        exposedParagraphStyles: [[style({ size: 18 }), characters]]
      })
    ).scale

    t.is(body.size, expected)
  })
}

test('the font name of an exposed body is capped', t => {
  const family = 'A'.repeat(MAX_FAMILY_LENGTH + 1)
  const { body } = deriveTypography(
    raw({ exposedParagraphStyles: [[style({ family }), 500]] })
  ).scale

  t.is(body.font.length, MAX_FAMILY_LENGTH)
})

test('the font of an exposed body is listed when no other tally kept it', t => {
  const { fonts, scale } = deriveTypography(
    raw({
      families: [['Mockup, sans-serif', 9000]],
      exposedParagraphStyles: [[style({ family: 'Prose, sans-serif' }), 500]]
    })
  )
  t.is(scale.body.font, 'Prose')
  t.is(fonts.find(({ family }) => family === 'Prose')?.role, 'sans')
})

const proseUnderLinks = overrides => {
  const linked = style({ family: 'Menu, sans-serif' })
  const prose = style({ family: 'Prose, sans-serif', size: 18 })
  return raw({
    textStyles: [
      [linked, 20000, 20000],
      [prose, 300, 0]
    ],
    paragraphStyles: [[prose, 300]],
    families: [
      [linked.family, 20000],
      [prose.family, 300]
    ],
    ...overrides
  })
}

test('the body font is listed however little of the text it covers', t => {
  const { fonts, scale } = deriveTypography(proseUnderLinks())
  t.is(scale.body.font, 'Prose')
  t.deepEqual(
    fonts.map(({ family }) => family),
    ['Menu', 'Prose']
  )
})

test('a body font known only from its paragraphs is not a display font', t => {
  const { textStyles } = proseUnderLinks()
  const { fonts } = deriveTypography(proseUnderLinks({ textStyles: textStyles.slice(0, 1) }))
  t.is(fonts.find(({ family }) => family === 'Prose')?.role, 'sans')
})

test('a paragraph family past the length cap is cut', t => {
  const body = paragraphsBody([[style({ family: 'A'.repeat(MAX_FAMILY_LENGTH + 1) }), 500]])
  t.is(body.font.length, MAX_FAMILY_LENGTH)
})

test('a page with no body leaves out a font that covers too little text', t => {
  const { fonts, scale } = deriveTypography(
    raw({
      families: [
        ['Inter, sans-serif', 9900],
        ['Rare, sans-serif', 100]
      ],
      headings: { H2: style({ size: 48 }) }
    })
  )
  t.is(scale.body, null)
  t.deepEqual(
    fonts.map(({ family }) => family),
    ['Inter']
  )
})

const fontNamed = (family, loaded) => ({
  family,
  weight: '400',
  style: 'normal',
  unicodeRange: '',
  loaded
})

for (const [name, stacks, fonts, expected] of [
  ['one loaded font', ['Inter, sans-serif', '"Inter", serif'], { Inter: true }, 18],
  ['the system font', ['system-ui, Inter', '-apple-system, sans-serif'], { Inter: true }, 18],
  [
    'the system font as Chrome spells it',
    ['-apple-system, "system-ui"', 'system-ui, sans-serif'],
    { Inter: true },
    18
  ],
  ['the system font and a loaded one', ['system-ui, Inter', 'Inter, serif'], { Inter: true }, 14],
  [
    'a font with a comma in its name and a loaded one',
    ['"Foo, Inter", sans-serif', 'Inter, sans-serif'],
    { Inter: true },
    14
  ],
  ['a generic font and a loaded one of its name', ['"serif"', 'serif'], { serif: true }, 14],
  [
    'a generic font and a loaded one',
    ['ui-sans-serif, sans-serif, Inter', 'Inter, sans-serif'],
    { Inter: true },
    14
  ],
  [
    'two fonts that did not load',
    ['Inter, sans-serif', 'Geist, sans-serif'],
    { Inter: false, Geist: false },
    14
  ]
]) {
  test(`paragraphs of two stacks painting ${name} ${
    expected === 18 ? 'add up' : 'do not add up'
  }`, t => {
    const { body } = deriveTypography(
      raw({
        textStyles: [[style({ size: 14 }), 4000, 4000]],
        paragraphStyles: stacks.map(family => [style({ size: 18, family }), 150]),
        fonts: Object.entries(fonts).map(([family, loaded]) => fontNamed(family, loaded))
      })
    ).scale
    t.is(body.size, expected)
  })
}

for (const [stack, loaded, expected] of [
  ['ui-sans-serif, Inter', true, 'Inter'],
  ['-apple-system, Inter', true, 'Inter'],
  ['ui-sans-serif, system-ui, Inter', true, 'system-ui'],
  ['BlinkMacSystemFont, Inter', true, 'Inter'],
  ['-apple-system, BlinkMacSystemFont, Inter', true, 'Inter'],
  ['-apple-system, BlinkMacSystemFont, Inter', false, 'system-ui'],
  ['-apple-system, System-UI, Inter', true, 'system-ui'],
  ['Segoe UI, Inter', true, 'system-ui'],
  ['ui-sans-serif, Inter', false, 'system-ui'],
  ['ui-sans-serif, sans-serif', true, 'system-ui'],
  ['ui-sans-serif, sans-serif, Inter', true, 'system-ui'],
  ['-apple-system, ui-sans-serif, Inter', true, 'Inter'],
  ['ui-serif, Inter', true, 'Inter'],
  ...['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'math'].map(generic => [
    `${generic}, Inter`,
    true,
    generic
  ]),
  ['Missing, system-ui, Inter', true, 'Missing'],
  ['Missing, BlinkMacSystemFont, Inter', true, 'Inter'],
  ['Inter, sans-serif', true, 'Inter'],
  ['"serif", Inter', true, 'Inter'],
  ['"system-ui", Inter', true, 'system-ui'],
  ['Missing, "system-ui", Inter', true, 'Missing'],
  ['ui-sans-serif, serif', true, 'serif'],
  ['-apple-system, monospace', true, 'monospace'],
  ['-apple-system, ui-sans-serif, Georgia, serif', true, 'Georgia'],
  ['ui-sans-serif', true, 'system-ui'],
  ['-apple-system, "system-ui", Inter', true, 'system-ui'],
  ['__Inter_Fallback_a1b2c3', true, null]
]) {
  test(`${stack} with Inter ${loaded ? 'loaded' : 'not loaded'} paints ${expected}`, t => {
    const { scale } = deriveTypography(
      raw({
        textStyles: [[style({ family: stack }), 900]],
        fonts: [fontNamed('Inter', loaded)]
      })
    )
    t.is(scale.body.font, expected)
  })
}

for (const [trait, mostUsed, other] of [
  ['lineHeight', 24, 28],
  ['weight', 400, 700],
  ['letterSpacing', 0, 0.5]
]) {
  test(`paragraphs take the ${trait} most used by the font they paint`, t => {
    const { body } = deriveTypography(
      raw({
        paragraphStyles: [
          [style({ family: 'Inter, sans-serif', [trait]: other }), 300],
          [style({ family: 'Inter, serif', [trait]: mostUsed }), 250],
          [style({ family: 'Inter, system-ui', [trait]: mostUsed }), 200]
        ],
        fonts: [fontNamed('Inter', true)]
      })
    ).scale
    t.is(body[trait], mostUsed)
  })
}

test('the body font is listed when the font tally was capped before it', t => {
  const { families, ...rest } = proseUnderLinks()
  const { fonts } = deriveTypography({ ...rest, families: families.slice(0, 1) })
  t.deepEqual(
    fonts.map(({ family, role }) => [family, role]),
    [
      ['Menu', 'sans'],
      ['Prose', 'sans']
    ]
  )
})

test('a paragraph font the scale does not use is not listed when the tally left it out', t => {
  const { paragraphStyles, ...rest } = proseUnderLinks()
  const { fonts } = deriveTypography({
    ...rest,
    paragraphStyles: [...paragraphStyles, [style({ family: 'Aside, serif', size: 15 }), 60]]
  })
  t.false(fonts.some(({ family }) => family === 'Aside'))
})

for (const [stack, role] of [
  ['serif, Inter', 'serif'],
  ['Inter, Serif', 'serif'],
  ['Inter, serif, "Apple Color Emoji"', 'serif'],
  ['Inter, sans-serif, serif', 'sans'],
  ['Inter, system-ui, serif', 'sans'],
  ['Inter, monospace', 'mono'],
  ['Inter, ui-monospace, serif', 'mono'],
  ['Inter, sans-serif, monospace', 'sans'],
  ['Inter, sans-serif, ui-monospace', 'sans'],
  ['Inter, "serif", sans-serif', 'sans'],
  ['Inter', 'sans']
]) {
  test(`the body font of the stack ${stack} is ${role}`, t => {
    const { fonts } = deriveTypography(
      raw({
        textStyles: [[style({ family: stack }), 900]],
        families: [[stack, 900]],
        fonts: [fontNamed('Inter', true)]
      })
    )
    t.deepEqual(
      fonts.map(font => font.role),
      [role]
    )
  })
}

test('a loaded face named after a generic is that face when the stack quotes it', t => {
  const { scale } = deriveTypography(
    raw({
      textStyles: [[style({ family: '"serif", sans-serif' }), 900]],
      fonts: [fontNamed('serif', true)]
    })
  )
  t.is(scale.body.font, 'serif')
})

for (const [stack, loaded, expected] of [
  ['serif', true, 'serif'],
  ['serif, Georgia', false, 'serif'],
  ['"serif", Georgia', false, 'Georgia'],
  ['"serif"', false, null]
]) {
  test(`${stack} paints ${expected} when a face named serif is ${
    loaded ? 'loaded' : 'declared'
  }`, t => {
    const { scale } = deriveTypography(
      raw({
        paragraphStyles: [[style({ family: stack }), 300]],
        fonts: [fontNamed('serif', loaded)]
      })
    )
    t.is(scale.body.font, expected)
  })
}

test('a stack that paints the system font does not spell a loaded one', t => {
  const { scale } = deriveTypography(
    raw({
      textStyles: [[style({ family: 'Inter, sans-serif' }), 900]],
      families: [
        ['Segoe UI, inter', 2000],
        ['Inter, sans-serif', 900]
      ],
      fonts: [fontNamed('Inter', true)]
    })
  )
  t.is(scale.body.font, 'Inter')
})

const serifFile = {
  family: 'serif',
  url: 'https://example.com/serif.woff2',
  format: 'woff2',
  weight: '400',
  style: 'normal'
}

for (const [name, stacks, loaded, files, source] of [
  ['the generic serif', ['serif'], false, 0, 'system'],
  ['the generic serif beside a loaded face of its name', ['serif'], true, 0, 'system'],
  ['a loaded face named serif', ['"serif"'], true, 1, 'self-hosted'],
  [
    'the generic serif more than a loaded face of its name',
    ['serif', '"serif"'],
    true,
    1,
    'self-hosted'
  ],
  [
    'the generic serif less than a loaded face of its name',
    ['"serif"', 'serif'],
    true,
    1,
    'self-hosted'
  ]
]) {
  test(`a page painting ${name} lists ${files} of its files`, t => {
    const { fonts } = deriveTypography(
      raw({
        textStyles: stacks.map(family => [style({ family }), 300]),
        families: stacks.map((family, index) => [family, 900 - index]),
        fonts: [fontNamed('serif', loaded)]
      }),
      { fontFaces: [serifFile] }
    )
    t.deepEqual(
      fonts.map(font => [font.family, font.files.length, font.source]),
      [['serif', files, source]]
    )
  })
}

for (const stack of ['system-ui', '-apple-system', 'Segoe UI']) {
  test(`${stack} takes no files from a declared face named system-ui`, t => {
    const { fonts } = deriveTypography(
      raw({
        textStyles: [[style({ family: stack }), 300]],
        families: [[stack, 300]]
      }),
      { fontFaces: [{ ...serifFile, family: 'system-ui' }] }
    )
    t.deepEqual(
      fonts.map(({ family, files }) => [family, files]),
      [['system-ui', []]]
    )
  })
}

test('a font known only from the stylesheets lists its files', t => {
  const { fonts } = deriveTypography(
    raw({
      textStyles: [[style({ family: 'Brand, serif' }), 300]],
      families: [['Brand, serif', 300]]
    }),
    { fontFaces: [{ ...serifFile, family: 'Brand' }] }
  )
  t.deepEqual(
    fonts.map(({ family, files }) => [family, files.length]),
    [['Brand', 1]]
  )
})
