'use strict'

const HOST_PLATFORMS = {
  darwin: { navigator: 'MacIntel', clientHint: 'macOS' },
  win32: { navigator: 'Win32', clientHint: 'Windows' }
}

const LINUX_PLATFORM = { navigator: 'Linux x86_64', clientHint: 'Linux' }

module.exports = HOST_PLATFORMS[process.platform] ?? LINUX_PLATFORM
