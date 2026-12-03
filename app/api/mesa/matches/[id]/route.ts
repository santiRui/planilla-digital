import { NextResponse } from "next/server"
import { z } from "zod"
import crypto from "crypto"
import { createSupabaseAdminClient } from "@/lib/supabase/admin"
import { createSupabaseServerClient } from "@/lib/supabase/server"
import { readyNextRound } from "@/lib/olympic-playoffs"
import { normalNextMatchups, seriesResult, SERIES_RESOLVED_REASON } from "@/lib/playoff-series"
import { addMatchStandingResult, matchStandingResult } from "@/lib/match-standing-result"

const updateResultSchema = z.object({
  status: z.enum(["programado", "en_juego", "finalizado", "suspendido", "demorado"]).optional(),
  homeScore: z.number().int().min(0).optional(),
  awayScore: z.number().int().min(0).optional(),
  statusReason: z.string().max(500).optional(),
})

type Phase = "octavos" | "cuartos" | "semifinal" | "final"

type TiebreakMode = "olimpico_sorteo" | "olimpico_sin_sorteo" | "labas"

type MatchRow = {
  id: string
  tournament_id: string
  phase: string
  status: string
  home_team_id: string
  away_team_id: string
  home_score: number | null
  away_score: number | null
  playoff_series_id: string | null
  series_game_number: number | null
}

type SeriesRow = {
  id: string
  tournament_id: string
  phase: Phase
  series_index: number
  home_team_id: string
  away_team_id: string
  best_of: number
  winner_team_id: string | null
  tiebreak_applied: string | null
  random_winner_team_id: string | null
}

type SupabaseClient = ReturnType<typeof createSupabaseAdminClient>
type PlayoffSeriesRow = SeriesRow

async function assertMesaRole(accessToken: string, matchId: string) {
  const adminClient = createSupabaseAdminClient()
  const userClient = createSupabaseServerClient(accessToken)

  const { data: userData, error: userError } = await userClient.auth.getUser()
  if (userError || !userData.user) {
    return { ok: false as const, status: 401, error: "No autorizado" }
  }

  const callerId = userData.user.id

  const { data: callerProfile, error: callerProfileError } = await adminClient
    .from("profiles")
    .select("role")
    .eq("id", callerId)
    .maybeSingle()

  if (callerProfileError) {
    return { ok: false as const, status: 400, error: callerProfileError.message }
  }

  const role = (callerProfile?.role as string | undefined) ?? ""
  if (role === "admin") {
    return { ok: true as const, adminClient, callerId, role }
  }

  if (role !== "arbitro" && role !== "oficial_mesa") {
    return { ok: false as const, status: 403, error: "Prohibido" }
  }

  return { ok: true as const, adminClient, callerId, role }
}

async function assertAssignedToMatch(
  adminClient: ReturnType<typeof createSupabaseAdminClient>,
  matchId: string,
  userId: string,
  role: "arbitro" | "oficial_mesa",
) {
  const { data: assignment, error: assignmentError } = await adminClient
    .from("match_official_assignments")
    .select("id")
    .eq("match_id", matchId)
    .eq("user_id", userId)
    .eq("role", role)
    .maybeSingle()

  if (assignmentError) {
    return { ok: false as const, status: 400, error: assignmentError.message }
  }

  if (!assignment) {
    return { ok: false as const, status: 403, error: "Prohibido" }
  }

  return { ok: true as const }
}

function nextPhaseFromCurrent(phase: Phase): Phase | null {
  if (phase === "octavos") return "cuartos"
  if (phase === "cuartos") return "semifinal"
  if (phase === "semifinal") return "final"
  return null
}

function isPhaseValue(phase: string): phase is Phase {
  return phase === "octavos" || phase === "cuartos" || phase === "semifinal" || phase === "final"
}

type MatchLite = {
  home_team_id: string
  away_team_id: string
  home_score: number | null
  away_score: number | null
  status_reason?: string | null
}

type StandingRow = {
  teamId: string
  played: number
  won: number
  lost: number
  pointsFor: number
  pointsAgainst: number
  points: number
  np: number
}

