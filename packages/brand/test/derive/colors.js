'use strict'

const { default: test } = require('ava')

const deriveColors = require('../../src/derive/colors')
const { raw, control } = require('./_fixture')

test('primary is the chromatic call-to-action fill', t => {
  const colors = deriveColors(raw({ controls: [control({ count: 3 })], links: [['#533AFD', 4]] }))
  t.is(colors.primary, '#533AFD')
})

test('gradient buttons name no primary, and leave a repeated monochrome fill as it', t => {
  const gradient = control({ background: null, count: 9 })
  t.is(deriveColors(raw({ controls: [gradient] })).primary, null)
  const monochrome = control({ background: '#111111', count: 5 })
  t.is(deriveColors(raw({ controls: [gradient, monochrome] })).primary, '#111111')
})

test('the browser default link colors never become primary', t => {
  const colors = deriveColors(
    raw({
      links: [
        ['#0000EE', 40],
        ['#551A8B', 10]
      ]
    })
  )
  t.is(colors.primary, null)
})

test('a near-grey is never primary', t => {
  const colors = deriveColors(raw({ controls: [control({ background: '#F1F2F3', count: 1 })] }))
  t.is(colors.primary, null)
})

test('a declared brand variable is boosted over a busier color', t => {
  const colors = deriveColors(
    raw({
      links: [['#0EA5E9', 30]],
      controls: [control({ background: '#E11D48' })],
      variables: { '--brand': { value: '#E11D48', color: '#E11D48' } }
    })
  )
  t.is(colors.primary, '#E11D48')
})

test('role-qualified variables do not count as a declared primary', t => {
  const [candidate] = deriveColors.rankBrandColors({
    areas: [['#FFFFFF', 1]],
    total: 1,
    controls: [],
    links: [['#0EA5E9', 1]],
    variables: [['--primary-foreground', '#E11D48']]
  })
  t.is(candidate.hex, '#0EA5E9')
})

test('a color without evidence of use is not vouched', t => {
  const colors = deriveColors(
    raw({
      paint: [
        ['#FFFFFF', 0.999],
        ['#E11D48', 0.001]
      ]
    })
  )
  t.is(colors.primary, null)
})

test('a large painted area vouches for a color', t => {
  const colors = deriveColors(
    raw({
      paint: [
        ['#FFFFFF', 0.9],
        ['#E11D48', 0.1]
      ]
    })
  )
  t.is(colors.primary, '#E11D48')
})

test('a monochrome site elects its repeated black call-to-action fill', t => {
  const colors = deriveColors(raw({ controls: [control({ background: '#000000', count: 3 })] }))
  t.is(colors.primary, '#000000')
})

test('a single monochrome button is not enough evidence', t => {
  const colors = deriveColors(raw({ controls: [control({ background: '#000000', count: 1 })] }))
  t.is(colors.primary, null)
})

test('a logo color with a 25% share fills an empty primary', t => {
  const colors = deriveColors(raw(), { logoColors: [{ hex: '#FF5A1F', share: 0.4 }] })
  t.is(colors.primary, '#FF5A1F')
})

test('accent is a saturated hue at least 30 degrees away from primary', t => {
  const colors = deriveColors(
    raw({
      controls: [control({ count: 3 })],
      links: [
        ['#50617A', 20],
        ['#22C55E', 2]
      ]
    })
  )
  t.is(colors.primary, '#533AFD')
  t.is(colors.accent, '#22C55E')
})

test('background is the most painted opaque color and translucent paint is ignored', t => {
  const colors = deriveColors(
    raw({
      paint: [
        ['#00000080', 0.6],
        ['#08090A', 0.4]
      ]
    })
  )
  t.is(colors.background, '#08090A')
})

test('surface and inverse sit on each side of the background', t => {
  const colors = deriveColors(
    raw({
      paint: [
        ['#FFFFFF', 0.6],
        ['#0D1738', 0.2],
        ['#F8FAFD', 0.15],
        ['#533AFD', 0.05]
      ]
    })
  )
  t.is(colors.surface, '#F8FAFD')
  t.is(colors.inverse, '#0D1738')
})

