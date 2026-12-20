const assert = require("node:assert/strict")
const test = require("node:test")
const {
  mergePeriodMarkers,
  periodHistoryEntries,
  periodMarkerTitle,
  recordPeriodMarker,
} = require("./planilla-period-markers.ts")

const at = (minute) => `2026-09-03T18:${String(minute).padStart(2, "0")}:00.000Z`
const marker = (period, kind, minute) => ({ period, kind, timestamp: at(minute) })
const event = (period, minute) => ({ period, timestamp: new Date(at(minute)), id: `${period}-${minute}` })

test("pause and resume do not repeat starts; closing and starting the next period keep the real interval", () => {
  let markers = recordPeriodMarker([], 2, "start", at(1))
  assert.strictEqual(recordPeriodMarker(markers, 2, "start", at(2)), markers)
  markers = recordPeriodMarker(markers, 2, "end", at(11))
  markers = recordPeriodMarker(markers, 3, "start", at(13))
  assert.deepEqual(markers, [marker(2, "start", 1), marker(2, "end", 11), marker(3, "start", 13)])
  assert.equal(periodMarkerTitle(markers[1]), "FINAL DEL PER\u00cdODO 2")
  assert.equal(periodMarkerTitle({ period: 5, kind: "start" }), "INICIO DE LA PR\u00d3RROGA 1")
  assert.equal(periodMarkerTitle({ period: 6, kind: "end" }), "FINAL DE LA PR\u00d3RROGA 2")
})

test("local and remote backups merge boundaries without losing offline changes or duplicating them", () => {
  const local = [marker(4, "start", 1), marker(4, "end", 12), marker(5, "start", 16)]
  const remote = [marker(4, "start", 2), marker(4, "end", 11)]
  assert.deepEqual(mergePeriodMarkers(local, remote), local)
  assert.deepEqual(mergePeriodMarkers(remote, local), local)
  assert.deepEqual(mergePeriodMarkers([{ period: 0, kind: "start", timestamp: at(1) },
    { period: 3, kind: "end", timestamp: "not a date" }]), [])
})

test("history puts start before actions and end after them, including empty overtime and player search", () => {
  const markers = [marker(2, "start", 1), marker(2, "end", 11),
    marker(3, "start", 13), marker(3, "end", 14),
    marker(5, "start", 16), marker(5, "end", 18)]
  const events = [event(2, 5), event(5, 17)]
  const entries = periodHistoryEntries(events, markers)
  assert.deepEqual(entries.map((entry) => entry.kind === "event" ? entry.event.id : `${entry.marker.period}:${entry.marker.kind}`),
    ["2:start", "2-5", "2:end", "3:start", "3:end", "5:start", "5-17", "5:end"])
  assert.deepEqual(periodHistoryEntries(events.slice(1), markers, true)
    .map((entry) => entry.kind === "event" ? entry.event.id : `${entry.marker.period}:${entry.marker.kind}`),
  ["5:start", "5-17", "5:end"])

  const sameInstant = periodHistoryEntries([event(4, 11)], [
    marker(4, "start", 11), marker(4, "end", 11), marker(5, "start", 11),
  ])
  assert.deepEqual(sameInstant.map((entry) => entry.kind === "event" ? entry.event.id : `${entry.marker.period}:${entry.marker.kind}`),
    ["4:start", "4-11", "4:end", "5:start"])
})
