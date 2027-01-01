// The pair the home page names ("Who played with whom"), and the chain /teammates shows for it, in
// findChain's own shape: [player, club season, player, ...]. Two players often have several shortest
// chains; this is the one with the best names on the way: Speaker, Simmons, Kell, Brooks Robinson,
// Eddie Murray, Chan Ho Park, McCutchen. test/home-landing.test.js checks every link and the length.
export const FEATURED_PAIR = [{ id: 124692, name: 'Cy Young' }, { id: 694973, name: 'Paul Skenes' }]
export const FEATURED_CHAIN = [124692, 'Red Sox 1907', 122566, 'Athletics 1928', 122240, 'Athletics 1944', 116913, 'Orioles 1956', 121301, 'Orioles 1977', 119579, 'Dodgers 1997', 120221, 'Pirates 2010', 457705, 'Pirates 2024', 694973]

// The featured chain, when this is its pair and the search found none shorter; else null.
export function featuredChain(fromId, toId, found) {
  const c = FEATURED_CHAIN
  return c[0] === fromId && c.at(-1) === toId && c.length === found?.length ? c : null
}

// The teammates page's address for a pair. Names ride along so the page can label its pickers
// before anything loads (the /best-stretch precedent).
export function teammatesPath(a, b) {
  return `/teammates?${new URLSearchParams({ a: a.id, an: a.name, b: b.id, bn: b.name })}`
}

// The pair in an address's query, each { id, name } or null.
export function pairFromQuery(search) {
  const q = new URLSearchParams(search)
  return ['a', 'b'].map((k) => {
    const id = Number(q.get(k))
    return Number.isInteger(id) && id > 0 ? { id, name: q.get(`${k}n`) || `Player ${id}` } : null
  })
}
