'use strict'

const { default: didyoumean } = require('didyoumean3')
const requireOneOf = require('require-one-of')
const { memoizeOne } = require('memoize-one')

const { desktopUserAgent, syncChromeVersion } = require('./user-agent')
const customDevices = require('./devices.json')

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

module.exports = createGetDevice
