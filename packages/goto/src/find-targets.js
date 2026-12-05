'use strict'

function findTargets (selector) {
  const matches = (part, parent) => {
    if (typeof part !== 'string') return []
    if (part.startsWith('xpath/')) {
      let snapshot
      try {
        snapshot = document.evaluate(
          part.slice('xpath/'.length),
          parent,
          null,
          window.XPathResult.ORDERED_NODE_SNAPSHOT_TYPE,
          null
        )
      } catch {
        return []
      }
      const nodes = []
      for (let index = 0; index < snapshot.snapshotLength; index++) {
        nodes.push(snapshot.snapshotItem(index))
      }
      return nodes
    }
    const root = parent.shadowRoot || parent.contentDocument || parent
    if (!root.querySelectorAll) return []
    try {
      return Array.from(root.querySelectorAll(part))
    } catch {
      return []
    }
  }
  if (!Array.isArray(selector)) return matches(selector, document)
  let parent = document
  let found = []
  for (const part of selector) {
    found = matches(part, parent)
    if (found.length === 0) return []
    parent = found[0]
  }
  return found
}

module.exports = findTargets
