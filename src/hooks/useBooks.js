import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  BOOKS_KEY,
  BOOKS_OWNER_KEY,
  DEFAULT_BOOK_ID,
  adoptRemoteBooks,
  applyRemoteBooks,
  bookCount,
  createBook as createBookRecord,
  genBookId,
  listBooks,
  parseBooks,
  removeBook as removeBookRecord,
  serializeBooks,
  updateBookCover,
} from '../lib/books.js'
import { localStore, onStorageOrRestore, readOwner, writeOwner } from '../lib/account/localStore.js'

// The multi-book shelf's React entry point. Mirrors useStamps.js exactly: the
// rules are the React-free core in src/lib/books.js (unit-tested there); this
// hook owns only the storage I/O, the React wiring, and the one-time
// migration that guarantees a device always has at least one book.
//
// LOCAL-FIRST, same posture as every other Logbook store: a book created
// before sign-in still lands on this device, and a later sync layer merges it
// upward the way StampsCloudSync already does for stamps. A deploy without
// Clerk continues to use this store directly.
//
// WHAT IS NOT IN HERE: the stamps themselves. A book is a cover — a name, a
// subtitle, a cover club — never the collection filed inside it. Which stamps
// belong to which book lives on the STAMP record's own `placement.bookId`
// (src/lib/stamp/stamps.js), not here.

// Degrade to memory and the same-tab `storage` echo: see src/lib/account/localStore.js.
const store = localStore(BOOKS_KEY, parseBooks, serializeBooks)

// Unconditional migration: if the store has no LIVE `default` book, synthesize
// and persist one immediately. This is what guarantees `books` is NEVER empty
// on any device — there is deliberately no "zero books" empty state anywhere
// downstream. A pre-existing single collection (every user before this
// feature shipped) lands in this one book, with today's exact default look:
// empty title/subtitle, which the component that renders a book resolves to
// "Game Log" / the favourite club at RENDER time, not here.
//
// Run from useState's lazy initializer rather than a mount `useEffect`: the
// migration is a pure "read, and backfill if needed" step with nothing to
// subscribe to, so computing it before first paint is strictly better than an
// effect that fires after — there is no frame where `books` is briefly empty
// — and it sidesteps react-hooks' set-state-in-effect rule, which exists to
// stop effects that call setState for no reason a lazy initializer or a plain
// derived value couldn't cover. Idempotent, so even React StrictMode's
// double-invoke of initializers costs nothing beyond one harmless extra
// localStorage write.
// The invariant itself, as a pure transform: a map with a live `default` book
// is returned unchanged (same reference, so `commit` can skip a write), and one
// with no `default` at all gets it synthesized. A TOMBSTONED default comes back
// unchanged (createBookRecord refuses an existing id); ensureLiveBook below is
// what revives it. Split out of readBooksMigrated so the adopt path
// below can reuse the SAME rule rather than restate it — an adopted empty shelf
// must land on the same invariant a fresh install does.
function ensureDefaultBook(map) {
  if (map[DEFAULT_BOOK_ID]?.state === 'on') return map
  return createBookRecord(map, {
    id: DEFAULT_BOOK_ID,
    title: '',
    subtitle: '',
    coverTeamId: null,
    now: Date.now(),
  })
}

// "At least one live book" after EVERY change, not only on first load: a
// signed-in merge can tombstone the last live book (the cloud copy marks the
// default book removed on another device), and /logbook has no zero-books
// state to land on (it crashed reading books[0].id, 2026-12-02). Acts only when
// nothing is live, so a removed default stays removed while another book lives.
// A tombstoned default cannot be re-created (createBook refuses an id that
// exists), so it is revived in place, with a fresh `updatedAt` so the revival
// wins the next last-write-wins merge instead of being tombstoned again.
export function ensureLiveBook(map, now = Date.now()) {
  if (bookCount(map) > 0) return map
  const old = map?.[DEFAULT_BOOK_ID]
  if (!old) return ensureDefaultBook(map || {})
  return { ...map, [DEFAULT_BOOK_ID]: { ...old, state: 'on', updatedAt: Math.max(now, (old.updatedAt || 0) + 1) } }
}

// The storage-event read. A map with nothing live (another tab's merge, a
// cleared store) is revived AND written back, so storage, cloud sync and the
// next mount all read the same book, not a fresh revival per event. The write
// echoes to other tabs, which find a live book and write nothing.
export function readLiveBooks() {
  const read = store.read()
  const next = ensureLiveBook(read)
  if (next !== read) store.write(next)
  return next
}

function readBooksMigrated() {
  const current = store.read()
  const next = ensureLiveBook(ensureDefaultBook(current))
  if (next !== current) store.write(next)
  return next
}

// The account this device's shelf was last merged from — see BOOKS_OWNER_KEY
// in src/lib/books.js for the leak it exists to close. Empty string for
// "nobody's yet", which `mergeStrategyFor` reads as a guest's own shelf and
// backfills rather than discards.
export const readBooksOwner = () => readOwner(BOOKS_OWNER_KEY)
export const writeBooksOwner = (userId) => writeOwner(BOOKS_OWNER_KEY, userId)

