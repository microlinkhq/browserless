import { BroadcastChannel } from 'worker_threads'
import { createRequire } from 'module'
import { Audit } from 'lighthouse'

const debug = createRequire(import.meta.resolve('lighthouse'))('debug')

const cpuUsed = () => {
  const { user, system } = process.threadCpuUsage()
  return user + system
}

const commands = {
  report: () => {},
  burn: ({ microseconds }) => {
    const start = cpuUsed()
    while (cpuUsed() - start < microseconds);
  },
  loop: (_, channel) => {
    channel.postMessage('looping')
    while (true);
  },
  hoard: () => {
    const hoard = []
    while (true) hoard.push(Array.from({ length: 1000 }, () => ({})))
  },
  logging: (_, channel) => channel.postMessage(debug.namespaces),
  crash: ({ thrown = Object.assign(new Error('crashed'), { code: 'ECRASHED' }) }) => {
    setImmediate(() => {
      throw thrown
    })
    return new Promise(() => {})
  },
  crashNatively: () => {
    setImmediate(() => {
      throw new DOMException('crashed', 'AbortError')
    })
    return new Promise(() => {})
  },
  exit: () => process.exit(7)
}

export default class CommandedAudit extends Audit {
  static get meta () {
    return {
      id: 'commanded-audit',
      title: 'Commanded audit',
      failureTitle: 'Commanded audit',
      description: 'Does what the test says',
      requiredArtifacts: ['URL']
    }
  }

  static async audit () {
    const channel = new BroadcastChannel('commanded-audit')
    const command = new Promise(resolve => {
      channel.onmessage = ({ data }) => data.name && resolve(data)
    })
    channel.postMessage('running')
    const { name, ...options } = await command
    await commands[name](options, channel)
    channel.close()
    return { score: 1 }
  }
}
