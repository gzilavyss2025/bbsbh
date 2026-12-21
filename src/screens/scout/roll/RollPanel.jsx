import { useState } from 'react'
import { fetchRollLines } from '../../../api/scout/rollLines.js'
import { useAsync } from '../../../hooks/useAsync.js'
import { matchupRates, rollPA } from '../../../lib/scout/roll.js'
import { Button } from '../../../components/ui/control/Button.jsx'
import { Notice } from '../../../components/ui/state/Notice.jsx'
import { Cluster } from '../../../components/ui/layout/Cluster.jsx'
import { AsyncStatus } from '../../../components/ui/AsyncGate.jsx'

// THE MATCHUP ROLLER: tap Roll, get one plate appearance between this pitcher
// and this hitter, drawn from both season lines (lib/scout/roll.js). The app
// keeps no game state; the reader's scorebook holds the bases and outs. The
// rolls live in this component only and go when the page does.
export function RollPanel({ hitter, pitcher, season }) {
  const lines = useAsync(() => fetchRollLines(hitter.id, pitcher.id, season), [hitter.id, pitcher.id, season])
  const [rolls, setRolls] = useState([])
  if (lines.loading) return <AsyncStatus loading hasData={false} />
  if (!lines.data) return <Notice tone="error">Couldn’t load the season lines to roll from</Notice>
  const { hitter: h, pitcher: p, league } = lines.data
  const rates = matchupRates(h, p, league)
  const roll = () => setRolls((r) => [rollPA(rates), ...r].slice(0, 12))
  const last = rolls[0]
  const missing = [!h && hitter.last, !p && pitcher.last].filter(Boolean)
  return (
    <div className="scout-roll">
      <p className="scout__note">
        One plate appearance from both {season} lines against the league. Write it in your book and roll again.
      </p>
      {missing.length > 0 && <p className="scout__note">No {season} line for {missing.join(' or ')}: plays as league average.</p>}
      <Cluster>
        <Button skin="ink" onClick={roll}>Roll</Button>
        {rolls.length > 0 && <Button skin="ghost" onClick={() => setRolls([])}>Clear</Button>}
      </Cluster>
      {last && (
        <Cluster align="baseline" gap="base" className="scout-roll__result" aria-live="polite">
          <span className="scout-roll__mark">{last.mark}</span>
          <span className="scout-roll__label">{last.label}</span>
        </Cluster>
      )}
      {rolls.length > 1 && (
        <Cluster as="ol" className="scout-roll__log" aria-label="Earlier rolls">
          {rolls.slice(1).map((r, i) => <li key={rolls.length - 1 - i}>{r.mark}</li>)}
        </Cluster>
      )}
    </div>
  )
}
