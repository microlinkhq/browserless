import { BroadcastChannel } from 'worker_threads'
import { Audit } from 'lighthouse'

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
  crash: () => {
    setImmediate(() => {
      throw Object.assign(new Error('crashed'), { code: 'ECRASHED' })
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