function computeStandings(teamIds: string[], finalMatches: MatchLite[]): StandingRow[] {
  const rows = new Map<string, StandingRow>()
  for (const id of teamIds) {
    rows.set(id, {
      teamId: id,
      played: 0,
      won: 0,
      lost: 0,
      pointsFor: 0,
      pointsAgainst: 0,
      points: 0,
      np: 0,
    })
  }

  for (const m of finalMatches) {
    if (!rows.has(m.home_team_id) || !rows.has(m.away_team_id)) continue
    if (m.home_score == null || m.away_score == null) continue

    const home = rows.get(m.home_team_id)!
    const away = rows.get(m.away_team_id)!

    home.played += 1
    away.played += 1

    home.pointsFor += m.home_score
    home.pointsAgainst += m.away_score

    away.pointsFor += m.away_score
    away.pointsAgainst += m.home_score

    const result = matchStandingResult(m.home_score, m.away_score, m.status_reason)
    addMatchStandingResult(home, result.home)
    addMatchStandingResult(away, result.away)
  }

  const list = Array.from(rows.values())

  list.sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points
    if (a.np !== b.np) return a.np - b.np
    const aDiff = a.pointsFor - a.pointsAgainst
    const bDiff = b.pointsFor - b.pointsAgainst
    if (bDiff !== aDiff) return bDiff - aDiff
    return b.pointsFor - a.pointsFor
  })

  return list
}

async function cancelUnplayedSeriesGames(adminClient: SupabaseClient, seriesId: string) {
  const { data, error } = await adminClient
    .from("matches")
    .select("id, status, status_reason, started_at")
    .eq("playoff_series_id", seriesId)
    .neq("status", "finalizado")

  if (error) throw new Error(`No se pudieron leer los partidos sobrantes: ${error.message}`)
  const pending = data ?? []
  if (pending.some((game) => game.status === "en_juego" || game.started_at)) {
    throw new Error("La serie ya está definida, pero hay un partido iniciado que requiere revisión manual.")
  }
  const ids = pending.filter((game) => game.status_reason !== SERIES_RESOLVED_REASON).map((game) => game.id)
  if (!ids.length) return

  const { error: cancelError } = await adminClient
    .from("matches")
    .update({ status: "suspendido", status_reason: SERIES_RESOLVED_REASON })
    .in("id", ids)
    .neq("status", "finalizado")
  if (cancelError) throw new Error(`No se pudieron cancelar los partidos sobrantes: ${cancelError.message}`)
}

