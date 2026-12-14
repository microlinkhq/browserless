'use strict'

const { default: test } = require('ava')

const createGetDevice = require('..')

test('undefined as default', t => {
  const getDevice = createGetDevice()

  t.deepEqual(getDevice(), {
    userAgent: undefined,
    viewport: undefined
  })
})

test('support user agent from headers', t => {
  const getDevice = createGetDevice()

  t.deepEqual(getDevice({ headers: { 'user-agent': 'googlebot' } }), {
    userAgent: 'googlebot',
    viewport: undefined
  })
})

test('unify user agent from device', t => {
  const getDevice = createGetDevice()
  const device = getDevice({ device: 'iPad' })

  t.deepEqual(getDevice({ device: 'iPad', headers: { 'user-agent': 'googlebot' } }), {
    userAgent: device.userAgent,
    viewport: device.viewport
  })
})

test('support lossy device name', t => {
  const getDevice = createGetDevice({ lossyDeviceName: true })
  const device = getDevice({ device: 'Macbook Pro 13' })

  t.deepEqual(getDevice(), { userAgent: undefined, viewport: undefined })
  t.deepEqual(getDevice({ device: 'macbook pro 13' }), device)
  t.deepEqual(getDevice({ device: 'MACBOOK PRO 13' }), device)
  t.deepEqual(getDevice({ device: 'macbook pro' }), device)
  t.deepEqual(getDevice({ device: 'macboo pro' }), device)
})

const MAC_UA_TOKEN = 'Macintosh; Intel Mac OS X 10_15_7'
const WINDOWS_UA_TOKEN = 'Windows NT 10.0; Win64; x64'
const LINUX_UA_TOKEN = 'X11; Linux x86_64'

const desktopChrome = (platform, version) =>
  `Mozilla/5.0 (${platform}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${version} Safari/537.36`

test('aligns Chrome user agents with the installed Puppeteer', t => {
  const chromeVersion = '149.0.7827.22'
  const getDevice = createGetDevice({
    puppeteer: {
      PUPPETEER_REVISIONS: { chrome: chromeVersion },
      KnownDevices: {
        'Galaxy S8': {
          name: 'Galaxy S8',
          userAgent:
            'Mozilla/5.0 (Linux; Android 7.0; SM-G950U Build/NRD90M) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/62.0.3202.84 Mobile Safari/537.36',
          viewport: { width: 360, height: 740 }
        },
        'iPhone 13': {
          name: 'iPhone 13',
          userAgent:
            'Mozilla/5.0 (iPhone; CPU iPhone OS 15_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.0 Mobile/15E148 Safari/604.1',
          viewport: { width: 390, height: 844 }
        }
      }
    }
  })

  t.is(getDevice.chromeVersion, chromeVersion)
  t.true(getDevice({ device: 'Macbook Pro 13' }).userAgent.includes(`Chrome/${chromeVersion}`))
  t.true(getDevice({ device: 'Galaxy S8' }).userAgent.includes(`Chrome/${chromeVersion}`))
  t.false(getDevice({ device: 'iPhone 13' }).userAgent.includes('Chrome/'))
})

test('the desktop user agent follows the host operating system', t => {
  const { desktopUserAgent, hostDesktopPlatform } = createGetDevice
  const chromeVersion = '152.0.7977.83'

  t.is(hostDesktopPlatform('darwin'), MAC_UA_TOKEN)
  t.is(hostDesktopPlatform('win32'), WINDOWS_UA_TOKEN)
  t.is(hostDesktopPlatform('linux'), LINUX_UA_TOKEN)
  t.is(hostDesktopPlatform('freebsd'), LINUX_UA_TOKEN)
  t.is(
    desktopUserAgent(chromeVersion, hostDesktopPlatform('linux')),
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.7977.83 Safari/537.36'
  )
  t.is(
    desktopUserAgent(chromeVersion, hostDesktopPlatform('darwin')),
    desktopChrome(MAC_UA_TOKEN, chromeVersion)
  )
})

