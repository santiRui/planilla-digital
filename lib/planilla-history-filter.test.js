const assert = require("node:assert/strict")
const test = require("node:test")
const { filterPlayerHistory } = require("./planilla-history-filter.ts")

const players = [
  { id: "ana", firstName: "Ana María", lastName: "Pérez" },
  { id: "belen", firstName: "Belén", lastName: "Gómez" },
]
const event = (id, playerId, type = "shot", extra = {}) => ({
  id, playerId, type, teamId: "local", gameTime: "04:21",
  timestamp: new Date("2026-03-09T10:00:00Z"), ...extra,
})

test("filters history by first name, surname, and accents without changing order", () => {
  const events = [event("1", "ana"), event("2", "belen"), event("3", "ana")]
  assert.deepEqual(filterPlayerHistory(events, players, "PEREZ").map((e) => e.id), ["1", "3"])
  assert.deepEqual(filterPlayerHistory(events, players, "  maría   pérez ").map((e) => e.id), ["1", "3"])
  assert.deepEqual(filterPlayerHistory(events, players, "gomez").map((e) => e.id), ["2"])
  assert.deepEqual(filterPlayerHistory(events, players, "").map((e) => e.id), ["1", "2", "3"])
  assert.deepEqual(filterPlayerHistory(events, players, "nadie"), [])
})

test("includes a foul or block when the searched player received it", () => {
  const events = [
    event("foul", "belen", "foul", { victimPlayerId: "ana" }),
    event("block", "belen", "block", { victimPlayerId: "ana" }),
  ]
  assert.deepEqual(filterPlayerHistory(events, players, "Pérez").map((e) => e.id), ["foul", "block"])
})

test("keeps substitutions paired when searching the player who left", () => {
  const events = [event("out", "ana", "substitution_out"), event("in", "belen", "substitution_in")]
  assert.deepEqual(filterPlayerHistory(events, players, "ana").map((e) => e.id), ["in"])
  assert.deepEqual(filterPlayerHistory(events, players, "belen").map((e) => e.id), ["in"])
})