export async function resolveSeriesAndMaybeAdvance(
  adminClient: ReturnType<typeof createSupabaseAdminClient>,
  match: MatchRow,
) {
  if (!match.playoff_series_id) return
  if (!isPhaseValue(match.phase)) return
  if (match.status !== "finalizado") return

  const seriesId = match.playoff_series_id

  const { data: series, error: seriesError } = await adminClient
    .from("playoff_series")
    .select(
      "id, tournament_id, phase, series_index, home_team_id, away_team_id, best_of, winner_team_id, tiebreak_applied, random_winner_team_id",
    )
    .eq("id", seriesId)
    .single()

  if (seriesError || !series) throw new Error(seriesError?.message ?? "No se encontró la serie de playoffs.")

  if ((series as any).winner_team_id) {
    // Conservar el historial de los juegos que ya no se disputan.
    await cancelUnplayedSeriesGames(adminClient, seriesId)
    await maybeAdvancePhase(adminClient, series as any)
    return
  }

  const { data: seriesMatches, error: seriesMatchesError } = await adminClient
    .from("matches")
    .select("home_team_id, away_team_id, home_score, away_score, status")
    .eq("playoff_series_id", seriesId)
    .order("series_game_number", { ascending: true })

  if (seriesMatchesError) throw new Error(seriesMatchesError.message)

  // Determinamos el "mejor de" para esta serie. Si la columna best_of en
  // playoff_series no está seteada o es inválida, leemos la configuración
  // del torneo para esta fase y, en última instancia, usamos 1 como valor
  // seguro por defecto.
  let bestOf = Number((series as any).best_of)
  if (!Number.isFinite(bestOf) || bestOf <= 0) {
    const phase = (series as any).phase as string
    const { data: config } = await adminClient
      .from("tournament_playoff_config")
      .select(phase === "octavos"
        ? "best_of_octavos"
        : "best_of_cuartos, best_of_semifinal, best_of_final")
      .eq("tournament_id", (series as any).tournament_id)
      .maybeSingle()

    const rawBestOf =
      phase === "octavos"
        ? (config as any)?.best_of_octavos
        : phase === "cuartos"
        ? (config as any)?.best_of_cuartos
        : phase === "semifinal"
          ? (config as any)?.best_of_semifinal
          : (config as any)?.best_of_final

    bestOf = Number(rawBestOf)
    if (!Number.isFinite(bestOf) || bestOf <= 0) {
      bestOf = 1
    }
  }
  const homeTeamId = (series as any).home_team_id as string
  const awayTeamId = (series as any).away_team_id as string
  const { diff, winner: wonByWins, allPlayed } = seriesResult(
    { home_team_id: homeTeamId, away_team_id: awayTeamId, best_of: bestOf },
    seriesMatches ?? [],
  )

  let winner: string | null = null
  let tiebreakApplied: string | null = null
  let randomWinnerToPersist: string | null = null

  if (wonByWins) {
    winner = wonByWins
    tiebreakApplied = "wins"
  } else if (allPlayed && bestOf % 2 === 0) {
    if (diff !== 0) {
      winner = diff > 0 ? homeTeamId : awayTeamId
      tiebreakApplied = "diff_series"
    } else {
      const { data: config } = await adminClient
        .from("tournament_playoff_config")
        .select("tiebreak_mode")
        .eq("tournament_id", (series as any).tournament_id)
        .maybeSingle()

      const mode = (config as any)?.tiebreak_mode as TiebreakMode | undefined

      const { data: regularMatches } = await adminClient
        .from("matches")
        .select("home_team_id, away_team_id, home_score, away_score")
        .eq("tournament_id", (series as any).tournament_id)
        .eq("phase", "fase_regular")
        .eq("status", "finalizado")

      const regular = (regularMatches ?? []) as MatchLite[]

      const avgPoints = (teamId: string) => {
        let pf = 0
        let games = 0
        for (const m of regular) {
          if (m.home_score == null || m.away_score == null) continue
          if (m.home_team_id === teamId) {
            pf += m.home_score
            games += 1
          } else if (m.away_team_id === teamId) {
            pf += m.away_score
            games += 1
          }
        }
        return games > 0 ? pf / games : 0
      }

      const avgHome = avgPoints(homeTeamId)
      const avgAway = avgPoints(awayTeamId)

      const seedWinner = async () => {
        const { data: teamRows } = await adminClient
          .from("team_categories")
          .select("team_id")
          .eq("category_id", (await adminClient.from("tournaments").select("category_id").eq("id", (series as any).tournament_id).single()).data?.category_id)

        const teamIds = Array.from(new Set((teamRows ?? []).map((r: any) => r.team_id).filter(Boolean))) as string[]
        const standings = computeStandings(teamIds, regular)
        const pos = new Map<string, number>()
        standings.forEach((s, idx) => pos.set(s.teamId, idx + 1))
        const pHome = pos.get(homeTeamId) ?? 9999
        const pAway = pos.get(awayTeamId) ?? 9999
        return pHome <= pAway ? homeTeamId : awayTeamId
      }

      if (mode === "labas") {
        winner = await seedWinner()
        tiebreakApplied = "seed_table"
      } else {
        if (avgHome !== avgAway) {
          winner = avgHome > avgAway ? homeTeamId : awayTeamId
          tiebreakApplied = "avg_regular"
        } else if (mode === "olimpico_sin_sorteo") {
          winner = await seedWinner()
          tiebreakApplied = "seed_table"
        } else {
          const persisted = (series as any).random_winner_team_id as string | null
          if (persisted) {
            winner = persisted
            tiebreakApplied = "random_persisted"
          } else {
            winner = crypto.randomInt(0, 2) === 0 ? homeTeamId : awayTeamId
            randomWinnerToPersist = winner
            tiebreakApplied = "random"
          }
        }
      }
    }
  }

  if (!winner) return

  const update: any = {
    winner_team_id: winner,
    tiebreak_applied: tiebreakApplied,
  }

  if (randomWinnerToPersist) {
    update.random_winner_team_id = randomWinnerToPersist
  }

  const { error: updateSeriesError } = await adminClient.from("playoff_series").update(update).eq("id", seriesId)
  if (updateSeriesError) throw new Error(`No se pudo registrar el ganador de la serie: ${updateSeriesError.message}`)

  await cancelUnplayedSeriesGames(adminClient, seriesId)

  await maybeAdvancePhase(adminClient, {
    ...(series as any),
    winner_team_id: winner,
  })

}

