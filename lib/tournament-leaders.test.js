const assert = require("node:assert/strict")
const test = require("node:test")
const { aggregatePlayerLeaders, loadTournamentLeaders } = require("./tournament-leaders.ts")

test("counts each player's match once and sums scoring and other statistics", () => {
  const stats = [
    { match_id: "a", player_id: "p", points: 3, t3_made: 1, t3_att: 2, rebounds: 2 },
    { match_id: "b", player_id: "p", points: 2, t3_made: 0, t3_att: 1, rebounds: 3 },
  ]
  assert.deepEqual(aggregatePlayerLeaders(stats), [{
    playerId: "p", games: 2, points: 5, t3Made: 1, t3Att: 3,
    rebounds: 5, assists: 0, steals: 0, blocks: 0, foulsReceived: 0,
  }])
})

test("loads all tournament statistics when the database caps each response at 500 rows", async () => {
  const matches = Array.from({ length: 105 }, (_, i) => ({ id: `match-${String(i).padStart(3, "0")}` }))
  const players = Array.from({ length: 12 }, (_, i) => ({
    id: `player-${i}`, team_id: "team", first_name: "Jugador",
    last_name: String(i), jersey_number: i,
  }))
  const stats = matches.flatMap((match) => players.map((player) => ({
    match_id: match.id, player_id: player.id, points: 1,
    t3_made: 0, t3_att: 0, rebounds: 0, assists: 0,
    steals: 0, blocks_committed: 0, fouls_received: 0,
  })))
  const tables = { matches, match_player_stats_planilla: stats, players, teams: [{ id: "team", name: "Local" }] }
  const admin = {
    from(table) {
      let rows = tables[table]
      const query = {
        select() { return query },
        eq(key, value) {
          if (key !== "tournament_id") rows = rows.filter((row) => row[key] === value)
          return query
        },
        in(key, values) { rows = rows.filter((row) => values.includes(row[key])); return query },
        order() { return query },
        then(resolve, reject) { return Promise.resolve({ data: rows, error: null }).then(resolve, reject) },
        async range(from, to) { return { data: rows.slice(from, Math.min(to + 1, from + 500)), error: null } },
      }
      return query
    },
  }
  const leaders = await loadTournamentLeaders(admin, "tournament")
  assert.equal(leaders.rows.length, 12)
  assert.equal(leaders.rows[0].games, 105)
  assert.equal(leaders.rows[0].points, 105)
  assert.equal(leaders.rows[11].points, 105)
  assert.equal(leaders.topScorers.length, 10)
  assert.equal(leaders.topScorers[0].teamName, "Local")
})
