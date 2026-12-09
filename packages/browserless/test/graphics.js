'use strict'

const { getBrowserContext } = require('@browserless/test')
const { default: test } = require('ava')

const isCI = !!process.env.CI

test('graphics features', async t => {
  const browserless = await getBrowserContext(t)

  // Assert real WebGL capability rather than the chrome://gpu feature-status
  // strings: those vary wildly by Mesa/LLVM version and host (e.g. CI labels
  // WebGL "Disabled" while it still renders through ANGLE), so they don't
  // reflect actual capability. A live getContext + ANGLE renderer does.
  const getWebGL = browserless.withPage(page => async () => {
    const result = await page.evaluate(() => {
      const ctx = document.createElement('canvas').getContext('webgl')
      if (!ctx) return null
      const dbg = ctx.getExtension('WEBGL_debug_renderer_info')
      return {
        vendor: ctx.getParameter(dbg.UNMASKED_VENDOR_WEBGL),
        renderer: ctx.getParameter(dbg.UNMASKED_RENDERER_WEBGL)
      }
    })
    await page.close()
    return result
  })

  const webgl = await getWebGL()
  t.truthy(webgl)
  t.true(webgl.vendor.startsWith('Google Inc.'))
  // Portable: WebGL must go through ANGLE, never a silent SwiftShader / 2D
  // fallback. The message surfaces the real renderer if the backend changes.
  t.true(webgl.renderer.startsWith('ANGLE ('), webgl.renderer)
  t.false(webgl.renderer.includes('SwiftShader'), webgl.renderer)
  // --use-angle=gl (Linux only) resolves to Mesa llvmpipe on the GPU-less
  // Linux target (CI under Xvfb); macOS/Windows keep Chrome's default ANGLE
  // backend (Metal/D3D11), so pin llvmpipe only on CI.
  if (isCI) t.true(webgl.renderer.includes('llvmpipe'), webgl.renderer)
})
