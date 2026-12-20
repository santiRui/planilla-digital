const assert = require("node:assert/strict")
const test = require("node:test")
const { parsePendingJerseys, queueJerseyChange, queueJerseyCorrections, withPendingJerseys } = require("./planilla-jersey-queue.ts")
const { jerseyConflicts } = require("./preplanilla-jerseys.ts")

test("offline jersey corrections are visible without changing confirmed starters or scores", () => {
  const confirmed = {
    home: { selectedPlayerIds: ["a"], starters: ["a"], jerseyByPlayerId: { a: 4 } },
    away: { selectedPlayerIds: ["b"], starters: ["b"], jerseyByPlayerId: { b: 10 } },
  }
  const pending = queueJerseyChange([], { playerId: "a", side: "home", jerseyNumber: 8 }, 4)
  const visible = withPendingJerseys(confirmed, pending)
  assert.equal(visible.home.jerseyByPlayerId.a, 8)
  assert.equal(confirmed.home.jerseyByPlayerId.a, 4)
  assert.deepEqual(visible.home.starters, ["a"])
  assert.deepEqual(visible.away, confirmed.away)
  assert.deepEqual(parsePendingJerseys(JSON.stringify(pending)), pending)
})

test("editing an offline correction replaces it, reverting removes it", () => {
  const first = queueJerseyChange([], { playerId: "a", side: "home", jerseyNumber: 8 }, 4)
  const second = queueJerseyChange(first, { playerId: "a", side: "home", jerseyNumber: 9 }, 4)
  assert.deepEqual(second, [{ playerId: "a", side: "home", jerseyNumber: 9 }])
  assert.deepEqual(queueJerseyChange(second, { playerId: "a", side: "home", jerseyNumber: 4 }, 4), [])
})

test("invalid or duplicate queued changes cannot silently replace a pending jersey", () => {
  assert.throws(() => parsePendingJerseys('[{\"playerId\":\"a\",\"side\":\"home\",\"jerseyNumber\":1000}]'))
  assert.throws(() => parsePendingJerseys(JSON.stringify([
    { playerId: "a", side: "home", jerseyNumber: 3 },
    { playerId: "a", side: "home", jerseyNumber: 4 },
  ])))
})

test("a duplicate with an unselected player is resolved together without changing the lineup", () => {
  const roster = [{ id: "a", jerseyNumber: 5 }, { id: "reserve", jerseyNumber: 6 }]
  const confirmed = {
    home: { selectedPlayerIds: ["a"], starters: ["a"], jerseyByPlayerId: { a: 6 } },
    away: { selectedPlayerIds: [], starters: [], jerseyByPlayerId: {} },
  }
  assert.deepEqual(jerseyConflicts(roster, ["a"], confirmed.home.jerseyByPlayerId), [
    { number: 6, playerIds: ["a", "reserve"] },
  ])
  const proposed = { a: 6, reserve: 7 }
  assert.deepEqual(jerseyConflicts(roster, ["a"], proposed), [])
  const changes = queueJerseyCorrections([], "home", roster, confirmed.home.jerseyByPlayerId, proposed)
  assert.deepEqual(changes, [
    { side: "home", playerId: "a", jerseyNumber: 6 },
    { side: "home", playerId: "reserve", jerseyNumber: 7 },
  ])
  assert.deepEqual(withPendingJerseys(confirmed, changes).home.selectedPlayerIds, ["a"])
})

test("conflict resolution includes the displayed number when the saved snapshot differs from players", () => {
  const roster = [{ id: "a", jerseyNumber: 1 }, { id: "b", jerseyNumber: 2 }]
  const changes = queueJerseyCorrections([], "home", roster, { a: 3, b: 3 }, { a: 3, b: 1 })
  assert.deepEqual(changes, [
    { side: "home", playerId: "a", jerseyNumber: 3 },
    { side: "home", playerId: "b", jerseyNumber: 1 },
  ])
})

test("two jersey swaps stay in one batch while pending changes from the other team survive", () => {
  const awayChange = { side: "away", playerId: "opponent", jerseyNumber: 12 }
  const roster = [{ id: "a", jerseyNumber: 5 }, { id: "b", jerseyNumber: 6 }]
  assert.deepEqual(queueJerseyCorrections([awayChange], "home", roster, {}, { a: 6, b: 5 }), [
    awayChange,
    { side: "home", playerId: "a", jerseyNumber: 6 },
    { side: "home", playerId: "b", jerseyNumber: 5 },
  ])
})
