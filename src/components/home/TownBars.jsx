import { STATE_NAMES } from '../../lib/from/states.js'
import { COPY } from './copy.js'

// One Dominican city's big leaguers over every state with fewer.
export function TownBars({ data }) {
  const rows = [[COPY.townName, data.players], ...data.states.map(([st, n]) => [STATE_NAMES[st], n])]
  return (
    <ol className="hl-town">
      {rows.map(([name, n], i) => (
        <li key={name} className={i === 0 ? 'hl-town__row hl-town__row--lead' : 'hl-town__row'}>
          <span>{name}</span>
          <span aria-hidden="true" className="hl-town__bar" style={{ '--w': n / data.players }} />
          <span className="hl-town__n">{n}</span>
        </li>
      ))}
    </ol>
  )
}
