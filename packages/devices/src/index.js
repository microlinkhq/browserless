'use strict'

const { default: didyoumean } = require('didyoumean3')
const requireOneOf = require('require-one-of')
const { memoizeOne } = require('memoize-one')

const customDevices = require('./devices.json')

const HOST_DESKTOP_PLATFORMS = {
  darwin: 'Macintosh; Intel Mac OS X 10_15_7',
  win32: 'Windows NT 10.0; Win64; x64'
}

const hostDesktopPlatform = (platform = process.platform) =>
  HOST_DESKTOP_PLATFORMS[platform] ?? 'X11; Linux x86_64'

const desktopUserAgent = (chromeVersion, platform = hostDesktopPlatform()) =>
  `Mozilla/5.0 (${platform}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromeVersion} Safari/537.36`

const syncChromeVersion = (userAgent, chromeVersion) =>
  chromeVersion ? userAgent.replace(/Chrome\/[\d.]+/g, `Chrome/${chromeVersion}`) : userAgent

const withChromeVersion = (source, chromeVersion) => {
  const devices = {}

  for (const [name, device] of Object.entries(source)) {
    const userAgent = device.userAgent
      ? syncChromeVersion(device.userAgent, chromeVersion)
      : chromeVersion
        ? desktopUserAgent(chromeVersion)
        : device.userAgent

    devices[name] = userAgent === device.userAgent ? device : { ...device, userAgent }
  }

  return devices
}

const resolveUserAgent = (device, ownUserAgent, browserChromeVersion) => {
  if (!device?.userAgent) return ownUserAgent
  return ownUserAgent ? device.userAgent : syncChromeVersion(device.userAgent, browserChromeVersion)
}

const createGetDevice = ({
  puppeteer = requireOneOf(['puppeteer', 'puppeteer-core']),
  lossyDeviceName = true
} = {}) => {
  const { KnownDevices: puppeteerDevices } = puppeteer
  const chromeVersion = puppeteer.PUPPETEER_REVISIONS?.chrome
  const devices = withChromeVersion({ ...puppeteerDevices, ...customDevices }, chromeVersion)
  const deviceDescriptors = Object.keys(devices)

  const findDevice = memoizeOne((deviceDescriptor, lossyEnabled) => {
    if (!deviceDescriptor) return undefined
    if (!lossyEnabled) return devices[deviceDescriptor]

    const result = didyoumean(deviceDescriptor, deviceDescriptors)
    if (!result) return undefined

    return devices[result.winner]
  })

  const getDevices = ({ device: deviceDescriptor, headers = {}, viewport } = {}, options) => {
    const device = findDevice(deviceDescriptor, lossyDeviceName)
    const userAgent = resolveUserAgent(device, headers['user-agent'], options?.chromeVersion)

    return device
      ? { userAgent, viewport: { ...device.viewport, ...viewport } }
      : { userAgent, viewport }
  }

  getDevices.devices = devices
  getDevices.findDevice = findDevice
  getDevices.deviceDescriptors = deviceDescriptors
  getDevices.chromeVersion = chromeVersion

  return getDevices
}

createGetDevice.syncChromeVersion = syncChromeVersion
createGetDevice.desktopUserAgent = desktopUserAgent
createGetDevice.hostDesktopPlatform = hostDesktopPlatform

module.exports = createGetDevice
