// The chains the home page leads with (components/home/ChainHero.jsx), in findChain's own shape:
// [player, club season, player, ...]. Two players often have several shortest chains; these are
// the ones with the best names on the way, and the teammates page shows the same one for the pair.
// test/home-landing.test.js checks every link and every length against team-seasons.json.
export const FEATURED_CHAINS = [
  [121578, 'Braves 1935', 119478, 'Braves 1951', 122557, 'Braves 1964', 119786, 'Yankees 1985', 115749, 'Dodgers 2003', 429719, 'Cardinals 2011', 405395, 'Angels 2018', 660271],
  [110001, 'Braves 1964', 119786, 'Blue Jays 1987', 124071, 'Red Sox 2006', 452657, 'Nationals 2021', 665742],
  [124692, 'Red Sox 1907', 122566, 'Athletics 1928', 122240, 'Athletics 1944', 116913, 'Orioles 1956', 121301, 'Orioles 1977', 119579, 'Dodgers 1997', 120221, 'Pirates 2010', 457705, 'Pirates 2024', 694973],
]

export const FEATURED_NAMES = {
  121578: 'Babe Ruth',
  119478: 'Ray Mueller',
  122557: 'Warren Spahn',
  119786: 'Phil Niekro',
  115749: 'Rickey Henderson',
  429719: 'Edwin Jackson',
  405395: 'Albert Pujols',
  660271: 'Shohei Ohtani',
  110001: 'Hank Aaron',
  124071: 'David Wells',
  452657: 'Jon Lester',
  665742: 'Juan Soto',
  124692: 'Cy Young',
  122566: 'Tris Speaker',
  122240: 'Al Simmons',
  116913: 'George Kell',
  121301: 'Brooks Robinson',
  119579: 'Eddie Murray',
  120221: 'Chan Ho Park',
  457705: 'Andrew McCutchen',
  694973: 'Paul Skenes',
}

// The featured chain for a pair, when it is as short as the one the search found; else null.
export function featuredChain(fromId, toId, found) {
  return FEATURED_CHAINS.find((c) => c[0] === fromId && c.at(-1) === toId && c.length === found?.length) ?? null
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
