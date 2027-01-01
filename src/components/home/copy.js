// The offseason home page's words, all in one place (ADR-0135). They are about one season: rewrite
// them when gen-home-findings.mjs is rerun. Numbers a file holds are passed in; the written-out
// ones are checked against the same file by test/home-landing.test.js.
//
// THE VOICE (Gary, 2027-01-01): a 1990s sports desk. Names and numbers first, active verbs, the wit
// left in the fact. No em dashes, no slogans, no "not X but Y", no rhetorical questions.
export const COPY = {
  hero: {
    title: (from, to, n) => `${from} is ${n} teammates from ${to}`,
    body: 'Every player in the chain shared a club and a season with the next one, and there is no shorter route. You can link any two big leaguers through 2025. Tally is free and made for people who keep score by hand.',
    link: 'Open this chain',
    fields: ['From', 'To'],
    empty: 'Choose a player',
    button: 'Link them',
  },
  winter: {
    opener: 'to planned opener',
    spring: 'to spring games',
    lockout: 'of the lockout',
    calendar: 'Winter calendar',
    agents: 'Free agents',
    past: 'Past games',
  },
  lost: {
    title: 'Nobody has played out the string like the Royals',
    body: 'Since 1995 they have played 477 games after being mathematically eliminated from the postseason, just short of three full schedules. The Yankees have played 22, the fewest of the 30 clubs.',
    link: 'Check your club’s total',
    pick: 'Add a club',
  },
  ride: {
    title: 'The Giants trailed 9\u2060–\u20601 in the 8th and won',
    body: 'Their chance of beating the Nationals on June 10 had dropped to 0.2%. They scored five in the 8th and five more in the 9th, the last four on Bryce Eldridge’s walk-off grand slam, and won 11–10. It tops our list of 2026 comebacks.',
    link: 'Wildest games of 2026',
    chart: 'Giants’ chance of winning',
    tag: 'Eldridge’s grand slam',
    alt: 'The Giants’ chance of winning, play by play. It falls to 0.2% in the 7th and 8th innings, then climbs to the top in the 9th.',
  },
  townName: 'San Pedro de Macorís',
  town: {
    title: 'One Dominican city has more big leaguers than 15 states',
    body: 'San Pedro de Macorís is the birthplace of 109 major leaguers. Rhode Island has 80, Maine 79, Wyoming 17 and Alaska 13. You can also search by high school or college.',
    link: 'Look up your hometown',
  },
  power: {
    title: 'Brewers win World Series, finish last in home run rate',
    body: 'They ranked 30th of 30 clubs in home runs per plate appearance in 2026. The 2012 Giants are the only other champion since 2000 to rank last.',
    link: 'See how every champion ranked',
    top: '1st: highest home run rate',
    bottom: '30th: lowest. One dot per champion.',
  },
  cards: {
    longShots: {
      title: 'Hits with the game on the line',
      body: 'In 2026, postseason included, 14 hitters came up in the bottom of the 9th or later with the bases loaded, two outs and the home club down one. Jackson Chourio got one of the three hits, in October.',
      link: 'See the biggest at-bats',
    },
    stretch: {
      title: 'Aaron Judge’s best 162 games',
      body: 'Judge had a 1.277 OPS over that stretch. Among AL and NL hitters since 1901, only Bonds, Ruth, Hornsby and Williams have had a better one.',
      link: 'Best 162-game stretches',
    },
    rings: {
      title: 'Titles won by the ten best clubs',
      body: 'These clubs had the best regular-season run differentials since 1995. The 1998 Yankees and 2016 Cubs won the World Series. The 2022 Dodgers, the best of the ten, won 111 games and lost in the Division Series.',
      link: 'How the best clubs finished',
    },
  },
  ask: {
    title: 'Settle an argument',
    scout: { title: 'Who owns whom', body: 'Matt Olson is 0 for 24 with 16 strikeouts against Gerrit Cole in the regular season. Pick a pitcher and a hitter in Matchup Scout.' },
    streaks: { title: 'The last time your club did it', body: 'Give Streak Finder a club, a stat and a number of games in a row.' },
    log: { title: 'Plays going back to 1961', body: 'Use Ask the Play Log to search by batter, pitcher, count and more.' },
  },
  gameday: {
    title: 'Two on in the 9th, Brewers down one, Contreras up',
    body: [
      'The Marlins led 1–0 in the bottom of the 9th on July 19, 2026. Tap Next to see what William Contreras did.',
      'Gameday takes you through any game, live or finished, one plate appearance at a time. Each play stays hidden until you ask for it, so you can keep score on paper at your own pace.',
    ],
    next: 'Next',
    back: 'Back',
    open: 'Play this inning in Gameday',
    own: (club, date, away, home) => `Open a ${club} game: ${date}, ${away} at ${home}`,
    alt: [
      'Gameday on a phone: Marlins 1, Brewers 0, bottom of the 9th, two on, William Contreras up.',
      'Gameday on a phone: William Contreras hits a three-run home run. Brewers 3, Marlins 1.',
    ],
  },
  reports: (n) => `All ${n} reports`,
}
