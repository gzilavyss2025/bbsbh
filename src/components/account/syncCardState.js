import { useEffect, useId, useRef, useSyncExternalStore } from 'react'

// The state behind the inline sync card (SyncCard.jsx), kept free of JSX so a
// unit test can mount it. One card is open at a time, page-wide: the store
// holds the id of the door that opened it.
let openId = null
const listeners = new Set()
const subscribe = (fn) => {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
function setOpenId(id) {
  openId = id
  listeners.forEach((fn) => fn())
}

export function useSyncCardState(onNotNow) {
  const id = useId()
  const door = useRef(null)
  const open = useSyncExternalStore(subscribe, () => openId === id)
  useEffect(() => () => {
    if (openId === id) setOpenId(null)
  }, [id])
  // Closing the card only closes it and gives focus back to the door. The
  // host's one-shot dismissal belongs to "Not now" alone.
  const collapse = () => {
    setOpenId(null)
    door.current?.focus()
  }
  const notNow = () => {
    onNotNow?.()
    collapse()
  }
  return {
    open,
    notNow,
    doorProps: {
      ref: door,
      'aria-expanded': open,
      onClick: open ? collapse : () => setOpenId(id),
    },
  }
}
