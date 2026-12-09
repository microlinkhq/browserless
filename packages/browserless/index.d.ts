import type {
  Browser,
  BrowserContext,
  BrowserContextOptions as PuppeteerBrowserContextOptions,
  HTTPResponse,
  Page,
  PDFMargin,
  PDFOptions,
  Viewport
} from 'puppeteer'

declare function browserless (options?: browserless.BrowserlessOptions): browserless.Browserless

declare namespace browserless {
  interface LaunchOptions {
    headless?: boolean | 'shell'
    args?: string[]
    executablePath?: string
    mode?: 'launch' | 'connect'
    proxyServer?: string
    proxyBypassList?: string[]
    [key: string]: unknown
  }

  interface BrowserlessOptions extends LaunchOptions {
    timeout?: number
  }

  type BrowserContextOptions = PuppeteerBrowserContextOptions

  interface ContextOptions extends BrowserContextOptions {
    retry?: number
    timeout?: number
  }

  interface GotoOptions {
    waitUntil?: 'auto' | 'load' | 'domcontentloaded' | 'networkidle0' | 'networkidle2'
    timeout?: number
    headers?: Record<string, string>
    device?: string
    adblock?: boolean
    flattenShadowDOM?: boolean
    [key: string]: unknown
  }

  interface Device {
    userAgent: string | undefined
    viewport: Partial<Viewport> | undefined
  }

  interface GotoResult {
    response: HTTPResponse | null | undefined
    device: Device
    error: Error | undefined
  }

  type Goto = (page: Page, opts: GotoOptions & { url?: string }) => Promise<GotoResult>

  interface ScreenshotOptions extends GotoOptions {
    type?: 'png' | 'jpeg' | 'webp'
    quality?: number
    fullPage?: boolean
    element?: string
    clip?: {
      x: number
      y: number
      width: number
      height: number
    }
    omitBackground?: boolean
    encoding?: 'binary' | 'base64'
    codeScheme?: string | false
    overlay?: Record<string, unknown>
  }

  type PdfOptions = Omit<PDFOptions, 'margin'> & GotoOptions & { margin?: PDFMargin | string }

  interface WithPageOptions {
    timeout?: number
    keepPage?: boolean
  }

  interface Context {
    respawn: (opts?: { force?: boolean }) => false | Promise<unknown>
    context: () => Promise<BrowserContext>
    browser: () => Promise<Browser>
    evaluate: <T>(
      fn: (page: Page, response: HTTPResponse | null | undefined, error: Error | undefined) => T | Promise<T>,
      gotoOpts?: GotoOptions & { keepPage?: boolean }
    ) => (url: string, opts?: GotoOptions) => Promise<T>
    goto: Goto
    html: (url: string, opts?: GotoOptions) => Promise<string>
    page: (name?: string) => Promise<Page>
    pdf: (url: string, opts?: PdfOptions) => Promise<Uint8Array>
    screenshot: {
      (url: string, opts: ScreenshotOptions & { encoding: 'base64' }): Promise<string>
      (url: string, opts?: ScreenshotOptions & { encoding?: 'binary' }): Promise<Buffer>
      (url: string, opts?: ScreenshotOptions): Promise<Buffer | string>
    }
    text: (url: string, opts?: GotoOptions) => Promise<string>
    getDevice: (opts?: { device?: string, headers?: Record<string, string>, viewport?: Partial<Viewport> }) => Device
    report: (opts?: { benchmark?: boolean }) => Promise<HardwareInfo>
    destroyContext: (opts?: {
      /** @deprecated A destroyed context never retries, so `force` has no effect. */
      force?: boolean
    }) => Promise<void>
    withPage: <Args extends unknown[], T>(
      fn: (page: Page, goto: Goto) => (...args: Args) => T | Promise<T>,
      opts?: WithPageOptions
    ) => (...args: Args) => Promise<T>
  }

  interface WebGLContextInfo {
    supported: boolean
    /** From WEBGL_debug_renderer_info; null if the extension is unavailable. */
    unmaskedVendor?: string | null
    unmaskedRenderer?: string | null
    version?: string
    shadingLanguageVersion?: string
    /** GL MAX_* parameters (e.g. maxTextureSize). maxViewportDims is a [w, h] pair. */
    capabilities?: Record<string, number | number[]>
    extensions?: string[]
  }

  interface WebGPUInfo {
    supported: boolean
    adapter?: {
      vendor: string | null
      architecture: string | null
      device: string | null
      description: string | null
    }
  }

  interface HardwareInfo {
    browser: {
      name: string
      version: string | null
      headless: boolean
      /** Release channel ("stable" | "beta" | "dev" | "canary"), when detectable. */
      channel?: string
      /** Build flavor, e.g. "Chromium" | "chrome-for-testing" | "chrome-headless-shell". */
      build?: string
      /** Full sanitized command line; env-specific/sensitive args are omitted. */
      arguments?: string[]
      /** Only the flags this app intentionally adds (excludes Chromium/Puppeteer defaults). */
      customArguments?: string[]
    } | null
    environment: {
      virtualized: boolean
      container: boolean
    }
    os: {
      platform: string
      release: string
      distro?: string
    }
    cpu: {
      model?: string
      /** Physical cores. */
      cores: number
      /** Logical processors. */
      threads: number
      /** MHz; omitted when the platform does not report it. */
      speed?: number
      arch: string
      flags?: string[]
    }
    memory: {
      /** Total physical memory, in bytes. */
      total: number
    }
    gpu: {
      vendor: string | null
      device: string | null
      type: 'hardware' | 'software' | null
      /** The graphics stack ANGLE translates to. */
      graphics: {
        /** Translation layer, e.g. "ANGLE"; null when the renderer is not wrapped. */
        translationLayer: string | null
        /** Graphics API: "OpenGL" | "Vulkan" | "Metal" | "Direct3D11" | "Direct3D12" | ... */
        name: string | null
        version: string | null
      }
      /** Mesa version (software path); read from the host package. */
      mesa?: string
      /** LLVM version backing llvmpipe (software path). */
      llvm?: string
      /** llvmpipe SIMD JIT width in bits (software path). */
      simdWidth?: number
      webgl: {
        v1: WebGLContextInfo
        v2: WebGLContextInfo
      }
      webgpu: WebGPUInfo
    }
    /** Present only when report({ benchmark: true }) is requested. */
    performance?: {
      webgl: {
        frames: number
        /** Total wall time for all frames, in milliseconds. */
        totalMs: number
        /** Mean per-frame time, in milliseconds. */
        frameTimeMs: number
        fps: number
      }
    }
  }

  interface Browserless {
    createContext: (opts?: ContextOptions) => Promise<Context>
    respawn: (opts?: { force?: boolean }) => false | Promise<unknown>
    browser: () => Promise<Browser>
    close: (opts?: { force?: boolean, signal?: NodeJS.Signals }) => Promise<void>
    isClosed: () => boolean
  }

  const driver: unknown
}

export = browserless