export function useBooks() {
  const [books, setBooks] = useState(readBooksMigrated)

  // The latest map this instance knows about, readable synchronously. It is
  // what `commit` transforms, and every path that changes `books` keeps it in
  // step — see the header note below for why the state alone cannot do that
  // job.
  const latest = useRef(books)

  // One writer for every void mutation: apply a pure transform from
  // src/lib/books.js, persist, then echo so the other mounted instance picks
  // it up. No caller touches localStorage or the map shape directly.
  //
  // ===========================================================================
  // THE WRITE IS NOT INSIDE THE STATE UPDATER, AND THAT IS THE WHOLE POINT
  // ===========================================================================
  // This used to be `setBooks((prev) => { …; writeBooks(next); return next })`.
  // That put a side effect inside a reducer, which React is entitled to run
  // twice, once, or NEVER — and "never" is not theoretical. Removing a book
  // from inside that book's own page (BookManagementSheet's `handleRemove`)
  // un-placed its stamps, called `removeBook`, then navigated to the shelf, all
  // in one event. React eagerly evaluates only the FIRST update queued on a
  // fiber; by the time `removeBook` ran, that fiber already had pending work,
  // so its transform was deferred to the render — and the navigation unmounted
  // the component before that render reached it. The updater was discarded, the
  // write never happened, and the book came back with its stamps scattered into
  // the tray. The same discard silently dropped the 2nd..Nth un-placement when
  // a removed book held several stamps.
  //
  // Transforming a ref and writing straight out has neither failure: the write
  // and the echo happen once, synchronously, before anything can unmount, and
  // repeated calls in one handler each compose on the previous result rather
  // than all reading the same pre-batch state. `createBook` below already
  // worked this way for its own reason (it must return the new id
  // synchronously); this is the same shape for every other mutation.
  const commit = useCallback((transform) => {
    const next = ensureLiveBook(transform(latest.current))
    if (next !== latest.current) {
      latest.current = next
      store.write(next)
      setBooks(next)
    }
    store.notify()
  }, [])

  // Create a new book. Generates its id here — the pure layer never invents
  // one, so every caller of createBook (this hook, and any future sync code)
  // agrees on where ids come from. Returns the new book's id, or null if the
  // pure layer refused (cap reached, or a once-in-a-lifetime id collision).
  //
  // The only mutator that does not go through `commit`, because it needs to
  // know the OUTCOME as well as apply it: there is no id to hand the placement
  // flow otherwise. Same synchronous transform-write-set shape either way.
  const createBook = useCallback(({ title, subtitle, coverTeamId, coverMark, coverColor } = {}) => {
    const id = genBookId()
    const next = createBookRecord(latest.current, {
      id,
      title,
      subtitle,
      coverTeamId,
      coverMark,
      coverColor,
      now: Date.now(),
    })
    if (next === latest.current) return null
    latest.current = next
    store.write(next)
    setBooks(next)
    store.notify()
    return id
  }, [])

  // Patch a book's cover. `patch` only names the fields it wants changed —
  // updateBookCover in src/lib/books.js already treats an absent field as
  // "leave it alone", so this is a thin pass-through.
  const updateCover = useCallback(
    (id, patch) => {
      commit((prev) => updateBookCover(prev, id, { ...patch, now: Date.now() }))
    },
    [commit],
  )

  // Remove a book. Writes an explicit 'off' tombstone rather than deleting —
  // see applyRemoteBooks in src/lib/books.js for why deleting would resurrect
  // the book on the next sync. Whether it is SAFE to remove this particular
  // book (the last live one, or `default`) is a call for whatever screen
  // offers the affordance, not for this hook.
  const removeBook = useCallback(
    (id) => {
      commit((prev) => removeBookRecord(prev, id, { now: Date.now() }))
    },
    [commit],
  )

  // The only way a remote collection reaches local state (a future
  // BooksCloudSync). Last-write-wins per id on `updatedAt`, deliberately NOT
  // a union: a union would resurrect a book the user just removed on this
  // device.
  const mergeRemoteBooks = useCallback(
    (remote) => {
      commit((prev) => applyRemoteBooks(prev, remote))
    },
    [commit],
  )

  // The 'adopt' half of the shared-device guard (BOOKS_OWNER_KEY): this
  // device's shelf belongs to a DIFFERENT account, so it is replaced outright
  // rather than merged. Nothing local survives to be published into the new
  // user's account.
  //
  // `ensureDefaultBook` runs on the result, and `commit`'s `ensureLiveBook`
  // after it (which also revives a tombstoned default, which this cannot),
  // because "there is always at least one live book" is this hook's own
  // invariant (see ensureLiveBook) and
  // adopting an empty remote — a user who has never opened the Game Log — must
  // not be the one path that breaks it. There is no zero-books empty state
  // downstream to land on.
  const adoptRemoteBooks_ = useCallback(
    (remote) => {
      commit(() => ensureDefaultBook(adoptRemoteBooks(remote)))
    },
    [commit],
  )

  useEffect(() => {
    function onStorage(e) {
      // `key === null` is a whole-storage clear, which is also our business.
      if (e.key !== BOOKS_KEY && e.key !== null) return
      // A plain eager read, which is only safe because `commit` above writes
      // BEFORE it echoes. This used to have to be `setBooks(() => store.read())`
      // — deferring the read into the updater — precisely because the write
      // then happened inside another updater that had not run yet, so an eager
      // read here re-queued the pre-change collection behind the change. With
      // the write hoisted out, storage always already holds the new value by
      // the time this fires, in this tab and in any other.
      //
      // The ref moves with the state, here and in every other setter, so the
      // next commit transforms what this device actually holds — including a
      // change that arrived from another tab.
      const next = readLiveBooks()
      latest.current = next
      setBooks(next)
    }
    return onStorageOrRestore(BOOKS_KEY, onStorage)
  }, [])

  // Every live book, newest-created first — the shelf's own reading order.
  const list = useMemo(() => listBooks(books), [books])

  return {
    books: list,
    createBook,
    updateCover,
    removeBook,
    mergeRemoteBooks,
    adoptRemoteBooks: adoptRemoteBooks_,
  }
}