test('text is the most used text paint, not the body color', t => {
  const colors = deriveColors(
    raw({
      texts: [
        ['#061B31', 900],
        ['#50617A', 300],
        ['#000000', 10]
      ]
    })
  )
  t.is(colors.text, '#061B31')
  t.is(colors.textMuted, '#50617A')
})

test('textMuted never has more contrast than text', t => {
  const colors = deriveColors(
    raw({
      texts: [
        ['#50617A', 900],
        ['#000000', 300]
      ]
    })
  )
  t.is(colors.textMuted, null)
})

test('a declared text color wins only when the page paints it', t => {
  const declared = { '--color-text-primary': { value: '#F7F8F8', color: '#F7F8F8' } }
  const paint = [['#08090A', 1]]
  const painted = deriveColors(
    raw({
      paint,
      variables: declared,
      texts: [
        ['#8A8F98', 900],
        ['#F7F8F8', 100]
      ]
    })
  )
  const unpainted = deriveColors(raw({ paint, variables: declared, texts: [['#8A8F98', 900]] }))
  t.is(painted.text, '#F7F8F8')
  t.is(unpainted.text, '#8A8F98')
})

test('text is the paragraph color over a declared one and over the most painted one', t => {
  const colors = deriveColors(
    raw({
      variables: { '--foreground': { value: '#061B31', color: '#061B31' } },
      paragraphTexts: [['#0000008A', 400]],
      texts: [
        ['#061B31', 900],
        ['#0000008A', 400]
      ]
    })
  )
  t.is(colors.text, '#0000008A')
})

test('a raw read with no paragraph tally takes its most used text', t => {
  const { paragraphTexts, exposedParagraphTexts, ...withoutParagraphs } = raw({
    paint: [['#FFFFFF', 1]],
    texts: [['#64748D', 100]]
  })
  t.is(deriveColors(withoutParagraphs).text, '#64748D')
})

for (const [exposed, expected] of [
  [[['#64748D', 200]], '#64748D'],
  [[['#64748D', 199]], '#111111'],
  [[['#FAF9FB', 400]], '#111111']
]) {
  const [[hex, characters]] = exposed
  test(`${characters} exposed characters in ${hex} make the text ${expected}`, t => {
    const colors = deriveColors(
      raw({
        paint: [['#FFFFFF', 1]],
        paragraphTexts: [['#111111', 900], ...exposed],
        exposedParagraphTexts: exposed,
        texts: [['#333333', 2000]]
      })
    )
    t.is(colors.text, expected)
  })
}

test('a paragraph color that does not read on the background is not the text', t => {
  const colors = deriveColors(
    raw({
      paint: [['#FFFFFF', 1]],
      paragraphTexts: [
        ['#FAF9FB', 900],
        ['#64748D', 100]
      ],
      texts: [['#FAF9FB', 900]]
    })
  )
  t.is(colors.text, '#64748D')
})

test('border prefers the declared variable', t => {
  const colors = deriveColors(
    raw({
      borders: [
        ['#DDDDDD', 40],
        ['#E2E8F0', 3]
      ],
      variables: { '--border': { value: '214.3 31.8% 91.4%', color: null } }
    })
  )
  t.is(colors.border, '#E2E8F0')
})

test('palette keeps alpha and reports the painted share', t => {
  const colors = deriveColors(
    raw({
      paint: [
        ['#FFFFFF', 0.629],
        ['#FFFFFFA6', 0.371]
      ]
    })
  )
  t.deepEqual(colors.palette, [
    { hex: '#FFFFFF', usage: 0.63 },
    { hex: '#FFFFFFA6', usage: 0.37 }
  ])
})

test('variables keep colors, lengths and font stacks and drop framework dumps', t => {
  const colors = deriveColors(
    raw({
      variables: {
        '--tw-ring-color': { value: '#3B82F6', color: '#3B82F6' },
        '--radius': { value: '0.5rem', color: null },
        '--font-sans': { value: 'Inter, sans-serif', color: null },
        '--brand': { value: 'oklch(0.6 0.2 270)', color: '#5B5BF0' },
        '--z-modal': { value: '50', color: null }
      }
    })
  )
  t.deepEqual(colors.variables, {
    '--brand': '#5B5BF0',
    '--font-sans': 'Inter, sans-serif',
    '--radius': '0.5rem'
  })
})

