'use strict'

const flattenShadowDOM = () => {
  ;(function flatten (root) {
    const replaceSlot = (slot, nodes) => {
      const parent = slot.parentNode
      if (!parent) return
      for (const node of nodes) parent.insertBefore(node, slot)
      slot.remove()
    }

    const flattenNode = node => {
      if (node.nodeType !== window.Node.ELEMENT_NODE) return
      if (node.shadowRoot) flattenElement(node)
      flattenChildren(node)
    }

    const flattenChildren = root => {
      for (const el of root.querySelectorAll('*')) {
        if (el.shadowRoot) flattenElement(el)
        if (el.localName !== 'slot') continue

        const slot = el
        const nodes = slot.assignedNodes({ flatten: true })
        if (nodes.length > 0) {
          const clones = nodes.map(node => {
            flattenNode(node)
            return node.cloneNode(true)
          })

          replaceSlot(slot, clones)
        } else {
          const fallback = [...slot.childNodes]
          fallback.forEach(flattenNode)
          if (fallback.length > 0) {
            replaceSlot(
              slot,
              fallback.map(n => n.cloneNode(true))
            )
          } else slot.remove()
        }
      }
    }

    const flattenElement = el => {
      flattenChildren(el.shadowRoot)
      el.innerHTML = el.shadowRoot.innerHTML
    }

    flattenChildren(root)
  })(document.body)
}

module.exports = flattenShadowDOM
