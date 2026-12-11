const assert = require("node:assert/strict")
const test = require("node:test")
const { pendingEventBatches } = require("./planilla-event-sync.ts")

test("151 offline actions are sent in four ordered batches without losing any", () => {
  const events = Array.from({ length: 151 }, (_, index) => ({ id: `event-${index}` }))
  const batches = pendingEventBatches(events, events.map((event) => event.id))
  assert.deepEqual(batches.map((batch) => batch.length), [40, 40, 40, 31])
  assert.deepEqual(batches.flat(), events)
})

test("never clears a pending ID without its local event", () => {
  assert.throws(
    () => pendingEventBatches([{ id: "present" }], ["present", "missing"]),
    /Faltan jugadas/,
  )
})