test('hslToHex converts shadcn triplets', t => {
  t.is(deriveColors.hslToHex(222.2, 47.4, 11.2), '#0F172A')
})

test('malformed shadcn triplets never become colors', t => {
  t.is(deriveColors.hslToHex(Number.NaN, 4, 5), null)
  t.is(deriveColors.hslToHex(0, 0, 200), null)
  t.is(deriveColors.hslToHex(-30, 100, 50), '#FF0080')
})

test('a declared surface is ignored when it is the background or not painted', t => {
  const paint = [
    ['#FFFFFF', 0.8],
    ['#F4F4F5', 0.2]
  ]
  const asBackground = deriveColors(
    raw({ paint, variables: { '--card': { value: '0 0% 100%', color: null } } })
  )
  const unpainted = deriveColors(
    raw({ paint, variables: { '--muted': { value: '#6B7280', color: '#6B7280' } } })
  )
  t.is(asBackground.surface, '#F4F4F5')
  t.is(unpainted.surface, '#F4F4F5')
})

test('a declared muted color with more contrast than text is ignored', t => {
  const colors = deriveColors(
    raw({
      texts: [
        ['#333333', 900],
        ['#000000', 300]
      ],
      variables: { '--text-muted': { value: '#000000', color: '#000000' } }
    })
  )
  t.is(colors.textMuted, null)
})

test('a declared border that is never drawn is ignored', t => {
  const colors = deriveColors(
    raw({
      borders: [['#DDDDDD', 40]],
      variables: { '--border': { value: '#E2E8F0', color: '#E2E8F0' } }
    })
  )
  t.is(colors.border, '#DDDDDD')
})

test('logo colors are normalized to uppercase hex', t => {
  const colors = deriveColors(raw(), {
    logoColors: [
      { hex: '#ff5a1f', share: 0.5 },
      { hex: 'red', share: 1 }
    ]
  })
  t.is(colors.primary, '#FF5A1F')
})

test('a declared primary the page never uses is not the primary', t => {
  const colors = deriveColors(
    raw({
      controls: [control({ background: '#16A34A', count: 2 })],
      variables: {
        '--primary': { value: '#7C3AED', color: '#7C3AED' },
        '--accent': { value: '#F97316', color: '#F97316' }
      }
    })
  )
  t.is(colors.primary, '#16A34A')
  t.is(colors.accent, null)
})

test('an --accent variable is not read as a declared primary', t => {
  const colors = deriveColors(
    raw({
      links: [['#0EA5E9', 1000]],
      controls: [control({ background: '#F97316' })],
      variables: { '--accent': { value: '#F97316', color: '#F97316' } }
    })
  )
  t.is(colors.primary, '#0EA5E9')
})

test('text and textMuted keep their alpha', t => {
  const colors = deriveColors(
    raw({
      texts: [
        ['#000000DE', 900],
        ['#00000099', 300]
      ]
    })
  )
  t.is(colors.text, '#000000DE')
  t.is(colors.textMuted, '#00000099')
})

test('a declared role reports the color the page paints, alpha included', t => {
  const colors = deriveColors(
    raw({
      texts: [
        ['#000000DE', 900],
        ['#1F2937B3', 300]
      ],
      borders: [['#E2E8F0', 10]],
      variables: {
        '--foreground': { value: '#000', color: '#000000' },
        '--muted-foreground': { value: '#1F2937', color: '#1F2937' },
        '--border': { value: '#E2E8F080', color: '#E2E8F080' }
      }
    })
  )
  t.is(colors.text, '#000000DE')
  t.is(colors.textMuted, '#1F2937B3')
  t.is(colors.border, '#E2E8F0')
})

test('a declared muted text the page never paints is not textMuted', t => {
  const colors = deriveColors(
    raw({
      texts: [['#111111', 900]],
      variables: { '--muted-foreground': { value: '#6B7280', color: '#6B7280' } }
    })
  )
  t.is(colors.textMuted, null)
})

