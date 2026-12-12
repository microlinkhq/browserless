'use strict'

const { default: test } = require('ava')

const { recordRunningTransitions, finishForcedTransitions } = require('../../src/page/transitions')
const { openDocument } = require('./_page')

const KEY = 'probe'

test("a transition the forced state starts inside a control's shadow tree is finished", async t => {
  const { run } = await openDocument(t, '<brand-button id="control">Go</brand-button>')
  await run(
    ({ key }) => {
      const control = document.getElementById('control')
      control.attachShadow({ mode: 'open' }).innerHTML =
        '<b style="transition:color 10s linear;color:#FF0000"><slot></slot></b><i style="transition:color 10s linear;color:#FF0000">x</i>'
      globalThis[key] = [control]
    },
    { key: KEY }
  )
  await run(recordRunningTransitions, { candidatesKey: KEY })
  const states = await run(() => {
    const root = document.getElementById('control').shadowRoot
    const inner = root.querySelector('i')
    inner.getBoundingClientRect()
    inner.style.color = '#0000FF'
    inner.getBoundingClientRect()
    const started = root.getAnimations()[0]
    return started?.playState
  })
  await run(finishForcedTransitions, { candidatesKey: KEY })
  const after = await run(() => {
    const inner = document.getElementById('control').shadowRoot.querySelector('i')
    return { color: window.getComputedStyle(inner).color, running: inner.getAnimations().length }
  })
  t.is(states, 'running')
  t.deepEqual(after, { color: 'rgb(0, 0, 255)', running: 0 })
})

test("a transition already running inside a control's shadow tree when the state is forced is left alone", async t => {
  const { run } = await openDocument(t, '<brand-button id="control">Go</brand-button>')
  await run(
    ({ key }) => {
      const control = document.getElementById('control')
      control.attachShadow({ mode: 'open' }).innerHTML =
        '<i style="transition:color 10s linear;color:#FF0000">x</i>'
      globalThis[key] = [control]
      const inner = control.shadowRoot.querySelector('i')
      inner.getBoundingClientRect()
      inner.style.color = '#0000FF'
      inner.getBoundingClientRect()
    },
    { key: KEY }
  )
  await run(recordRunningTransitions, { candidatesKey: KEY })
  await run(finishForcedTransitions, { candidatesKey: KEY })
  const running = await run(
    () => document.getElementById('control').shadowRoot.querySelector('i').getAnimations().length
  )
  t.is(running, 1)
})
