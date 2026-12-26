const test = require("node:test")
const assert = require("node:assert/strict")
const { isStaffActorId, coachEjectedByTechnicals, playerFoulStatus } = require("./mesa-foul-rules.ts")
const playerId = "player-id"
const foul = (foulType, actor = playerId) => ({ type: "foul", playerId: actor, foulType })

test("two bench technicals do not eject coach and use staff identifiers", () => {
  assert.equal(isStaffActorId("bench-team-id"), true)
  assert.equal(isStaffActorId("tech-team-id"), true)
  assert.equal(isStaffActorId("player-id"), false)
  assert.equal(coachEjectedByTechnicals(0, 2), false)
})

test("coach ejection requires three bench, two coach, or two bench plus one coach", () => {
  for (const [coach, bench, ejected] of [
    [0, 3, true], [2, 0, true], [1, 2, true],
    [1, 1, false], [0, 2, false], [1, 0, false],
  ]) {
    assert.equal(coachEjectedByTechnicals(coach, bench), ejected)
  }
})

test("personal, unsportsmanlike and player technical fouls all count toward five", () => {
  for (const types of [
    ["personal", "personal", "personal", "unsportsmanlike", "personal"],
    ["personal", "personal", "personal", "technical", "personal"],
    ["personal", "personal", "personal", "personal", "personal"],
  ]) {
    const events = types.map((kind) => foul(kind))
    assert.deepEqual(playerFoulStatus(events.slice(0, 4), playerId), { count: 4, disqualified: false })
    assert.deepEqual(playerFoulStatus(events, playerId), { count: 5, disqualified: true })
    assert.deepEqual(playerFoulStatus(events.slice(0, -1), playerId), { count: 4, disqualified: false })
  }
})

test("two unsportsmanlikes, two technicals or one of each eject before five", () => {
  for (const types of [
    ["unsportsmanlike", "unsportsmanlike"],
    ["technical", "technical"],
    ["technical", "unsportsmanlike"],
  ]) {
    assert.equal(playerFoulStatus([foul(types[0])], playerId).disqualified, false)
    assert.deepEqual(playerFoulStatus(types.map((kind) => foul(kind)), playerId), { count: 2, disqualified: true })
  }
  for (const foulType of ["disqualifying", "fight"]) {
    assert.equal(playerFoulStatus([foul(foulType)], playerId).disqualified, true)
  }
})

test("captain-coach and bench technicals remain staff events, not the captain's player fouls", () => {
  const captainId = "captain"
  const events = [
    foul("personal", captainId),
    foul("personal", captainId),
    foul("personal", captainId),
    foul("technical", "tech-team-id"),
    foul("technical", "bench-team-id"),
  ]
  assert.deepEqual(playerFoulStatus(events, captainId), {
    count: 3, disqualified: false,
  })
  assert.deepEqual(playerFoulStatus(events, "tech-team-id"), { count: 0, disqualified: false })
  assert.equal(events.filter((event) => isStaffActorId(event.playerId)).length, 2)
  assert.equal(coachEjectedByTechnicals(1, 1), false)
  assert.deepEqual(playerFoulStatus([...events, foul("technical", captainId)], captainId), {
    count: 4, disqualified: false,
  })
})

test("legacy fouls without a type count as personal, but actions and other players do not", () => {
  const events = [
    foul(null),
    foul("personal"),
    foul("personal"),
    foul("unsportsmanlike"),
    { ...foul("personal"), playerId: "another-player" },
    { ...foul("technical"), type: "timeout" },
  ]
  assert.deepEqual(playerFoulStatus(events, playerId), { count: 4, disqualified: false })
  assert.deepEqual(playerFoulStatus([...events, foul("personal")], playerId), { count: 5, disqualified: true })
})
