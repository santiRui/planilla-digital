export type TiebreakStanding = {
  teamId: string
  points: number
  pointsFor: number
  pointsAgainst: number
  np?: number
}

export type TiebreakMatch = {
  homeTeamId: string
  awayTeamId: string
  homeScore?: number | null
  awayScore?: number | null
  status: string
}

export function sortStandingsByTiebreak<T extends TiebreakStanding>(
  rows: readonly T[],
  matches: readonly TiebreakMatch[],
): T[] {
  const pointsByTeam = new Map(rows.map((row) => [row.teamId, row.points]))
  const directDiff = new Map(rows.map((row) => [row.teamId, 0]))

  // Every team tied on table points shares one mini-table, regardless of sort order.
  for (const match of matches) {
    if (match.status !== "finalizado" || match.homeScore == null || match.awayScore == null) continue
    const homePoints = pointsByTeam.get(match.homeTeamId)
    if (homePoints === undefined || homePoints !== pointsByTeam.get(match.awayTeamId)) continue
    const diff = match.homeScore - match.awayScore
    directDiff.set(match.homeTeamId, directDiff.get(match.homeTeamId)! + diff)
    directDiff.set(match.awayTeamId, directDiff.get(match.awayTeamId)! - diff)
  }

  return [...rows].sort((a, b) => {
    if (a.points !== b.points) return b.points - a.points
    const aHasNp = (a.np ?? 0) > 0
    const bHasNp = (b.np ?? 0) > 0
    if (aHasNp !== bHasNp) return aHasNp ? 1 : -1
    const miniDiff = directDiff.get(b.teamId)! - directDiff.get(a.teamId)!
    if (miniDiff) return miniDiff
    const overallDiff = (b.pointsFor - b.pointsAgainst) - (a.pointsFor - a.pointsAgainst)
    return overallDiff || b.pointsFor - a.pointsFor || a.teamId.localeCompare(b.teamId)
  })
}
