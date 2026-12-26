"use client"

import { Fragment, useMemo, useState } from "react"
import { HistoryEventBadge } from "@/components/history-event-badge"
import { Input } from "@/components/ui/input"
import { filterPlayerHistory } from "@/lib/planilla-history-filter"
import { periodHistoryEntries, periodMarkerTitle, type PeriodMarker } from "@/lib/planilla-period-markers"

export type PublicMatchEvent = {
  id: string
  type: string
  period: number
  gameTime: string
  timestamp: string
  playerId?: string
  victimPlayerId?: string
  teamId?: string
  teamName?: string
  playerName?: string
  points?: number | null
  shotType?: number | null
  made?: boolean | null
  teamColor?: string | null
  jerseyNumber?: number | null
  foulType?: string | null
  reboundType?: string | null
  victimPlayerName?: string | null
  victimJerseyNumber?: number | null
}

type Props = {
  events: PublicMatchEvent[]
  markers: PeriodMarker[]
  homeTeamId?: string | null
  homeTeamName: string
  homeColor?: string | null
  awayTeamName: string
  awayColor?: string | null
  players: { id: string; firstName: string; lastName: string }[]
}

function title(ev: PublicMatchEvent): string {
  switch (ev.type) {
    case "points": return ev.points ? `+${ev.points}` : "Puntos"
    case "shot":
      if (ev.shotType === 2) return ev.made ? "Doble anotado" : "Doble fallado"
      if (ev.shotType === 3) return ev.made ? "Triple anotado" : "Triple fallado"
      return ev.made ? "Lanzamiento anotado" : "Lanzamiento fallado"
    case "free_throw": return ev.made ? "Libre anotado" : "Libre fallado"
    case "rebound": return `Rebote ${ev.reboundType === "offensive" ? "ofensivo" : "defensivo"}`
    case "assist": return "Asistencia"
    case "turnover": return "Pérdida de balón"
    case "steal": return "Recuperación"
    case "block": return "Tapa"
    case "foul":
      if (ev.foulType === "technical") return "Falta técnica cometida"
      if (ev.foulType === "unsportsmanlike") return "Antideportiva cometida"
      if (ev.foulType === "disqualifying") return "Falta descalificante cometida"
      return ev.foulType === "fight" ? "Reyerta" : "Falta personal cometida"
    case "timeout": return "Tiempo muerto"
    default: return "Acción"
  }
}

function person(ev: PublicMatchEvent): string {
  if (ev.type === "foul" && ev.playerId?.startsWith("bench-")) return "Banca"
  if (ev.type === "foul" && ev.playerId?.startsWith("tech-")) return "Técnico"
  if (ev.type === "foul" && ev.playerId?.startsWith("assist-")) return "Asistente"
  return ev.playerName ? `${ev.jerseyNumber != null ? `#${ev.jerseyNumber} ` : ""}${ev.playerName}` : ""
}

function HistoryRow({ type, color, label, detail, made }: {
  type: Parameters<typeof HistoryEventBadge>[0]["type"]
  color: string
  label: string
  detail: string
  made?: boolean | null
}) {
  return (
    <div className="flex items-start gap-2 rounded-md border px-3 py-2">
      <HistoryEventBadge type={type} color={color} made={made} />
      <div className="min-w-0 self-center">
        <div className="text-sm font-semibold">{label}</div>
        <div className="text-xs text-muted-foreground break-words">{detail}</div>
      </div>
    </div>
  )
}

