import { momentParts, ordinal } from '../../api/tensest/tensest.js'

// One turn at bat as a game story has it: 'Kyle Tucker singled to center off Tyler Phillips in the
// 9th, scoring Rushing and Ohtani. Final: Dodgers 5, Marlins 4.'
export function turnStory({ name, pitcher, what, inning, away, home, runs: [a, h] }, club) {
  const { verb, prep, after, scoring } = momentParts({ what })
  const final = [[club(away), a], [club(home), h]].sort((x, y) => y[1] - x[1])
  return `${name} ${verb} ${prep} ${pitcher} in the ${ordinal(inning)}${after}${scoring}. Final: ${final.map((s) => s.join(' ')).join(', ')}.`
}
