import { sortStandingsByTiebreak, type TiebreakMatch, type TiebreakStanding } from "./standings-tiebreak.ts"

export type ZoneStanding = TiebreakStanding
export type ZoneMatch = TiebreakMatch

export function olympicGroupMatches<T extends {
  homeTeamId: string
  awayTeamId: string
  zoneCode?: string | null
  phase?: string | null
}>(
  matches: readonly T[],
  teamIds: readonly string[],
  group: "G" | "P",
): T[] {
  const members = new Set(teamIds)
  return matches.filter((match) =>
    match.phase === "fase_regular" &&
    members.has(match.homeTeamId) && members.has(match.awayTeamId) &&
    (match.zoneCode === group || (match.zoneCode !== "G" && match.zoneCode !== "P")),
  )
}

export function sortOlympicStandings<T extends ZoneStanding>(rows: readonly T[], matches: readonly ZoneMatch[]): T[] {
  return sortStandingsByTiebreak(rows, matches)
}

export function splitOlympicZones<T extends ZoneStanding>(
  zones: readonly (readonly T[])[],
  totalWinners: number,
  matches: readonly ZoneMatch[],
): { winners: T[]; losers: T[]; perZone: number[] } {
  if (zones.length !== 2 || !Number.isInteger(totalWinners) || totalWinners < 1 ||
      totalWinners >= zones[0]!.length + zones[1]!.length) {
    throw new Error("La clasificación requiere dos zonas y deja equipos en ambas fases.")
  }
  const sorted = zones.map((zone) => sortOlympicStandings(zone, matches))
  const base = Math.floor(totalWinners / 2)
  if (sorted.some((zone) => zone.length < base)) throw new Error("No hay suficientes equipos en cada zona.")
  const perZone = [base, base]
  if (totalWinners % 2) {
    const candidates = sorted.map((zone) => zone[base])
    if (!candidates[0] && !candidates[1]) throw new Error("No hay equipo para el cupo adicional.")
    const best = !candidates[1] ? 0 : !candidates[0] ? 1 :
      sortOlympicStandings([candidates[0], candidates[1]], matches)[0] === candidates[0] ? 0 : 1
    perZone[best]!++
  }
  const winners = sorted.flatMap((zone, i) => zone.slice(0, perZone[i]))
  const losers = sorted.flatMap((zone, i) => zone.slice(perZone[i]))
  return {
    winners: sortOlympicStandings(winners, matches),
    losers: sortOlympicStandings(losers, matches),
    perZone,
  }
}

export function selectOlympicPlayoffTeams<T extends ZoneStanding>(
  winners: readonly T[],
  losers: readonly T[],
  fromWinners: number,
  fromLosers: number,
): T[] {
  const total = fromWinners + fromLosers
  if (!Number.isInteger(fromWinners) || !Number.isInteger(fromLosers) ||
      fromWinners < 0 || fromLosers < 0 || fromWinners > winners.length ||
      fromLosers > losers.length || total < 2 || total > 16) {
    throw new Error("Elegí entre 2 y 16 clasificados sin superar los equipos disponibles en cada zona.")
  }
  return [...winners.slice(0, fromWinners), ...losers.slice(0, fromLosers)]
}

export function matchPairKey(home: string, away: string): string {
  return [home, away].sort().join(":")
}

export function unplayedCrossZonePairs(
  aIds: readonly string[],
  bIds: readonly string[],
  playedPairs: ReadonlySet<string>,
): { home: string; away: string; round: number }[] {
  const rounds = Math.max(aIds.length, bIds.length)
  return aIds.flatMap((home, i) =>
    bIds.flatMap((away, j) =>
      home !== away && !playedPairs.has(matchPairKey(home, away))
        ? [{ home, away, round: ((i + j) % rounds) + 1 }]
        : [],
    ),
  )
}
