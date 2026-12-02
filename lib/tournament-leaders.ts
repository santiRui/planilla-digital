import type { createSupabaseAdminClient } from "@/lib/supabase/admin"

type AdminClient = ReturnType<typeof createSupabaseAdminClient>

type PlayerStats = {
  match_id: string
  player_id: string
  points: number | null
  t3_made: number | null
  t3_att: number | null
  rebounds: number | null
  assists: number | null
  steals: number | null
  blocks_committed: number | null
  fouls_received: number | null
}

export function aggregatePlayerLeaders(stats: readonly PlayerStats[]) {
  const byPlayer = new Map<string, {
    playerId: string
    matchIds: Set<string>
    points: number
    t3Made: number
    t3Att: number
    rebounds: number
    assists: number
    steals: number
    blocks: number
    foulsReceived: number
  }>()

  for (const stat of stats) {
    const row = byPlayer.get(stat.player_id) ?? {
      playerId: stat.player_id, matchIds: new Set<string>(),
      points: 0, t3Made: 0, t3Att: 0, rebounds: 0, assists: 0,
      steals: 0, blocks: 0, foulsReceived: 0,
    }
    row.matchIds.add(stat.match_id)
    row.points += Number(stat.points ?? 0)
    row.t3Made += Number(stat.t3_made ?? 0)
    row.t3Att += Number(stat.t3_att ?? 0)
    row.rebounds += Number(stat.rebounds ?? 0)
    row.assists += Number(stat.assists ?? 0)
    row.steals += Number(stat.steals ?? 0)
    row.blocks += Number(stat.blocks_committed ?? 0)
    row.foulsReceived += Number(stat.fouls_received ?? 0)
    byPlayer.set(stat.player_id, row)
  }

  return [...byPlayer.values()].map(({ matchIds, ...row }) => ({
    ...row, games: matchIds.size,
  }))
}

export async function loadTournamentLeaders(admin: AdminClient, tournamentId: string) {
  const matchIds: string[] = []
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await admin.from("matches")
      .select("id").eq("tournament_id", tournamentId)
      .order("id").range(offset, offset + 499)
    if (error) throw error
    matchIds.push(...(data ?? []).map((row) => row.id))
    if ((data ?? []).length < 500) break
  }

  const stats: PlayerStats[] = []
  for (let i = 0; i < matchIds.length; i += 50) {
    const ids = matchIds.slice(i, i + 50)
    for (let offset = 0; ; offset += 500) {
      const { data, error } = await admin.from("match_player_stats_planilla")
        .select("match_id, player_id, points, t3_made, t3_att, rebounds, assists, steals, blocks_committed, fouls_received")
        .in("match_id", ids).order("match_id").order("player_id")
        .range(offset, offset + 499)
      if (error) throw error
      stats.push(...(data ?? []))
      if ((data ?? []).length < 500) break
    }
  }

  const totals = aggregatePlayerLeaders(stats)
  const playerIds = totals.map((row) => row.playerId)
  const players: { id: string; team_id: string; first_name: string; last_name: string; jersey_number: number | null }[] = []
  for (let i = 0; i < playerIds.length; i += 100) {
    const { data, error } = await admin.from("players")
      .select("id, team_id, first_name, last_name, jersey_number")
      .in("id", playerIds.slice(i, i + 100))
    if (error) throw error
    players.push(...(data ?? []))
  }
  const playerById = new Map(players.map((player) => [player.id, player]))
  const teamIds = [...new Set(players.map((player) => player.team_id))]
  const teamById = new Map<string, string>()
  for (let i = 0; i < teamIds.length; i += 100) {
    const { data, error } = await admin.from("teams")
      .select("id, name").in("id", teamIds.slice(i, i + 100))
    if (error) throw error
    for (const team of data ?? []) teamById.set(team.id, team.name)
  }

  const rows = totals.filter((row) => playerById.has(row.playerId)).map((row) => {
    const player = playerById.get(row.playerId)!
    return {
      ...row,
      jerseyNumber: player.jersey_number,
      firstName: player.first_name,
      lastName: player.last_name,
      teamName: teamById.get(player.team_id) ?? "",
    }
  })

  const top = (key: "points" | "t3Made" | "rebounds" | "assists" | "steals" | "blocks" | "foulsReceived") =>
    [...rows].sort((a, b) => b[key] - a[key] || b.games - a.games).slice(0, 10)

  return {
    rows,
    topScorers: top("points"),
    topThreePointers: top("t3Made"),
    topRebounders: top("rebounds"),
    topAssistants: top("assists"),
    topStealers: top("steals"),
    topBlockers: top("blocks"),
    topFoulsReceived: top("foulsReceived"),
  }
}