async function maybeAdvancePhase(adminClient: SupabaseClient, series: PlayoffSeriesRow) {
  const phase = series.phase
  const next = nextPhaseFromCurrent(phase)
  if (!next) return

  const { data: allSeries, error: allSeriesError } = await adminClient
    .from("playoff_series")
    .select("id, series_index, winner_team_id")
    .eq("tournament_id", series.tournament_id)
    .eq("phase", phase)
    .order("series_index", { ascending: true })

  if (allSeriesError) throw new Error(`No se pudieron consultar las series: ${allSeriesError.message}`)

  const list = (allSeries ?? []) as Array<{ series_index: number; winner_team_id: string | null }>
  if (list.length === 0) return
  
  // Para cuartos -> semifinales queremos permitir avanzar por lado de llave:
  // se genera la semifinal 1 (ganador serie 1 vs ganador serie 4) cuando
  // ambas series tienen ganador, aunque las series 2 y 3 sigan en juego, y
  // viceversa para la semifinal 2 (ganador serie 2 vs ganador serie 3).
  // Para otras transiciones (por ejemplo semifinal -> final) seguimos
  // requiriendo que todas las series de la fase actual tengan ganador.

  const { data: existingNext, error: existingNextError } = await adminClient
    .from("playoff_series")
    .select("id, series_index, home_team_id, away_team_id, best_of, winner_team_id")
    .eq("tournament_id", series.tournament_id)
    .eq("phase", next)

  if (existingNextError) throw new Error(`No se pudieron consultar las series siguientes: ${existingNextError.message}`)
  const existingNextIndices = new Set<number>((existingNext ?? []).map((r: any) => Number(r.series_index)))

  const { data: config, error: configError } = await adminClient
    .from("tournament_playoff_config")
    .select("best_of_cuartos, best_of_semifinal, best_of_final")
    .eq("tournament_id", series.tournament_id)
    .maybeSingle()

  if (configError) throw new Error(`No se pudo leer la configuración de playoffs: ${configError.message}`)
  const rawBestOf =
    next === "cuartos"
      ? (config as any)?.best_of_cuartos
      : next === "semifinal"
        ? (config as any)?.best_of_semifinal
        : (config as any)?.best_of_final

  let bestOf = Number(rawBestOf)
  if (!Number.isFinite(bestOf) || bestOf <= 0) {
    bestOf = 1
  }

  const nextMatchups: Array<{ home: string; away: string; index: number }> = []

  const { data: tournament, error: tournamentError } = await adminClient
    .from("tournaments")
    .select("format")
    .eq("id", series.tournament_id)
    .maybeSingle()

  if (tournamentError) throw new Error(`No se pudo leer el formato del torneo: ${tournamentError.message}`)
  const { data: bracketConfig, error: bracketConfigError } = tournament?.format === "juegos_olimpicos"
    ? await adminClient.from("tournament_playoff_config")
      .select("jo_bracket_version").eq("tournament_id", series.tournament_id).maybeSingle()
    : { data: null, error: null }

  if (bracketConfigError) throw new Error(`No se pudo leer la configuración de llaves: ${bracketConfigError.message}`)
  if (tournament?.format === "juegos_olimpicos" && Number(bracketConfig?.jo_bracket_version) === 2) {
    nextMatchups.push(...readyNextRound(list))
  } else if (phase === "semifinal" && list.length === 2) {
    nextMatchups.push(...normalNextMatchups("semifinal", list, existingNextIndices))
  } else if (phase === "cuartos" && next === "semifinal") {
    // Para cuartos podemos tener 2, 3 (con un libre) o 4 series.
    const totalSeries = list.length
    const byIndex = new Map<number, string>()
    for (const s of list) {
      if (s.winner_team_id) {
        byIndex.set(Number(s.series_index), s.winner_team_id)
      }
    }

    if (totalSeries === 2) {
      // Torneo con solo 2 cruces de cuartos: cuando ambas series tienen
      // ganador se arma una única semifinal entre esas dos series.
      const indices = Array.from(byIndex.keys()).sort((a, b) => a - b)
      if (indices.length === 2) {
        const i1 = indices[0]
        const i2 = indices[1]
        const w1 = byIndex.get(i1)!
        const w2 = byIndex.get(i2)!
        if (w1 && w2 && !existingNextIndices.has(1)) {
          nextMatchups.push({ home: w1, away: w2, index: 1 })
        }
      }
    } else if (totalSeries === 3) {
      // Caso especial: 3 series de cuartos + 1 equipo libre (semilla 1).
      // - Semifinal 1: ganador serie 1 vs ganador serie 2 (lado "2-3").
      // - Semifinal 2: semilla 1 (bye) vs ganador serie 3 (lado "1-4/5").

      const w1 = byIndex.get(1)
      const w2 = byIndex.get(2)
      const w3 = byIndex.get(3)

      // Semifinal entre ganadores de series 1 y 2 (no depende de la serie 3).
      if (w1 && w2 && !existingNextIndices.has(1)) {
        nextMatchups.push({ home: w1, away: w2, index: 1 })
      }

      // Para armar la otra semifinal necesitamos conocer al equipo libre (semilla 1).
      if (w3 && !existingNextIndices.has(2)) {
        // Calculamos la tabla de fase regular y tomamos la primera posición
        // como semilla 1 (equipo que quedó "Libre" en cuartos).
        const { data: tournamentRow } = await adminClient
          .from("tournaments")
          .select("category_id")
          .eq("id", series.tournament_id)
          .maybeSingle()

        const categoryId = (tournamentRow as any)?.category_id as string | null

        let topSeedId: string | null = null

        if (categoryId) {
          const { data: teamRows } = await adminClient
            .from("team_categories")
            .select("team_id")
            .eq("category_id", categoryId)

          const teamIds = Array.from(new Set((teamRows ?? []).map((r: any) => r.team_id).filter(Boolean))) as string[]

          const { data: regularMatches } = await adminClient
            .from("matches")
            .select("home_team_id, away_team_id, home_score, away_score, status_reason")
            .eq("tournament_id", series.tournament_id)
            .eq("phase", "fase_regular")
            .eq("status", "finalizado")

          const regular = (regularMatches ?? []) as MatchLite[]
          const standings = computeStandings(teamIds, regular)
          if (standings.length > 0) {
            topSeedId = standings[0]!.teamId
          }
        }

        if (topSeedId) {
          nextMatchups.push({ home: topSeedId, away: w3, index: 2 })
        }
      }
    } else if (totalSeries === 4) {
      nextMatchups.push(...normalNextMatchups("cuartos", list, existingNextIndices))
    } else {
      // Cualquier otro caso (por compatibilidad futura): aplicamos el
      // emparejamiento genérico 1 vs último, 2 vs anteúltimo, etc.,
      // pero solo usando las series que ya tienen ganador.
      const indicesWithWinner = Array.from(byIndex.keys()).sort((a, b) => a - b)
      const half = Math.floor(indicesWithWinner.length / 2)
      for (let i = 0; i < half; i += 1) {
        const left = indicesWithWinner[i]
        const right = indicesWithWinner[indicesWithWinner.length - 1 - i]
        const wLeft = byIndex.get(left)
        const wRight = byIndex.get(right)
        const targetIndex = i + 1
        if (wLeft && wRight && !existingNextIndices.has(targetIndex)) {
          nextMatchups.push({ home: wLeft, away: wRight, index: targetIndex })
        }
      }
    }
  } else {
    // Comportamiento genérico: avanzamos por pareja en cuanto haya
    // dos ganadores que formen un cruce (1 vs último, 2 vs anteúltimo, etc.).
    // No exigimos que TODAS las series de la fase tengan ganador; solo
    // se generan las llaves para las que ya existen ambos equipos.

    const withWinner = list.filter((s) => s.winner_team_id).sort((a, b) => a.series_index - b.series_index)
    const half = Math.floor(withWinner.length / 2)

    for (let i = 0; i < half; i += 1) {
      const left = withWinner[i]!
      const right = withWinner[withWinner.length - 1 - i]!
      const idx = i + 1
      if (existingNextIndices.has(idx)) continue
      const wLeft = left.winner_team_id
      const wRight = right.winner_team_id
      if (!wLeft || !wRight) continue
      nextMatchups.push({ home: wLeft, away: wRight, index: idx })
    }
  }

  const unfinishedNext = (existingNext ?? []).filter((row) =>
    !row.winner_team_id && row.home_team_id !== row.away_team_id)
  let orphanedSeries: typeof unfinishedNext = []
  if (unfinishedNext.length) {
    const { data: nextGames, error: nextGamesError } = await adminClient
      .from("matches")
      .select("playoff_series_id")
      .in("playoff_series_id", unfinishedNext.map((row) => row.id))
    if (nextGamesError) throw new Error(`No se pudieron consultar los partidos siguientes: ${nextGamesError.message}`)
    const seriesWithGames = new Set((nextGames ?? []).map((game) => game.playoff_series_id))
    orphanedSeries = unfinishedNext.filter((row) => !seriesWithGames.has(row.id))
  }

  if (nextMatchups.length === 0 && orphanedSeries.length === 0) return

  let insertedSeries: typeof orphanedSeries = []
  if (nextMatchups.length) {
    const seriesRows = nextMatchups.map((m) => ({
      tournament_id: series.tournament_id,
      phase: next,
      series_index: m.index,
      home_team_id: m.home,
      away_team_id: m.away,
      best_of: bestOf,
      winner_team_id: null,
      tiebreak_applied: null,
      random_winner_team_id: null,
    }))

    const { data, error: insertSeriesError } = await adminClient
      .from("playoff_series")
      .insert(seriesRows)
      .select("id, series_index, home_team_id, away_team_id, best_of, winner_team_id")
      .order("series_index", { ascending: true })

    if (insertSeriesError) throw new Error(`No se pudo crear la siguiente fase: ${insertSeriesError.message}`)
    insertedSeries = data ?? []
  }

  const seriesList = [...insertedSeries, ...orphanedSeries] as Array<{
    id: string
    series_index: number
    home_team_id: string
    away_team_id: string
    best_of: number
  }>

  const matchesToInsert = seriesList.flatMap((s) => {
    const rows: any[] = []
    for (let game = 1; game <= s.best_of; game += 1) {
      const isEven = game % 2 === 0
      const homeTeamId = isEven ? s.away_team_id : s.home_team_id
      const awayTeamId = isEven ? s.home_team_id : s.away_team_id
      rows.push({
        tournament_id: series.tournament_id,
        home_team_id: homeTeamId,
        away_team_id: awayTeamId,
        round: game,
        phase: next,
        status: "programado",
        scheduled_at: null,
        venue_id: null,
        court_id: null,
        home_score: null,
        away_score: null,
        playoff_series_id: s.id,
        series_game_number: game,
      })
    }
    return rows
  })

  if (matchesToInsert.length) {
    const { error: insertMatchesError } = await adminClient.from("matches").insert(matchesToInsert)
    if (insertMatchesError) throw new Error(`No se pudieron crear los partidos de la siguiente fase: ${insertMatchesError.message}`)
  }
}

