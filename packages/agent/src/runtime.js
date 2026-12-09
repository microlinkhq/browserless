/* global HTMLElement, getComputedStyle, getSelection, location, requestAnimationFrame, scrollX, scrollY, innerWidth, innerHeight */
// Adapted from browser-use/jev-ultrafast snapshot.js (MIT). See README.md.
module.exports = function agentRuntime (method, ...args) {
  window.__browserlessAgent ||= createRuntime()
  return window.__browserlessAgent[method](...args)

  function createRuntime () {
    const MAX_ACTIONS = 250
    const MAX_POINTER_ROWS = 40
    const MAX_ICONS = 40
    const MAX_TEXT = 6000
    const MAX_SCOPE_TEXT = 1000
    const MAX_ROW_LABEL = 120
    const SCROLL_DELTA = 560
    const SCROLL_END_TOLERANCE = 2
    const UNSAFE_TYPES = ['password', 'file', 'hidden']
    const SCOPE_SELECTOR = 'form,dialog,[role="dialog"],article,li,tr,[role="row"]'
    const FORM_FIELDS = 'input,textarea,select'
    const LIST_SELECTOR = 'ul,ol,[role="list"],[role="listbox"],[role="menu"],[role="tablist"]'
    const TEXT_SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE'])
    const ROLES = [
      'button',
      'link',
      'checkbox',
      'radio',
      'switch',
      'tab',
      'menuitem',
      'menuitemradio',
      'option',
      'gridcell',
      'combobox',
      'textbox',
      'searchbox',
      'spinbutton'
    ]
    const CONTROLS =
      'a[href],button,input,textarea,select,summary,[contenteditable]:not([contenteditable="false"]),' +
      ROLES.map(role => '[role="' + role + '"]').join(',')
    const VISIBILITY = { checkOpacity: true, checkVisibilityCSS: true }
    // A named form control shadows the form's own innerText property.
    const readInnerText = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'innerText').get

    const ids = new WeakMap()
    const nodes = new Map()
    let nextId = 1
    const identity = e => {
      if (!ids.has(e)) ids.set(e, nextId++)
      const id = ids.get(e)
      nodes.set(id, e)
      return id
    }

    const shadowRoots = () => {
      const roots = [document]
      for (const root of roots) {
        for (const e of root.querySelectorAll('*')) if (e.shadowRoot) roots.push(e.shadowRoot)
      }
      return roots
    }
    const flatParent = e => e.assignedSlot || e.parentElement || e.getRootNode().host || null
    const flatChildren = e => {
      if (e.tagName === 'SLOT') {
        const assigned = e.assignedNodes({ flatten: true })
        return assigned.length ? assigned : [...e.childNodes]
      }
      return [...(e.shadowRoot || e).childNodes].filter(
        child => !['STYLE', 'SCRIPT', 'TEMPLATE'].includes(child.tagName)
      )
    }
    const closest = (e, selector) => {
      for (let current = e; current; current = flatParent(current)) {
        if (current.matches(selector)) return current
      }
      return null
    }
    const contains = (ancestor, e) => {
      for (let current = e; current; current = flatParent(current)) {
        if (current === ancestor) return true
      }
      return false
    }
    const scopeOf = e => closest(e, SCOPE_SELECTOR) || flatParent(e)
    const elementFromPoint = (x, y) => {
      let hit = document.elementFromPoint(x, y)
      while (hit?.shadowRoot) {
        const { shadowRoot } = hit
        const inner = shadowRoot.elementsFromPoint(x, y).find(e => e.getRootNode() === shadowRoot)
        if (!inner) break
        hit = inner
      }
      return hit
    }
    const activeElement = () => {
      let active = document.activeElement
      while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement
      return active
    }

    const centerInViewport = rect => {
      if (rect.width <= 0 || rect.height <= 0) return null
      const x = rect.x + rect.width / 2
      const y = rect.y + rect.height / 2
      if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return null
      return { x, y }
    }
    const firstCenterHit = (rects, accepts) => {
      for (const rect of rects) {
        const point = centerInViewport(rect)
        if (point && accepts(elementFromPoint(point.x, point.y))) return point
      }
      return null
    }
    // A wrapping inline link's box center can fall in the gap between line fragments.
    const boxes = element => [...element.getClientRects(), element.getBoundingClientRect()]
    const reaches = element => hit => !hit || contains(element, hit)
    const hitPoint = element => firstCenterHit(boxes(element), reaches(element))
    const centerHits = (element, extra) =>
      firstCenterHit(
        boxes(element),
        hit => !!hit && (contains(element, hit) || (!!extra && contains(extra, hit)))
      )

    const safe = e => !UNSAFE_TYPES.includes(e.type)
    const fieldState = field => [
      identity(field),
      field.value,
      field.checked,
      field.selectedIndex,
      field.disabled,
      field.readOnly
    ]
    const visibleNow = e => {
      for (let current = e; current; current = flatParent(current)) {
        if (current.matches('[aria-hidden="true"],[inert]')) return false
      }
      return e.checkVisibility(VISIBILITY)
    }
    const painted = element =>
      !!element?.isConnected && !closest(element, '[inert]') && element.checkVisibility(VISIBILITY)
    const toggleLabel = input => {
      if (!['checkbox', 'radio'].includes(input?.type)) return null
      return (
        [...(input.labels || [])].find(label => painted(label) && centerHits(label, input)) || null
      )
    }
    const name = (e, seen = new Set()) => {
      if (!e || seen.has(e)) return ''
      seen.add(e)
      return named(e, seen, false)
    }
    const named = (e, seen, skipLabelledBy) => {
      const referenced = skipLabelledBy
        ? ''
        : (e.getAttribute('aria-labelledby') || '')
            .split(/\s+/)
            .map(id => {
              const target = e.getRootNode().getElementById(id)
              return target === e ? named(e, seen, true) : name(target, seen)
            })
            .filter(Boolean)
            .join(' ')
      return (
        referenced ||
        e.getAttribute('aria-label') ||
        [...(e.labels || [])]
          .map(l => name(l, seen))
          .filter(Boolean)
          .join(' ') ||
        (e.tagName === 'INPUT' && ['button', 'submit', 'reset'].includes(e.type) ? e.value : '') ||
        e.getAttribute('alt') ||
        (e.tagName === 'INPUT' || e.tagName === 'SELECT'
          ? ''
          : flatChildren(e)
            .map(n =>
              n.nodeType === 3
                ? n.textContent
                : n.nodeType === 1 && n.getAttribute('aria-hidden') !== 'true'
                  ? name(n, seen)
                  : ''
            )
            .join(' ')
            .trim()) ||
        e.getAttribute('title') ||
        e.getAttribute('placeholder') ||
        ''
      )
    }
    const editingHost = e => e.isContentEditable && !e.parentElement?.isContentEditable
    const typeable = e => ['INPUT', 'TEXTAREA'].includes(e.tagName) || editingHost(e)
    const role = e => {
      const explicit = e.getAttribute('role')
      if (ROLES.includes(explicit)) return explicit
      if (e.tagName === 'BUTTON' || e.tagName === 'SUMMARY') return 'button'
      if (e.tagName === 'A') return 'link'
      if (e.tagName === 'SELECT') return 'combobox'
      if (e.tagName === 'TEXTAREA' || editingHost(e)) return 'textbox'
      if (e.tagName === 'INPUT') {
        if (['checkbox', 'radio'].includes(e.type)) return e.type
        if (['button', 'submit', 'reset', 'image'].includes(e.type)) return 'button'
        if (e.type === 'search') return 'searchbox'
        if (e.type === 'number') return 'spinbutton'
        if (['text', 'email', 'url', 'tel'].includes(e.type)) return 'textbox'
      }
      return null
    }
    const scopeText = scope =>
      scope instanceof HTMLElement ? readInnerText.call(scope) : scope?.textContent || ''
    const guard = (e, readScope = scopeText) => {
      if (!e?.isConnected || (!visibleNow(e) && !toggleLabel(e))) return null
      return [
        identity(e),
        role(e),
        name(e),
        e.value ?? null,
        e.checked ?? null,
        e.indeterminate === true,
        e.selectedIndex ?? null,
        e.readOnly ?? null,
        e.matches(':disabled'),
        e.getAttribute('aria-disabled'),
        e.getAttribute('aria-expanded'),
        e.getAttribute('aria-checked'),
        e.getAttribute('aria-selected'),
        e.getAttribute('aria-pressed'),
        e.tagName === 'SELECT'
          ? [...e.options].map(o => [
              o.value,
              o.label,
              o.disabled,
              !!o.closest('optgroup[disabled]')
            ])
          : null,
        e.getAttribute('href'),
        readScope(scopeOf(e)).slice(0, MAX_TEXT),
        [...(closest(e, 'form')?.querySelectorAll(FORM_FIELDS) || [])].filter(safe).map(fieldState)
      ]
    }

    const snapshot = () => {
      if (!document.body) return null
      for (const [id, e] of nodes) if (!e.isConnected) nodes.delete(id)
      const roots = shadowRoots()
      const queryAll = selector => roots.flatMap(root => [...root.querySelectorAll(selector)])
      const hiddenMemo = new WeakMap()
      const visibleMemo = new WeakMap()
      const hiddenAncestor = element => {
        const seen = []
        for (let current = element; current; current = flatParent(current)) {
          if (hiddenMemo.has(current)) {
            const found = hiddenMemo.get(current)
            for (const item of seen) hiddenMemo.set(item, found)
            return found
          }
          seen.push(current)
          if (current.matches('[aria-hidden="true"],[inert]')) {
            for (const item of seen) hiddenMemo.set(item, current)
            return current
          }
        }
        for (const item of seen) hiddenMemo.set(item, null)
        return null
      }
      const visible = e => {
        if (visibleMemo.has(e)) return visibleMemo.get(e)
        const shown = !hiddenAncestor(e) && e.checkVisibility(VISIBILITY)
        visibleMemo.set(e, shown)
        return shown
      }
      const scopeTexts = new WeakMap()
      const readScope = scope => {
        if (!(scope instanceof HTMLElement)) return scope?.textContent || ''
        if (scopeTexts.has(scope)) return scopeTexts.get(scope)
        const text = readInnerText.call(scope) || ''
        scopeTexts.set(scope, text)
        return text
      }
      const actions = []
      for (const e of queryAll(CONTROLS)) {
        if (
          !safe(e) ||
          !visible(e) ||
          e.matches(':disabled') ||
          closest(e, '[aria-disabled="true"]')
        ) {
          continue
        }
        const rname = role(e)
        if (!rname || (rname === 'gridcell' && e.querySelector('button,[role="button"]'))) continue
        if (!hitPoint(e)) continue
        const base = { node: identity(e), role: rname, label: name(e) || rname }
        for (const key of ['checked', 'selected', 'expanded', 'pressed']) {
          const value = e.getAttribute('aria-' + key)
          if (value !== null) base[key] = value
        }
        if (['checkbox', 'radio'].includes(e.type)) {
          base.checked = e.type === 'checkbox' && e.indeterminate ? 'mixed' : String(e.checked)
        }
        if (e.tagName === 'SELECT') {
          for (const o of e.options) {
            if (!o.selected && !o.disabled && !o.closest('optgroup[disabled]')) {
              actions.push({
                ...base,
                kind: 'select',
                value: o.value,
                current_value: [...e.selectedOptions].map(o => o.label).join(', '),
                option: o.label
              })
            }
          }
        } else {
          const editable =
            typeable(e) &&
            !e.readOnly &&
            e.getAttribute('aria-readonly') !== 'true' &&
            (['textbox', 'searchbox', 'spinbutton'].includes(rname) ||
              (rname === 'combobox' && ['INPUT', 'TEXTAREA'].includes(e.tagName)))
          const value =
            'value' in e
              ? String(e.value)
              : e.isContentEditable || rname === 'combobox'
                ? e.innerText.trim()
                : ''
          actions.push({ ...base, kind: editable ? 'fill' : 'click', value })
          if (editable) actions.push({ ...base, kind: 'click', value, label: 'Open ' + base.label })
          if (editable && e.tagName === 'INPUT' && value) {
            actions.push({ ...base, kind: 'submit', value, label: 'Submit ' + base.label })
          }
        }
      }
      const collected = new Set(actions.map(action => nodes.get(action.node)))
      for (const input of queryAll('input[type="checkbox"],input[type="radio"]')) {
        if (collected.has(input) || !safe(input) || input.matches(':disabled')) continue
        if (closest(input, '[aria-disabled="true"]')) continue
        const label = toggleLabel(input)
        if (!label) continue
        actions.push({
          node: identity(input),
          role: role(input),
          label: name(input) || name(label) || role(input),
          kind: 'click',
          checked:
            input.type === 'checkbox' && input.indeterminate ? 'mixed' : String(input.checked),
          value: String(input.value)
        })
      }
      const pointer = element => {
        if (getComputedStyle(element).cursor !== 'pointer') return false
        const parent = flatParent(element)
        if (!parent || getComputedStyle(parent).cursor !== 'pointer') return true
        return parent.matches(LIST_SELECTOR)
      }
      const inLayer = element => {
        for (let current = element; current; current = flatParent(current)) {
          if (current === document.body || current === document.documentElement) return false
          const position = getComputedStyle(current).position
          if (position === 'absolute' || position === 'fixed' || position === 'sticky') return true
        }
        return false
      }
      const pointerLists = new WeakMap()
      const inPointerList = element => {
        const parent = flatParent(element)
        if (!parent?.matches(LIST_SELECTOR)) return false
        let eligible = pointerLists.get(parent)
        if (eligible == null) {
          eligible = [...parent.children].filter(pointer).length >= 2
          pointerLists.set(parent, eligible)
        }
        return eligible
      }
      const uncovered = element =>
        !!firstCenterHit([element.getBoundingClientRect()], reaches(element))
      const leavesOf = candidates =>
        candidates.filter(
          ({ element }) =>
            !candidates.some(other => other.element !== element && contains(element, other.element))
        )
      const pushClickable = ({ element, label }) =>
        actions.push({ node: identity(element), role: 'button', label, kind: 'click', value: '' })
      const candidates = []
      for (const element of queryAll('li,div,span,td,dd,p')) {
        if (collected.has(element) || !visible(element) || !pointer(element)) continue
        if (element.matches(':disabled') || closest(element, '[aria-disabled="true"]')) continue
        if (element.querySelector(CONTROLS)) continue
        if (!uncovered(element)) continue
        if (!inLayer(element) && !inPointerList(element)) continue
        const label = (name(element) || '').replace(/\s+/g, ' ').trim().slice(0, MAX_ROW_LABEL)
        if (!label) continue
        candidates.push({ element, label })
      }
      leavesOf(candidates).slice(0, MAX_POINTER_ROWS).forEach(pushClickable)
      for (const action of actions) collected.add(nodes.get(action.node))
      const iconName = element => {
        const own = element.getAttribute('aria-label') || element.getAttribute('title')
        if (own) return own.trim()
        const svg = element.querySelector('svg')
        if (!svg) return ''
        const fromSvg = name(svg).replace(/\s+/g, ' ').trim()
        if (fromSvg) return fromSvg
        if (svg.id) return svg.id
        const token = [...svg.classList]
          .filter(className => className.includes('icon') && className.split('-').pop() !== 'icon')
          .sort((a, b) => b.length - a.length)[0]
        return token ? token.split('-').pop() : ''
      }
      const insideIndexed = element => {
        for (let current = flatParent(element); current; current = flatParent(current)) {
          if (
            collected.has(current) ||
            (current.matches(CONTROLS) && current.matches(':disabled'))
          ) {
            return true
          }
        }
        return false
      }
      const icons = []
      for (const element of queryAll('div,span')) {
        if (collected.has(element) || getComputedStyle(element).cursor !== 'pointer') continue
        if (!visible(element) || element.matches(':disabled')) continue
        if (closest(element, '[aria-disabled="true"]') || element.querySelector(CONTROLS)) {
          continue
        }
        if (insideIndexed(element)) continue
        if (!uncovered(element)) continue
        const label = iconName(element).slice(0, MAX_ROW_LABEL)
        if (!label) continue
        icons.push({ element, label })
      }
      leavesOf(icons).slice(0, MAX_ICONS).forEach(pushClickable)
      const words = []
      const range = document.createRange()
      let length = 0
      const intersectsViewport = rect =>
        rect.width > 0 &&
        rect.height > 0 &&
        rect.bottom > 0 &&
        rect.top < innerHeight &&
        rect.right > 0 &&
        rect.left < innerWidth
      const outsideViewport = rect =>
        rect.width > 0 &&
        rect.height > 0 &&
        (rect.bottom <= 0 || rect.top >= innerHeight || rect.right <= 0 || rect.left >= innerWidth)
      const fullyInside = rect =>
        rect.top >= 0 &&
        rect.left >= 0 &&
        rect.bottom <= innerHeight &&
        rect.right <= innerWidth &&
        rect.width > 0 &&
        rect.height > 0
      const pushText = (node, skipRect) => {
        if (length >= MAX_TEXT || node.nodeType !== 3) return
        const value = node.textContent.trim()
        if (!value) return
        if (!skipRect) {
          range.selectNodeContents(node)
          if (!intersectsViewport(range.getBoundingClientRect())) return
        }
        words.push(value)
        length += value.length
      }
      // A fixed node inside an off-screen subtree is not read.
      const collectText = element => {
        if (length >= MAX_TEXT || TEXT_SKIP.has(element.tagName)) return
        const rect = element.getBoundingClientRect()
        if (outsideViewport(rect)) return
        const inside = fullyInside(rect)
        if (!intersectsViewport(rect) || !visible(element)) {
          for (const node of element.childNodes) {
            if (node.nodeType === 1) collectText(node)
          }
          return
        }
        for (const node of element.childNodes) {
          if (length >= MAX_TEXT) return
          if (node.nodeType === 3) pushText(node, inside)
          else if (node.nodeType === 1) collectText(node)
        }
      }
      for (const root of roots) {
        if (length >= MAX_TEXT) break
        if (root === document) {
          if (document.body) collectText(document.body)
          continue
        }
        const host = root.host
        if (host && visible(host)) {
          for (const node of root.childNodes) pushText(node)
        }
        for (const child of root.children) collectText(child)
      }
      const unsupported = []
      for (const e of queryAll('iframe,canvas,input[type="password"],input[type="file"]')) {
        if (visible(e)) unsupported.push(e.tagName === 'INPUT' ? e.type : e.tagName.toLowerCase())
      }
      const text = words.join('\n').slice(0, MAX_TEXT)
      const height = document.documentElement.scrollHeight
      const fields = queryAll(FORM_FIELDS).filter(safe).map(fieldState)
      const guards = {}
      const scopes = {}
      for (const a of actions) {
        if (a.node in guards) continue
        const element = nodes.get(a.node)
        guards[a.node] = guard(element, readScope)
        scopes[a.node] = readScope(scopeOf(element)).slice(0, MAX_SCOPE_TEXT)
      }
      const marker = [
        performance.timeOrigin,
        location.href,
        scrollX,
        scrollY,
        innerWidth,
        innerHeight,
        document.title,
        text,
        actions.map(action => ({ ...action })),
        fields
      ]
      actions.splice(MAX_ACTIONS)
      actions.forEach((a, i) => {
        a.id = 'e' + (i + 1)
      })
      if (scrollY + innerHeight < height - SCROLL_END_TOLERANCE) {
        actions.push({
          id: 'scroll_down',
          kind: 'scroll',
          label: 'Scroll down',
          delta: SCROLL_DELTA
        })
      }
      if (scrollY > 0) {
        actions.push({ id: 'scroll_up', kind: 'scroll', label: 'Scroll up', delta: -SCROLL_DELTA })
      }
      actions.push({ id: 'wait', kind: 'wait', label: 'Wait for the page to update' })
      return {
        url: location.href,
        title: document.title,
        w: innerWidth,
        h: innerHeight,
        timeOrigin: performance.timeOrigin,
        text,
        unsupported,
        actions,
        marker,
        guards,
        scopes
      }
    }

    const targetFresh = (state, action, requirements = {}) => {
      const element = nodes.get(action.node)
      if (
        !element?.isConnected ||
        JSON.stringify(guard(element)) !== JSON.stringify(state.guards[action.node]) ||
        performance.timeOrigin !== state.timeOrigin ||
        location.href !== state.url ||
        closest(element, '[aria-disabled="true"],[inert]') ||
        !safe(element)
      ) {
        return false
      }
      if (requirements.focused && activeElement() !== element) return false
      if (!hitPoint(element) && !toggleLabel(element)) return false
      if (
        action.kind === 'fill' &&
        (element.readOnly || element.getAttribute('aria-readonly') === 'true')
      ) {
        return false
      }
      if (
        action.kind === 'select' &&
        (element.tagName !== 'SELECT' ||
          ![...element.options].some(
            o => o.value === action.value && !o.disabled && !o.closest('optgroup[disabled]')
          ))
      ) {
        return false
      }
      return true
    }

    const selectContents = node => {
      const element = nodes.get(node)
      if (typeof element.select === 'function') element.select()
      else getSelection().selectAllChildren(element)
    }

    const clickLabelIfCovered = node => {
      const input = nodes.get(node)
      const label = toggleLabel(input)
      if (!label || centerHits(input)) return null
      return centerHits(label, input)
    }

    const settled = (action, limits) =>
      new Promise(resolve => {
        const field = nodes.get(action.node)
        const autocomplete = action.kind === 'fill' && field?.getAttribute('role') === 'combobox'
        const shownOptions = root =>
          [...root.querySelectorAll('[role="option"]')].filter(option => {
            const r = option.getBoundingClientRect()
            return (
              r.width > 0 &&
              r.height > 0 &&
              r.bottom > 0 &&
              r.top < innerHeight &&
              option.checkVisibility(VISIBILITY)
            )
          })
        const visibleOptions = () => {
          const controlled = (
            field.getAttribute('aria-controls') ||
            field.getAttribute('aria-owns') ||
            ''
          )
            .split(/\s+/)
            .filter(Boolean)
          const roots = controlled.length
            ? controlled.map(id => field.getRootNode().getElementById(id)).filter(Boolean)
            : [document]
          const owned = roots.flatMap(shownOptions)
          // Options can render outside an aria-controls root, including after that root already has an option.
          return controlled.length ? [...owned, ...shownOptions(document)] : owned
        }
        const alreadyVisible = new Set(autocomplete ? visibleOptions() : [])
        const suggestionVisible = () => visibleOptions().some(option => !alreadyVisible.has(option))
        let frames = 0
        let finished = false
        const finish = () => {
          finished = true
          resolve()
        }
        const onFrame = () => {
          if (finished) return
          if (++frames >= limits.minFrames && (!autocomplete || suggestionVisible())) finish()
          else requestAnimationFrame(onFrame)
        }
        setTimeout(finish, autocomplete ? limits.autocompleteMs : limits.defaultMs)
        requestAnimationFrame(onFrame)
      })

    const untilIdle = (action, limitMs, pollMs) =>
      new Promise(resolve => {
        const started = Date.now()
        const field = nodes.get(action.node)
        const roots = shadowRoots()
        const all = selector => roots.flatMap(root => [...root.querySelectorAll(selector)])
        const shown = element => element.checkVisibility(VISIBILITY)
        const busy = () => {
          if (field?.isConnected && field.matches(':disabled')) return true
          if (all('[aria-busy="true"]').some(shown)) return true
          return all('progress,[role="progressbar"]').some(element => {
            if (!shown(element)) return false
            if (element.tagName === 'PROGRESS') return element.position < 0
            return element.getAttribute('aria-valuenow') == null
          })
        }
        const poll = () => {
          if (!busy() || Date.now() - started >= limitMs) resolve()
          else setTimeout(poll, pollMs)
        }
        poll()
      })

    const waitForNavigation = (action, limitMs, pollMs) =>
      new Promise(resolve => {
        const element = nodes.get(action.node)
        if (element?.tagName !== 'A' || element.hasAttribute('download')) return resolve()
        const raw =
          element.getAttribute('target') ||
          document.querySelector('base[target]')?.getAttribute('target') ||
          ''
        const keyword = raw.toLowerCase()
        const sameTab =
          !raw ||
          keyword === '_self' ||
          keyword === '_parent' ||
          keyword === '_top' ||
          raw === window.name
        if (!sameTab) return resolve()
        let next
        try {
          next = new URL(element.href, location.href)
        } catch {
          return resolve()
        }
        const documentKey = value => `${value.origin}${value.pathname}${value.search}`
        if (
          (next.protocol !== 'http:' && next.protocol !== 'https:') ||
          documentKey(next) === documentKey(location)
        ) {
          return resolve()
        }
        const origin = documentKey(location)
        const started = Date.now()
        const poll = () => {
          if (documentKey(location) !== origin || Date.now() - started >= limitMs) resolve()
          else setTimeout(poll, pollMs)
        }
        poll()
      })

    return {
      nodes,
      element: node => nodes.get(node) || null,
      snapshot,
      targetFresh,
      selectContents,
      clickLabelIfCovered,
      settled,
      untilIdle,
      waitForNavigation
    }
  }
}
