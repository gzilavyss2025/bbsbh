import { ordinal } from '../../lib/format.js'

// One turn at bat as a game story has it: 'Kyle Tucker singled to center off Tyler Phillips in the
// 9th, scoring Rushing and Ohtani. Dodgers 5, Marlins 4.' The score is the final.
export function turnStory({ name, pitcher, hit, what, inning, away, home, runs: [a, h] }, club) {
  const [play, ...rest] = what.split(', ')
  const final = [[club(away), a], [club(home), h]].sort((x, y) => y[1] - x[1])
  return `${name} ${play} ${hit ? 'off' : 'against'} ${pitcher} in the ${ordinal(inning)}${rest.length ? `, ${rest.join(', ')}` : ''}. Final: ${final.map((s) => s.join(' ')).join(', ')}.`
}