test('muted text needs at least 5% of the characters', t => {
  const colors = deriveColors(
    raw({
      texts: [
        ['#111111', 960],
        ['#6B7280', 40]
      ]
    })
  )
  t.is(colors.textMuted, null)
  t.is(
    deriveColors(
      raw({
        texts: [
          ['#111111', 940],
          ['#6B7280', 60]
        ]
      })
    ).textMuted,
    '#6B7280'
  )
})

test('a saturated painted area is not a surface', t => {
  const colors = deriveColors(
    raw({
      paint: [
        ['#FFFFFF', 0.7],
        ['#FDE68A', 0.2],
        ['#F1F5F9', 0.1]
      ]
    })
  )
  t.is(colors.surface, '#F1F5F9')
})

test('the accent needs its own hue and enough chroma', t => {
  const near = deriveColors(
    raw({
      controls: [control({ background: '#533AFD', count: 3 }), control({ background: '#6D28D9' })]
    })
  )
  t.is(near.accent, null)
  const dull = deriveColors(
    raw({
      controls: [control({ background: '#533AFD', count: 3 }), control({ background: '#8A9A7B' })]
    })
  )
  t.is(dull.accent, null)
  const own = deriveColors(
    raw({
      controls: [control({ background: '#533AFD', count: 3 }), control({ background: '#F97316' })]
    })
  )
  t.is(own.accent, '#F97316')
})

test('variables are capped at 100', t => {
  const variables = Object.fromEntries(
    Array.from({ length: 150 }, (_, index) => [
      `--space-${String(index).padStart(3, '0')}`,
      { value: `${index}px`, color: null }
    ])
  )
  t.is(Object.keys(deriveColors(raw({ variables })).variables).length, 100)
})

test('a near-transparent tint is judged by how it looks, so the solid buttons win', t => {
  const colors = deriveColors(
    raw({
      paint: [
        ['#FFFFFF', 0.9],
        ['#F9F8F7', 0.1]
      ],
      texts: [['#000000E5', 900]],
      controls: [
        control({ background: '#000000', count: 3 }),
        control({ background: '#3B14000D', color: '#383836', count: 1 })
      ]
    })
  )
  t.is(colors.primary, '#000000')
})

test('text is the most used color that reads against the background', t => {
  const colors = deriveColors(
    raw({
      paint: [
        ['#FFFFFF', 0.6],
        ['#1E1919', 0.1]
      ],
      texts: [
        ['#F7F5F2', 3236],
        ['#1E1919', 2370]
      ]
    })
  )
  t.is(colors.text, '#1E1919')
})

test('a large pastel band alone does not vouch for the primary', t => {
  const colors = deriveColors(
    raw({
      paint: [
        ['#FFFFFF', 0.36],
        ['#161616', 0.33],
        ['#FAF0E6', 0.23],
        ['#FFF1F8', 0.06],
        ['#D6FFCD', 0.005]
      ],
      texts: [['#000000', 2883]],
      controls: [control({ background: '#161616', count: 3 })]
    })
  )
  t.is(colors.primary, '#161616')
  const lightButLoud = deriveColors(
    raw({
      paint: [
        ['#FFFFFF', 0.7],
        ['#E0FF4F', 0.3]
      ],
      texts: [['#000000', 100]]
    })
  )
  t.is(lightButLoud.primary, '#E0FF4F')
})

test('controls filled with the page background never become the primary', t => {
  const colors = deriveColors(
    raw({
      paint: [['#FFFFFF', 1]],
      texts: [['#111111', 900]],
      controls: [
        control({ background: '#FFFFFF', color: '#111111', count: 12 }),
        control({ background: '#111111', count: 3 })
      ]
    })
  )
  t.is(colors.primary, '#111111')
  const greyOnWhite = deriveColors(
    raw({
      paint: [['#FFFFFF', 1]],
      texts: [['#111111', 900]],
      controls: [control({ background: '#F5F5F5', color: '#111111', count: 12 })]
    })
  )
  t.is(greyOnWhite.primary, null)
})