test('the default device advertises the host operating system', t => {
  const getDevice = createGetDevice()
  const { userAgent } = getDevice({ device: 'Macbook Pro 13' })
  const expectedPlatform = { darwin: MAC_UA_TOKEN, win32: WINDOWS_UA_TOKEN }[process.platform]

  t.true(userAgent.includes(`(${expectedPlatform ?? LINUX_UA_TOKEN})`))
  t.true(userAgent.includes(`Chrome/${getDevice.chromeVersion}`))
})

test('does not ship a frozen Chrome 62 user agent', t => {
  const getDevice = createGetDevice()
  const { userAgent } = getDevice({ device: 'Macbook Pro 13' })

  t.true(userAgent.includes(`Chrome/${getDevice.chromeVersion}`))
  t.false(userAgent.includes('Chrome/62'))
  t.false(userAgent.includes('10_12_6'))
})

test('the browser Chrome version replaces the device one', t => {
  const getDevice = createGetDevice()
  const { userAgent } = getDevice({ device: 'Macbook Pro 13' }, { chromeVersion: '151.0.1.2' })

  t.true(userAgent.includes('Chrome/151.0.1.2 '))
  t.false(userAgent.includes(getDevice.chromeVersion))
})

test('a user agent the caller sent is not rewritten to the browser version', t => {
  const getDevice = createGetDevice()
  const { userAgent: deviceUserAgent } = getDevice({ device: 'Macbook Pro 13' })

  t.is(
    getDevice(
      { device: 'Macbook Pro 13', headers: { 'user-agent': 'googlebot' } },
      { chromeVersion: '151.0.1.2' }
    ).userAgent,
    deviceUserAgent
  )
  t.is(
    getDevice({ headers: { 'user-agent': 'googlebot' } }, { chromeVersion: '151.0.1.2' }).userAgent,
    'googlebot'
  )
})

test('a device without a Chrome user agent is left alone by the browser version', t => {
  const getDevice = createGetDevice()
  const { userAgent } = getDevice({ device: 'iPhone 13' }, { chromeVersion: '151.0.1.2' })

  t.false(userAgent.includes('Chrome/'))
})

test('a misspelled default device still resolves to a viewport', t => {
  const getDevice = createGetDevice()

  t.deepEqual(
    getDevice({ device: 'macbook pro 13' }).viewport,
    getDevice.findDevice('Macbook Pro 13').viewport
  )
})

test('findDevice matches exactly unless asked to be lossy', t => {
  const getDevice = createGetDevice()

  t.truthy(getDevice.findDevice('Macbook Pro 13'))
  t.is(getDevice.findDevice('macbook pro 13'), undefined)
  t.is(getDevice.findDevice('macbook pro 13', true), getDevice.findDevice('Macbook Pro 13'))
})

test('lossy matching can be switched off', t => {
  const exact = createGetDevice({ lossyDeviceName: false })

  t.truthy(exact({ device: 'Macbook Pro 13' }).viewport)
  t.deepEqual(exact({ device: 'macbook pro 13' }), { userAgent: undefined, viewport: undefined })
})

test('resolves a device when puppeteer exposes no PUPPETEER_REVISIONS', t => {
  const getDevice = createGetDevice({ puppeteer: {} })
  t.truthy(getDevice({ device: 'Macbook Pro 13' }).viewport)
})

test('a device without a user agent keeps the one the caller sent', t => {
  const getDevice = createGetDevice({ puppeteer: {} })
  const headers = { 'user-agent': 'googlebot' }

  t.is(getDevice.findDevice('Macbook Pro 13').userAgent, undefined)
  t.is(getDevice({ device: 'Macbook Pro 13', headers }).userAgent, 'googlebot')
  t.is(
    getDevice({ device: 'Macbook Pro 13', headers }, { chromeVersion: '151.0.1.2' }).userAgent,
    'googlebot'
  )
})

test('resolves the Galaxy M02s custom device', t => {
  const getDevice = createGetDevice({ puppeteer: {} })
  const device = getDevice({ device: 'Galaxy M02s' })

  t.deepEqual(device.viewport, {
    width: 411,
    height: 784,
    deviceScaleFactor: 1.75,
    isMobile: true,
    hasTouch: true,
    isLandscape: false
  })
  t.true(device.userAgent.includes('SM-M025F'))
  t.true(getDevice.deviceDescriptors.includes('Galaxy M02s landscape'))
})
