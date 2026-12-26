const test = require("node:test")
const assert = require("node:assert/strict")
const {
  olympicGroupMatches, selectOlympicPlayoffTeams, sortOlympicStandings, splitOlympicZones, matchPairKey, unplayedCrossZonePairs,
} = require("./olympic-zones.ts")
const { matchStandingResult } = require("./match-standing-result.ts")

const row = (teamId, points, diff) => ({ teamId, points, pointsFor: 100 + diff, pointsAgainst: 100 })
const game = (homeTeamId, awayTeamId, homeScore, awayScore) => ({
  homeTeamId, awayTeamId, homeScore, awayScore, status: "finalizado",
})

test("six winners means three of each zone; tied qualifiers use their combined mini-table", () => {
  const zoneA = [row("Moro", 11, 74), row("Defensores", 10, 20), row("San Martin", 10, 43), row("Galacticos", 9, -45)]
  const zoneB = [row("Villa", 12, 105), row("Ben10", 11, 46), row("Salta", 10, 11), row("Lanadrid", 9, -32)]
  const split = splitOlympicZones([zoneA, zoneB], 6, [game("Defensores", "San Martin", 53, 48)])
  assert.deepEqual(split.perZone, [3, 3])
  assert.deepEqual(split.winners.map((r) => r.teamId), ["Villa", "Moro", "Ben10", "Defensores", "Salta", "San Martin"])
  assert.equal(split.winners.find((r) => r.teamId === "Moro").pointsFor - split.winners.find((r) => r.teamId === "Moro").pointsAgainst, 74)
})

test("Olympic group tiebreak ignores games against the opposite group", () => {
  const matches = [
    { ...game("A", "B", 70, 50), zoneCode: "A", phase: "fase_regular" },
    { ...game("C", "A", 58, 50), zoneCode: "A", phase: "fase_regular" },
    { ...game("B", "C", 60, 50), zoneCode: "A", phase: "fase_regular" },
    { ...game("D", "A", 100, 0), zoneCode: "A", phase: "fase_regular" },
  ]
  const counted = olympicGroupMatches(matches, ["A", "B", "C"], "G")
  assert.equal(counted.length, 3)
  assert.deepEqual(sortOlympicStandings(
    [row("B", 8, 100), row("C", 8, -50), row("A", 8, 0)], counted,
  ).map((r) => r.teamId), ["A", "C", "B"])
})

test("Ganadores carry only results against fellow qualifiers, including later cross-zone games", () => {
  const original = [
    { ...game("A1", "A2", 61, 55), zoneCode: "A", phase: "fase_regular" },
    { ...game("A1", "A3", 64, 54), zoneCode: "A", phase: "fase_regular" },
    { ...game("A4", "A1", 50, 49), zoneCode: "A", phase: "fase_regular" },
    { ...game("A2", "A3", 63, 59), zoneCode: "A", phase: "fase_regular" },
    { ...game("A3", "A4", 77, 69), zoneCode: "A", phase: "fase_regular" },
    { ...game("A4", "A5", 55, 50), zoneCode: "A", phase: "fase_regular" },
    { ...game("A5", "A2", 60, 50), zoneCode: "A", phase: "fase_regular" },
    { ...game("B1", "B2", 62, 59), zoneCode: "B", phase: "fase_regular" },
    { ...game("A1", "B1", 70, 65), zoneCode: "G", phase: "fase_regular" },
    { ...game("A2", "B2", null, null), zoneCode: "G", phase: "fase_regular", status: "programado" },
    { ...game("A4", "B4", 51, 48), zoneCode: "P", phase: "fase_regular" },
    { ...game("A1", "A2", 78, 74), zoneCode: "G", phase: "semifinal" },
  ]
  const winners = olympicGroupMatches(original, ["A1", "A2", "A3", "B1", "B2", "B3"], "G")
  const losers = olympicGroupMatches(original, ["A4", "A5", "B4", "B5"], "P")
  const points = (teamId, matches) => matches.reduce((total, match) => {
    if (match.status !== "finalizado") return total
    const result = matchStandingResult(match.homeScore, match.awayScore)
    return total + (match.homeTeamId === teamId ? result.home.points :
      match.awayTeamId === teamId ? result.away.points : 0)
  }, 0)

  const carried = winners.filter((match) => match.zoneCode === "A" || match.zoneCode === "B")
  assert.deepEqual(["A1", "A2", "A3"].map((id) => points(id, carried)), [4, 3, 2])
  assert.equal(points("A1", winners), 6) // 4 from A2/A3, then 2 from B1
  assert.equal(points("A2", winners), 3)
  assert.equal(points("A3", winners), 2)
  assert.equal(points("A4", losers), 4) // A5 and B4, not the win over A1
  assert.equal(points("A5", losers), 1) // loss to A4, not the win over A2
  assert.equal(winners.some((match) => match.homeTeamId === "A4" || match.awayTeamId === "A4"), false)
  assert.equal(losers.some((match) => match.zoneCode === "G"), false)
  assert.equal(winners.some((match) => match.phase === "semifinal"), false)
})