test('a color backed only by area loses to repeated monochrome controls', t => {
  const colors = deriveColors(
    raw({
      paint: [
        ['#FFFFFF', 0.985],
        ['#14571A', 0.015]
      ],
      texts: [['#000000', 900]],
      controls: [control({ background: '#1A1A1A', count: 4 })]
    })
  )
  t.is(colors.primary, '#1A1A1A')
})

test('a background-brand variable is a declared primary', t => {
  const [candidate] = deriveColors.rankBrandColors({
    areas: [
      ['#FFFFFF', 0.999],
      ['#FF4C00', 0.001]
    ],
    total: 1,
    controls: [],
    links: [['#0EA5E9', 20]],
    variables: [['--color-background-brand', '#FF4C00']]
  })
  t.is(candidate.hex, '#FF4C00')
})

test('a control-backed saturated color beats monochrome controls when an area-only color ranks first', t => {
  const colors = deriveColors(
    raw({
      paint: [
        ['#FFFFFF', 0.6],
        ['#F97316', 0.4]
      ],
      texts: [['#000000', 900]],
      controls: [
        control({ background: '#111111', count: 3 }),
        control({ background: '#7C3AED', count: 1 })
      ]
    })
  )
  t.is(colors.primary, '#7C3AED')
})

test('a declared text color that does not read against the background is ignored', t => {
  const colors = deriveColors(
    raw({
      paint: [['#18191B', 1]],
      texts: [
        ['#FFFFFF', 3732],
        ['#000000', 12]
      ],
      variables: { '--color-text-primary': { value: '#000', color: '#000000' } }
    })
  )
  t.is(colors.text, '#FFFFFF')
})

test('a logo color outranks a color backed only by painted area', t => {
  const colors = deriveColors(
    raw({
      paint: [
        ['#FFFFFF', 0.9],
        ['#EDBB81', 0.1]
      ],
      texts: [['#0F1111', 900]]
    }),
    {
      logoColors: [{ hex: '#FF9900', share: 0.5 }]
    }
  )
  t.is(colors.primary, '#FF9900')
})

test('the page canvas stays the background unless another fill clearly dominates', t => {
  const footer = deriveColors(
    raw({
      canvas: '#FFFEFB',
      paint: [
        ['#000000', 0.08],
        ['#FFFEFB', 0.049]
      ],
      texts: [
        ['#FFFFFF', 1321],
        ['#111111', 900]
      ]
    })
  )
  t.is(footer.background, '#FFFEFB')
  t.is(footer.text, '#111111')
  const mostlyImages = deriveColors(
    raw({
      canvas: '#FFFEFB',
      paint: [
        ['#000000', 0.08],
        ['#FFFEFB', 0.02]
      ],
      texts: [['#111111', 900]]
    })
  )
  t.is(mostlyImages.background, '#FFFEFB')
  const darkApp = deriveColors(
    raw({
      canvas: '#FFFFFF',
      paint: [
        ['#0A0A0A', 0.9],
        ['#FFFFFF', 0.05]
      ],
      texts: [['#EDEDED', 900]]
    })
  )
  t.is(darkApp.background, '#0A0A0A')
})

test('a logo color outranks monochrome controls', t => {
  const colors = deriveColors(
    raw({
      paint: [['#FFFFFF', 1]],
      texts: [['#111111', 900]],
      controls: [control({ background: '#111111', count: 4 })]
    }),
    { logoColors: [{ hex: '#E11D48', share: 0.6 }] }
  )
  t.is(colors.primary, '#E11D48')
})

test('a dark page split across shades still outweighs a light canvas', t => {
  const colors = deriveColors(
    raw({
      canvas: '#FFFFFF',
      paint: [
        ['#111111', 0.45],
        ['#FFFFFF', 0.3],
        ['#1A1A1A', 0.25]
      ],
      texts: [['#F5F5F5', 900]]
    })
  )
  t.is(colors.background, '#111111')
  t.is(colors.text, '#F5F5F5')
})

test('a rival fill must cover a quarter of the page and twice the canvas share to replace it', t => {
  const background = (rival, canvasShare) =>
    deriveColors(
      raw({
        canvas: '#FFFFFF',
        paint: [
          ['#0B1020', rival],
          ['#FFFFFF', canvasShare]
        ],
        texts: [['#111111', 900]]
      })
    ).background
  t.is(background(0.3, 0.2), '#FFFFFF')
  t.is(background(0.3, 0.1), '#0B1020')
  t.is(background(0.2, 0.05), '#FFFFFF')
})