export function PublicMatchHistory({ events, markers, homeTeamId, homeTeamName, homeColor, awayTeamName, awayColor, players }: Props) {
  const [search, setSearch] = useState("")
  const entries = useMemo(() => {
    const knownPlayers = new Map(players.map((player) => [player.id, player]))
    for (const event of events) {
      for (const [id, name] of [[event.playerId, event.playerName], [event.victimPlayerId, event.victimPlayerName]]) {
        if (!id || !name || knownPlayers.has(id)) continue
        const [lastName, ...firstNames] = name.split(",")
        knownPlayers.set(id, { id, firstName: firstNames.join(",").trim(), lastName: lastName.trim() })
      }
    }
    const indexedEvents = events.map((event) => ({
      ...event,
      playerId: event.playerId ?? null,
      teamId: event.teamId ?? "",
      timestamp: new Date(event.timestamp),
      original: event,
    }))
    const filtered = filterPlayerHistory(indexedEvents, [...knownPlayers.values()], search)
    return periodHistoryEntries(
      filtered,
      markers,
      Boolean(search.trim()),
    ).reverse()
  }, [events, markers, players, search])

  const playerDetail = (ev: PublicMatchEvent, teamName: string, name = person(ev)) => {
    const period = ev.period <= 4 ? `Período ${ev.period}` : `Prórroga ${ev.period - 4}`
    return `${ev.gameTime} | ${markers.some((marker) => marker.period === ev.period) ? "" : `${period} | `}${teamName}${name ? ` | ${name}` : ""}`
  }

  return (
    <div className="space-y-3">
      <div>
        <label htmlFor="public-history-search" className="mb-1 block text-xs font-medium">
          Buscar por nombre o apellido
        </label>
        <Input
          id="public-history-search"
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Nombre o apellido del jugador"
          className="h-11"
        />
      </div>
      {entries.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {search.trim() ? "No hay jugadas para ese nombre o apellido." : "Todavía no hay eventos registrados."}
        </p>
      ) : (
        <div className="space-y-2">
          {entries.map((entry) => {
            if (entry.kind === "marker") {
              const marker = entry.marker
              return (
                <div key={`period-${marker.period}-${marker.kind}`}
                  className={`rounded-md px-3 py-2 text-center text-sm font-semibold tracking-wide text-white ${marker.kind === "start" ? "bg-emerald-700" : "bg-slate-600"}`}>
                  {periodMarkerTitle(marker)}
                </div>
              )
            }
            const ev = entry.event.original
            if (ev.type === "substitution_out") return null
            const isHome = ev.teamId === homeTeamId
            const teamName = ev.teamName ?? (isHome ? homeTeamName : awayTeamName)
            const color = ev.teamColor ?? (isHome ? homeColor : awayColor) ?? "#1e3659"
            const opponentName = isHome ? awayTeamName : homeTeamName
            const opponentColor = (isHome ? awayColor : homeColor) ?? "#1e3659"
            const victim = ev.victimPlayerName
              ? `${ev.victimJerseyNumber != null ? `#${ev.victimJerseyNumber} ` : ""}${ev.victimPlayerName}`
              : null

            if (ev.type === "substitution_in") {
              const out = events.find((other) => other.type === "substitution_out" &&
                other.teamId === ev.teamId && other.period === ev.period && other.gameTime === ev.gameTime &&
                Math.abs(Date.parse(other.timestamp) - Date.parse(ev.timestamp)) < 2000)
              return (
                <Fragment key={ev.id}>
                  <HistoryRow type="substitution_in" color={color} label="Sustitución entra"
                    detail={playerDetail(ev, teamName)} />
                  {out && <HistoryRow type="substitution_out" color={color} label="Sustitución sale"
                    detail={playerDetail(out, teamName)} />}
                </Fragment>
              )
            }
            if ((ev.type === "foul" || ev.type === "block") && victim) {
              return (
                <Fragment key={ev.id}>
                  <HistoryRow type={ev.type === "foul" ? "foul_received" : "block_received"}
                    color={opponentColor} label={ev.type === "foul" ? "Falta recibida" : "Tapa recibida"}
                    detail={playerDetail(ev, opponentName, victim)} />
                  <HistoryRow type={ev.type} color={color} label={title(ev)} detail={playerDetail(ev, teamName)} />
                </Fragment>
              )
            }
            return (
              <HistoryRow key={ev.id} type={ev.type as Parameters<typeof HistoryEventBadge>[0]["type"]}
                color={color} made={ev.made} label={title(ev)} detail={playerDetail(ev, teamName)} />
            )
          })}
        </div>
      )}
    </div>
  )
}