test("without head-to-head, tied teams use point differential", () => {
  assert.deepEqual(sortOlympicStandings([row("A", 10, 4), row("B", 10, 20)], []).map((r) => r.teamId), ["B", "A"])
})

test("a no-show ranks below a team without NP on equal points, before head-to-head", () => {
  const salta = { ...row("Salta", 7, 30), np: 1 }
  const moro = { ...row("Moro", 7, -10), np: 0 }
  assert.deepEqual(sortOlympicStandings([salta, moro], [game("Salta", "Moro", 67, 65)])
    .map((r) => r.teamId), ["Moro", "Salta"])
  assert.deepEqual(sortOlympicStandings([{ ...salta, points: 8 }, moro], [])
    .map((r) => r.teamId), ["Salta", "Moro"])
})

test("an odd qualification gives the extra place to the stronger next team", () => {
  const result = splitOlympicZones(
    [[row("A1", 12, 5), row("A2", 9, 15), row("A3", 8, 4)],
      [row("B1", 11, 4), row("B2", 9, 24), row("B3", 8, 3)]],
    3,
    [],
  )
  assert.deepEqual(result.perZone, [1, 2])
  assert.deepEqual(result.winners.map((r) => r.teamId), ["A1", "B1", "B2"])
})

test("playoff quotas take exactly the best from each zone and seed them by carried standings", () => {
  const ganadores = sortOlympicStandings(
    [row("G1", 12, 15), row("G3", 10, 40), row("G2", 10, 5)],
    [game("G2", "G3", 51, 49)],
  )
  const perdedores = [row("P1", 11, 20), row("P2", 9, 10)]
  const selected = selectOlympicPlayoffTeams(ganadores, perdedores, 2, 1)
  assert.deepEqual(selected.map((r) => r.teamId), ["G1", "G2", "P1"])
  assert.equal(selected[0].pointsFor - selected[0].pointsAgainst, 15)
  assert.throws(() => selectOlympicPlayoffTeams(ganadores, perdedores, 4, 1))
  assert.throws(() => selectOlympicPlayoffTeams(ganadores, perdedores, 1, 0))
})

test("five G and three P preserve zone ranks: Villa is first and Peñarol eighth", () => {
  const ganadores = [
    row("Villa 20", 12, 125), row("Moro Bulls", 11, 74), row("BEN10", 11, 46),
    row("Salta Nets", 10, 91), row("Defensores", 10, 20),
  ]
  const perdedores = [
    row("Lamadrid", 9, -32), row("Galacticos", 9, -45), row("Peñarol", 9, 21),
  ]
  const selected = selectOlympicPlayoffTeams(ganadores, perdedores, 5, 3)
  assert.deepEqual(selected.map((r) => r.teamId), [
    "Villa 20", "Moro Bulls", "BEN10", "Salta Nets", "Defensores",
    "Lamadrid", "Galacticos", "Peñarol",
  ])
})

test("only missing cross-zone pairs are created, once per round per team", () => {
  const played = new Set([matchPairKey("B1", "A1")])
  const pairs = unplayedCrossZonePairs(["A1", "A2", "A3"], ["B1", "B2", "B3"], played)
  assert.equal(pairs.length, 8)
  assert.equal(pairs.some((p) => p.home === "A1" && p.away === "B1"), false)
  for (let round = 1; round <= 3; round++) {
    const teams = pairs.filter((p) => p.round === round).flatMap((p) => [p.home, p.away])
    assert.equal(new Set(teams).size, teams.length)
  }
})

test("unequal original zones still schedule at most one game per team per round", () => {
  const pairs = unplayedCrossZonePairs(["A1", "A2", "A3", "A4"], ["B1", "B2", "B3"], new Set())
  assert.equal(pairs.length, 12)
  for (let round = 1; round <= 4; round++) {
    const teams = pairs.filter((p) => p.round === round).flatMap((p) => [p.home, p.away])
    assert.equal(new Set(teams).size, teams.length)
  }
})
