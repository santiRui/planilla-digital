const assert = require("node:assert/strict")
const test = require("node:test")
const { sortStandingsByTiebreak } = require("./standings-tiebreak.ts")

const row = (teamId, points, diff, np = 0) => ({
  teamId, points, np, pointsFor: 100 + diff, pointsAgainst: 100,
})
const game = (homeTeamId, awayTeamId, homeScore, awayScore) => ({
  homeTeamId, awayTeamId, homeScore, awayScore, status: "finalizado",
})
const order = (rows, matches) => sortStandingsByTiebreak(rows, matches).map((r) => r.teamId)

test("three teams on eight points use their combined mini-table, not pairwise wins or general margin", () => {
  const rows = [row("B", 8, 100), row("C", 8, -50), row("A", 8, 0), row("D", 10, 0)]
  const matches = [
    game("A", "B", 70, 50),
    game("C", "A", 58, 50),
    game("B", "C", 60, 50),
    game("D", "A", 95, 20),
  ]
  assert.deepEqual(order(rows, matches), ["D", "A", "C", "B"])
  assert.deepEqual(order([...rows].reverse(), [...matches].reverse()), ["D", "A", "C", "B"])
  assert.equal(rows[0].pointsFor, 200) // Sorting does not replace the table's totals.
})

test("equal mini-table margins fall back to general difference and then points scored", () => {
  const matches = [
    game("A", "B", 60, 50),
    game("B", "C", 60, 50),
    game("C", "A", 60, 50),
  ]
  assert.deepEqual(order([row("A", 8, 5), row("B", 8, 20), row("C", 8, 10)], matches), ["B", "C", "A"])
  const sameDiff = [row("A", 8, 10), { ...row("B", 8, 10), pointsFor: 120, pointsAgainst: 110 }]
  assert.deepEqual(order(sameDiff, [game("A", "B", 60, 50), game("B", "A", 60, 50)]), ["B", "A"])
})

test("two-team direct results remain decisive; incomplete games and other point tiers do not count", () => {
  const rows = [row("A", 8, -30), row("B", 8, 90), row("C", 10, 0)]
  const matches = [
    game("A", "B", 51, 50),
    { ...game("B", "A", 100, 0), status: "programado" },
    game("C", "B", 100, 1),
    game("A", "B", null, null),
  ]
  assert.deepEqual(order(rows, matches), ["C", "A", "B"])
  assert.deepEqual(order([row("A", 8, 50, 1), row("B", 8, 0)], matches), ["B", "A"])
})