async function getRemainingMembershipGames(adminClient: SupabaseClient, teamId: string): Promise<number> {
  const { data, error } = await adminClient
    .from("team_memberships")
    .select("remaining_games")
    .eq("team_id", teamId)
    .gt("remaining_games", 0)

  if (error || !data) return 0
  return (data as any[]).reduce((sum, row) => sum + (Number(row.remaining_games) || 0), 0)
}

async function consumeOneMembershipGame(
  adminClient: SupabaseClient,
  teamId: string,
  matchId: string,
): Promise<void> {
  const { data: rows, error } = await adminClient
    .from("team_memberships")
    .select("id, remaining_games")
    .eq("team_id", teamId)
    .gt("remaining_games", 0)
    .order("created_at", { ascending: true })

  if (error || !rows || rows.length === 0) return

  const row = rows[0] as any
  const membershipId = String(row.id)
  const remaining = Number(row.remaining_games) || 0
  if (remaining <= 0) return

  const { error: updateError } = await adminClient
    .from("team_memberships")
    .update({ remaining_games: remaining - 1 })
    .eq("id", membershipId)

  if (updateError) return

  await adminClient
    .from("team_membership_usages")
    .insert({ team_membership_id: membershipId, team_id: teamId, match_id: matchId })
}

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params

    const authHeader = req.headers.get("authorization")
    const match = authHeader?.match(/^Bearer\s+(.+)$/i)
    const accessToken = match?.[1]

    if (!accessToken) {
      return NextResponse.json({ error: "No autorizado" }, { status: 401 })
    }

    const auth = await assertMesaRole(accessToken, id)
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status })
    }

    const body = await req.json().catch(() => null)
    const parsed = updateResultSchema.safeParse(body)

    if (!parsed.success) {
      return NextResponse.json({ error: "Datos inválidos", details: parsed.error.flatten() }, { status: 400 })
    }

    const { data: existing, error: existingError } = await auth.adminClient
      .from("matches")
      .select(
        "id, tournament_id, phase, status, status_reason, home_team_id, away_team_id, home_score, away_score, playoff_series_id, series_game_number, started_at, finished_at",
      )
      .eq("id", id)
      .single()

    if (existingError || !existing) {
      return NextResponse.json({ error: existingError?.message ?? "Partido no encontrado" }, { status: 404 })
    }

    if (existing.status_reason === SERIES_RESOLVED_REASON) {
      return NextResponse.json({ error: "La serie ya se definió: este partido no se juega." }, { status: 409 })
    }
    if (existing.playoff_series_id && existing.status !== "finalizado") {
      const { data: series, error: seriesError } = await auth.adminClient
        .from("playoff_series")
        .select("winner_team_id")
        .eq("id", existing.playoff_series_id)
        .maybeSingle()
      if (seriesError) return NextResponse.json({ error: seriesError.message }, { status: 400 })
      if (series?.winner_team_id) {
        return NextResponse.json({ error: "La serie ya tiene ganador. No se puede jugar otro partido." }, { status: 409 })
      }
    }

    const update: any = {}
    if (parsed.data.status) update.status = parsed.data.status
    if (parsed.data.homeScore !== undefined) update.home_score = parsed.data.homeScore
    if (parsed.data.awayScore !== undefined) update.away_score = parsed.data.awayScore
    if (parsed.data.statusReason !== undefined) update.status_reason = parsed.data.statusReason

    if (Object.keys(update).length === 0) {
      return NextResponse.json({ match: existing })
    }

    const requestedStatus = parsed.data.status
    const nextHomeScore = parsed.data.homeScore
    const nextAwayScore = parsed.data.awayScore
    const statusReason = parsed.data.statusReason ?? existing.status_reason
    const isDoubleNoShow = statusReason === "no_presentacion:both"

    if (isDoubleNoShow && (
      existing.phase !== "fase_regular" ||
      (requestedStatus ?? existing.status) !== "finalizado" ||
      (nextHomeScore ?? existing.home_score) !== 0 ||
      (nextAwayScore ?? existing.away_score) !== 0
    )) {
      return NextResponse.json({
        error: "La doble no presentación requiere un partido de fase regular finalizado 0-0.",
      }, { status: 400 })
    }

    // Para partidos finalizados, el resultado oficial (matches.home_score/away_score)
    // debe coincidir con los puntos sumados por jugador en match_player_stats_planilla.
    // Si existen estadísticas para el partido, priorizamos esos totales por encima
    // del score enviado por la mesa (que puede haberse desincronizado).
    const shouldAlignResultWithPlanillaStats =
      requestedStatus === "finalizado" ||
      (existing.status === "finalizado" &&
        (parsed.data.homeScore !== undefined || parsed.data.awayScore !== undefined || parsed.data.statusReason !== undefined))

    if (shouldAlignResultWithPlanillaStats && !statusReason?.startsWith("no_presentacion:")) {
      const { data: statsRows, error: statsError } = await auth.adminClient
        .from("match_player_stats_planilla")
        .select("team_id, points")
        .eq("match_id", id)

      if (!statsError && Array.isArray(statsRows) && statsRows.length > 0) {
        let homePts = 0
        let awayPts = 0
        for (const row of statsRows as any[]) {
          const teamId = String(row.team_id)
          const pts = typeof row.points === "number" ? row.points : 0
          if (teamId === String(existing.home_team_id)) homePts += pts
          if (teamId === String(existing.away_team_id)) awayPts += pts
        }

        update.home_score = homePts
        update.away_score = awayPts
      }
    }

    if (auth.role !== "admin") {
      if (requestedStatus === "en_juego") {
        // Antes solo el árbitro podía iniciar el partido. Ahora también lo puede
        // hacer el oficial de mesa asignado, para no depender de un árbitro.
        const neededRole = auth.role === "arbitro" ? "arbitro" : "oficial_mesa"
        const ok = await assertAssignedToMatch(auth.adminClient, id, auth.callerId, neededRole)
        if (!ok.ok) {
          return NextResponse.json({ error: ok.error }, { status: ok.status })
        }
      } else if (
        requestedStatus === "finalizado" ||
        requestedStatus === "suspendido" ||
        requestedStatus === "demorado" ||
        nextHomeScore != null ||
        nextAwayScore != null
      ) {
        const okMesa = await assertAssignedToMatch(auth.adminClient, id, auth.callerId, "oficial_mesa")
        if (!okMesa.ok) {
          return NextResponse.json({ error: okMesa.error }, { status: okMesa.status })
        }
      }
    }

    // Si se está marcando como finalizado, registramos hora de finalización si aún no existe.
    if (requestedStatus === "finalizado" && !existing.finished_at) {
      update.finished_at = new Date().toISOString()
    }

    // Al iniciar el partido (en_juego), registramos hora de inicio y seteamos
    // marcadores en 0 si aún no tenían valor.
    if (requestedStatus === "en_juego") {
      if (!existing.started_at) {
        update.started_at = new Date().toISOString()
      }
      if (existing.home_score == null) update.home_score = 0
      if (existing.away_score == null) update.away_score = 0
    }

    const { data: updated, error: updateError } = await auth.adminClient
      .from("matches")
      .update(update)
      .eq("id", id)
      .select(
        "id, tournament_id, phase, status, home_team_id, away_team_id, home_score, away_score, playoff_series_id, series_game_number, started_at, finished_at",
      )
      .single()

    if (updateError || !updated) {
      return NextResponse.json({ error: updateError?.message ?? "No se pudo actualizar" }, { status: 400 })
    }

    const justFinalized = requestedStatus === "finalizado" && existing.status !== "finalizado"

    if (justFinalized && !isDoubleNoShow) {
      const homeId = String((updated as any).home_team_id ?? "")
      const awayId = String((updated as any).away_team_id ?? "")

      if (homeId) {
        const remaining = await getRemainingMembershipGames(auth.adminClient, homeId)
        if (remaining > 0) {
          await consumeOneMembershipGame(auth.adminClient, homeId, id)
        }
      }

      if (awayId) {
        const remaining = await getRemainingMembershipGames(auth.adminClient, awayId)
        if (remaining > 0) {
          await consumeOneMembershipGame(auth.adminClient, awayId, id)
        }
      }
    }

    if (auth.role === "admin" || auth.role === "oficial_mesa") {
      await resolveSeriesAndMaybeAdvance(auth.adminClient, updated as any)
    }

    return NextResponse.json({ match: updated })
  } catch (e) {
    const message = e instanceof Error ? e.message : "Error interno"
    console.error("PATCH /api/mesa/matches/[id] failed:", e)
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
