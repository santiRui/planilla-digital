const assert = require("node:assert/strict")
const test = require("node:test")
const { jerseyConflicts } = require("./preplanilla-jerseys.ts")

const roster = [
  { id: "ana", jerseyNumber: 5 },
  { id: "belen", jerseyNumber: 6 },
  { id: "carla", jerseyNumber: 7 },
]

test("shows both owners of a duplicate number, including an unselected player", () => {
  assert.deepEqual(jerseyConflicts(roster, ["ana"], { ana: 6 }), [
    { number: 6, playerIds: ["ana", "belen"] },
  ])
})

test("shows a new conflict until all proposed numbers are unique", () => {
  assert.deepEqual(jerseyConflicts(roster, ["ana", "belen"], { ana: 6, belen: 7 }), [
    { number: 7, playerIds: ["belen", "carla"] },
  ])
  assert.deepEqual(jerseyConflicts(roster, ["ana", "belen"], { ana: 6, belen: 5 }), [])
})
