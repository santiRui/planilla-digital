const assert = require("node:assert/strict")
const test = require("node:test")
const { stableEventId } = require("./mesa-event-id.ts")

test("retries of old and new event IDs cannot generate new database rows", () => {
  const match = "match-1"
  const uuid = "123e4567-e89b-42d3-a456-426614174000"
  assert.equal(stableEventId(match, uuid), uuid)
  assert.match(stableEventId(match, "ev-1"), /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/)
  assert.equal(stableEventId(match, "ev-1"), stableEventId(match, "ev-1"))
  assert.notEqual(stableEventId(match, "ev-1"), stableEventId("match-2", "ev-1"))
})
