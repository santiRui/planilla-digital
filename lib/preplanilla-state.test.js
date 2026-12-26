const assert = require("node:assert/strict")
const test = require("node:test")
const { snapshotTeamNumbers, validateTeamSelection } = require("./preplanilla-state.ts")

const roster = Array.from({ length: 6 }, (_, index) => ({
  id: `player-${index + 1}`,
  team_id: "home",
  jersey_number: index + 10,
}))
const clientRoster = roster.map((player) => ({ id: player.id, jerseyNumber: player.jersey_number }))
const rosterById = () => new Map(roster.map((player) => [player.id, { ...player }]))
const state = () => ({
  confirmed: true,
  selectedPlayerIds: roster.map((player) => player.id),
  jerseyByPlayerId: {},
  starters: roster.slice(0, 5).map((player) => player.id),
  captainId: "player-1",
})

test("stores the number of every selected player, including unchanged numbers", () => {
  const selection = state()
  selection.jerseyByPlayerId = { "player-2": 99, "not-selected": 55 }
  const snapshot = snapshotTeamNumbers(selection, clientRoster)
  assert.deepEqual(snapshot.jerseyByPlayerId, {
    "player-1": 10, "player-2": 99, "player-3": 12,
    "player-4": 13, "player-5": 14, "player-6": 15,
  })
  assert.deepEqual(snapshot.starters, selection.starters)
  assert.equal(selection.jerseyByPlayerId["player-1"], undefined)
})

test("accepts three to five eligible starters with one captain and rejects fewer or more", () => {
  for (const count of [3, 4, 5]) {
    const selection = state()
    selection.selectedPlayerIds = selection.selectedPlayerIds.slice(0, count)
    selection.starters = selection.starters.slice(0, count)
    assert.equal(validateTeamSelection(selection, "home", "local", rosterById()), null)
  }
  const withBench = state()
  withBench.starters = withBench.starters.slice(0, 3)
  assert.equal(validateTeamSelection(withBench, "home", "local", rosterById()), null)
  const twoStarters = state()
  twoStarters.starters = twoStarters.starters.slice(0, 2)
  assert.equal(validateTeamSelection(twoStarters, "home", "local", rosterById())?.status, 400)
  const tooFew = state()
  tooFew.selectedPlayerIds = tooFew.selectedPlayerIds.slice(0, 2)
  tooFew.starters = tooFew.starters.slice(0, 2)
  assert.equal(validateTeamSelection(tooFew, "home", "local", rosterById())?.status, 400)
  const tooMany = state()
  tooMany.starters.push("player-6")
  assert.equal(validateTeamSelection(tooMany, "home", "local", rosterById())?.status, 400)
  const duplicate = state()
  duplicate.starters = ["player-1", "player-2", "player-3", "player-3"]
  assert.equal(validateTeamSelection(duplicate, "home", "local", rosterById())?.status, 400)
  const wrongCaptain = state()
  wrongCaptain.selectedPlayerIds = wrongCaptain.selectedPlayerIds.slice(0, 3)
  wrongCaptain.starters = wrongCaptain.starters.slice(0, 3)
  wrongCaptain.captainId = "player-6"
  assert.equal(validateTeamSelection(wrongCaptain, "home", "local", rosterById())?.status, 400)
  wrongCaptain.captainId = null
  assert.equal(validateTeamSelection(wrongCaptain, "home", "local", rosterById())?.status, 400)
  const unconfirmed = state()
  unconfirmed.starters = unconfirmed.starters.slice(0, 3)
  unconfirmed.confirmed = false
  assert.equal(validateTeamSelection(unconfirmed, "home", "local", rosterById())?.status, 400)
  const wrongTeam = state()
  assert.equal(validateTeamSelection(wrongTeam, "away", "visitante", rosterById())?.status, 400)
})

test("rejects duplicate or unsaved jerseys, then accepts the persisted selection", () => {
  const selection = state()
  const saved = snapshotTeamNumbers(selection, clientRoster)
  assert.equal(validateTeamSelection(saved, "home", "local", rosterById()), null)

  saved.jerseyByPlayerId["player-2"] = 10
  assert.match(validateTeamSelection(saved, "home", "local", rosterById()).error, /repetidos/)

  saved.jerseyByPlayerId["player-2"] = 99
  assert.equal(validateTeamSelection(saved, "home", "local", rosterById())?.status, 409)
  const updated = rosterById()
  updated.get("player-2").jersey_number = 99
  assert.equal(validateTeamSelection(saved, "home", "local", updated), null)
})