test('a vouched control color outranks the logo color', t => {
  const colors = deriveColors(
    raw({
      paint: [['#FFFFFF', 1]],
      texts: [['#111111', 900]],
      controls: [control({ background: '#2563EB', count: 2 })]
    }),
    { logoColors: [{ hex: '#E11D48', share: 0.6 }] }
  )
  t.is(colors.primary, '#2563EB')
})

test('text that never reads against the background is null, links are the fallback', t => {
  t.is(deriveColors(raw({ paint: [['#FFFFFF', 1]], texts: [['#FFFFFF', 900]] })).text, null)
  t.is(
    deriveColors(raw({ paint: [['#FFFFFF', 1]], texts: [], links: [['#1A62C9', 40]] })).text,
    '#1A62C9'
  )
})

test('neutral link text counts as body text, colored link text does not', t => {
  const neutral = deriveColors(
    raw({ paint: [['#FFFFFF', 1]], texts: [['#5A5A5A', 500]], linkTexts: [['#121212', 900]] })
  )
  t.is(neutral.text, '#121212')
  t.is(neutral.textMuted, '#5A5A5A')
  const colored = deriveColors(
    raw({ paint: [['#FFFFFF', 1]], texts: [['#141414', 500]], linkTexts: [['#145BC7', 900]] })
  )
  t.is(colored.text, '#141414')
})

test('warm and slate greys are too muted to be primary, a muted brand blue is not', t => {
  t.is(deriveColors(raw({ links: [['#6B6459', 40]], texts: [['#111111', 900]] })).primary, null)
  t.is(
    deriveColors(
      raw({
        paint: [
          ['#FFFFFF', 0.7],
          ['#4A525A', 0.3]
        ],
        texts: [['#111111', 900]]
      })
    ).primary,
    null
  )
  t.is(
    deriveColors(
      raw({ controls: [control({ background: '#567B95', count: 3 })], texts: [['#111111', 900]] })
    ).primary,
    '#567B95'
  )
})

test('the background is never the primary', t => {
  const colors = deriveColors(
    raw({
      canvas: '#4A6FA5',
      paint: [
        ['#4A6FA5', 0.9],
        ['#FFFFFF', 0.1]
      ],
      texts: [['#FFFFFF', 900]]
    })
  )
  t.is(colors.background, '#4A6FA5')
  t.not(colors.primary, '#4A6FA5')
})

test('a muted green used for links stays eligible as a brand color', t => {
  const colors = deriveColors(raw({ links: [['#446443', 40]], texts: [['#111111', 900]] }))
  t.is(colors.primary, '#446443')
})

test('a color keeps the saturation of its most saturated sighting', t => {
  const colors = deriveColors(
    raw({
      canvas: '#808080',
      paint: [
        ['#808080', 0.9],
        ['#2563EB1A', 0.1]
      ],
      texts: [['#FFFFFF', 900]],
      controls: [control({ background: '#2563EB', count: 1 })]
    })
  )
  t.is(colors.primary, '#2563EB')
})

test('solid text outranks faded fine print that is used more, and material text alpha still counts as solid', t => {
  const apple = deriveColors(
    raw({
      texts: [
        ['#0000008F', 2670],
        ['#1D1D1F', 431]
      ]
    })
  )
  t.is(apple.text, '#1D1D1F')
  const material = deriveColors(
    raw({
      texts: [
        ['#000000DE', 2000],
        ['#1D1D1F', 431]
      ]
    })
  )
  t.is(material.text, '#000000DE')
  const fadedOnly = deriveColors(raw({ texts: [['#0000008F', 2670]] }))
  t.is(fadedOnly.text, '#0000008F')
})

