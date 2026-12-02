// The inline sync card's door (src/components/account/syncCardState.js). Review of
// PR #3227: a second tap on the door collapsed the card THROUGH the host's one-shot
// dismissal, so merely closing the card hid the third-game pitch for good. Only the
// explicit "Not now" may dismiss; a toggle only closes the card and gives focus back.
// Mounted through createRoot on a stub container (use-async-stale-frame.test.js).
import assert from 'node:assert/strict'
import test from 'node:test'
import { act, createElement, Fragment } from 'react'
import { createRoot } from 'react-dom/client'
import { useSyncCardState } from '../src/components/account/syncCardState.js'

function mount(names, onNotNow) {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  globalThis.window = Object.assign(new EventTarget(), { HTMLIFrameElement: class {} })
  const doc = { nodeType: 9, nodeName: '#document', addEventListener() {}, removeEventListener() {} }
  const container = { nodeType: 1, nodeName: 'DIV', tagName: 'DIV', ownerDocument: doc, addEventListener() {}, removeEventListener() {} }
  doc.documentElement = container
  const root = createRoot(container)
  const doors = {}
  const focused = {}
  function Probe({ name }) {
    const door = useSyncCardState(() => onNotNow(name))
    focused[name] ??= 0
    door.doorProps.ref.current = { focus: () => focused[name]++ }
    doors[name] = door
    return null
  }
  return {
    doors,
    focused,
    render: () => act(async () => root.render(createElement(Fragment, null, ...names.map((n) => createElement(Probe, { key: n, name: n }))))),
    run: (fn) => act(async () => fn()),
    done: async () => {
      await act(async () => root.unmount())
      delete globalThis.window
    },
  }
}

test('a second tap on the door collapses the card without the host dismissal', async () => {
  const calls = []
  const p = mount(['a'], (n) => calls.push(n))
  await p.render()
  await p.run(() => p.doors.a.doorProps.onClick())
  assert.equal(p.doors.a.open, true)
  await p.run(() => p.doors.a.doorProps.onClick())
  assert.equal(p.doors.a.open, false)
  assert.deepEqual(calls, [], 'closing the card is not a dismissal')
  assert.equal(p.focused.a, 1, 'focus goes back to the door')
  await p.done()
})

test('"Not now" runs the host dismissal once, closes the card and returns focus', async () => {
  const calls = []
  const p = mount(['a'], (n) => calls.push(n))
  await p.render()
  await p.run(() => p.doors.a.doorProps.onClick())
  await p.run(() => p.doors.a.notNow())
  assert.deepEqual(calls, ['a'])
  assert.equal(p.doors.a.open, false)
  assert.equal(p.focused.a, 1)
  await p.done()
})

test('opening a second door swaps the card: one card is open at a time', async () => {
  const p = mount(['a', 'b'], () => {})
  await p.render()
  await p.run(() => p.doors.a.doorProps.onClick())
  await p.run(() => p.doors.b.doorProps.onClick())
  assert.equal(p.doors.a.open, false)
  assert.equal(p.doors.b.open, true)
  await p.run(() => p.doors.b.notNow())
  await p.done()
})
