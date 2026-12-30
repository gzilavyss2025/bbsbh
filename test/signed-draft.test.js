// The draft a player signed out of (src/lib/person/draft.js), and the three
// places that show it: the trade card, the player page and the wire's stories.
// Rows are the real ones from statsapi's /people?hydrate=draft,transactions,
// trimmed, read 2026-12-30.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { signedDraft } from '../src/lib/person/draft.js'
import { acquisitionOf, draftOf, rule5Year } from '../src/lib/trade/pedigree.js'
import { personBio, draftInfo } from '../src/api/person/identity.js'
import { shapeFacts } from '../src/api/transactions/playerFacts.js'

const pick = (year, code, pickRound, pickNumber, id) => ({ year: String(year), draftType: { code }, pickRound: String(pickRound), pickNumber, team: { id } })
const txn = (typeCode, date, id) => ({ typeCode, date, toTeam: { id } })

const kahnle = {
  id: 592454, birthDate: '1989-08-07', draftYear: 2010, mlbDebutDate: '2014-04-03',
  drafts: [pick(2013, 'RV', 1, 4, 115), pick(2010, 'JR', 5, 175, 147)],
  transactions: [txn('SGN', '2010-08-07', 147)],
}
const suarez = {
  id: 544150, birthDate: '1989-10-08', birthCountry: 'Venezuela', mlbDebutDate: '2016-05-08',
  drafts: [pick(2017, 'RV', 1, 14, 109)],
  transactions: [txn('SFA', '2006-07-02', 139)],
}
const mervis = {
  id: 670223, birthDate: '1998-04-16', birthCountry: 'USA', draftYear: 2020, mlbDebutDate: '2023-05-05',
  drafts: [pick(2016, 'JR', 39, 1174, 120)],
  transactions: [txn('SFA', '2020-06-26', 112), txn('SFA', '2025-12-31', 120)],
}
// A drafted player's signing code (SGN), but with a club that never drafted him.
const hunt = {
  id: 687268, birthDate: '2000-07-01', birthCountry: 'USA', draftYear: 2023,
  drafts: [pick(2022, 'JR', 12, 350, 134)],
  transactions: [txn('SGN', '2023-07-20', 158)],
}
// The feed's draftYear is wrong: he signed with the club that took him in 2023.
const halter = {
  id: 690985, draftYear: 2024,
  drafts: [pick(2023, 'JR', 17, 496, 133)],
  transactions: [txn('SGN', '2023-07-16', 133)],
}
// draftYear is wrong here too, and the first signing on file is years after his debut.
const venters = {
  id: 458924, draftYear: 2005, mlbDebutDate: '2010-04-17',
  drafts: [pick(2003, 'JR', 30, 903, 144)],
  transactions: [txn('SFA', '2015-03-13', 139)],
}

test('a Rule 5 pick is not an amateur draft pick', () => {
  assert.equal(signedDraft(kahnle).year, '2010')
  assert.equal(signedDraft(suarez), null)
  // The AAA and AA phases, and an old January draft that does count.
  assert.equal(signedDraft({ drafts: [pick(1990, 'RT', 1, 1, 1), pick(1991, 'RA', 1, 1, 1)] }), null)
  assert.equal(signedDraft({ drafts: [pick(1980, 'NR', 2, 30, 1)] }).year, '1980')
})

test('a pick he did not sign from does not count', () => {
  assert.equal(signedDraft(mervis), null)
  assert.equal(signedDraft(hunt), null)
  // With no transactions to read, the feed's draftYear decides.
  assert.equal(signedDraft({ ...mervis, transactions: undefined }), null)
})

test('a wrong draftYear does not hide the pick he signed from', () => {
  assert.equal(signedDraft(halter).year, '2023')
  assert.equal(signedDraft(venters).year, '2003')
})

test('a re-drafted player keeps the pick of his draftYear, in any row order', () => {
  const cole = { draftYear: 2011, drafts: [pick(2011, 'JR', 1, 1, 134), pick(2008, 'JR', 1, 28, 147)] }
  assert.equal(signedDraft(cole).year, '2011')
  assert.equal(signedDraft({ ...cole, drafts: cole.drafts.toReversed() }).year, '2011')
  assert.equal(signedDraft(null), null)
})

test('the trade card: his own pick, and a Rule 5 date from the year he signed', () => {
  assert.deepEqual(draftOf(kahnle), { year: 2010, round: '5', pick: 175, teamId: 147 })
  assert.equal(draftOf(mervis), null)
  assert.equal(rule5Year(mervis), 2023)
  assert.equal(rule5Year(hunt), 2026)
  // Taken by a club in the Rule 5 draft: not "drafted" by it.
  assert.notEqual(acquisitionOf(kahnle, 115)?.kind, 'draft')
})

test('the player page never puts one year on another year\'s pick', () => {
  assert.equal(personBio(mervis, mervis.transactions).draft, null)
  assert.equal(personBio(suarez, suarez.transactions).draft, null)
  const d = personBio(halter, halter.transactions).draft
  assert.deepEqual([d.year, d.round, d.overall, d.teamId], [2023, '17', 496, 133])
  // A draftYear with no pick at all is an undrafted signing.
  assert.equal(draftInfo({ draftYear: 2022, drafts: [] }), null)
})

test('the wire story reads the same pick', () => {
  const facts = (p) => shapeFacts({ primaryPosition: { code: '1' }, stats: [], ...p }, { season: 2026 }).draft
  assert.equal(facts(kahnle).teamId, 147)
  assert.equal(facts(mervis), null)
})