test('a declared surface variable picks its painted surface over a busier one', t => {
  const paint = [
    ['#FFFFFF', 0.6],
    ['#F4F4F5', 0.25],
    ['#F8FAFC', 0.15]
  ]
  t.is(deriveColors(raw({ paint })).surface, '#F4F4F5')
  const declared = deriveColors(
    raw({ paint, variables: { '--surface': { value: '#F8FAFC', color: '#F8FAFC' } } })
  )
  t.is(declared.surface, '#F8FAFC')
})

test('a pale painted area with no other evidence is never primary', t => {
  const colors = deriveColors(
    raw({
      paint: [
        ['#FFFFFF', 0.7],
        ['#FFEFD5', 0.3]
      ]
    })
  )
  t.is(colors.primary, null)
})

test('brand colors with the same score rank by hex', t => {
  const ranked = deriveColors.rankBrandColors({
    areas: [['#FFFFFF', 1]],
    total: 1,
    controls: [],
    links: [
      ['#FF0000', 1],
      ['#00FF00', 1]
    ],
    variables: []
  })
  t.deepEqual(
    ranked.map(({ hex }) => hex),
    ['#00FF00', '#FF0000']
  )
})

test('a logo color counts only when it is both chromatic and a large share', t => {
  t.is(deriveColors(raw(), { logoColors: [{ hex: '#777777', share: 0.9 }] }).primary, null)
  t.is(deriveColors(raw(), { logoColors: [{ hex: '#FF5A1F', share: 0.1 }] }).primary, null)
})

test('palette usage is a share of all the paint, whatever it sums to', t => {
  const colors = deriveColors(
    raw({
      paint: [
        ['#FFFFFF', 1],
        ['#000000', 1]
      ]
    })
  )
  t.deepEqual(colors.palette, [
    { hex: '#FFFFFF', usage: 0.5 },
    { hex: '#000000', usage: 0.5 }
  ])
})

for (const [grey, reads] of [
  ['#777777', true],
  ['#949494', true],
  ['#959595', false]
]) {
  test(`a ${grey} paragraph on white ${reads ? 'is' : 'is not'} the text color`, t => {
    const { text } = deriveColors(
      raw({
        paint: [['#FFFFFF', 1]],
        paragraphTexts: [[grey, 778]],
        texts: [
          [grey, 778],
          ['#4B4B4B', 53]
        ]
      })
    )
    t.is(text, reads ? grey : '#4B4B4B')
  })
}

test('a mid grey that reads against the background can be the muted text', t => {
  const { textMuted } = deriveColors(
    raw({
      paint: [['#FFFFFF', 1]],
      texts: [
        ['#222222', 500],
        ['#838383', 400]
      ]
    })
  )
  t.is(textMuted, '#838383')
})

test('a translucent paragraph color is judged as it is seen', t => {
  const { text } = deriveColors(
    raw({
      paint: [['#FFFFFF', 1]],
      paragraphTexts: [
        ['#00000040', 900],
        ['#64748D', 100]
      ]
    })
  )
  t.is(text, '#64748D')
})

test('a grey that does not read against the background is not the muted text', t => {
  const { textMuted } = deriveColors(
    raw({
      paint: [['#FFFFFF', 1]],
      texts: [
        ['#222222', 500],
        ['#BBBBBB', 400],
        ['#838383', 300]
      ]
    })
  )
  t.is(textMuted, '#838383')
})

test('on a mid grey, text with more contrast than the main one is not muted', t => {
  const { text, textMuted } = deriveColors(
    raw({
      paint: [['#949494', 1]],
      texts: [
        ['#FFFFFF', 500],
        ['#000000', 400]
      ]
    })
  )
  t.is(text, '#FFFFFF')
  t.is(textMuted, null)
})

test('a control set aside does not back the primary while the page has one of its own', t => {
  const colors = deriveColors(
    raw({
      controls: [
        control({ background: '#FF5E1F', count: 3, aside: true }),
        control({ background: '#0EA5E9', aside: false })
      ]
    })
  )
  t.is(colors.primary, '#0EA5E9')
})

test('a control set aside does not set the primary of a monochrome page', t => {
  const colors = deriveColors(
    raw({
      controls: [
        control({ background: '#333333', count: 5, aside: true }),
        control({ background: '#000000', count: 3, aside: false })
      ]
    })
  )
  t.is(colors.primary, '#000000')
})
