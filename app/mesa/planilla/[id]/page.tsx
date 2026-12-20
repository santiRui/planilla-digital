"use client"

import { useState, useEffect, useCallback, useMemo, useRef, Fragment } from "react"
import { useParams, useRouter, useSearchParams } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Checkbox } from "@/components/ui/checkbox"
import { Textarea } from "@/components/ui/textarea"
import { useAppStore } from "@/lib/store"
import { eventsToBackUp } from "@/lib/planilla-local-backup"
import { filterPlayerHistory } from "@/lib/planilla-history-filter"
import { mergePeriodMarkers, periodHistoryEntries, periodMarkerTitle, recordPeriodMarker, type PeriodMarker } from "@/lib/planilla-period-markers"
import { parsePendingJerseys, queueJerseyChange, queueJerseyCorrections, withPendingJerseys, type PendingJerseyChange } from "@/lib/planilla-jersey-queue"
import { jerseyConflicts } from "@/lib/preplanilla-jerseys"
import { pendingEventBatches } from "@/lib/planilla-event-sync"
import { coachEjectedByTechnicals, isStaffActorId } from "@/lib/mesa-foul-rules"
import {
  ArrowLeft,
  Undo2,
  Play,
  Pause,
  RotateCcw,
  ChevronRight,
  Wifi,
  WifiOff,
  CheckCircle,
  Loader2,
  AlertTriangle,
  Check,
  X as XIcon,
  Hand,
  Shield,
  Timer,
  ArrowUpRight,
  ArrowDownRight,
  MoveRight,
} from "lucide-react"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import type { Player, MatchEvent } from "@/lib/types"
import { createSupabaseBrowserClient } from "@/lib/supabase/browser"

type SyncStatus = "synced" | "pending" | "syncing" | "error"

type HistoryBadgeType = MatchEvent["type"] | "foul_received" | "block_received"

function HistoryShotIcon({ scored, color }: { scored: boolean; color: string }) {
  return (
    <svg className="size-10" viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M42 6v34M21 20h21M23 22l3 15h11l3-15M27 24l2 10m7-10-2 10" />
      {scored ? (
        <>
          <path d="M6 12c8-8 18-7 23 1m-4-2 4 2-1-5" opacity=".75" />
          <circle cx="31" cy="28" r="6" fill={color} />
          <path d="M25 28h12M31 22v12M29 39v3m5-3v3" />
        </>
      ) : (
        <>
          <path d="M8 6c8-4 16 0 18 8" opacity=".65" />
          <circle cx="12" cy="14" r="6" fill={color} />
          <path d="M6 14h12M12 8v12M20 16l-3 4m4 2-4 1M15 24l-8 9m0 0 6-1m-6 1 1-6" />
        </>
      )}
    </svg>
  )
}

function HistoryPossessionIcon({ recovered, color }: { recovered: boolean; color: string }) {
  return recovered ? (
    <svg className="size-10" viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 38c-4-9-2-18 6-24L25 5c3-2 5 1 3 4l-5 7h15a3 3 0 0 1 0 6H27h14a3 3 0 0 1 0 6H27h12a3 3 0 0 1 0 6H26h8a3 3 0 0 1 0 6H19c-5 0-10-1-13-2z" />
    </svg>
  ) : (
    <svg className="size-10" viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 27l4 15 8-16 5 16 8-19M25 18l4-3" />
      <circle cx="36" cy="11" r="7" fill={color} />
      <path d="M30 8c4 1 7 4 10 8M34 5c2 4 2 8 0 13M29 13c6-3 9-3 14-1" />
    </svg>
  )
}

function HistoryFoulIcon({ received }: { received: boolean }) {
  return received ? (
    <svg className="size-10" viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M15 8l6 4h6l6-4 9 8-5 8-4-2v18H15V22l-4 2-5-8zM21 12c0 4 6 4 6 0" />
      <path d="M3 26l8 3M3 33l8-1m-5 8 7-4" />
    </svg>
  ) : (
    <span className="relative block size-10">
      <Hand className="absolute bottom-0 left-0 size-8 rotate-45" strokeWidth={2} />
      <svg className="absolute right-0 top-0 size-5" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
        <path d="m7 7 2-5m4 8 5-2m-8 5 4 5" />
      </svg>
    </span>
  )
}

function HistoryReboundIcon({ color }: { color: string }) {
  return (
    <svg className="size-10" viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M41 5v26M21 15h20M24 16l2 10h12l2-10" />
      <path d="M25 18l12 8m2-8-12 8m3-9 1 9m4-9-1 9" strokeWidth="1.5" />
      <circle cx="21" cy="25" r="6" fill={color} />
      <path d="M15 25h12M21 19v12" />
    </svg>
  )
}

function HistoryEventBadge({ type, color, made }: {
  type: HistoryBadgeType
  color: string
  made?: boolean
}) {
  const isShot = type === "points" || type === "shot" || type === "free_throw"
  let icon: React.ReactNode
  if (isShot) icon = <HistoryShotIcon scored={type === "points" || !!made} color={color} />
  else if (type === "rebound") icon = <HistoryReboundIcon color={color} />
  else if (type === "foul" || type === "foul_received") icon = <HistoryFoulIcon received={type === "foul_received"} />
  else if (type === "turnover" || type === "steal") icon = <HistoryPossessionIcon recovered={type === "steal"} color={color} />
  else if (type === "block" || type === "block_received") icon = <Shield className="size-5" strokeWidth={2} />
  else if (type === "substitution_in") icon = <ArrowUpRight className="size-5" strokeWidth={2.5} />
  else if (type === "substitution_out") icon = <ArrowDownRight className="size-5" strokeWidth={2.5} />
  else if (type === "timeout") icon = <Timer className="size-5" strokeWidth={2} />
  else if (type === "assist") icon = <MoveRight className="size-5" strokeWidth={2} />
  else icon = <Hand className="size-5" strokeWidth={2} />

  const detail = type === "block" ? <ArrowUpRight className="size-3" strokeWidth={3} />
    : type === "block_received" ? <ArrowDownRight className="size-3" strokeWidth={3} />
      : null

  return (
    <span aria-hidden="true" className="relative mt-0.5 flex size-11 shrink-0 items-center justify-center rounded-xl text-white" style={{ backgroundColor: color }}>
      {icon}
      {detail && <span className="absolute -bottom-1 -right-1 flex size-4 items-center justify-center rounded-full border border-current bg-background text-foreground">{detail}</span>}
    </span>
  )
}

type DbMatchRow = {
  id: string
  homeTeamId: string
  awayTeamId: string
  status: "programado" | "en_juego" | "finalizado"
  homeScore: number | null
  awayScore: number | null
}

type DbTeamRow = {
  id: string
  name: string
  primaryColor: string
}

// Tipos auxiliares para filas de Supabase
type MatchRow = {
  id: string
  home_team_id: string
  away_team_id: string
  status: "programado" | "en_juego" | "finalizado"
  home_score: number | null
  away_score: number | null
}

type TeamRow = {
  id: string
  name: string
  primary_color: string | null
}

type PersistedMatchState = {
  savedAt?: string
  homeScore: number
  awayScore: number
  period: number
  gameTime: number
  isRunning: boolean
  selectedTeam: "home" | "away"
  selectedPlayerId: string | null
  pendingReboundTeamId: string | null
  pendingPersonalFoul: {
    committerId: string
    committerTeamSide: "home" | "away"
    targetTeamSide: "home" | "away"
  } | null
  pendingBlock: {
    blockerId: string
    blockerTeamSide: "home" | "away"
    targetTeamSide: "home" | "away"
  } | null
  pendingTurnover: {
    loserId: string
    loserTeamSide: "home" | "away"
    targetTeamSide: "home" | "away"
  } | null
  pendingAssistTeamId: string | null
  pendingAssistScorerId: string | null
  pendingFreeThrow: {
    playerId: string
    teamId: string
    teamSide: "home" | "away"
    total: 1 | 2 | 3
    current: number
  } | null
  lastScoreFlash: { teamSide: "home" | "away"; points: 2 | 3 } | null
  localEvents: MatchEvent[]
  periodMarkers?: PeriodMarker[]
  mainTab: "cancha" | "historial" | "otros" | "configuracion" | "estadisticas"
  onCourtPlayers: { home: string[]; away: string[] }
  timeoutDialogTeamSide: "home" | "away" | null
  timeoutTeamSide: "home" | "away" | null
  timeoutCountdown: number | null
  timeoutMinimized: boolean
  homeColorOverride: string | null
  awayColorOverride: string | null
  showClockEditor: boolean
  flipSides?: boolean
  pendingEventIds: string[]
  pendingDeleteEventIds: string[]
  // Segundos acumulados de juego por jugador (solo cuando está en cancha y el reloj corre)
  playerSeconds?: Record<string, number>
}

export default function PlanillaPage() {
  const params = useParams()
  const router = useRouter()
  const searchParams = useSearchParams()
  const matchId = params.id as string
  const resumeFromServer = searchParams.get("resume") === "1"

  const supabase = useMemo(() => createSupabaseBrowserClient(), [])

  const [assignmentRole, setAssignmentRole] = useState<"arbitro" | "oficial_mesa" | null>(null)
  const [accessError, setAccessError] = useState<string | null>(null)

  const newEventId = () => {
    try {
      if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID()
    } catch {
      // En HTTP local, randomUUID puede no estar disponible.
    }
    const bytes = new Uint8Array(16)
    if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
      crypto.getRandomValues(bytes)
    } else {
      for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256)
    }
    bytes[6] = (bytes[6]! & 0x0f) | 0x40
    bytes[8] = (bytes[8]! & 0x3f) | 0x80
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
  }

  const { matches, teams, players, updateMatch, addMatchEvent: addStoreMatchEvent, removeLastMatchEvent: removeStoreLastMatchEvent } = useAppStore()

  const storeMatch = matches.find((m) => m.id === matchId)
  // Los partidos reales ya guardan jugadas en localEvents y Supabase. Duplicarlas en
  // el store persistido puede agotar localStorage y cortar el handler antes de cerrar diálogos.
  const addMatchEvent = useCallback((event: MatchEvent) => {
    if (!storeMatch) return
    try {
      addStoreMatchEvent(event)
    } catch (error) {
      console.warn("[planilla] No se pudo guardar el evento del partido de prueba en el store", error)
    }
  }, [storeMatch, addStoreMatchEvent])
  const removeLastMatchEvent = useCallback((id: string) => {
    if (!storeMatch) return
    try {
      removeStoreLastMatchEvent(id)
    } catch (error) {
      console.warn("[planilla] No se pudo actualizar el store del partido de prueba", error)
    }
  }, [storeMatch, removeStoreLastMatchEvent])
  const storeHomeTeam = teams.find((t) => t.id === storeMatch?.homeTeamId)
  const storeAwayTeam = teams.find((t) => t.id === storeMatch?.awayTeamId)
  const storeHomePlayers = useMemo(() => players.filter((p) => p.teamId === storeMatch?.homeTeamId), [players, storeMatch?.homeTeamId])
  const storeAwayPlayers = useMemo(() => players.filter((p) => p.teamId === storeMatch?.awayTeamId), [players, storeMatch?.awayTeamId])

  const [dbLoading, setDbLoading] = useState(false)
  const [dbError, setDbError] = useState<string | null>(null)
  const [dbMatch, setDbMatch] = useState<DbMatchRow | null>(null)
  const [dbHomeTeam, setDbHomeTeam] = useState<DbTeamRow | null>(null)
  const [dbAwayTeam, setDbAwayTeam] = useState<DbTeamRow | null>(null)
  const [dbHomePlayers, setDbHomePlayers] = useState<Player[]>([])
  const [dbAwayPlayers, setDbAwayPlayers] = useState<Player[]>([])
  const [signedUnderProtest, setSignedUnderProtest] = useState(false)
  const [observations, setObservations] = useState("")
  const [endError, setEndError] = useState<string | null>(null)
  const [ending, setEnding] = useState(false)
  const [captainHomeId, setCaptainHomeId] = useState<string | null>(null)
  const [captainAwayId, setCaptainAwayId] = useState<string | null>(null)

  // Para evitar registrar múltiples veces la hora de inicio desde la mesa en esta sesión
  const [startRegisteredFromMesa, setStartRegisteredFromMesa] = useState(false)

  const [remotePrePlanillaData, setRemotePrePlanillaData] = useState<any>(null)
  const [livePrePlanillaData, setLivePrePlanillaData] = useState<any>(null)
  const [pendingJerseyChanges, setPendingJerseyChanges] = useState<PendingJerseyChange[]>(() => {
    if (typeof window === "undefined") return []
    try {
      return parsePendingJerseys(window.localStorage.getItem(`planilla-pending-jerseys:${matchId}`))
    } catch {
      return []
    }
  })
  const jerseySyncRef = useRef(false)
  const [jerseySyncing, setJerseySyncing] = useState(false)
  const [jerseySyncError, setJerseySyncError] = useState<string | null>(null)
  const [jerseyAutoBlocked, setJerseyAutoBlocked] = useState(false)
  const [prePlanillaReady, setPrePlanillaReady] = useState(false)
  // Mantener estable la selección evita volver a cargar staff en cada segundo del reloj.
  const localPrePlanillaData = useMemo(() => {
    if (resumeFromServer) return null
    if (typeof window === "undefined") return null
    try {
      const raw = window.localStorage.getItem(`preplanilla:${matchId}`)
      return raw ? JSON.parse(raw) : null
    } catch {
      return null
    }
  }, [matchId, resumeFromServer])
  const confirmedPrePlanillaData = livePrePlanillaData ?? remotePrePlanillaData ?? localPrePlanillaData
  const prePlanillaData = useMemo(() => withPendingJerseys(confirmedPrePlanillaData, pendingJerseyChanges),
    [confirmedPrePlanillaData, pendingJerseyChanges])
  // Un dorsal provisional no debe volver a cargar el acta ni pisar jugadas locales.
  const prePlanillaDataRef = useRef(prePlanillaData)
  prePlanillaDataRef.current = prePlanillaData

  useEffect(() => {
    if (storeMatch) {
      setPrePlanillaReady(true)
      return
    }
    if (localPrePlanillaData) setPrePlanillaReady(true)
    let cancelled = false
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 15000)
    const loadPrePlanilla = async () => {
      try {
        const { data } = await supabase.auth.getSession()
        const token = data.session?.access_token
        if (!token) throw new Error("Iniciá sesión nuevamente para cargar la planilla.")
        const res = await fetch(`/api/mesa/matches/${matchId}/preplanilla`, {
          headers: { authorization: `Bearer ${token}` },
          signal: controller.signal,
        })
        if (res.status === 404) {
          if (resumeFromServer) throw new Error("No hay una preplanilla guardada para continuar el acta.")
          return
        }
        if (!res.ok) throw new Error("No se pudo recuperar la preplanilla del partido.")
        const json = await res.json()
        if (!json?.homeState || !json?.awayState) throw new Error("La preplanilla guardada está incompleta.")
        if (!cancelled) setRemotePrePlanillaData({ home: json.homeState, away: json.awayState })
      } catch (error) {
        if (!cancelled && !localPrePlanillaData) setDbError(controller.signal.aborted
          ? "La conexión tardó demasiado al cargar la preplanilla. Actualizá la página para reintentar."
          : error instanceof Error ? error.message : "No se pudo cargar la preplanilla.")
      } finally {
        clearTimeout(timer)
        if (!cancelled) setPrePlanillaReady(true)
      }
    }
    void loadPrePlanilla()
    return () => { cancelled = true; controller.abort(); clearTimeout(timer) }
  }, [localPrePlanillaData, storeMatch, supabase, matchId, resumeFromServer])

  // Función para obtener el staff seleccionado de la pre planilla
  const getSelectedStaff = () => {
    if (!prePlanillaData) return { homeStaff: [], awayStaff: [] }
    
    // Aquí deberíamos cargar los datos del staff de la base de datos
    // y filtrar según los IDs seleccionados en la pre planilla
    return { 
      homeStaff: prePlanillaData.home.staffIds || [],
      awayStaff: prePlanillaData.away.staffIds || [],
    }
  }

  // Cargar capitán de cada equipo desde la pre planilla, si existe
  useEffect(() => {
    if (!prePlanillaData) return

    const homeCaptain = prePlanillaData.home?.captainId ?? null
    const awayCaptain = prePlanillaData.away?.captainId ?? null

    setCaptainHomeId(typeof homeCaptain === "string" ? homeCaptain : null)
    setCaptainAwayId(typeof awayCaptain === "string" ? awayCaptain : null)
  }, [prePlanillaData])

  // Cargar datos del staff de la base de datos
  const [staffData, setStaffData] = useState<Record<string, any>>({})

  useEffect(() => {
    const run = async () => {
      const { data: sessionData } = await supabase.auth.getSession()
      const session = sessionData.session
      const user = session?.user
      if (!user || !session?.access_token) {
        setAssignmentRole(null)
        return
      }

      setAuthToken(session.access_token)

      const { data: assignments, error: assignmentError } = await supabase
        .from("match_official_assignments")
        .select("role")
        .eq("match_id", matchId)
        .eq("user_id", user.id)
 

      if (assignmentError) {
        setAssignmentRole(null)
        return
      }

      const rows = (assignments ?? []) as any[]
      const roles = rows
        .map((r) => r?.role)
        .filter((r) => r === "arbitro" || r === "oficial_mesa") as ("arbitro" | "oficial_mesa")[]

      const role = roles.includes("oficial_mesa") ? "oficial_mesa" : roles.includes("arbitro") ? "arbitro" : null
      setAssignmentRole(role)
    }

    run()
  }, [supabase, matchId])

  useEffect(() => {
    // Bloquear acceso a la planilla digital si el usuario está asignado como árbitro en ESTE partido.
    if (assignmentRole === "arbitro") {
      setAccessError("No tenés permisos: tu rol en este partido es de Árbitro.")
      router.replace("/mesa")
    }
  }, [assignmentRole, router])

  useEffect(() => {
    const run = async () => {
      if (storeMatch) return
      setDbLoading(true)
      setDbError(null)

      const { data: matchRow, error: matchError } = await supabase
        .from("matches")
        .select("id, home_team_id, away_team_id, status, home_score, away_score")
        .eq("id", matchId)
        .maybeSingle<MatchRow>()

      if (matchError || !matchRow) {
        setDbError(matchError?.message ?? "Partido no encontrado")
        setDbLoading(false)
        return
      }

      const mappedMatch: DbMatchRow = {
        id: matchRow.id,
        homeTeamId: matchRow.home_team_id,
        awayTeamId: matchRow.away_team_id,
        status: matchRow.status,
        homeScore: matchRow.home_score,
        awayScore: matchRow.away_score,
      }
      setDbMatch(mappedMatch)

      const [homeTeamRes, awayTeamRes, playersRes] = await Promise.all([
        supabase
          .from("teams")
          .select("id, name, primary_color")
          .eq("id", mappedMatch.homeTeamId)
          .maybeSingle<TeamRow>(),
        supabase
          .from("teams")
          .select("id, name, primary_color")
          .eq("id", mappedMatch.awayTeamId)
          .maybeSingle<TeamRow>(),
        supabase
          .from("players")
          .select("id, team_id, first_name, last_name, jersey_number, is_federated, federated_category, photo_url")
          .in("team_id", [mappedMatch.homeTeamId, mappedMatch.awayTeamId]),
      ])

      if (homeTeamRes.error) setDbError((prev) => prev ?? homeTeamRes.error.message)
      if (awayTeamRes.error) setDbError((prev) => prev ?? awayTeamRes.error.message)
      if (playersRes.error) setDbError((prev) => prev ?? playersRes.error.message)

      const nextHomeTeam = homeTeamRes.data
        ? ({
            id: homeTeamRes.data.id,
            name: homeTeamRes.data.name,
            primaryColor: homeTeamRes.data.primary_color ?? "#666",
          } satisfies DbTeamRow)
        : null

      const nextAwayTeam = awayTeamRes.data
        ? ({
            id: awayTeamRes.data.id,
            name: awayTeamRes.data.name,
            primaryColor: awayTeamRes.data.primary_color ?? "#666",
          } satisfies DbTeamRow)
        : null

      setDbHomeTeam(nextHomeTeam)
      setDbAwayTeam(nextAwayTeam)

      const allPlayers = (playersRes.data ?? []).map((p: any) => {
        const mapped: Player = {
          id: p.id,
          teamId: p.team_id,
          firstName: p.first_name,
          lastName: p.last_name,
          dni: "",
          birthDate: new Date(),
          jerseyNumber: p.jersey_number,
          height: undefined,
          isFederated: Boolean(p.is_federated),
          federatedCategory: p.federated_category === "mayores" ? "primera"
            : p.federated_category === "intermedia" ? "segunda"
            : p.federated_category ?? null,
          photoUrl: p.photo_url ?? undefined,
        }
        return mapped
      })

      setDbHomePlayers(allPlayers.filter((p) => p.teamId === mappedMatch.homeTeamId))
      setDbAwayPlayers(allPlayers.filter((p) => p.teamId === mappedMatch.awayTeamId))

      setDbLoading(false)
    }

    run()
  }, [storeMatch, supabase, matchId])

  const match = storeMatch ??
    (dbMatch
      ? ({
          id: dbMatch.id,
          categoryId: "",
          homeTeamId: dbMatch.homeTeamId,
          awayTeamId: dbMatch.awayTeamId,
          round: 1,
          phase: "fase_regular",
          status: dbMatch.status,
          refereeIds: [],
          tableOfficialIds: [],
          homeScore: dbMatch.homeScore ?? undefined,
          awayScore: dbMatch.awayScore ?? undefined,
        } as any)
      : undefined)

  const homeTeam = storeHomeTeam ?? (dbHomeTeam as any)
  const awayTeam = storeAwayTeam ?? (dbAwayTeam as any)
  
  // Jugadores disponibles para el partido (titulares + banco) según pre planilla,
  // aplicando también los dorsales modificados (jerseyByPlayerId) de la pre planilla.
  const homePlayers = useMemo(() => {
    const allPlayers = storeMatch ? storeHomePlayers : dbHomePlayers

    // Si no hay pre planilla o no hay selección de jugadores, usar todos los jugadores del equipo
    if (!prePlanillaData || !prePlanillaData.home?.selectedPlayerIds?.length) {
      const overrides = prePlanillaData?.home?.jerseyByPlayerId ?? {}
      return allPlayers.map((player) =>
        overrides[player.id] !== undefined && overrides[player.id] !== null
          ? { ...player, jerseyNumber: overrides[player.id] }
          : player,
      )
    }

    const overrides = prePlanillaData.home.jerseyByPlayerId ?? {}

    return allPlayers
      .filter((player) => prePlanillaData.home.selectedPlayerIds.includes(player.id))
      .map((player) =>
        overrides[player.id] !== undefined && overrides[player.id] !== null
          ? { ...player, jerseyNumber: overrides[player.id] }
          : player,
      )
  }, [storeMatch, storeHomePlayers, dbHomePlayers, prePlanillaData])

  const awayPlayers = useMemo(() => {
    const allPlayers = storeMatch ? storeAwayPlayers : dbAwayPlayers

    if (!prePlanillaData || !prePlanillaData.away?.selectedPlayerIds?.length) {
      const overrides = prePlanillaData?.away?.jerseyByPlayerId ?? {}
      return allPlayers.map((player) =>
        overrides[player.id] !== undefined && overrides[player.id] !== null
          ? { ...player, jerseyNumber: overrides[player.id] }
          : player,
      )
    }

    const overrides = prePlanillaData.away.jerseyByPlayerId ?? {}

    return allPlayers
      .filter((player) => prePlanillaData.away.selectedPlayerIds.includes(player.id))
      .map((player) =>
        overrides[player.id] !== undefined && overrides[player.id] !== null
          ? { ...player, jerseyNumber: overrides[player.id] }
          : player,
      )
  }, [storeMatch, storeAwayPlayers, dbAwayPlayers, prePlanillaData])

  const [homeScore, setHomeScore] = useState(0)
  const [awayScore, setAwayScore] = useState(0)
  const [localRestoreDone, setLocalRestoreDone] = useState(false)
  const [actaReady, setActaReady] = useState(false)
  const localStateRef = useRef<PersistedMatchState | null>(null)
  const [period, setPeriod] = useState(1)
  const [gameTime, setGameTime] = useState(() => {
    if (typeof window === "undefined") return 10 * 60
    try {
      const raw = window.localStorage.getItem(`planilla-state:${matchId}`)
      if (!raw) return 10 * 60
      const data = JSON.parse(raw) as Partial<PersistedMatchState>
      return typeof data.gameTime === "number" ? data.gameTime : 10 * 60
    } catch {
      return 10 * 60
    }
  }) // in seconds
  const [isRunning, setIsRunning] = useState(false)
  const [selectedTeam, setSelectedTeam] = useState<"home" | "away">("home")
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(null)
  const [pendingReboundTeamId, setPendingReboundTeamId] = useState<string | null>(null)
  // Falta con víctima: selección pendiente del jugador que la recibe (ya sabemos quién la comete y el tipo)
  const [pendingPersonalFoul, setPendingPersonalFoul] = useState<
    {
      committerId: string
      committerTeamSide: "home" | "away"
      targetTeamSide: "home" | "away"
      foulType: MatchEvent["foulType"]
    } | null
  >(null)
  // Tapa: selección pendiente del jugador rival que recibe la tapa
  const [pendingBlock, setPendingBlock] = useState<
    { blockerId: string; blockerTeamSide: "home" | "away"; targetTeamSide: "home" | "away" } | null
  >(null)
  // Pérdida/Recuperación: jugador que pierde la pelota y rival que recupera (opcional)
  const [pendingTurnover, setPendingTurnover] = useState<
    { loserId: string; loserTeamSide: "home" | "away"; targetTeamSide: "home" | "away" } | null
  >(null)
  const [pendingAssistTeamId, setPendingAssistTeamId] = useState<string | null>(null)
  const [pendingAssistScorerId, setPendingAssistScorerId] = useState<string | null>(null)
  const [pendingFreeThrow, setPendingFreeThrow] = useState<
    { playerId: string; teamId: string; teamSide: "home" | "away"; total: 1 | 2 | 3; current: number } | null
  >(null)
  const [lastScoreFlash, setLastScoreFlash] = useState<{ teamSide: "home" | "away"; points: 2 | 3 } | null>(null)
  const [pendingDeleteEventIds, setPendingDeleteEventIds] = useState<string[]>(() => {
    if (typeof window === "undefined") return []
    try {
      const raw = window.localStorage.getItem(`planilla-state:${matchId}`)
      if (!raw) return []
      const data = JSON.parse(raw) as Partial<PersistedMatchState>
      return data.pendingDeleteEventIds ?? []
    } catch {
      return []
    }
  })
  const [playerSeconds, setPlayerSeconds] = useState<Record<string, number>>(() => {
    if (typeof window === "undefined") return {}
    try {
      const raw = window.localStorage.getItem(`planilla-state:${matchId}`)
      if (!raw) return {}
      const data = JSON.parse(raw) as Partial<PersistedMatchState>
      return data.playerSeconds ?? {}
    } catch {
      return {}
    }
  })
  const [isOnline, setIsOnline] = useState(true)
  const [syncStatus, setSyncStatus] = useState<SyncStatus>("synced")
  const [storageError, setStorageError] = useState<string | null>(null)
  const lastStorageErrorRef = useRef<string | null>(null)
  const [leaveError, setLeaveError] = useState<string | null>(null)
  const [leaving, setLeaving] = useState(false)
  const [showEndDialog, setShowEndDialog] = useState(false)
  const [showAdvanceDialog, setShowAdvanceDialog] = useState(false)
  const [showFreeThrowDialog, setShowFreeThrowDialog] = useState(false)
  const [freeThrowDialogPlayer, setFreeThrowDialogPlayer] = useState<
    { id: string; teamSide: "home" | "away" } | null
  >(null)
  const [freeThrowTotal, setFreeThrowTotal] = useState<1 | 2 | 3>(2)
  const [freeThrowAttempts, setFreeThrowAttempts] = useState<Record<1 | 2 | 3, "made" | "missed" | null>>({ 1: null, 2: null, 3: null })
  const [selectedFreeThrowFoulId, setSelectedFreeThrowFoulId] = useState<string | null>(null)
  const [localEvents, setLocalEvents] = useState<MatchEvent[]>([])
  const [periodMarkers, setPeriodMarkers] = useState<PeriodMarker[]>([])
  const [historySearch, setHistorySearch] = useState("")
  const filteredHistoryEvents = useMemo(() =>
    filterPlayerHistory(localEvents, [...homePlayers, ...awayPlayers], historySearch),
  [localEvents, homePlayers, awayPlayers, historySearch])
  const historyEntries = useMemo(() =>
    periodHistoryEntries(filteredHistoryEvents, periodMarkers, Boolean(historySearch.trim())),
  [filteredHistoryEvents, periodMarkers, historySearch])
  const [pendingEventIds, setPendingEventIds] = useState<string[]>([])
  const pendingSyncRef = useRef(false)
  const [pendingSyncing, setPendingSyncing] = useState(false)
  const [pendingSyncProgress, setPendingSyncProgress] = useState<{ done: number; total: number; error: string | null } | null>(null)
  const confirmedEventIdsRef = useRef<Set<string>>(new Set())
  const [confirmedRevision, setConfirmedRevision] = useState(0)
  const [mainTab, setMainTab] = useState<"cancha" | "historial" | "otros" | "configuracion" | "estadisticas">("cancha")
  const changeMainTab = (value: string) => {
    if (value === "historial" && mainTab !== "historial") setHistorySearch("")
    setMainTab(value as typeof mainTab)
  }
  const [jerseyEditor, setJerseyEditor] = useState<{ side: "home" | "away"; playerId: string } | null>(null)
  const [jerseyInput, setJerseyInput] = useState("")
  const [jerseyError, setJerseyError] = useState<string | null>(null)
  const [jerseyConflictDialog, setJerseyConflictDialog] = useState<{
    side: "home" | "away"
    edits: Record<string, string>
    error: string | null
  } | null>(null)
  // Sustituciones: jugadores en cancha y diálogo
  const [onCourtPlayers, setOnCourtPlayers] = useState<{ home: string[]; away: string[] }>({ home: [], away: [] })
  const [showSubsDialog, setShowSubsDialog] = useState(false)
  const [subsDialogTeamSide, setSubsDialogTeamSide] = useState<"home" | "away">("home")
  const [subsSelection, setSubsSelection] = useState<string[]>([])
  // Tiempo muerto: diálogo de confirmación y cuenta regresiva de 60s
  const [timeoutDialogTeamSide, setTimeoutDialogTeamSide] = useState<"home" | "away" | null>(null)
  const [timeoutTeamSide, setTimeoutTeamSide] = useState<"home" | "away" | null>(null)
  const [timeoutCountdown, setTimeoutCountdown] = useState<number | null>(null)
  const [timeoutMinimized, setTimeoutMinimized] = useState(false)
  // Overrides de color solo para este partido
  const [homeColorOverride, setHomeColorOverride] = useState<string | null>(() => {
    if (typeof window === "undefined") return null
    try {
      const raw = window.localStorage.getItem(`planilla-state:${matchId}`)
      if (!raw) return null
      const data = JSON.parse(raw) as Partial<PersistedMatchState>
      return (data.homeColorOverride as string | null | undefined) ?? null
    } catch {
      return null
    }
  })
  const [awayColorOverride, setAwayColorOverride] = useState<string | null>(() => {
    if (typeof window === "undefined") return null
    try {
      const raw = window.localStorage.getItem(`planilla-state:${matchId}`)
      if (!raw) return null
      const data = JSON.parse(raw) as Partial<PersistedMatchState>
      return (data.awayColorOverride as string | null | undefined) ?? null
    } catch {
      return null
    }
  })
  const [showClockEditor, setShowClockEditor] = useState(false)
  const [flipSides, setFlipSides] = useState<boolean>(() => {
    if (typeof window === "undefined") return false
    try {
      const raw = window.localStorage.getItem(`planilla-state:${matchId}`)
      if (!raw) return false
      const data = JSON.parse(raw) as Partial<PersistedMatchState>
      return Boolean((data as any).flipSides)
    } catch {
      return false
    }
  })
  const [showClockEditorWarning, setShowClockEditorWarning] = useState(false)
  const [authToken, setAuthToken] = useState<string | null>(null)
  const [venueFee, setVenueFee] = useState<number | null>(null)
  const [homeMembershipRemainingGames, setHomeMembershipRemainingGames] = useState<number>(0)
  const [awayMembershipRemainingGames, setAwayMembershipRemainingGames] = useState<number>(0)
  const [homeCashInput, setHomeCashInput] = useState("")
  const [homeTransferInput, setHomeTransferInput] = useState("")
  const [awayCashInput, setAwayCashInput] = useState("")
  const [awayTransferInput, setAwayTransferInput] = useState("")
  const [receiverNameInput, setReceiverNameInput] = useState("")
  const [paymentsLoading, setPaymentsLoading] = useState(false)
  const [paymentsError, setPaymentsError] = useState<string | null>(null)
  const [paymentsSaving, setPaymentsSaving] = useState(false)
  const [paymentsSaved, setPaymentsSaved] = useState(false)
  
  // Estados para faltas
  const [showPersonalFoulDialog, setShowPersonalFoulDialog] = useState(false)
  const [showOtherFoulDialog, setShowOtherFoulDialog] = useState(false)
  const [personalFoulPlayerId, setPersonalFoulPlayerId] = useState<string | null>(null)
  const [personalFoulTeamSide, setPersonalFoulTeamSide] = useState<"home" | "away" | null>(null)
  const [selectedFoulType, setSelectedFoulType] = useState<
    "unsportsmanlike" | "disqualifying" | "fight" | "technical"
  >("unsportsmanlike")
  const [selectedFoulTeam, setSelectedFoulTeam] = useState<"home" | "away">("home")
  const [teamFoulWarning, setTeamFoulWarning] = useState<{ home: boolean; away: boolean }>({ home: false, away: false })

  // Colores efectivos para este partido (base de equipo + override local)
  const homeColor = homeColorOverride ?? homeTeam?.primaryColor ?? "#666"
  const awayColor = awayColorOverride ?? awayTeam?.primaryColor ?? "#666"

  // Enviar un evento individual al backend cuando haya conexión
  const sendEventToServer = useCallback(
    async (event: MatchEvent): Promise<boolean> => {
      if (!isOnline) {
        console.log("[events] Skipping send, offline", { id: event.id, type: event.type })
        return false
      }

      try {
        const { data: sessionData } = await supabase.auth.getSession()
        const token = sessionData.session?.access_token
        if (!token) {
          return false
        }

        const res = await fetch(`/api/mesa/matches/${matchId}/events`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            event: {
              ...event,
              timestamp: event.timestamp.toISOString(),
            },
          }),
        })

        if (!res.ok) return false

        confirmedEventIdsRef.current.add(event.id)
        setConfirmedRevision((revision) => revision + 1)
        return true
      } catch {
        // Si falla, dejamos que la persistencia local sea la fuente de verdad
        return false
      }
    },
    [isOnline, supabase, matchId],
  )

  const persistJerseyQueue = useCallback((changes: PendingJerseyChange[]) => {
    try {
      if (changes.length) {
        window.localStorage.setItem(`planilla-pending-jerseys:${matchId}`, JSON.stringify(changes))
      } else {
        window.localStorage.removeItem(`planilla-pending-jerseys:${matchId}`)
      }
    } catch {
      setStorageError("No se pudo respaldar el cambio de dorsal en este dispositivo. Podés seguir jugando, pero no cierres ni recargues el acta hasta sincronizar.")
    }
  }, [matchId])

  const getLiveJerseyConflicts = (side: "home" | "away", edits: Record<string, number> = {}) => {
    const roster = side === "home" ? dbHomePlayers : dbAwayPlayers
    const selected = side === "home" ? homePlayers : awayPlayers
    return jerseyConflicts(
      roster,
      prePlanillaData?.[side]?.selectedPlayerIds ?? selected.map((player) => player.id),
      { ...(prePlanillaData?.[side]?.jerseyByPlayerId ?? {}), ...edits },
    )
  }

  const saveLiveJersey = () => {
    if (!jerseyEditor || jerseySyncing) return
    const number = Number(jerseyInput.trim())
    if (!jerseyInput.trim() || !Number.isInteger(number) || number < 0 || number > 999) {
      setJerseyError("Ingresá un dorsal entero entre 0 y 999.")
      return
    }
    const roster = jerseyEditor.side === "home" ? dbHomePlayers : dbAwayPlayers
    const selected = jerseyEditor.side === "home" ? homePlayers : awayPlayers
    const player = selected.find((candidate) => candidate.id === jerseyEditor.playerId)
    if (!player || match?.status !== "en_juego") {
      setJerseyError("Este jugador ya no está disponible para el partido en juego.")
      return
    }
    if (number === player.jerseyNumber) {
      setJerseyEditor(null)
      return
    }
    if (getLiveJerseyConflicts(jerseyEditor.side, { [player.id]: number }).length) {
      setJerseyConflictDialog({ side: jerseyEditor.side, edits: { [player.id]: jerseyInput }, error: null })
      setJerseyEditor(null)
      return
    }
    const confirmedNumber = confirmedPrePlanillaData?.[jerseyEditor.side]?.jerseyByPlayerId?.[player.id] ??
      roster.find((candidate) => candidate.id === player.id)?.jerseyNumber ?? player.jerseyNumber
    const next = queueJerseyChange(pendingJerseyChanges,
      { side: jerseyEditor.side, playerId: player.id, jerseyNumber: number }, confirmedNumber)
    if (next.length > 30) {
      setJerseyError("Hay demasiados dorsales pendientes. Sincronizá los anteriores antes de continuar.")
      return
    }
    persistJerseyQueue(next)
    setPendingJerseyChanges(next)
    setJerseyAutoBlocked(false)
    setJerseySyncError(null)
    setJerseyError(null)
    setJerseyEditor(null)
  }

  const saveConflictJerseys = () => {
    if (!jerseyConflictDialog || jerseySyncing || match?.status !== "en_juego") return
    const { side, edits } = jerseyConflictDialog
    const roster = side === "home" ? dbHomePlayers : dbAwayPlayers
    const changes: { playerId: string; jerseyNumber: number }[] = []
    for (const [playerId, value] of Object.entries(edits)) {
      const number = Number(value.trim())
      if (!roster.some((player) => player.id === playerId) || !value.trim() ||
        !Number.isInteger(number) || number < 0 || number > 999) {
        setJerseyConflictDialog((prev) => prev && { ...prev, error: "Ingresá dorsales enteros entre 0 y 999." })
        return
      }
      changes.push({ playerId, jerseyNumber: number })
    }
    const conflicts = getLiveJerseyConflicts(side, Object.fromEntries(
      changes.map(({ playerId, jerseyNumber }) => [playerId, jerseyNumber]),
    ))
    if (conflicts.length) {
      setJerseyConflictDialog((prev) => prev && {
        ...prev, error: `El dorsal ${conflicts.map((group) => group.number).join(", ")} sigue repetido. Corregí los jugadores indicados.`,
      })
      return
    }
    const proposed = {
      ...(prePlanillaData?.[side]?.jerseyByPlayerId ?? {}),
      ...Object.fromEntries(changes.map(({ playerId, jerseyNumber }) => [playerId, jerseyNumber])),
    }
    const next = queueJerseyCorrections(
      pendingJerseyChanges, side, roster, confirmedPrePlanillaData?.[side]?.jerseyByPlayerId ?? {}, proposed,
    )
    if (next.length > 30) {
      setJerseyConflictDialog((prev) => prev && {
        ...prev, error: "Hay demasiados dorsales pendientes. Sincronizá los anteriores antes de continuar.",
      })
      return
    }
    persistJerseyQueue(next)
    setPendingJerseyChanges(next)
    setJerseyAutoBlocked(false)
    setJerseySyncError(null)
    setJerseyConflictDialog(null)
  }

  const syncPendingJerseys = useCallback(async (manual = false): Promise<boolean> => {
    if (!pendingJerseyChanges.length) return true
    if (jerseySyncRef.current || !isOnline || storeMatch) return false
    const changes = pendingJerseyChanges
    jerseySyncRef.current = true
    setJerseySyncing(true)
    if (manual) setJerseyAutoBlocked(false)
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 15000)
    try {
      const { data } = await supabase.auth.getSession()
      const token = data.session?.access_token
      if (!token) throw new Error("La sesión venció. Volvé a iniciarla sin borrar los datos del sitio.")
      const response = await fetch(`/api/mesa/matches/${matchId}/jerseys`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify({
          live: true,
          changes: changes.map(({ playerId, jerseyNumber }) => ({ playerId, jerseyNumber })),
        }),
        signal: controller.signal,
      })
      const result = await response.json().catch(() => null)
      if (!response.ok) {
        if ([400, 403, 404, 409, 503].includes(response.status)) setJerseyAutoBlocked(true)
        throw new Error(result?.error ?? "No se pudieron confirmar los dorsales.")
      }
      if (!result?.homeState || !result?.awayState || changes.some((change) =>
        result[change.side === "home" ? "homeState" : "awayState"]?.jerseyByPlayerId?.[change.playerId] !== change.jerseyNumber)) {
        throw new Error("El servidor no confirmó todos los dorsales. Intentá nuevamente.")
      }
      const saved = { home: result.homeState, away: result.awayState }
      setLivePrePlanillaData(saved)
      for (const side of ["home", "away"] as const) {
        const updates = new Map(changes.filter((change) => change.side === side)
          .map((change) => [change.playerId, change.jerseyNumber]))
        const updateRoster = (current: Player[]) => current.map((player) =>
          updates.has(player.id) ? { ...player, jerseyNumber: updates.get(player.id)! } : player)
        if (side === "home") setDbHomePlayers(updateRoster)
        else setDbAwayPlayers(updateRoster)
      }
      try {
        window.localStorage.setItem(`preplanilla:${matchId}`, JSON.stringify(saved))
      } catch {
        setStorageError("Los dorsales se guardaron en el servidor, pero no pudo actualizarse la copia local. No recargues sin conexión.")
      }
      persistJerseyQueue([])
      setPendingJerseyChanges([])
      setJerseySyncError(null)
      return true
    } catch (error) {
      setJerseySyncError(controller.signal.aborted
        ? "La conexión tardó demasiado. Se volverá a intentar; no cierres el acta."
        : error instanceof Error ? error.message : "No se pudieron confirmar los dorsales.")
      return false
    } finally {
      clearTimeout(timeout)
      jerseySyncRef.current = false
      setJerseySyncing(false)
    }
  }, [pendingJerseyChanges, isOnline, storeMatch, supabase, matchId, persistJerseyQueue])

  useEffect(() => {
    if (!actaReady || !isOnline || !pendingJerseyChanges.length || jerseyAutoBlocked || storeMatch) return
    void syncPendingJerseys()
    const interval = setInterval(() => { void syncPendingJerseys() }, 10000)
    return () => clearInterval(interval)
  }, [actaReady, isOnline, pendingJerseyChanges, jerseyAutoBlocked, storeMatch, syncPendingJerseys])

  const syncPendingEvents = useCallback(async (manual = false): Promise<boolean> => {
    if (pendingSyncRef.current) return false
    if (!isOnline) {
      if (manual) setPendingSyncProgress({ done: 0, total: pendingEventIds.length, error: "Sin conexión. No cierres el acta." })
      return false
    }
    let batches: MatchEvent[][]
    try {
      batches = pendingEventBatches(localEvents, pendingEventIds)
    } catch (error) {
      setPendingSyncProgress({ done: 0, total: pendingEventIds.length, error: error instanceof Error ? error.message : "Faltan jugadas." })
      return false
    }
    if (!batches.length) return true
    const total = batches.reduce((sum, batch) => sum + batch.length, 0)
    pendingSyncRef.current = true
    setPendingSyncing(true)
    setPendingSyncProgress({ done: 0, total, error: null })
    let completed = 0
    let firstError: string | null = null
    try {
      const { data } = await supabase.auth.getSession()
      const token = data.session?.access_token
      if (!token) throw new Error("Sesión vencida. Iniciá sesión de nuevo sin borrar los datos del sitio.")
      const sendChunk = async (chunk: MatchEvent[]): Promise<void> => {
        let canSplit = false
        const controller = new AbortController()
        const timeout = setTimeout(() => controller.abort(), 20000)
        try {
          const response = await fetch(`/api/mesa/matches/${matchId}/events`, {
            method: "POST",
            headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
            body: JSON.stringify({ events: chunk.map((event) => ({ ...event, timestamp: event.timestamp.toISOString() })) }),
            signal: controller.signal,
          })
          const result = await response.json().catch(() => null)
          canSplit = response.status === 400 || response.status === 409
          if (!response.ok) throw new Error(result?.error ?? `Error ${response.status} al subir jugadas`)
          const acknowledged = new Set(result?.acknowledgedIds ?? [])
          canSplit = true
          if (chunk.some((event) => !acknowledged.has(event.id))) throw new Error("El servidor no confirmó todas las jugadas.")
          for (const event of chunk) confirmedEventIdsRef.current.add(event.id)
          setConfirmedRevision((revision) => revision + 1)
          setPendingEventIds((previous) => previous.filter((id) => !acknowledged.has(id)))
          completed += chunk.length
          setPendingSyncProgress({ done: completed, total, error: firstError })
        } catch (error) {
          if (manual && canSplit && chunk.length > 1) {
            const middle = Math.floor(chunk.length / 2)
            await sendChunk(chunk.slice(0, middle))
            await sendChunk(chunk.slice(middle))
          } else {
            firstError ??= controller.signal.aborted ? "La conexión tardó demasiado. Intentá de nuevo." :
              error instanceof Error ? error.message : "No se pudieron subir las jugadas."
            setPendingSyncProgress({ done: completed, total, error: firstError })
          }
        } finally {
          clearTimeout(timeout)
        }
      }
      for (const batch of batches) {
        await sendChunk(batch)
        if (firstError && !manual) break
      }
    } catch (error) {
      firstError = error instanceof Error ? error.message : "No se pudieron subir las jugadas."
      setPendingSyncProgress({ done: completed, total, error: firstError })
    } finally {
      pendingSyncRef.current = false
      setPendingSyncing(false)
    }
    return completed === total && !firstError
  }, [isOnline, pendingEventIds, localEvents, matchId, supabase])

  // Cargar datos del staff seleccionado
  useEffect(() => {
    const loadStaffData = async () => {
      if (!homeTeam || !awayTeam) return
      
      const selectedStaff = getSelectedStaff()
      const allStaffIds = [...selectedStaff.homeStaff, ...selectedStaff.awayStaff]
      
      if (allStaffIds.length === 0) return
      
      const { data } = await supabase
        .from("coaching_staff")
        .select("id, team_id, first_name, last_name, role")
        .in("id", allStaffIds)

      const rows = (data ?? []) as {
        id: string
        team_id: string
        first_name: string
        last_name: string
        role: string
      }[]

      if (rows.length) {
        const staffMap: Record<string, any> = {}
        rows.forEach((staff) => {
          staffMap[staff.id] = staff
        })
        setStaffData(staffMap)
      }
    }
    
    loadStaffData()
  }, [homeTeam, awayTeam, prePlanillaData])

  // Inicializar jugadores en cancha desde pre planilla o primeros 5
  useEffect(() => {
    if (!actaReady) return
    if (!homePlayers.length && !awayPlayers.length) return

    setOnCourtPlayers((prev) => {
      if (prev.home.length || prev.away.length) return prev

      const homeBase = homePlayers.map((p) => p.id)
      const awayBase = awayPlayers.map((p) => p.id)

      const homeInitial =
        prePlanillaData?.home?.starters?.length
          ? prePlanillaData.home.starters
          : homeBase.slice(0, 5)

      const awayInitial =
        prePlanillaData?.away?.starters?.length
          ? prePlanillaData.away.starters
          : awayBase.slice(0, 5)

      return {
        home: homeInitial,
        away: awayInitial,
      }
    })
  }, [homePlayers, awayPlayers, prePlanillaData, actaReady])

  // Restaurar estado del partido desde localStorage (si existe)
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(`planilla-state:${matchId}`)
      if (!raw) return
      const data = JSON.parse(raw) as PersistedMatchState
      localStateRef.current = data

      // Primero restauramos directamente los scores persistidos
      if (typeof data.homeScore === "number") setHomeScore(data.homeScore)
      if (typeof data.awayScore === "number") setAwayScore(data.awayScore)
      if (typeof data.period === "number") setPeriod(data.period)
      if (typeof data.gameTime === "number") setGameTime(data.gameTime)
      setIsRunning(false)
      setSelectedTeam(data.selectedTeam ?? "home")
      setSelectedPlayerId(data.selectedPlayerId ?? null)
      setPendingReboundTeamId(data.pendingReboundTeamId ?? null)
      // pendingPersonalFoul en localStorage no tenía foulType antes; por compatibilidad, asumimos "personal".
      setPendingPersonalFoul(
        data.pendingPersonalFoul
          ? {
              ...data.pendingPersonalFoul,
              foulType: (data.pendingPersonalFoul as any).foulType ?? "personal",
            }
          : null,
      )
      setPendingBlock(data.pendingBlock ?? null)
      setPendingTurnover(data.pendingTurnover ?? null)
      setPendingAssistTeamId(data.pendingAssistTeamId ?? null)
      setPendingAssistScorerId(data.pendingAssistScorerId ?? null)
      setPendingFreeThrow(data.pendingFreeThrow ?? null)
      setLastScoreFlash(data.lastScoreFlash ?? null)

      const restoredEvents = (data.localEvents ?? []).map((e) => ({
        ...e,
        timestamp: new Date(e.timestamp),
      }))
      setLocalEvents(restoredEvents)
      setPeriodMarkers(mergePeriodMarkers(data.periodMarkers))
      setPendingEventIds(data.pendingEventIds ?? [])
      setPendingDeleteEventIds(data.pendingDeleteEventIds ?? [])
      if (data.playerSeconds) {
        setPlayerSeconds(data.playerSeconds)
      }

      setMainTab(data.mainTab ?? "cancha")
      if (data.onCourtPlayers) setOnCourtPlayers(data.onCourtPlayers)
      setTimeoutDialogTeamSide(data.timeoutDialogTeamSide ?? null)
      setTimeoutTeamSide(data.timeoutTeamSide ?? null)
      setTimeoutCountdown(data.timeoutCountdown ?? null)
      setTimeoutMinimized(data.timeoutMinimized ?? false)
      setHomeColorOverride(data.homeColorOverride ?? null)
      setAwayColorOverride(data.awayColorOverride ?? null)
      setShowClockEditor(data.showClockEditor ?? false)
      setFlipSides(data.flipSides ?? false)
    } catch (error) {
      console.warn("[planilla] No se pudo restaurar la copia local", error)
    } finally {
      setLocalRestoreDone(true)
    }
  }, [matchId])

  // Cargar arancel de sede y pagos previos (solo desde el backend, una vez que tenemos matchId y authToken)
  useEffect(() => {
    if (!matchId || !authToken) return
    let cancelled = false

    const run = async () => {
      setPaymentsLoading(true)
      setPaymentsError(null)
      try {
        const res = await fetch(`/api/mesa/match-payments?matchId=${encodeURIComponent(matchId)}`, {
          headers: { Authorization: `Bearer ${authToken}` },
        })
        const json = (await res.json().catch(() => null)) as any
        if (!res.ok) {
          if (!cancelled) setPaymentsError(json?.error ?? "No se pudieron cargar los pagos del partido")
          return
        }

        const payment = json?.payment
        if (!payment || cancelled) return

        const rawFee = payment.court_fee
        setVenueFee(rawFee != null ? Number(rawFee) : null)

        setHomeCashInput(payment.home_cash != null ? String(payment.home_cash) : "")
        setHomeTransferInput(payment.home_transfer != null ? String(payment.home_transfer) : "")
        setAwayCashInput(payment.away_cash != null ? String(payment.away_cash) : "")
        setAwayTransferInput(payment.away_transfer != null ? String(payment.away_transfer) : "")
        setReceiverNameInput(payment.receiver_name != null ? String(payment.receiver_name) : "")
        
        if (typeof json?.homeMembershipRemainingGames === "number") {
          setHomeMembershipRemainingGames(json.homeMembershipRemainingGames)
        }
        if (typeof json?.awayMembershipRemainingGames === "number") {
          setAwayMembershipRemainingGames(json.awayMembershipRemainingGames)
        }
      } catch (e) {
        if (!cancelled) {
          const msg = e instanceof Error ? e.message : "Error al cargar arancel/pagos"
          setPaymentsError(msg)
        }
      } finally {
        if (!cancelled) setPaymentsLoading(false)
      }
    }

    void run()

    return () => {
      cancelled = true
    }
  }, [matchId, authToken])

  useEffect(() => {
    if (!paymentsSaved) return
    const timeout = window.setTimeout(() => setPaymentsSaved(false), 3000)
    return () => window.clearTimeout(timeout)
  }, [paymentsSaved])

  const handleSavePayments = async () => {
    setPaymentsSaved(false)
    if (!authToken) {
      setPaymentsError("Tenés que iniciar sesión para registrar pagos.")
      return
    }

    const parseAmount = (val: string) => {
      const trimmed = val.trim()
      if (!trimmed) return 0
      const num = Number(trimmed.replace(",", "."))
      return Number.isFinite(num) ? num : NaN
    }

    const homeCash = parseAmount(homeCashInput)
    const homeTransfer = parseAmount(homeTransferInput)
    const awayCash = parseAmount(awayCashInput)
    const awayTransfer = parseAmount(awayTransferInput)

    if ([homeCash, homeTransfer, awayCash, awayTransfer].some((n) => Number.isNaN(n))) {
      setPaymentsError("Todos los montos deben ser números válidos.")
      return
    }

    setPaymentsSaving(true)
    setPaymentsError(null)
    try {
      const res = await fetch("/api/mesa/match-payments", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          matchId,
          homeCash,
          homeTransfer,
          awayCash,
          awayTransfer,
          receiverName: receiverNameInput.trim() || null,
        }),
      })

      const json = (await res.json().catch(() => null)) as any
      if (!res.ok) {
        setPaymentsError(json?.error ?? "No se pudieron guardar los pagos del partido")
        return
      }
      setPaymentsSaved(true)
    } catch (error) {
      setPaymentsError(error instanceof Error ? error.message : "No se pudieron guardar los pagos del partido")
    } finally {
      setPaymentsSaving(false)
    }
  }

  // Guardar estado del partido en localStorage en cada cambio relevante
  useEffect(() => {
    if (typeof window === "undefined" || !actaReady) return
    const payload: PersistedMatchState = {
      savedAt: new Date().toISOString(),
      homeScore,
      awayScore,
      period,
      gameTime,
      isRunning,
      selectedTeam,
      selectedPlayerId,
      pendingReboundTeamId,
      pendingPersonalFoul,
      pendingBlock,
      pendingTurnover,
      pendingAssistTeamId,
      pendingAssistScorerId,
      pendingFreeThrow,
      lastScoreFlash,
      localEvents: storeMatch
        ? localEvents
        : eventsToBackUp(localEvents, confirmedEventIdsRef.current, pendingEventIds),
      periodMarkers,
      mainTab,
      onCourtPlayers,
      timeoutDialogTeamSide,
      timeoutTeamSide,
      timeoutCountdown,
      timeoutMinimized,
      homeColorOverride,
      awayColorOverride,
      showClockEditor,
      flipSides,
      pendingEventIds,
      pendingDeleteEventIds,
      playerSeconds,
    }

    let serialized: string | undefined
    try {
      serialized = JSON.stringify(payload)
      window.localStorage.setItem(`planilla-state:${matchId}`, serialized)
      if (lastStorageErrorRef.current) {
        lastStorageErrorRef.current = null
        setStorageError(null)
      }
    } catch (error) {
      const name = error instanceof Error ? error.name : "Error desconocido"
      const message = /quota|NS_ERROR_DOM_QUOTA_REACHED/i.test(name)
        ? "El almacenamiento de este sitio está lleno en el teléfono. No cierres el acta con jugadas pendientes; comprobá que se sincronicen antes de liberar espacio."
        : name === "SecurityError"
          ? "Este navegador impide guardar la copia local. No cierres el acta con jugadas pendientes; después de sincronizar, abrí el sitio en Chrome."
          : `No se pudo guardar la copia local (${name}). No cierres el acta con jugadas pendientes.`
      if (lastStorageErrorRef.current !== message) {
        console.warn("[planilla] Falló el almacenamiento local", {
          error, bytesApprox: serialized?.length, eventsInMemory: localEvents.length,
          eventsInBackup: payload.localEvents.length, pendingEvents: pendingEventIds.length,
        })
        lastStorageErrorRef.current = message
        setStorageError(message)
      }
    }
  }, [
    matchId,
    actaReady,
    homeScore,
    awayScore,
    period,
    gameTime,
    isRunning,
    selectedTeam,
    selectedPlayerId,
    pendingReboundTeamId,
    pendingPersonalFoul,
    pendingBlock,
    pendingTurnover,
    pendingAssistTeamId,
    pendingAssistScorerId,
    pendingFreeThrow,
    lastScoreFlash,
    localEvents,
    periodMarkers,
    mainTab,
    onCourtPlayers,
    timeoutDialogTeamSide,
    timeoutTeamSide,
    timeoutCountdown,
    timeoutMinimized,
    homeColorOverride,
    awayColorOverride,
    showClockEditor,
    flipSides,
    pendingEventIds,
    pendingDeleteEventIds,
    playerSeconds,
    confirmedRevision,
    storeMatch,
  ])

  // Reintentar subir eventos pendientes cuando volvemos a estar online
  useEffect(() => {
    if (!actaReady || !isOnline) return
    if (!pendingEventIds.length) return
    void syncPendingEvents()
    const interval = setInterval(() => { void syncPendingEvents() }, 10000)

    return () => clearInterval(interval)
  }, [actaReady, isOnline, pendingEventIds.length, syncPendingEvents])

  // Reintentar borrar eventos deshechos cuando volvemos a estar online
  useEffect(() => {
    if (!actaReady || !isOnline) return
    if (!pendingDeleteEventIds.length) return

    const processDeletes = async () => {
      try {
        const { data: sessionData } = await supabase.auth.getSession()
        const token = sessionData.session?.access_token
        if (!token) return

        const succeeded: string[] = []

        for (const id of pendingDeleteEventIds) {
          try {
            const res = await fetch(`/api/mesa/matches/${matchId}/events`, {
              method: "DELETE",
              headers: {
                "content-type": "application/json",
                authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({ eventId: id }),
            })

            // Si la API devuelve 200, o 400/404 (evento ya no existe o request invalida),
            // consideramos que ya no hace falta reintentar y sacamos el id de la cola.
            if (res.ok || res.status === 400 || res.status === 404) {
              succeeded.push(id)
            }
          } catch (error) {
            // Si hay error de red, mantenemos el id en la cola para reintentar luego.
          }
        }

        if (succeeded.length) {
          setPendingDeleteEventIds((prev) => prev.filter((id) => !succeeded.includes(id)))
        }
      } catch {
        // Si falla el procesamiento completo, dejamos la cola como está para reintentar luego.
      }
    }

    void processDeletes()
  }, [actaReady, isOnline, pendingDeleteEventIds, supabase, matchId])

  // Recuperar TODOS los eventos y el estado de cancha antes de habilitar la carga.
  useEffect(() => {
    if (!localRestoreDone || !prePlanillaReady || !homeTeam || !awayTeam || !match) return
    if (storeMatch) {
      setActaReady(true)
      return
    }
    let cancelled = false

    const loadActa = async () => {
      const preplanillaForLoad = prePlanillaDataRef.current
      try {
        const { data: sessionData } = await supabase.auth.getSession()
        const token = sessionData.session?.access_token
        if (!token) throw new Error("Iniciá sesión nuevamente para recuperar el acta.")
        const headers = { authorization: `Bearer ${token}` }
        const [liveResponse, eventsResponse] = await Promise.all([
          fetch(`/api/mesa/matches/${matchId}/live`, { headers, cache: "no-store" }),
          fetch(`/api/mesa/matches/${matchId}/events`, { headers, cache: "no-store" }),
        ])
        if (!liveResponse.ok || !eventsResponse.ok) {
          const failed = !eventsResponse.ok ? eventsResponse : liveResponse
          const result = await failed.json().catch(() => null)
          throw new Error(result?.error ?? "No se pudieron recuperar todos los datos del acta.")
        }
        const [{ live }, { events: rows }] = await Promise.all([liveResponse.json(), eventsResponse.json()])
        if (cancelled) return
        if (!Array.isArray(rows)) throw new Error("El historial del partido llegó incompleto.")

        const remoteEvents: MatchEvent[] = rows.map((r: any) => ({
          id: r.id,
          matchId: r.match_id,
          teamId: r.team_id,
          playerId: r.actor_code ?? r.player_id,
          type: r.type,
          points: r.points ?? undefined,
          period: r.period,
          gameTime: r.game_time,
          timestamp: new Date(r.occurred_at),
          shotType: r.shot_type ?? undefined,
          made: r.made ?? undefined,
          x: r.x ?? undefined,
          y: r.y ?? undefined,
          reboundType: r.rebound_type ?? undefined,
          foulType: r.foul_type ?? undefined,
          victimTeamId: r.victim_team_id ?? undefined,
          victimPlayerId: r.victim_player_id ?? undefined,
        }))
        confirmedEventIdsRef.current = new Set(remoteEvents.map((event) => event.id))
        const local = localStateRef.current
        const remoteIds = new Set(remoteEvents.map((event) => event.id))
        const deletedIds = new Set(local?.pendingDeleteEventIds ?? [])
        const missingLocal = (local?.localEvents ?? [])
          .filter((event) => !remoteIds.has(event.id) && !deletedIds.has(event.id))
          .map((event) => ({ ...event, timestamp: new Date(event.timestamp) }))
        const merged = [...remoteEvents.filter((event) => !deletedIds.has(event.id)), ...missingLocal]
          .sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime())
        setLocalEvents(merged)
        // Un reintento con el mismo UUID no duplica el evento en Supabase.
        setPendingEventIds(Array.from(new Set([
          ...(local?.pendingEventIds ?? []),
          ...missingLocal.filter((event) => /^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(event.id)).map((event) => event.id),
        ])))

        const snapshot = live?.live_state as Partial<PersistedMatchState> | null
        setPeriodMarkers(mergePeriodMarkers(local?.periodMarkers, snapshot?.periodMarkers))
        const localIsNewer = Boolean(local?.savedAt && live?.live_updated_at &&
          Date.parse(local.savedAt) > Date.parse(live.live_updated_at))
        const preferLocal = Boolean(local && ((local.pendingEventIds?.length ?? 0) > 0 || localIsNewer))
        if (!preferLocal) {
          setHomeScore(live?.live_home_score ?? live?.home_score ?? 0)
          setAwayScore(live?.live_away_score ?? live?.away_score ?? 0)
          setPeriod(live?.live_period ?? 1)
          setGameTime(live?.live_game_time ?? 600)
          if (snapshot) {
            if (snapshot.onCourtPlayers?.home && snapshot.onCourtPlayers?.away) {
              setOnCourtPlayers(snapshot.onCourtPlayers)
            }
            if (snapshot.playerSeconds) setPlayerSeconds(snapshot.playerSeconds)
            if (snapshot.selectedTeam) setSelectedTeam(snapshot.selectedTeam)
            setSelectedPlayerId(snapshot.selectedPlayerId ?? null)
            setPendingReboundTeamId(snapshot.pendingReboundTeamId ?? null)
            setPendingPersonalFoul(snapshot.pendingPersonalFoul
              ? { ...snapshot.pendingPersonalFoul, foulType: (snapshot.pendingPersonalFoul as any).foulType ?? "personal" }
              : null)
            setPendingBlock(snapshot.pendingBlock ?? null)
            setPendingTurnover(snapshot.pendingTurnover ?? null)
            setPendingAssistTeamId(snapshot.pendingAssistTeamId ?? null)
            setPendingAssistScorerId(snapshot.pendingAssistScorerId ?? null)
            setPendingFreeThrow(snapshot.pendingFreeThrow ?? null)
          } else if (merged.length) {
            const court = {
              home: preplanillaForLoad?.home?.starters?.length ? [...preplanillaForLoad.home.starters] : homePlayers.slice(0, 5).map((p) => p.id),
              away: preplanillaForLoad?.away?.starters?.length ? [...preplanillaForLoad.away.starters] : awayPlayers.slice(0, 5).map((p) => p.id),
            }
            for (const event of merged) {
              const side = event.teamId === homeTeam.id ? "home" : event.teamId === awayTeam.id ? "away" : null
              if (!side || !event.playerId) continue
              if (event.type === "substitution_out") court[side] = court[side].filter((id: string) => id !== event.playerId)
              if (event.type === "substitution_in" && !court[side].includes(event.playerId)) court[side].push(event.playerId)
            }
            setOnCourtPlayers(court)
          }
        }
        setActaReady(true)
      } catch (error) {
        if (!cancelled) setDbError(error instanceof Error ? error.message : "No se pudo recuperar el acta.")
      }
    }

    void loadActa()
    return () => { cancelled = true }
  }, [matchId, supabase, localRestoreDone, prePlanillaReady, homeTeam?.id, awayTeam?.id, match?.id, storeMatch])

  const livePayloadRef = useRef({
    homeScore,
    awayScore,
    period,
    gameTime,
    state: {
      onCourtPlayers,
      playerSeconds,
      periodMarkers,
      selectedTeam,
      selectedPlayerId,
      pendingReboundTeamId,
      pendingPersonalFoul,
      pendingBlock,
      pendingTurnover,
      pendingAssistTeamId,
      pendingAssistScorerId,
      pendingFreeThrow,
    },
  })
  livePayloadRef.current = {
    homeScore, awayScore, period, gameTime: Math.floor(gameTime),
    state: {
      onCourtPlayers, playerSeconds, periodMarkers, selectedTeam, selectedPlayerId,
      pendingReboundTeamId, pendingPersonalFoul, pendingBlock, pendingTurnover,
      pendingAssistTeamId, pendingAssistScorerId, pendingFreeThrow,
    },
  }
  const liveRequestRef = useRef<Promise<boolean> | null>(null)
  const lastUploadedRef = useRef("")
  const pendingIdsRef = useRef(pendingEventIds)
  pendingIdsRef.current = pendingEventIds
  const sendLiveSnapshot = useCallback(async (): Promise<boolean> => {
    if (liveRequestRef.current) {
      await liveRequestRef.current
      if (liveRequestRef.current) return liveRequestRef.current
    }
    const payload = livePayloadRef.current
    const signature = JSON.stringify(payload)
    if (lastUploadedRef.current === signature) {
      if (pendingIdsRef.current.length === 0) setSyncStatus("synced")
      return true
    }
    const request = (async () => {
      try {
        const { data: sessionData } = await supabase.auth.getSession()
        const token = sessionData.session?.access_token
        if (!token) throw new Error("Sesión expirada")
        const response = await fetch(`/api/mesa/matches/${matchId}/live`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: signature,
          keepalive: true,
        })
        if (!response.ok) throw new Error(`No se pudo sincronizar el acta (${response.status})`)
        lastUploadedRef.current = signature
        if (pendingIdsRef.current.length === 0) setSyncStatus("synced")
        return true
      } catch (error) {
        console.warn("[planilla] Estado vivo pendiente de sincronizar", error)
        setSyncStatus("error")
        return false
      } finally {
        liveRequestRef.current = null
      }
    })()
    liveRequestRef.current = request
    return request
  }, [matchId, supabase])

  // Un intervalo fijo envía el estado aun cuando el reloj cambia cada segundo.
  useEffect(() => {
    if (!actaReady || !isOnline || storeMatch || match?.status !== "en_juego") return
    void sendLiveSnapshot()
    const interval = setInterval(() => { void sendLiveSnapshot() }, 3000)
    return () => clearInterval(interval)
  }, [actaReady, isOnline, storeMatch, match?.status, sendLiveSnapshot])

  useEffect(() => {
    if (!actaReady || storeMatch || match?.status !== "en_juego") return
    const onHide = () => { void sendLiveSnapshot() }
    const onVisibility = () => { if (document.visibilityState === "hidden") onHide() }
    window.addEventListener("pagehide", onHide)
    document.addEventListener("visibilitychange", onVisibility)
    return () => {
      window.removeEventListener("pagehide", onHide)
      document.removeEventListener("visibilitychange", onVisibility)
    }
  }, [actaReady, storeMatch, match?.status, sendLiveSnapshot])

  const leaveActa = async () => {
    if (leaving) return
    if (storeMatch || match?.status !== "en_juego") {
      router.push("/mesa")
      return
    }
    setLeaving(true)
    setLeaveError(null)
    try {
      if (!isOnline) throw new Error("Estás sin conexión: no cierres el acta hasta sincronizarla.")
      if (pendingEventIds.length && !await syncPendingEvents(true)) {
        throw new Error("Quedan jugadas sin subir. Usá 'Subir pendientes ahora' y revisá el error antes de salir.")
      }
      if (pendingJerseyChanges.length && !await syncPendingJerseys(true)) {
        throw new Error("Quedan dorsales sin confirmar. Resolvé el error y reintentá antes de salir.")
      }
      // Reenviar las últimas jugadas con UUID, incluso si estaban en vuelo al volver.
      const recent = new Set(localEvents.slice(-5).map((event) => event.id))
      const toFlush = localEvents.filter((event) =>
        !pendingEventIds.includes(event.id) && recent.has(event.id) &&
        /^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(event.id))
      for (const event of toFlush) {
        if (!await sendEventToServer(event)) throw new Error("Quedan jugadas sin subir. Revisá la conexión e intentá nuevamente.")
      }
      if (!await sendLiveSnapshot()) throw new Error("No se pudo subir el marcador y la formación actual. Intentá nuevamente.")
      router.push("/mesa")
    } catch (error) {
      setLeaveError(error instanceof Error ? error.message : "No se pudo sincronizar el acta.")
    } finally {
      setLeaving(false)
    }
  }

  // Online status
  useEffect(() => {
    const handleOnline = () => setIsOnline(true)
    const handleOffline = () => setIsOnline(false)
    window.addEventListener("online", handleOnline)
    window.addEventListener("offline", handleOffline)
    setIsOnline(navigator.onLine)
    return () => {
      window.removeEventListener("online", handleOnline)
      window.removeEventListener("offline", handleOffline)
    }
  }, [])

  const getPeriodDurationSeconds = useCallback((p: number) => (p <= 4 ? 10 * 60 : 5 * 60), [])

  const periodLabel = useMemo(() => {
    if (period <= 4) return `Período ${period}`
    return `Prórroga ${period - 4}`
  }, [period])

  // Timer
  useEffect(() => {
    let interval: NodeJS.Timeout
    if (isRunning) {
      interval = setInterval(() => {
        setGameTime((prev) => Math.max(0, prev - 1))
        // Sumar 1 segundo a todas las jugadoras que están en cancha mientras el reloj corre
        setPlayerSeconds((prev) => {
          const next: Record<string, number> = { ...prev }
          const addSecondFor = (ids: string[]) => {
            for (const id of ids) {
              if (!id) continue
              next[id] = (next[id] ?? 0) + 1
            }
          }
          addSecondFor(onCourtPlayers.home)
          addSecondFor(onCourtPlayers.away)
          return next
        })
      }, 1000)
    }
    return () => clearInterval(interval)
  }, [isRunning, onCourtPlayers.home, onCourtPlayers.away])

  useEffect(() => {
    if (!isRunning) return
    if (gameTime > 0) return
    setIsRunning(false)
    setShowAdvanceDialog(true)
  }, [gameTime, isRunning])

  // Format time as MM:SS
  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60)
    const secs = seconds % 60
    return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`
  }

  const adjustGameTime = (deltaSeconds: number) => {
    if (isRunning) return
    setGameTime((prev) => {
      const max = 99 * 60 + 59
      const next = Math.max(0, Math.min(max, prev + deltaSeconds))
      return next
    })
  }

  const adjustTimeDigit = (position: 0 | 1 | 2 | 3, delta: -1 | 1) => {
    if (isRunning || !showClockEditor) return

    setGameTime((prev) => {
      let mins = Math.floor(prev / 60)
      let secs = prev % 60

      const d0 = Math.floor(mins / 10)
      const d1 = mins % 10
      const d2 = Math.floor(secs / 10)
      const d3 = secs % 10

      let nd0 = d0
      let nd1 = d1
      let nd2 = d2
      let nd3 = d3

      const apply = (d: number, max: number) => {
        let next = d + delta
        if (next < 0) next = max
        if (next > max) next = 0
        return next
      }

      if (position === 0) nd0 = apply(d0, 9)
      if (position === 1) nd1 = apply(d1, 9)
      if (position === 2) nd2 = apply(d2, 5)
      if (position === 3) nd3 = apply(d3, 9)

      mins = nd0 * 10 + nd1
      secs = nd2 * 10 + nd3

      const maxTotal = 99 * 60 + 59
      const total = Math.max(0, Math.min(maxTotal, mins * 60 + secs))
      return total
    })
  }

  const opponentTeamIdForFreeThrows = useMemo(() => {
    if (!freeThrowDialogPlayer) return null
    if (!homeTeam || !awayTeam) return null
    return freeThrowDialogPlayer.teamSide === "home" ? awayTeam.id : homeTeam.id
  }, [freeThrowDialogPlayer, homeTeam, awayTeam])

  const opponentFoulsForFreeThrows = useMemo(
    () =>
      localEvents
        .filter((e) => e.type === "foul" && opponentTeamIdForFreeThrows && e.teamId === opponentTeamIdForFreeThrows)
        .slice()
        .reverse(),
    [localEvents, opponentTeamIdForFreeThrows],
  )

  // Estado para mostrar un aviso modal cuando un equipo entra en infracción (4 faltas de equipo)
  const [teamFoulAlert, setTeamFoulAlert] = useState<{
    side: "home" | "away"
    period: number
  } | null>(null)
  // Llevamos un registro de qué combinaciones (equipo, período) ya mostraron el aviso,
  // para no repetirlo más de una vez por cuarto/prórroga.
  const shownTeamFoulAlertsRef = useRef<Set<string>>(new Set())

  // Contadores de faltas por equipo para mostrar en el período actual.
  // - Períodos 1 a 3: se cuentan sólo las faltas de ese período.
  // - Desde el 4º período en adelante (incluidas todas las prórrogas): se
  //   acumulan todas las faltas cometidas desde el 4º período en adelante,
  //   de modo que las faltas de equipo del último cuarto se arrastran a los
  //   suplementarios.
  const teamFoulsInPeriod = useMemo(() => {
    if (!homeTeam || !awayTeam) return { home: 0, away: 0 }

    const fouls = localEvents.filter((e) => {
      if (e.type !== "foul") return false
      if (isStaffActorId(e.playerId)) return false
      if (period <= 3) return e.period === period
      // Desde el 4º cuarto en adelante, contamos todas las faltas desde el período 4
      return e.period >= 4
    })

    const homeFouls = fouls.filter((e) => e.teamId === homeTeam.id).length
    const awayFouls = fouls.filter((e) => e.teamId === awayTeam.id).length

    return { home: homeFouls, away: awayFouls }
  }, [homeTeam, awayTeam, localEvents, period])

  // Verificar si equipos están en infracción y disparar alerta cuando alcanzan 4 faltas
  useEffect(() => {
    setTeamFoulWarning({
      home: teamFoulsInPeriod.home >= 4,
      away: teamFoulsInPeriod.away >= 4,
    })

    const keyHome = `home-${period}`
    const keyAway = `away-${period}`
    const shown = shownTeamFoulAlertsRef.current

    // Si aún no mostramos el aviso para ese equipo en este período y ya tiene 4+ faltas, lo disparamos.
    if (!teamFoulAlert) {
      if (teamFoulsInPeriod.home >= 4 && !shown.has(keyHome)) {
        shown.add(keyHome)
        setTeamFoulAlert({ side: "home", period })
      } else if (teamFoulsInPeriod.away >= 4 && !shown.has(keyAway)) {
        shown.add(keyAway)
        setTeamFoulAlert({ side: "away", period })
      }
    }
  }, [teamFoulsInPeriod, period, teamFoulAlert])

  // Contadores de tiempos muertos por equipo
  const teamTimeouts = useMemo(
    () => {
      if (!homeTeam || !awayTeam) {
        return {
          home: { firstHalf: 0, secondHalf: 0, overtime: 0 },
          away: { firstHalf: 0, secondHalf: 0, overtime: 0 },
        }
      }

      const base = {
        home: { firstHalf: 0, secondHalf: 0, overtime: 0 },
        away: { firstHalf: 0, secondHalf: 0, overtime: 0 },
      }

      const timeouts = localEvents.filter((e) => e.type === "timeout")

      timeouts.forEach((e) => {
        const teamSide: "home" | "away" = e.teamId === homeTeam.id ? "home" : "away"

        if (e.period <= 2) {
          // Primera mitad: se cuentan hasta 2 tiempos muertos
          base[teamSide].firstHalf += 1
        } else if (e.period <= 4) {
          // Segunda mitad: se cuentan hasta 3 tiempos muertos
          base[teamSide].secondHalf += 1
        } else if (e.period === period) {
          // En prórrogas solo contamos los tiempos del período actual
          base[teamSide].overtime += 1
        }
      })

      // Regla FIBA adicional: en los últimos 2 minutos del último cuarto,
      // si un equipo aún NO usó ningún tiempo muerto en la segunda mitad
      // (tenía disponibles los 3), pierde uno automáticamente y solo puede
      // pedir 2 en total en esa mitad.
      if (period === 4 && gameTime <= 120) {
        (['home', 'away'] as const).forEach((side) => {
          if (base[side].secondHalf === 0) {
            base[side].secondHalf = 1
          }
        })
      }

      return base
    },
    [homeTeam, awayTeam, localEvents, period, gameTime],
  )

  // Función para verificar si una entidad (jugador, técnico, asistente o banca) está descalificada
  const isEntityDisqualified = (entityId: string): boolean => {
    const isStaff = isStaffActorId(entityId)

    // Jugadores: reglas estándar de 5 faltas y combinaciones especiales
    if (!isStaff) {
      const playerEvents = localEvents.filter((e) => e.playerId === entityId && e.type === "foul")

      const personalFouls = playerEvents.filter((e) => e.foulType === "personal").length
      const technicalFouls = playerEvents.filter((e) => e.foulType === "technical").length
      const unsportsmanlikeFouls = playerEvents.filter((e) => e.foulType === "unsportsmanlike").length
      const disqualifyingFouls = playerEvents.filter((e) => e.foulType === "disqualifying").length
      const fightFouls = playerEvents.filter((e) => e.foulType === "fight").length

      const personalEquivalentFouls = personalFouls + unsportsmanlikeFouls

      return (
        personalEquivalentFouls >= 5 ||
        technicalFouls >= 2 ||
        unsportsmanlikeFouls >= 2 ||
        (technicalFouls >= 1 && unsportsmanlikeFouls >= 1) ||
        disqualifyingFouls >= 1 ||
        fightFouls >= 1
      )
    }

    // Cuerpo técnico y banca
    const [kind, ...rest] = entityId.split("-")
    const teamId = rest.join("-") // UUID puede tener guiones

    const coachId = `tech-${teamId}`
    const benchId = `bench-${teamId}`

    const coachEvents = localEvents.filter((e) => e.type === "foul" && e.playerId === coachId)
    const benchEvents = localEvents.filter(
      (e) => e.type === "foul" && e.playerId === benchId && e.foulType === "technical",
    )

    const coachTechs = coachEvents.filter((e) => e.foulType === "technical").length
    const coachDisq = coachEvents.filter((e) => e.foulType === "disqualifying").length
    const coachFight = coachEvents.filter((e) => e.foulType === "fight").length
    const benchTechs = benchEvents.length

    // Técnicos y asistentes: 2 técnicas, o 1 descalificante, o 1 reyerta
    if (kind === "assist") {
      const selfEvents = localEvents.filter((e) => e.type === "foul" && e.playerId === entityId)
      const selfTechs = selfEvents.filter((e) => e.foulType === "technical").length
      const selfDisq = selfEvents.filter((e) => e.foulType === "disqualifying").length
      const selfFight = selfEvents.filter((e) => e.foulType === "fight").length
      return selfTechs >= 2 || selfDisq >= 1 || selfFight >= 1
    }

    // Head coach: 2 técnicas propias, o descalificante/reyerta, o
    // 3 técnicas a la banca, o 2 a la banca + 1 al técnico (regla combinada)
    if (kind === "tech") {
      return coachEjectedByTechnicals(coachTechs, benchTechs) || coachDisq >= 1 || coachFight >= 1
    }

    // Banca: se considera "agotada" al llegar a 3 técnicas o a la combinación con el DT
    if (kind === "bench") {
      const benchCombo = benchTechs >= 3 || (benchTechs >= 2 && coachTechs >= 1)
      return benchCombo
    }

    return false
  }

  // Asegurar que los jugadores descalificados nunca queden en onCourtPlayers
  useEffect(() => {
    setOnCourtPlayers((prev) => ({
      home: prev.home.filter((id) => !isEntityDisqualified(id)),
      away: prev.away.filter((id) => !isEntityDisqualified(id)),
    }))
  }, [localEvents])

  // Actualizar lista de jugadores descalificados
  const disqualifiedPlayers = useMemo(() => {
    const disqualified = new Set<string>()
    ;[...homePlayers, ...awayPlayers].forEach(player => {
      if (isEntityDisqualified(player.id)) {
        disqualified.add(player.id)
      }
    })
    return disqualified
  }, [localEvents, homePlayers, awayPlayers])

  // Estadísticas por jugador derivadas de los eventos locales
  const getPlayerStats = useCallback(
    (playerId: string) => {
      // Deduplicar eventos idénticos (pueden existir por reintentos offline/polling).
      // Clave: tipo + actor/víctima + periodo + tiempo + puntos/tiro.
      const seen = new Set<string>()
      const deduped = localEvents.filter((e) => {
        // Dedupe por id de evento, así series de libres con varios intentos
        // en el mismo instante no se colapsan entre sí.
        const key = e.id
        if (seen.has(key)) return false
        seen.add(key)
        return true
      })

      const playerEvents = deduped.filter((e) => e.playerId === playerId || e.victimPlayerId === playerId)

      // Minutos jugados basados en el contador en vivo
      let totalSeconds = playerSeconds[playerId] ?? 0

      // Fallback para partidos antiguos sin contador en vivo: usar la lógica basada en sustituciones
      if (!totalSeconds && playerEvents.length > 0) {
        const periods = new Set(playerEvents.map((e) => e.period))
        const PERIOD_SECONDS = 10 * 60

        for (const periodValue of periods) {
          const periodEvents = playerEvents.filter((e) => e.period === periodValue)
          if (!periodEvents.length) continue

          const subsIn = deduped.filter(
            (e) => e.period === periodValue && e.playerId === playerId && e.type === "substitution_in",
          )
          const subsOut = deduped.filter(
            (e) => e.period === periodValue && e.playerId === playerId && e.type === "substitution_out",
          )

          if (subsIn.length === 0 && subsOut.length === 0) {
            const wasInStartingFive =
              periodValue === 1
                ? onCourtPlayers.home.includes(playerId) || onCourtPlayers.away.includes(playerId)
                : false

            if (wasInStartingFive) {
              totalSeconds += PERIOD_SECONDS
            }
            continue
          }

          const timesInSeconds = periodEvents
            .map((e) => {
              const [mm, ss] = e.gameTime.split(":").map((v) => Number(v))
              if (!Number.isFinite(mm) || !Number.isFinite(ss)) return null
              return mm * 60 + ss
            })
            .filter((v): v is number => v !== null)

          if (!timesInSeconds.length) continue

          const maxRemaining = Math.max(...timesInSeconds)
          const minRemaining = Math.min(...timesInSeconds)

          if (Number.isFinite(maxRemaining) && Number.isFinite(minRemaining) && maxRemaining >= minRemaining) {
            const delta = maxRemaining - minRemaining
            totalSeconds += Math.min(delta, PERIOD_SECONDS)
          }
        }
      }

      const minutesPlayed = totalSeconds / 60

      let points = 0

      let t1Made = 0
      let t1Att = 0

      let t2Made = 0
      let t2Att = 0

      let t3Made = 0
      let t3Att = 0

      let rebounds = 0
      let assists = 0
      let steals = 0
      let turnovers = 0
      let blocksCommitted = 0
      let blocksReceived = 0
      let foulsCommitted = 0
      let foulsReceived = 0

      let rating = 0

      for (const e of deduped) {
        const isActor = e.playerId === playerId
        const isVictim = e.victimPlayerId === playerId

        if (!isActor && !isVictim) continue

        if (isActor) {
          // Anotaciones: la valoración suma 1 por cada punto anotado
          // (por eso un jugador con 10 pts parte de Val = 10).
          if (e.type === "shot" && e.shotType) {
            if (e.shotType === 2) {
              t2Att += 1
              if (e.made) {
                t2Made += 1
                points += 2
                rating += 2
              } else {
                // tiro de dos fallado
                rating -= 1
              }
            } else if (e.shotType === 3) {
              t3Att += 1
              if (e.made) {
                t3Made += 1
                points += 3
                rating += 3
              } else {
                // tiro de tres fallado
                rating -= 1
              }
            }
          } else if (e.type === "free_throw") {
            // Algunos eventos de libres representan una serie completa (por ejemplo, 2/2),
            // usando e.points = 2 y made = true. En esos casos contamos varios intentos.
            const freePoints = typeof e.points === "number" && e.points > 0 ? e.points : 1
            t1Att += freePoints
            if (e.made) {
              t1Made += freePoints
              points += freePoints
              rating += freePoints
            } else {
              // Todos los libres fallados en esta serie
              rating -= freePoints
            }
          }

          if (e.type === "rebound") {
            rebounds += 1
            rating += 1
          }
          if (e.type === "assist") {
            assists += 1
            rating += 1
          }
          if (e.type === "steal") {
            steals += 1
            rating += 1
          }
          if (e.type === "turnover") {
            turnovers += 1
            rating -= 1
          }
          if (e.type === "block") {
            blocksCommitted += 1
            rating += 1
          }
          if (e.type === "foul") {
            foulsCommitted += 1
            rating -= 1
          }
        }

        if (isVictim) {
          if (e.type === "block") {
            blocksReceived += 1
            rating -= 1
          }
          if (e.type === "foul") {
            foulsReceived += 1
            rating += 1
          }
        }
      }

      return {
        minutes: minutesPlayed,
        points,
        t1Made,
        t1Att,
        t2Made,
        t2Att,
        t3Made,
        t3Att,
        rebounds,
        assists,
        steals,
        turnovers,
        blocksCommitted,
        blocksReceived,
        foulsCommitted,
        foulsReceived,
        rating,
      }
    },
    [localEvents, onCourtPlayers.home, onCourtPlayers.away, playerSeconds],
  )

  // Jugadores visibles en paneles (solo los en cancha si hay definición)
  const visibleHomePlayers = useMemo(
    () =>
      onCourtPlayers.home.length
        ? homePlayers
            .filter((p) => onCourtPlayers.home.includes(p.id))
            .slice()
            .sort((a, b) => (a.jerseyNumber ?? 0) - (b.jerseyNumber ?? 0))
        : homePlayers.slice().sort((a, b) => (a.jerseyNumber ?? 0) - (b.jerseyNumber ?? 0)),
    [homePlayers, onCourtPlayers.home],
  )

  const visibleAwayPlayers = useMemo(
    () =>
      onCourtPlayers.away.length
        ? awayPlayers
            .filter((p) => onCourtPlayers.away.includes(p.id))
            .slice()
            .sort((a, b) => (a.jerseyNumber ?? 0) - (b.jerseyNumber ?? 0))
        : awayPlayers.slice().sort((a, b) => (a.jerseyNumber ?? 0) - (b.jerseyNumber ?? 0)),
    [awayPlayers, onCourtPlayers.away],
  )

  // Lados visuales en la pestaña Cancha (solo afectan layout, no la lógica interna)
  const leftTeamSide: "home" | "away" = flipSides ? "away" : "home"
  const rightTeamSide: "home" | "away" = flipSides ? "home" : "away"
  const leftTeam = leftTeamSide === "home" ? homeTeam : awayTeam
  const rightTeam = rightTeamSide === "home" ? homeTeam : awayTeam
  const leftColor = leftTeamSide === "home" ? homeColor : awayColor
  const rightColor = rightTeamSide === "home" ? homeColor : awayColor
  const leftVisiblePlayers = leftTeamSide === "home" ? visibleHomePlayers : visibleAwayPlayers
  const rightVisiblePlayers = rightTeamSide === "home" ? visibleHomePlayers : visibleAwayPlayers
  const leftOnCourtIds = leftTeamSide === "home" ? onCourtPlayers.home : onCourtPlayers.away
  const rightOnCourtIds = rightTeamSide === "home" ? onCourtPlayers.home : onCourtPlayers.away
  const leftAllPlayers = leftTeamSide === "home" ? homePlayers : awayPlayers
  const rightAllPlayers = rightTeamSide === "home" ? homePlayers : awayPlayers

  const getFreeThrowCountForFoul = (foul: MatchEvent): 1 | 2 | 3 => {
    // Simplificamos: siempre permitimos hasta 3 tiros libres en el diálogo.
    // La cantidad efectiva quedará determinada por lo que el operador marque
    // (aciertos/fallos en cada uno de los 3 intentos posibles).
    return 3
  }

  // Función para determinar si una falta personal da tiros libres por infracción de equipo
  const getTeamFoulFreeThrows = (teamSide: "home" | "away"): 0 | 2 => {
    const fouls = teamFoulsInPeriod[teamSide]
    return fouls >= 5 ? 2 : 0 // A partir de 5 faltas, 2 tiros libres
  }

  // Solicitar tiempo muerto para un equipo
  const requestTimeout = useCallback(
    (teamSide: "home" | "away") => {
      if (match?.status !== "en_juego") return false
      if (!homeTeam || !awayTeam) return false
      if (
        pendingReboundTeamId ||
        pendingAssistTeamId ||
        pendingFreeThrow ||
        pendingPersonalFoul ||
        pendingBlock ||
        pendingTurnover
      ) {
        return false
      }

      const teamId = teamSide === "home" ? homeTeam.id : awayTeam.id
      const timeouts = teamTimeouts[teamSide]
      const totalUsed = timeouts.firstHalf + timeouts.secondHalf + timeouts.overtime

      // Reglas: 2 tiempos en la primera mitad (P1-2), 3 en la segunda mitad (P3-4), total 5.
      // En prórrogas: 1 tiempo por equipo y por prórroga, independiente de los anteriores.
      if (period <= 2) {
        if (timeouts.firstHalf >= 2) return false
        if (totalUsed >= 5) return false
      } else if (period <= 4) {
        if (timeouts.secondHalf >= 3) return false
        if (totalUsed >= 5) return false
      } else {
        if (timeouts.overtime >= 1) return false
      }

      const event: MatchEvent = {
        id: newEventId(),
        matchId,
        playerId: null,
        teamId,
        type: "timeout",
        period,
        timestamp: new Date(),
        gameTime: formatTime(gameTime),
      }

      // Detenemos el reloj al registrar un tiempo muerto
      setIsRunning(false)
      setLocalEvents((prev) => [...prev, event])
      addMatchEvent(event)
      setSyncStatus("pending")

      if (!isOnline) {
        console.log("[events] Timeout created offline, marking as pending", { id: event.id })
        setPendingEventIds((prev) => (prev.includes(event.id) ? prev : [...prev, event.id]))
      } else {
        void (async () => {
          const ok = await sendEventToServer(event)
          if (!ok) {
            console.log("[events] Timeout send failed, marking as pending", { id: event.id })
            setPendingEventIds((prev) => (prev.includes(event.id) ? prev : [...prev, event.id]))
          }
        })()
      }
      return true
    },
    [
      match?.status,
      homeTeam,
      awayTeam,
      teamTimeouts,
      period,
      gameTime,
      matchId,
      pendingReboundTeamId,
      pendingAssistTeamId,
      pendingFreeThrow,
      pendingPersonalFoul,
      pendingBlock,
      pendingTurnover,
      addMatchEvent,
    ],
  )

  // Cuenta regresiva visual de tiempo muerto (60s)
  useEffect(() => {
    if (timeoutCountdown === null) return
    if (timeoutCountdown <= 0) {
      setTimeoutCountdown(null)
      setTimeoutTeamSide(null)
      setTimeoutMinimized(false)
      return
    }

    const id = window.setInterval(() => {
      setTimeoutCountdown((prev) => (prev !== null ? Math.max(prev - 1, 0) : null))
    }, 1000)

    return () => window.clearInterval(id)
  }, [timeoutCountdown])

  // Add foul
  const addFoul = useCallback(
    (
      playerId: string,
      teamSide: "home" | "away",
      foulType: MatchEvent["foulType"] = "personal",
      victimPlayerId?: string | null,
    ) => {
      if (match?.status !== "en_juego" || !homeTeam || !awayTeam) return

      // Verificar si la entidad (jugador / staff / banca) ya está descalificada
      if (isEntityDisqualified(playerId)) {
        return
      }

      const victimTeamId =
        typeof victimPlayerId === "string" ? (teamSide === "home" ? awayTeam.id : homeTeam.id) : undefined

      const event: MatchEvent = {
        id: newEventId(),
        matchId,
        playerId,
        teamId: teamSide === "home" ? homeTeam.id : awayTeam.id,
        type: "foul",
        foulType,
        period,
        timestamp: new Date(),
        gameTime: formatTime(gameTime),
        victimTeamId,
        victimPlayerId: victimPlayerId ?? null,
      }

      setLocalEvents((prev) => [...prev, event])
      addMatchEvent(event)
      setSyncStatus("pending")

      if (!isOnline) {
        console.log("[events] Foul created offline, marking as pending", { id: event.id, foulType })
        setPendingEventIds((prev) => (prev.includes(event.id) ? prev : [...prev, event.id]))
      } else {
        void (async () => {
          const ok = await sendEventToServer(event)
          if (!ok) {
            console.log("[events] Foul send failed, marking as pending", { id: event.id, foulType })
            setPendingEventIds((prev) => (prev.includes(event.id) ? prev : [...prev, event.id]))
          }
        })()
      }

      // Verificar si el equipo entra en infracción con esta falta
      const isStaffFoul = isStaffActorId(playerId)
      const currentTeamFouls = teamFoulsInPeriod[teamSide] + 1
      if (!isStaffFoul && currentTeamFouls === 4) {
        // El equipo acaba de entrar en infracción
        console.log(`Equipo ${teamSide} entra en infracción (4 faltas)`)
      }

      // Si esta falta provoca que el jugador quede descalificado, sacarlo de la cancha y abrir sustitución.
      // Solo aplicamos esta lógica para jugadores (no staff/banca), que son los que aparecen en onCourtPlayers.
      const nextEventsForPlayer = [...localEvents, event].filter((e) => e.playerId === playerId && e.type === "foul")
      const personalFouls = nextEventsForPlayer.filter((e) => e.foulType === "personal").length
      const technicalFouls = nextEventsForPlayer.filter((e) => e.foulType === "technical").length
      const unsportsmanlikeFouls = nextEventsForPlayer.filter((e) => e.foulType === "unsportsmanlike").length
      const disqualifyingFouls = nextEventsForPlayer.filter((e) => e.foulType === "disqualifying").length
      const fightFouls = nextEventsForPlayer.filter((e) => e.foulType === "fight").length

      const personalEquivalentFouls = personalFouls + unsportsmanlikeFouls

      const nowDisqualified =
        personalEquivalentFouls >= 5 ||
        technicalFouls >= 2 ||
        unsportsmanlikeFouls >= 2 ||
        (technicalFouls >= 1 && unsportsmanlikeFouls >= 1) ||
        disqualifyingFouls >= 1 ||
        fightFouls >= 1

      if (nowDisqualified && !isStaffFoul) {
        // Sacar al jugador de la cancha si estaba en onCourtPlayers
        const currentOnCourt = onCourtPlayers[teamSide].filter((id) => id !== playerId)
        if (currentOnCourt.length !== onCourtPlayers[teamSide].length) {
          setOnCourtPlayers((prev) => ({ ...prev, [teamSide]: currentOnCourt }))
        }

        // Abrir diálogo de sustituciones para este equipo, proponiendo como selección actual
        // los jugadores que permanecen en cancha (sin el expulsado).
        setSubsDialogTeamSide(teamSide)
        setSubsSelection(currentOnCourt)
        setShowSubsDialog(true)
      }
    },
    [
      matchId,
      homeTeam,
      awayTeam,
      period,
      gameTime,
      addMatchEvent,
      isEntityDisqualified,
      teamFoulsInPeriod,
      isOnline,
      sendEventToServer,
      localEvents,
      onCourtPlayers,
    ],
  )

  // Undo last action
  const undoLastAction = () => {
    if (localEvents.length === 0 || pendingSyncRef.current) return

    const lastEvent = localEvents[localEvents.length - 1]
    const teamSideForEvent: "home" | "away" | null =
      lastEvent.teamId === homeTeam?.id ? "home" : lastEvent.teamId === awayTeam?.id ? "away" : null

    if (lastEvent.type === "points" && lastEvent.points) {
      if (lastEvent.teamId === homeTeam?.id) setHomeScore((prev) => Math.max(0, prev - lastEvent.points!))
      else setAwayScore((prev) => Math.max(0, prev - lastEvent.points!))
    }

    if (lastEvent.type === "shot" && lastEvent.made && lastEvent.shotType) {
      if (lastEvent.teamId === homeTeam?.id) setHomeScore((prev) => Math.max(0, prev - lastEvent.shotType!))
      else setAwayScore((prev) => Math.max(0, prev - lastEvent.shotType!))
    }

    if (lastEvent.type === "free_throw" && lastEvent.made) {
      if (lastEvent.teamId === homeTeam?.id) setHomeScore((prev) => Math.max(0, prev - 1))
      else setAwayScore((prev) => Math.max(0, prev - 1))
    }

    if (lastEvent.type === "shot" && lastEvent.made === false) {
      setPendingReboundTeamId(null)
    }

    // Deshacer sustituciones: mover jugadores de vuelta según el último evento
    if (teamSideForEvent && lastEvent.type === "substitution_in" && lastEvent.playerId) {
      setOnCourtPlayers((prev) => ({
        ...prev,
        [teamSideForEvent]: prev[teamSideForEvent].filter((id) => id !== lastEvent.playerId),
      }))
    }

    if (teamSideForEvent && lastEvent.type === "substitution_out" && lastEvent.playerId) {
      setOnCourtPlayers((prev) => {
        const current = prev[teamSideForEvent]
        if (current.includes(lastEvent.playerId!)) return prev
        return {
          ...prev,
          [teamSideForEvent]: [...current, lastEvent.playerId!],
        }
      })
    }

    // Deshacer una falta que podía haber descalificado al jugador: si al quitarla ya no está descalificado,
    // permitir que vuelva a estar en cancha (si no fue sustituido después).
    if (teamSideForEvent && lastEvent.type === "foul" && lastEvent.playerId &&
        !isStaffActorId(lastEvent.playerId)) {
      const remainingFouls = localEvents
        .slice(0, -1)
        .filter((e) => e.playerId === lastEvent.playerId && e.type === "foul")

      const personalFouls = remainingFouls.filter((e) => e.foulType === "personal").length
      const technicalFouls = remainingFouls.filter((e) => e.foulType === "technical").length
      const unsportsmanlikeFouls = remainingFouls.filter((e) => e.foulType === "unsportsmanlike").length
      const disqualifyingFouls = remainingFouls.filter((e) => e.foulType === "disqualifying").length
      const fightFouls = remainingFouls.filter((e) => e.foulType === "fight").length

      const personalEquivalentFouls = personalFouls + unsportsmanlikeFouls

      const stillDisqualified =
        personalEquivalentFouls >= 5 ||
        technicalFouls >= 2 ||
        unsportsmanlikeFouls >= 2 ||
        (technicalFouls >= 1 && unsportsmanlikeFouls >= 1) ||
        disqualifyingFouls >= 1 ||
        fightFouls >= 1

      if (!stillDisqualified) {
        setOnCourtPlayers((prev) => {
          const current = prev[teamSideForEvent]
          if (current.includes(lastEvent.playerId!)) return prev
          // Lo agregamos de vuelta al final; si no hay lugar por una sustitución posterior, el usuario puede ajustar.
          return {
            ...prev,
            [teamSideForEvent]: [...current, lastEvent.playerId!],
          }
        })
      }
    }

    setPendingAssistTeamId(null)
    setPendingAssistScorerId(null)
    setPendingFreeThrow(null)

    setLocalEvents((prev) => prev.slice(0, -1))
    setPendingEventIds((prev) => prev.filter((id) => id !== lastEvent.id))
    removeLastMatchEvent(matchId)

    if (!isOnline) {
      // Guardar borrado pendiente para cuando vuelva la conexión
      setPendingDeleteEventIds((prev) => (prev.includes(lastEvent.id) ? prev : [...prev, lastEvent.id]))
    } else {
      void (async () => {
        try {
          const { data: sessionData } = await supabase.auth.getSession()
          const token = sessionData.session?.access_token
          if (!token) {
            setPendingDeleteEventIds((prev) => (prev.includes(lastEvent.id) ? prev : [...prev, lastEvent.id]))
            return
          }

          const res = await fetch(`/api/mesa/matches/${matchId}/events`, {
            method: "DELETE",
            headers: {
              "content-type": "application/json",
              authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ eventId: lastEvent.id }),
          })

          if (!res.ok) {
            console.error("[events] Failed to delete event on undo (status)", { id: lastEvent.id, status: res.status })
            setPendingDeleteEventIds((prev) => (prev.includes(lastEvent.id) ? prev : [...prev, lastEvent.id]))
          }
        } catch (error) {
          console.error("[events] Failed to delete event on undo", { id: lastEvent.id, error })
          setPendingDeleteEventIds((prev) => (prev.includes(lastEvent.id) ? prev : [...prev, lastEvent.id]))
        }
      })()
    }
  }

  // Cancelar la visualización del tiempo muerto (skipping del minuto en pantalla)
  // El tiempo muerto ya quedó registrado como evento y se cuenta para el equipo.
  const cancelActiveTimeout = () => {
    setTimeoutCountdown(null)
    setTimeoutTeamSide(null)
    setTimeoutMinimized(false)
  }

  const persistMatch = useCallback(
    async (payload: {
      status?: "programado" | "en_juego" | "finalizado" | "suspendido" | "demorado"
      homeScore?: number
      awayScore?: number
      statusReason?: string
    }) => {
      const { data: sessionData } = await supabase.auth.getSession()
      const token = sessionData.session?.access_token
      if (!token) {
        setSyncStatus("error")
        throw new Error("La sesión expiró. Volvé a iniciar sesión para finalizar el partido.")
      }

      const res = await fetch(`/api/mesa/matches/${matchId}`, {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      })

      if (!res.ok) {
        setSyncStatus("error")
        const result = await res.json().catch(() => null)
        throw new Error(result?.error ?? "No se pudo guardar el resultado del partido.")
      }
    },
    [matchId, supabase],
  )

  // Registro ligero de hora de inicio cuando la mesa toca Play por primera vez.
  // No cambia estado ni marcador, sólo asegura que started_at quede seteado.
  const ensureMatchStartedAt = useCallback(async () => {
    if (startRegisteredFromMesa) return

    const { data: sessionData } = await supabase.auth.getSession()
    const token = sessionData.session?.access_token
    if (!token) {
      return
    }

    try {
      const res = await fetch(`/api/mesa/matches/${matchId}`, {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${token}`,
        },
        // Enviamos un payload vacío: el backend sólo usará esto si ya hay cambios
        // de estado/puntaje o reglas adicionales. Aquí nos interesa que, si el
        // partido ya está en juego sin started_at, un futuro ajuste pueda setearlo.
        body: JSON.stringify({}),
      })

      if (res.ok) {
        setStartRegisteredFromMesa(true)
      }
    } catch {
      // No bloqueamos el flujo de la mesa si esto falla.
    }
  }, [matchId, startRegisteredFromMesa, supabase])

  // End match
  const endMatch = async () => {
    if (ending) return
    setEnding(true)
    setEndError(null)
    try {
      if (pendingEventIds.length > 0) {
        throw new Error("Hay jugadas pendientes de subir. Esperá a que se sincronicen antes de finalizar.")
      }
      if (pendingJerseyChanges.length > 0 || jerseySyncRef.current) {
        throw new Error("Hay dorsales pendientes de confirmar. Podés seguir jugando, pero sincronizalos antes de finalizar.")
      }
      const trimmedObservations = observations.trim()
      let statusReason: string | undefined
      if (signedUnderProtest && trimmedObservations) {
        statusReason = `protesta: ${trimmedObservations}`
      } else if (signedUnderProtest) {
        statusReason = "protesta: sin_detalle"
      } else if (trimmedObservations) {
        statusReason = trimmedObservations
      }

      setSyncStatus("syncing")
      if (storeMatch) {
        updateMatch(matchId, { status: "finalizado", homeScore, awayScore })
      } else {
        const { data: sessionData } = await supabase.auth.getSession()
        const token = sessionData.session?.access_token
        if (!token) throw new Error("La sesión expiró. Volvé a iniciar sesión para guardar las estadísticas.")
        const allPlayers = [...homePlayers, ...awayPlayers]
        if (!allPlayers.length) throw new Error("No se cargaron los jugadores. No se pueden guardar las estadísticas.")
        const statsPayload = allPlayers.map((player) => {
          const {
            minutes,
            points,
            t1Made,
            t1Att,
            t2Made,
            t2Att,
            t3Made,
            t3Att,
            rebounds,
            assists,
            steals,
            turnovers,
            blocksCommitted,
            blocksReceived,
            foulsCommitted,
            foulsReceived,
            rating,
          } = getPlayerStats(player.id)

          return {
            playerId: player.id,
            teamId: player.teamId,
            minutes,
            points,
            t1Made,
            t1Att,
            t2Made,
            t2Att,
            t3Made,
            t3Att,
            rebounds,
            assists,
            steals,
            turnovers,
            blocksCommitted,
            blocksReceived,
            foulsCommitted,
            foulsReceived,
            rating,
          }
        })

        const response = await fetch(`/api/mesa/matches/${matchId}/stats`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ stats: statsPayload }),
        })
        if (!response.ok) {
          const result = await response.json().catch(() => null)
          throw new Error(result?.error ?? "No se pudieron guardar las estadísticas de los jugadores.")
        }

        // El resultado se cierra solo después de confirmar las estadísticas por jugador.
        await persistMatch({ status: "finalizado", homeScore, awayScore, statusReason })
      }

      setSyncStatus("synced")
      router.push("/mesa")
    } catch (error) {
      setSyncStatus("error")
      setEndError(error instanceof Error ? error.message : "No se pudo finalizar el partido. Intentá de nuevo.")
    } finally {
      setEnding(false)
    }
  }

  // Sync simulation
  useEffect(() => {
    if (!storeMatch) return
    if (match?.status === "en_juego" && syncStatus === "pending" && isOnline) {
      const timer = setTimeout(() => {
        // El store es solo para partidos de prueba; los reales se sincronizan por las APIs.
        if (storeMatch) {
          try {
            updateMatch(matchId, { homeScore, awayScore })
          } catch (error) {
            console.warn("[planilla] No se pudo actualizar el partido de prueba en el store", error)
          }
        }
        if (pendingEventIds.length === 0) setSyncStatus("synced")
      }, 1000)
      return () => clearTimeout(timer)
    }
  }, [syncStatus, isOnline, match?.status, matchId, homeScore, awayScore, updateMatch, storeMatch, pendingEventIds.length])

  if (dbError) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <p className="text-muted-foreground">{dbError}</p>
      </div>
    )
  }

  if (dbLoading || !prePlanillaReady || !actaReady) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <p className="text-muted-foreground">Recuperando acta completa...</p>
      </div>
    )
  }

  if (!match || !homeTeam || !awayTeam) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <p className="text-muted-foreground">Partido no encontrado</p>
      </div>
    )
  }

  const getPlayerTeam = (playerId: string): { teamId: string; teamSide: "home" | "away" } | null => {
    const homePlayer = homePlayers.find((p) => p.id === playerId)
    if (homePlayer) return { teamId: homePlayer.teamId, teamSide: "home" }
    const awayPlayer = awayPlayers.find((p) => p.id === playerId)
    if (awayPlayer) return { teamId: awayPlayer.teamId, teamSide: "away" }
    return null
  }

  const getShotTypeByPosition = (x: number, y: number, teamSide: "home" | "away") => {
    // Las coords (x,y) vienen en "modelo" (portrait 0..1) pero el dibujo y el toque son landscape.
    // Usamos la misma transformación inversa que aplica ShotMap:
    // model = { x: 1 - uiY, y: uiX } => uiX = model.y, uiY = 1 - model.x
    // y llevamos a coordenadas del SVG (viewBox 1000x536).
    const sx = y * 1000
    const sy = (1 - x) * 536

    // Si flipSides está activo, el equipo que se ve a la derecha usa el aro derecho como "propio".
    // Para mantener la lógica simple, definimos un lado efectivo del aro que depende de flipSides.
    const effectiveSide: "home" | "away" = flipSides
      ? teamSide === "home"
        ? "away"
        : "home"
      : teamSide

    const isLeftHoop = effectiveSide === "home"
    const hoop = isLeftHoop ? { x: 55, y: 268 } : { x: 945, y: 268 }

    // Geometría exacta del SVG actual:
    // - rectas de esquina: y=52 y y=484 desde x=18 hasta x=200 (lado izq)
    // - arco: círculo de radio 260 centrado en el aro, empalmando en x=200
    const yMin = 52
    const yMax = 484
    const arcR = 260
    const joinX = 200

    // Por definición del dibujo, el 2P es "dentro" de la línea de 3 del aro correspondiente.
    // En el lado opuesto del campo siempre queda afuera => 3P.
    const inBand = sy >= yMin && sy <= yMax
    if (!inBand) return 3

    const dist = Math.hypot(sx - hoop.x, sy - hoop.y)
    if (isLeftHoop) {
      const insideThree = sx <= joinX || dist <= arcR
      return insideThree ? 2 : 3
    }

    const insideThree = sx >= 1000 - joinX || dist <= arcR
    return insideThree ? 2 : 3
  }

  const registerShot = (x: number, y: number, made: boolean) => {
    if (match.status !== "en_juego") return
    if (!selectedPlayerId) return
    if (pendingReboundTeamId) return
    if (pendingFreeThrow) return
    if (pendingPersonalFoul) return
    if (pendingBlock) return
    if (pendingTurnover) return

    // Si había una asistencia pendiente del tiro anterior y se realiza un nuevo tiro,
    // descartamos la asistencia pendiente.
    if (pendingAssistTeamId || pendingAssistScorerId) {
      setPendingAssistTeamId(null)
      setPendingAssistScorerId(null)
    }

    const playerTeam = getPlayerTeam(selectedPlayerId)
    if (!playerTeam) return

    const shotType = getShotTypeByPosition(x, y, playerTeam.teamSide)
    const event: MatchEvent = {
      id: newEventId(),
      matchId,
      playerId: selectedPlayerId,
      teamId: playerTeam.teamId,
      type: "shot",
      shotType,
      made,
      x,
      y,
      period,
      timestamp: new Date(),
      gameTime: formatTime(gameTime),
    }

    if (made) {
      if (playerTeam.teamSide === "home") setHomeScore((prev) => prev + shotType)
      else setAwayScore((prev) => prev + shotType)

      // Habilitar asistencia opcional para este tiro convertido
      setPendingAssistTeamId(playerTeam.teamId)
      setPendingAssistScorerId(selectedPlayerId)

      // Mostrar flash visual del puntaje convertido
      setLastScoreFlash({ teamSide: playerTeam.teamSide, points: shotType })
      window.setTimeout(() => {
        setLastScoreFlash((current) => (current && current.teamSide === playerTeam.teamSide && current.points === shotType ? null : current))
      }, 900)
    } else {
      setPendingReboundTeamId(playerTeam.teamId)
    }

    setLocalEvents((prev) => [...prev, event])
    addMatchEvent(event)
    setSyncStatus("pending")

    // Si no hay conexión en este momento, marcamos el evento como pendiente
    // para que el efecto de reintento lo envíe cuando vuelva internet.
    if (!isOnline) {
      console.log("[events] Shot created offline, marking as pending", { id: event.id })
      setPendingEventIds((prev) => (prev.includes(event.id) ? prev : [...prev, event.id]))
      return
    }

    // Si hay conexión, intentamos enviarlo ahora mismo; si falla, también lo dejamos pendiente.
    void (async () => {
      const ok = await sendEventToServer(event)
      if (!ok) {
        console.log("[events] Shot send failed, marking as pending", { id: event.id })
        setPendingEventIds((prev) => (prev.includes(event.id) ? prev : [...prev, event.id]))
      }
    })()
  }

  const startFreeThrows = (total: 1 | 2 | 3) => {
    if (match.status !== "en_juego") return
    if (!selectedPlayerId) return
    if (pendingReboundTeamId || pendingAssistTeamId || pendingFreeThrow || pendingPersonalFoul || pendingBlock || pendingTurnover)
      return

    const playerTeam = getPlayerTeam(selectedPlayerId)
    if (!playerTeam) return

    setPendingFreeThrow({
      playerId: selectedPlayerId,
      teamId: playerTeam.teamId,
      teamSide: playerTeam.teamSide,
      total,
      current: 1,
    })
  }

  const registerFreeThrowAttempt = (made: boolean) => {
    if (match.status !== "en_juego") return
    if (!pendingFreeThrow) return

    const { playerId, teamId, teamSide, total, current } = pendingFreeThrow

    const event: MatchEvent = {
      id: newEventId(),
      matchId,
      playerId,
      teamId,
      type: "free_throw",
      made,
      period,
      timestamp: new Date(),
      gameTime: formatTime(gameTime),
    }

    if (made) {
      if (teamSide === "home") setHomeScore((prev) => prev + 1)
      else setAwayScore((prev) => prev + 1)
    } else if (current === total) {
      setPendingReboundTeamId(teamId)
    }

    setLocalEvents((prev) => [...prev, event])
    addMatchEvent(event)
    setSyncStatus("pending")

    if (!isOnline) {
      console.log("[events] Free throw created offline, marking as pending", { id: event.id })
      setPendingEventIds((prev) => (prev.includes(event.id) ? prev : [...prev, event.id]))
    } else {
      void (async () => {
        const ok = await sendEventToServer(event)
        if (!ok) {
          console.log("[events] Free throw send failed, marking as pending", { id: event.id })
          setPendingEventIds((prev) => (prev.includes(event.id) ? prev : [...prev, event.id]))
        }
      })()
    }

    if (current >= total) {
      setPendingFreeThrow(null)
    } else {
      setPendingFreeThrow({ playerId, teamId, teamSide, total, current: current + 1 })
    }
  }

  const registerAssist = (playerId: string) => {
    if (match.status !== "en_juego") return
    if (pendingPersonalFoul) return
    if (pendingBlock) return
    if (pendingTurnover) return
    if (!pendingAssistTeamId || !pendingAssistScorerId) return
    if (playerId === pendingAssistScorerId) return

    const playerTeam = getPlayerTeam(playerId)
    if (!playerTeam) return
    if (playerTeam.teamId !== pendingAssistTeamId) return

    const event: MatchEvent = {
      id: newEventId(),
      matchId,
      playerId,
      teamId: playerTeam.teamId,
      type: "assist",
      period,
      timestamp: new Date(),
      gameTime: formatTime(gameTime),
    }

    setPendingAssistTeamId(null)
    setPendingAssistScorerId(null)
    setLocalEvents((prev) => [...prev, event])
    addMatchEvent(event)
    setSyncStatus("pending")

    if (!isOnline) {
      console.log("[events] Assist created offline, marking as pending", { id: event.id })
      setPendingEventIds((prev) => (prev.includes(event.id) ? prev : [...prev, event.id]))
      return
    }

    void (async () => {
      const ok = await sendEventToServer(event)
      if (!ok) {
        console.log("[events] Assist send failed, marking as pending", { id: event.id })
        setPendingEventIds((prev) => (prev.includes(event.id) ? prev : [...prev, event.id]))
      }
    })()
  }

  const registerRebound = (playerId: string) => {
    if (match.status !== "en_juego") return
    if (pendingPersonalFoul) return
    if (pendingBlock) return
    if (pendingTurnover) return
    if (!pendingReboundTeamId) return
    const playerTeam = getPlayerTeam(playerId)
    if (!playerTeam) return

    const reboundType: MatchEvent["reboundType"] = playerTeam.teamId === pendingReboundTeamId ? "offensive" : "defensive"
    const event: MatchEvent = {
      id: newEventId(),
      matchId,
      playerId,
      teamId: playerTeam.teamId,
      type: "rebound",
      reboundType,
      period,
      timestamp: new Date(),
      gameTime: formatTime(gameTime),
    }

    setPendingReboundTeamId(null)
    setLocalEvents((prev) => [...prev, event])
    addMatchEvent(event)
    setSyncStatus("pending")

    if (!isOnline) {
      console.log("[events] Rebound created offline, marking as pending", { id: event.id })
      setPendingEventIds((prev) => (prev.includes(event.id) ? prev : [...prev, event.id]))
      return
    }

    void (async () => {
      const ok = await sendEventToServer(event)
      if (!ok) {
        console.log("[events] Rebound send failed, marking as pending", { id: event.id })
        setPendingEventIds((prev) => (prev.includes(event.id) ? prev : [...prev, event.id]))
      }
    })()
  }

  const finalizeTurnover = (stealerId: string | null) => {
    if (!pendingTurnover) return
    const loserTeam = getPlayerTeam(pendingTurnover.loserId)
    if (!loserTeam) {
      setPendingTurnover(null)
      return
    }

    const baseEvent: MatchEvent = {
      id: newEventId(),
      matchId,
      playerId: pendingTurnover.loserId,
      teamId: loserTeam.teamId,
      type: "turnover",
      period,
      timestamp: new Date(),
      gameTime: formatTime(gameTime),
    }

    const events: MatchEvent[] = [baseEvent]

    if (stealerId) {
      const stealerTeam = getPlayerTeam(stealerId)
      if (stealerTeam) {
        events.push({
          id: newEventId(),
          matchId,
          playerId: stealerId,
          teamId: stealerTeam.teamId,
          type: "steal",
          period,
          timestamp: new Date(),
          gameTime: formatTime(gameTime),
        })
      }
    }

    setLocalEvents((prev) => [...prev, ...events])
    events.forEach((ev) => addMatchEvent(ev))
    setSyncStatus("pending")

    if (!isOnline) {
      console.log("[events] Turnover/steal created offline, marking as pending", {
        ids: events.map((e) => e.id),
      })
      setPendingEventIds((prev) => {
        const next = [...prev]
        events.forEach((ev) => {
          if (!next.includes(ev.id)) next.push(ev.id)
        })
        return next
      })
    } else {
      void (async () => {
        const failed: string[] = []
        for (const ev of events) {
          const ok = await sendEventToServer(ev)
          if (!ok) failed.push(ev.id)
        }
        if (failed.length) {
          console.log("[events] Some turnover/steal events failed to send, marking as pending", { failed })
          setPendingEventIds((prev) => {
            const next = [...prev]
            failed.forEach((id) => {
              if (!next.includes(id)) next.push(id)
            })
            return next
          })
        }
      })()
    }
    setPendingTurnover(null)
  }

  const PlayerButton = ({ player, teamSide }: { player: Player; teamSide: "home" | "away" }) => {
    const { points: playerPoints, foulsCommitted: playerFouls } = getPlayerStats(player.id)

    const isSelected = selectedPlayerId === player.id
    const isDisqualified = disqualifiedPlayers.has(player.id)
    const isCaptain = teamSide === "home" ? captainHomeId === player.id : captainAwayId === player.id

    const baseBgColor = teamSide === "home" ? `${homeColor}14` : `${awayColor}14`
    const federatedCategory = player.federatedCategory === "primera" ? "FP"
      : player.federatedCategory === "segunda" ? "FD"
      : player.federatedCategory === "u21" ? "U21"
      : player.federatedCategory === "u23" ? "U23"
      : null

    return (
      <div
        className={`rounded-lg border p-2 landscape:p-1 ${isSelected ? "border-primary" : ""} ${isDisqualified ? "border-red-500 bg-red-50" : ""}`}
        style={!isDisqualified ? { backgroundColor: baseBgColor } : undefined}
      >
        <button
          type="button"
          className="w-full"
          disabled={isDisqualified}
          onClick={() => {
            if (pendingFreeThrow) {
              return
            }
            // Si hay una falta personal pendiente, este jugador es quien LA RECIBE.
            // La falta se contabiliza sobre el jugador que la cometió (botón que inició la acción),
            // y este jugador de la cancha es quien la recibe.
            if (pendingPersonalFoul) {
              if (pendingPersonalFoul.targetTeamSide === teamSide) {
                addFoul(
                  pendingPersonalFoul.committerId,
                  pendingPersonalFoul.committerTeamSide,
                  pendingPersonalFoul.foulType ?? "personal",
                  player.id,
                )
                setPendingPersonalFoul(null)
              }
              return
            }
            // Pérdida/Recuperación: este jugador es quien RECUPERA la pelota
            if (pendingTurnover) {
              if (pendingTurnover.targetTeamSide === teamSide) {
                finalizeTurnover(player.id)
              }
              return
            }
            // Si hay una tapa pendiente, este jugador es quien RECIBE la tapa.
            if (pendingBlock) {
              if (pendingBlock.targetTeamSide === teamSide) {
                const blockerTeam = getPlayerTeam(pendingBlock.blockerId)
                const targetTeam = getPlayerTeam(player.id)
                if (blockerTeam) {
                  const event: MatchEvent = {
                    id: newEventId(),
                    matchId,
                    playerId: pendingBlock.blockerId,
                    teamId: blockerTeam.teamId,
                    type: "block",
                    period,
                    timestamp: new Date(),
                    gameTime: formatTime(gameTime),
                    victimTeamId: targetTeam?.teamId,
                    victimPlayerId: targetTeam ? player.id : null,
                  }
                  setLocalEvents((prev) => [...prev, event])
                  addMatchEvent(event)
                  setSyncStatus("pending")

                  if (!isOnline) {
                    console.log("[events] Block created offline, marking as pending", { id: event.id })
                    setPendingEventIds((prev) => (prev.includes(event.id) ? prev : [...prev, event.id]))
                  } else {
                    void (async () => {
                      const ok = await sendEventToServer(event)
                      if (!ok) {
                        console.log("[events] Block send failed, marking as pending", { id: event.id })
                        setPendingEventIds((prev) => (prev.includes(event.id) ? prev : [...prev, event.id]))
                      }
                    })()
                  }
                }
                if (targetTeam) {
                  // Después de la tapa, permitir registrar rebote para cualquiera de los equipos
                  setPendingReboundTeamId(targetTeam.teamId)
                }
                setPendingBlock(null)
              }
              return
            }
            if (pendingAssistTeamId && pendingAssistScorerId) {
              registerAssist(player.id)
              return
            }

            if (pendingReboundTeamId) {
              registerRebound(player.id)
              return
            }
            setSelectedPlayerId(player.id)
            setSelectedTeam(teamSide)
          }}
        >
          <div className="flex items-center justify-between mb-1.5 landscape:mb-1">
            <div className="flex items-center gap-1.5">
              <span
                className={`h-8 w-8 landscape:h-7 landscape:w-7 rounded-full flex items-center justify-center font-bold text-xs landscape:text-[11px] ${isDisqualified ? "bg-red-500 text-white" : "bg-muted"}`}
              >
                {player.jerseyNumber}
              </span>
              <div>
                <p className={`font-medium text-xs landscape:text-[11px] ${isDisqualified ? "text-red-700" : ""}`}>
                  {player.firstName} {player.lastName.charAt(0)}.
                  {isDisqualified && " ⛔"}
                </p>
                <p className="text-[11px] landscape:text-[10px] text-muted-foreground whitespace-nowrap">
                  {playerPoints} pts | {playerFouls} faltas
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1 ml-2">
              {pendingJerseyChanges.some((entry) => entry.playerId === player.id) && (
                <span title="Dorsal pendiente de confirmar" className="text-[10px] font-semibold text-amber-700">
                  pend.
                </span>
              )}
              {player.isFederated && (
                <span
                  className="rounded-full bg-blue-600 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white"
                  title={`Federado ${player.federatedCategory === "primera" ? "Primera" : player.federatedCategory === "segunda" ? "Segunda" : federatedCategory ?? "sin categoría"}`}
                >
                  {federatedCategory ?? "F"}
                </span>
              )}
              {isCaptain && (
                <span className="rounded-full bg-amber-500 text-xs landscape:text-[10px] font-bold text-white px-2 py-1 landscape:px-1.5 landscape:py-0.5 leading-none">
                  C
                </span>
              )}
            </div>
          </div>
        </button>
        <div className="mt-1.5 landscape:mt-1 flex gap-1.5 landscape:gap-1">
          <Button
            size="sm"
            variant="outline"
            className="h-8 landscape:h-6 flex-1 text-xs landscape:text-[11px] font-medium px-2 landscape:px-1.5 border-muted-foreground/20 bg-background hover:bg-muted"
            onClick={() => {
              if (
                pendingReboundTeamId ||
                pendingAssistTeamId ||
                pendingFreeThrow ||
                pendingPersonalFoul ||
                pendingBlock ||
                pendingTurnover
              )
                return
              // Iniciar selección de jugador rival que RECIBE la falta.
              const targetTeamSide: "home" | "away" = teamSide === "home" ? "away" : "home"
              setPendingPersonalFoul({
                committerId: player.id,
                committerTeamSide: teamSide,
                targetTeamSide,
                foulType: "personal",
              })
            }}
            disabled={
              !!pendingReboundTeamId ||
              !!pendingAssistTeamId ||
              !!pendingFreeThrow ||
              isDisqualified ||
              !!pendingPersonalFoul ||
              !!pendingBlock ||
              !!pendingTurnover
            }
          >
            Falta
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-8 landscape:h-6 flex-1 text-[11px] landscape:text-[10px] font-medium px-2 landscape:px-1.5"
            onClick={() => {
              if (pendingReboundTeamId || pendingAssistTeamId || pendingFreeThrow || isDisqualified) return
              setSelectedPlayerId(player.id)
              setSelectedTeam(teamSide)
              const rivalTeamId = teamSide === "home" ? awayTeam?.id : homeTeam?.id
              if (rivalTeamId) {
                const rivalFouls = localEvents.filter((e) => e.type === "foul" && e.teamId === rivalTeamId)
                if (rivalFouls.length > 0) {
                  const lastFoul = rivalFouls[rivalFouls.length - 1]
                  setSelectedFreeThrowFoulId(lastFoul.id)
                  const count = getFreeThrowCountForFoul(lastFoul)
                  setFreeThrowTotal(count)
                } else {
                  setSelectedFreeThrowFoulId(null)
                  setFreeThrowTotal(3)
                }
              } else {
                setSelectedFreeThrowFoulId(null)
                setFreeThrowTotal(3)
              }
              setFreeThrowDialogPlayer({
                id: player.id,
                teamSide,
              })
              setFreeThrowAttempts({ 1: null, 2: null, 3: null })
              setShowFreeThrowDialog(true)
            }}
            disabled={!!pendingReboundTeamId || !!pendingAssistTeamId || !!pendingFreeThrow || isDisqualified}
          >
            Tiros Libres
          </Button>
        </div>
      </div>
    )
  }

  const renderTeamHeader = (side: "home" | "away", position: "left" | "right") => {
    const label = side === "home" ? "LOCAL" : "VISITANTE"
    const team = side === "home" ? homeTeam : awayTeam
    const color = side === "home" ? homeColor : awayColor
    const score = side === "home" ? homeScore : awayScore
    const foulsInPeriod = teamFoulsInPeriod[side]
    const foulWarning = teamFoulWarning[side]
    const timeouts = teamTimeouts[side]

    const openTimeoutDialog = () => setTimeoutDialogTeamSide(side)

    const openSubsDialog = () => {
      setSubsDialogTeamSide(side)
      const ids = side === "home" ? onCourtPlayers.home : onCourtPlayers.away
      const all = side === "home" ? homePlayers : awayPlayers
      setSubsSelection(ids.length ? ids : all.map((p) => p.id))
      setShowSubsDialog(true)
    }

    const borderStyle =
      position === "left"
        ? { borderLeftColor: color, borderLeftWidth: 6 }
        : { borderRightColor: color, borderRightWidth: 6 }

    const isRight = position === "right"

    return (
      <div className="rounded-md border px-2 py-1.5" style={borderStyle}>
        <div className={`flex items-center justify-between gap-2 ${isRight ? "flex-row-reverse" : ""}`}>
          <div className={`min-w-0 ${isRight ? "text-right" : ""}`}>
            <div className="truncate text-xs text-muted-foreground">{label}</div>
            <div
              className="truncate text-sm font-semibold cursor-pointer hover:underline"
              onClick={openSubsDialog}
            >
              {team.name}
            </div>
            <div className={`flex items-center gap-1 text-xs text-muted-foreground mt-1 ${isRight ? "justify-end" : ""}`}>
              <span>Faltas:</span>
              <div className={`px-1.5 py-0.5 rounded font-medium ${foulWarning ? "bg-red-100 text-red-700" : "bg-muted"}`}>
                {foulsInPeriod}
              </div>
            </div>
            {period <= 4 ? (
              <div className={`flex items-center gap-1 text-[11px] text-muted-foreground mt-0.5 ${isRight ? "justify-end" : ""}`}>
                <span>TM 1T:</span>
                <div className="flex gap-0.5">
                  {[0, 1].map((i) => {
                    const used = Math.min(timeouts.firstHalf, 2)
                    const active = i < used
                    return (
                      <span
                        key={i}
                        className={`h-4 w-4 rounded border bg-muted flex items-center justify-center text-[10px] leading-none cursor-pointer ${active ? "font-bold" : ""}`}
                        onClick={openTimeoutDialog}
                      >
                        {active ? "X" : ""}
                      </span>
                    )
                  })}
                </div>
                <span>2T:</span>
                <div className="flex gap-0.5">
                  {[0, 1, 2].map((i) => {
                    const used = Math.min(timeouts.secondHalf, 3)
                    const active = i < used
                    return (
                      <span
                        key={i}
                        className={`h-4 w-4 rounded border bg-muted flex items-center justify-center text-[10px] leading-none cursor-pointer ${active ? "font-bold" : ""}`}
                        onClick={openTimeoutDialog}
                      >
                        {active ? "X" : ""}
                      </span>
                    )
                  })}
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-1 text-[11px] text-muted-foreground mt-0.5">
                <span>TM:</span>
                <div className="flex gap-0.5">
                  {[0].map((i) => {
                    const used = Math.min(timeouts.overtime, 1)
                    const active = i < used
                    return (
                      <span
                        key={i}
                        className={`h-4 w-4 rounded border bg-muted flex items-center justify-center text-[10px] leading-none cursor-pointer ${active ? "font-bold" : ""}`}
                        onClick={openTimeoutDialog}
                      >
                        {active ? "X" : ""}
                      </span>
                    )
                  })}
                </div>
              </div>
            )}
          </div>
          <div className="text-2xl font-bold tabular-nums">{score}</div>
        </div>
      </div>
    )
  }

  const foulAlertTeamName = teamFoulAlert
    ? teamFoulAlert.side === "home"
      ? homeTeam.name
      : awayTeam.name
    : ""

  const foulAlertSideLabel = teamFoulAlert ? (teamFoulAlert.side === "home" ? "local" : "visitante") : ""
  const editingJerseyPlayer = jerseyEditor
    ? (jerseyEditor.side === "home" ? homePlayers : awayPlayers).find((player) => player.id === jerseyEditor.playerId)
    : null
  const conflictSide = jerseyConflictDialog?.side
  const conflictRoster = conflictSide === "home" ? dbHomePlayers : conflictSide === "away" ? dbAwayPlayers : []
  const proposedJerseys: Record<string, number> = {}
  for (const [id, value] of Object.entries(jerseyConflictDialog?.edits ?? {})) {
    const number = Number(value.trim())
    if (value.trim() && Number.isInteger(number) && number >= 0 && number <= 999) proposedJerseys[id] = number
  }
  const currentJerseyConflicts = conflictSide ? getLiveJerseyConflicts(conflictSide, proposedJerseys) : []
  const editableJerseyIds = [...new Set([
    ...currentJerseyConflicts.flatMap((group) => group.playerIds),
    ...Object.keys(jerseyConflictDialog?.edits ?? {}),
  ])]
  const effectiveSyncStatus: SyncStatus = pendingJerseyChanges.length || pendingEventIds.length ? "pending" : syncStatus

  return (
    <div className="min-h-screen bg-background flex flex-col overflow-hidden">
      {leaveError && <div role="alert" className="bg-destructive px-3 py-2 text-center text-xs text-destructive-foreground">{leaveError}</div>}
      {pendingEventIds.length > 0 && (
        <div role="status" className="bg-amber-100 px-3 py-2 text-center text-xs text-amber-900">
          <span>{pendingEventIds.length} jugadas pendientes de subir. No cierres este dispositivo hasta sincronizar.</span>
          <Button size="sm" variant="outline" className="ml-2" disabled={!isOnline || pendingSyncing}
            onClick={() => void syncPendingEvents(true)}>
            {pendingSyncing ? "Subiendo..." : "Subir pendientes ahora"}
          </Button>
          {pendingSyncProgress && (
            <span className="block">
              {pendingSyncProgress.done}/{pendingSyncProgress.total} confirmadas
              {pendingSyncProgress.error ? ` - ${pendingSyncProgress.error}` : ""}
            </span>
          )}
        </div>
      )}
      {pendingJerseyChanges.length > 0 && (
        <div role="status" className="bg-amber-100 px-3 py-2 text-center text-xs text-amber-900">
          {pendingJerseyChanges.length} {pendingJerseyChanges.length === 1 ? "dorsal pendiente" : "dorsales pendientes"} de confirmar.
          Podés seguir llevando el partido; no finalices, cierres ni recargues este dispositivo hasta sincronizar.
          <Button size="sm" variant="outline" className="ml-2" disabled={!isOnline || jerseySyncing}
            onClick={() => void syncPendingJerseys(true)}>
            {jerseySyncing ? "Sincronizando..." : "Reintentar dorsales"}
          </Button>
          {jerseySyncError && <span role="alert" className="block">{jerseySyncError}</span>}
        </div>
      )}
      {storageError && (
        <div role="alert" className="bg-destructive px-3 py-2 text-center text-xs text-destructive-foreground">
          {storageError}
        </div>
      )}
      <header className="sticky top-0 z-20 border-b bg-card">
        <div className="flex items-center justify-between px-3 py-2 gap-2">
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="icon" onClick={() => void leaveActa()} disabled={leaving} aria-label="Sincronizar y volver">
              <ArrowLeft className="h-5 w-5" />
            </Button>
            <div className="hidden sm:flex flex-col items-start gap-0.5">
              <div
                className={`flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                  effectiveSyncStatus === "synced"
                    ? "bg-[var(--color-success)]/10 text-[var(--color-success)]"
                    : effectiveSyncStatus === "pending"
                      ? "bg-[var(--color-warning)]/10 text-[var(--color-warning)]"
                      : effectiveSyncStatus === "syncing"
                        ? "bg-primary/10 text-primary"
                        : "bg-destructive/10 text-destructive"
                }`}
              >
                {effectiveSyncStatus === "synced" && <CheckCircle className="h-3 w-3" />}
                {effectiveSyncStatus === "pending" && <AlertTriangle className="h-3 w-3" />}
                {effectiveSyncStatus === "syncing" && <Loader2 className="h-3 w-3 animate-spin" />}
                <span className="leading-none">
                  {effectiveSyncStatus === "synced"
                    ? "Sincronizado"
                    : effectiveSyncStatus === "pending"
                      ? pendingJerseyChanges.length ? "Dorsal pendiente" : "Pendiente"
                      : effectiveSyncStatus === "syncing"
                        ? "Sincronizando"
                        : "Error"}
                </span>
              </div>
              <div className="flex items-center gap-1 text-[10px] text-muted-foreground pl-1">
                {isOnline ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
                <span>{isOnline ? "Online" : "Offline"}</span>
              </div>
            </div>
          </div>

          <div className="flex-1">
            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1.5">
              {/* Bloque izquierdo: puede ser local o visitante según flipSides, pero siempre con franja a la izquierda */}
              {!flipSides ? renderTeamHeader("home", "left") : renderTeamHeader("away", "left")}

              {/* Reloj / Período */}
              <div className="text-center">
                <div className="text-xs text-muted-foreground">{periodLabel}</div>
                <div className="mt-0.5 flex items-center justify-center gap-2">
                  {isRunning ? (
                    <div className="text-2xl font-mono font-bold tabular-nums">{formatTime(gameTime)}</div>
                  ) : (
                    <div className="h-9 w-[92px] text-center font-mono text-xl font-bold mx-auto flex items-center justify-center">
                      {formatTime(gameTime)}
                    </div>
                  )}

                  <Button
                    variant="outline"
                    size="icon"
                    className="h-9 w-9"
                    onClick={async () => {
                      if (!isRunning && showClockEditor) {
                        setShowClockEditorWarning(true)
                        return
                      }

                      // Si vamos a pasar de detenido a corriendo, registramos hora de inicio.
                      if (!isRunning) {
                        await ensureMatchStartedAt()
                        setPeriodMarkers((prev) => recordPeriodMarker(prev, period, "start", new Date().toISOString()))
                      }

                      setIsRunning((prev) => !prev)
                    }}
                  >
                    {isRunning ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                  </Button>
                  {lastScoreFlash && (
                    <div
                      className="rounded-full px-2 py-0.5 text-xs font-semibold text-white shadow-sm animate-in fade-in zoom-in duration-150"
                      style={{
                        backgroundColor: lastScoreFlash.teamSide === "home" ? homeColor : awayColor,
                      }}
                    >
                      +{lastScoreFlash.points}
                    </div>
                  )}
                  {timeoutCountdown !== null && timeoutTeamSide && !timeoutMinimized && (
                    <div className="fixed inset-0 z-40 flex items-center justify-center">
                      <div className="relative w-[min(320px,90vw)] rounded-xl border bg-background px-4 py-3 shadow-xl">
                        <div className="absolute right-8 top-2 flex items-center gap-1">
                          <button
                            type="button"
                            className="flex h-6 w-6 items-center justify-center rounded-full border bg-muted text-muted-foreground text-xs"
                            onClick={() => setTimeoutMinimized(true)}
                          >
                            <ChevronRight className="h-3 w-3 -rotate-90" />
                          </button>
                          <button
                            type="button"
                            className="flex h-6 w-6 items-center justify-center rounded-full border bg-muted text-destructive text-xs"
                            onClick={cancelActiveTimeout}
                          >
                            <XIcon className="h-3 w-3" />
                          </button>
                        </div>
                        <div className="flex flex-col items-center justify-center gap-2 pt-4 pb-1">
                          <div className="text-xs font-medium text-muted-foreground">
                            Tiempo muerto
                          </div>
                          <div className="text-sm font-semibold">
                            {timeoutTeamSide === "home" ? homeTeam.name : awayTeam.name}
                          </div>
                          <div className="font-mono text-3xl font-semibold tracking-tight">
                            {formatTime(timeoutCountdown)}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                  {timeoutCountdown !== null && timeoutTeamSide && timeoutMinimized && (
                    <button
                      type="button"
                      className="fixed bottom-4 right-4 z-40 flex h-16 w-16 flex-col items-center justify-center rounded-full bg-primary text-[11px] text-primary-foreground shadow-lg"
                      onClick={() => setTimeoutMinimized(false)}
                    >
                      <span className="leading-tight">TM</span>
                      <span className="font-mono text-sm font-semibold">{formatTime(timeoutCountdown)}</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Bloque derecho: el otro equipo, siempre con franja a la derecha */}
              {!flipSides ? renderTeamHeader("away", "right") : renderTeamHeader("home", "right")}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={undoLastAction} disabled={localEvents.length === 0 || pendingSyncing}>
              <Undo2 className="h-4 w-4 mr-1" />
              Deshacer
            </Button>
            <Button
              variant={match.status === "en_juego" ? "destructive" : "secondary"}
              size="sm"
              disabled={match.status !== "en_juego"}
              onClick={() => (match.status === "en_juego" ? setShowEndDialog(true) : null)}
            >
              Finalizar
              <ChevronRight className="ml-1 h-4 w-4" />
            </Button>
          </div>
        </div>

        <div className="border-t px-2 py-2">
          <Tabs value={mainTab} onValueChange={changeMainTab}>
            <TabsList className="flex w-full justify-start gap-1 overflow-x-auto whitespace-nowrap">
              <TabsTrigger className="shrink-0" value="cancha">
                Cancha
              </TabsTrigger>
              <TabsTrigger className="shrink-0" value="historial">
                Historial
              </TabsTrigger>
              <TabsTrigger className="shrink-0" value="otros">
                Dorsales
              </TabsTrigger>
              <TabsTrigger className="shrink-0" value="configuracion">
                Configuración
              </TabsTrigger>
              <TabsTrigger className="shrink-0" value="estadisticas">
                Estadísticas
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
      </header>

      <div className="flex-1 overflow-hidden">
        <Tabs value={mainTab} onValueChange={changeMainTab} className="h-full">
          <TabsContent value="cancha" className="m-0 h-full pb-16 md:pb-4">
            <div className="h-full grid grid-cols-1 gap-2 p-3 landscape:grid-cols-12 md:grid-cols-12">
              {/* Panel izquierdo (depende de flipSides) */}
              <div className="hidden landscape:block md:block landscape:col-span-3 md:col-span-3 overflow-hidden">
                <div className="rounded-lg border bg-card overflow-hidden flex flex-col">
                  <div
                    className="px-3 py-2 landscape:px-2 landscape:py-1 text-sm landscape:text-[13px] font-semibold cursor-pointer"
                    style={{ borderLeftColor: leftColor, borderLeftWidth: 6 }}
                    onClick={() => {
                      setSubsDialogTeamSide(leftTeamSide)
                      setSubsSelection(
                        leftOnCourtIds.length ? leftOnCourtIds : leftAllPlayers.map((p) => p.id),
                      )
                      setShowSubsDialog(true)
                    }}
                  >
                    {leftTeam.name}
                  </div>
                  <div className="flex-1 overflow-auto p-2 landscape:p-1 space-y-2 landscape:space-y-1">
                    {leftVisiblePlayers.map((player) => (
                      <PlayerButton key={player.id} player={player} teamSide={leftTeamSide} />
                    ))}
                  </div>
                </div>
              </div>

              <div className="landscape:col-span-6 md:col-span-6 h-full overflow-hidden">
                <div className="h-full rounded-lg border bg-card overflow-hidden flex flex-col">
                  <div className="px-3 py-2 landscape:px-2 landscape:py-1 flex items-center justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold">Cancha</div>
                      <div className="text-xs text-muted-foreground">
                        {pendingTurnover
                          ? "Pérdida pendiente: tocá un jugador rival que recupera o 'Sin recuperación'"
                          : pendingBlock
                            ? "Tapa pendiente: tocá un jugador del equipo rival que recibe la tapa"
                            : pendingPersonalFoul
                              ? "Falta personal pendiente: tocá un jugador del equipo rival que la recibe"
                              : pendingAssistTeamId && pendingAssistScorerId
                                ? "Asistencia pendiente: tocá un compañero para asignarla o seguí sin asistencia"
                                : selectedPlayerId
                                  ? pendingReboundTeamId
                                    ? "Rebote pendiente: tocá un jugador para asignarlo o continuá sin rebote"
                                    : "Tap = tiro fallado | Mantener presionado = tiro convertido"
                                  : "Seleccioná un jugador para habilitar el mapa"}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {!pendingFreeThrow && pendingAssistTeamId && pendingAssistScorerId && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setPendingAssistTeamId(null)
                            setPendingAssistScorerId(null)
                          }}
                        >
                          Sin asistencia
                        </Button>
                      )}
                      {!pendingFreeThrow && pendingReboundTeamId && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setPendingReboundTeamId(null)
                          }}
                        >
                          Sin rebote
                        </Button>
                      )}
                      {!pendingFreeThrow && pendingTurnover && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            finalizeTurnover(null)
                          }}
                        >
                          Sin recuperación
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setIsRunning(false)
                          setShowAdvanceDialog(true)
                        }}
                      >
                        {period <= 4 ? "Cerrar Cuarto" : "Cerrar Prórroga"}
                      </Button>
                    </div>
                  </div>

                  <div className="p-3 pb-2">
                    <ShotMap
                      disabled={
                        !selectedPlayerId ||
                        match.status !== "en_juego" ||
                        !!pendingReboundTeamId ||
                        !!pendingFreeThrow ||
                        !!pendingPersonalFoul ||
                        !!pendingBlock ||
                        !!pendingTurnover
                      }
                      onShot={registerShot}
                    />
                  </div>

                  {/* Botón de Otras Faltas debajo de la cancha */}
                  <div className="px-3 py-2 border-t">
                    <Button
                      variant="outline"
                      className="w-full mb-2"
                      onClick={() => {
                        if (!selectedPlayerId) return
                        if (
                          pendingReboundTeamId ||
                          pendingAssistTeamId ||
                          pendingFreeThrow ||
                          pendingPersonalFoul ||
                          pendingBlock ||
                          pendingTurnover
                        )
                          return

                        const blockerTeam = getPlayerTeam(selectedPlayerId)
                        if (!blockerTeam) return
                        const targetTeamSide: "home" | "away" =
                          blockerTeam.teamSide === "home" ? "away" : "home"
                        setPendingBlock({
                          blockerId: selectedPlayerId,
                          blockerTeamSide: blockerTeam.teamSide,
                          targetTeamSide,
                        })
                      }}
                      disabled={
                        !selectedPlayerId ||
                        match.status !== "en_juego" ||
                        !!pendingReboundTeamId ||
                        !!pendingAssistTeamId ||
                        !!pendingFreeThrow ||
                        !!pendingPersonalFoul ||
                        !!pendingBlock ||
                        !!pendingTurnover
                      }
                    >
                      Tapa
                    </Button>
                    <Button
                      variant="outline"
                      className="w-full"
                      onClick={() => {
                        if (!selectedPlayerId) return
                        if (
                          pendingReboundTeamId ||
                          pendingAssistTeamId ||
                          pendingFreeThrow ||
                          pendingPersonalFoul ||
                          pendingBlock ||
                          pendingTurnover
                        )
                          return

                        const turnoverTeam = getPlayerTeam(selectedPlayerId)
                        if (!turnoverTeam) return
                        const targetTeamSide: "home" | "away" =
                          turnoverTeam.teamSide === "home" ? "away" : "home"
                        setPendingTurnover({
                          loserId: selectedPlayerId,
                          loserTeamSide: turnoverTeam.teamSide,
                          targetTeamSide,
                        })
                      }}
                      disabled={
                        !selectedPlayerId ||
                        match.status !== "en_juego" ||
                        !!pendingReboundTeamId ||
                        !!pendingAssistTeamId ||
                        !!pendingFreeThrow ||
                        !!pendingPersonalFoul ||
                        !!pendingBlock ||
                        !!pendingTurnover
                      }
                    >
                      Pérdida
                    </Button>
                    <Button
                      variant="outline"
                      className="w-full"
                      onClick={() => setShowOtherFoulDialog(true)}
                      disabled={
                        match.status !== "en_juego" ||
                        !!pendingReboundTeamId ||
                        !!pendingAssistTeamId ||
                        !!pendingFreeThrow ||
                        !!pendingPersonalFoul ||
                        !!pendingBlock ||
                        !!pendingTurnover
                      }
                    >
                      Otras Faltas
                    </Button>
                  </div>
                </div>
              </div>

              <div className="md:hidden landscape:hidden h-full overflow-hidden">
                <div className="h-full rounded-lg border bg-card overflow-hidden flex flex-col">
                  <div className="px-3 py-2 flex items-center gap-2">
                    <Button
                      size="sm"
                      variant={selectedTeam === "home" ? "secondary" : "outline"}
                      className="flex-1 justify-start"
                      onClick={() => setSelectedTeam("home")}
                      style={{ borderLeftColor: homeColor, borderLeftWidth: 6 }}
                    >
                      {homeTeam.name}
                    </Button>
                    <Button
                      size="sm"
                      variant={selectedTeam === "away" ? "secondary" : "outline"}
                      className="flex-1 justify-start"
                      onClick={() => setSelectedTeam("away")}
                      style={{ borderRightColor: awayColor, borderRightWidth: 6 }}
                    >
                      {awayTeam.name}
                    </Button>
                  </div>
                  <div className="flex-1 overflow-auto p-2 space-y-2">
                    {(selectedTeam === "home" ? visibleHomePlayers : visibleAwayPlayers).map((player) => (
                      <PlayerButton
                        key={player.id}
                        player={player}
                        teamSide={selectedTeam === "home" ? "home" : "away"}
                      />
                    ))}
                  </div>
                </div>
              </div>

              {/* Panel derecho (depende de flipSides) */}
              <div className="hidden landscape:block md:block landscape:col-span-3 md:col-span-3 overflow-hidden">
                <div className="rounded-lg border bg-card overflow-hidden flex flex-col">
                  <div
                    className="px-3 py-2 landscape:px-2 landscape:py-1 text-sm landscape:text-[13px] font-semibold text-right cursor-pointer"
                    style={{ borderRightColor: rightColor, borderRightWidth: 6 }}
                    onClick={() => {
                      setSubsDialogTeamSide(rightTeamSide)
                      setSubsSelection(
                        rightOnCourtIds.length ? rightOnCourtIds : rightAllPlayers.map((p) => p.id),
                      )
                      setShowSubsDialog(true)
                    }}
                  >
                    {rightTeam.name}
                  </div>
                  <div className="flex-1 overflow-auto p-2 landscape:p-1 space-y-2 landscape:space-y-1">
                    {rightVisiblePlayers.map((player) => (
                      <PlayerButton key={player.id} player={player} teamSide={rightTeamSide} />
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </TabsContent>

          <TabsContent value="historial" className="m-0 h-full overflow-auto p-3">
            <div className="rounded-lg border bg-card">
              <div className="border-b px-3 py-2 text-sm font-semibold">Historial</div>
              <div className="px-3 pt-3">
                <label htmlFor="history-player-filter" className="mb-1 block text-xs font-medium">
                  Buscar por nombre o apellido
                </label>
                <Input
                  id="history-player-filter"
                  type="search"
                  value={historySearch}
                  onChange={(event) => setHistorySearch(event.target.value)}
                  placeholder="Nombre o apellido del jugador"
                  className="h-11"
                />
              </div>
              <div className="p-3">
                {historyEntries.length === 0 ? (
                  <div className="text-sm text-muted-foreground">
                    {historySearch.trim() ? "No hay jugadas para ese nombre o apellido." : "Todavía no hay eventos registrados."}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {historyEntries
                      .slice()
                      .reverse()
                      .map((entry) => {
                        if (entry.kind === "marker") {
                          const marker = entry.marker
                          return (
                            <div
                              key={`period-${marker.period}-${marker.kind}`}
                              className={`rounded-md px-3 py-2 text-center text-white ${marker.kind === "start" ? "bg-emerald-700" : "bg-slate-600"}`}
                            >
                              <div className="text-sm font-semibold tracking-wide">{periodMarkerTitle(marker)}</div>
                            </div>
                          )
                        }
                        const e = entry.event
                        const player = [...homePlayers, ...awayPlayers].find((p) => p.id === e.playerId)
                        const isHome = e.teamId === homeTeam.id
                        const teamName = isHome ? homeTeam.name : awayTeam.name
                        
                        // Manejar nombres para personal técnico
                        // Nombre / descripción de la persona involucrada
                        let personName = ""

                        // Manejo especial para sustituciones: agrupar sale / entra
                        if (e.type === "substitution_out") {
                          // No mostramos directamente el evento de salida; se mostrará junto al de entrada
                          return null
                        }

                        let title: string
                        let subtitleExtra: React.ReactNode = null

                        if (e.type === "substitution_in") {
                          // Buscar el evento de salida asociado (misma jugada)
                          const pairedOut = localEvents.find(
                            (ev) =>
                              ev.type === "substitution_out" &&
                              ev.teamId === e.teamId &&
                              ev.gameTime === e.gameTime &&
                              Math.abs(new Date(ev.timestamp).getTime() - new Date(e.timestamp).getTime()) < 2000,
                          )

                          const inPlayer = player
                          const outPlayer = pairedOut
                            ? [...homePlayers, ...awayPlayers].find((p) => p.id === pairedOut.playerId)
                            : undefined

                          const inJersey = inPlayer?.jerseyNumber != null ? `#${inPlayer.jerseyNumber} ` : ""
                          const outJersey = outPlayer?.jerseyNumber != null ? `#${outPlayer.jerseyNumber} ` : ""

                          const inName = inPlayer
                            ? `${inPlayer.lastName.toUpperCase()}, ${inPlayer.firstName}`
                            : "Jugador entra"
                          const outName = outPlayer
                            ? `${outPlayer.lastName.toUpperCase()}, ${outPlayer.firstName}`
                            : "Jugador sale"

                          const teamColor = isHome ? homeColor : awayColor

                            return (
                            <Fragment key={e.id}>
                              {/* Sustitución entra (última acción) */}
                              <div className="flex items-center justify-between gap-3 rounded-md border px-3 py-2">
                                <div className="flex items-start gap-2 min-w-0">
                                  <HistoryEventBadge type="substitution_in" color={teamColor} />
                                  <div className="min-w-0">
                                    <div className="text-sm font-semibold truncate">Sustitución entra</div>
                                    <div className="text-xs text-muted-foreground truncate">
                                      {e.gameTime} | {teamName} | {inJersey}
                                      {inName}
                                    </div>
                                  </div>
                                </div>
                              </div>

                              {/* Sustitución sale (acción inmediatamente anterior) */}
                              <div className="flex items-center justify-between gap-3 rounded-md border px-3 py-2">
                                <div className="flex items-start gap-2 min-w-0">
                                  <HistoryEventBadge type="substitution_out" color={teamColor} />
                                  <div className="min-w-0">
                                    <div className="text-sm font-semibold truncate">Sustitución sale</div>
                                    <div className="text-xs text-muted-foreground truncate">
                                      {e.gameTime} | {teamName} | {outJersey}
                                      {outName}
                                    </div>
                                  </div>
                                </div>
                              </div>
                            </Fragment>
                          )
                        } else {
                          if (e.foulType === "technical" && e.playerId?.startsWith("tech-")) {
                            personName = "Técnico"
                          } else if (e.foulType === "technical" && e.playerId?.startsWith("assist-")) {
                            personName = "Asistente"
                          } else if (player) {
                            personName = `${player.lastName.toUpperCase()}, ${player.firstName}`
                          }

                          switch (e.type) {
                            case "points":
                              title = `+${e.points}`
                              break
                            case "shot":
                              if (e.shotType === 2) {
                                title = e.made ? "Doble anotado" : "Doble fallado"
                              } else if (e.shotType === 3) {
                                title = e.made ? "Triple anotado" : "Triple fallado"
                              } else {
                                title = e.made ? "Lanzamiento anotado" : "Lanzamiento fallado"
                              }
                              break
                            case "free_throw":
                              title = e.made ? "Libre anotado" : "Libre fallado"
                              break
                            case "rebound":
                              title = `Rebote ${e.reboundType === "offensive" ? "ofensivo" : "defensivo"}`
                              break
                            case "foul":
                              switch (e.foulType) {
                                case "technical":
                                  title = "Falta técnica cometida"
                                  break
                                case "unsportsmanlike":
                                  title = "Antideportiva cometida"
                                  break
                                case "disqualifying":
                                  title = "Falta descalificante cometida"
                                  break
                                case "fight":
                                  title = "Reyerta"
                                  break
                                default:
                                  title = "Falta personal cometida"
                              }
                              break
                            case "assist":
                              title = "Asistencia"
                              break
                            case "turnover":
                              title = "Pérdida de balón"
                              break
                            case "steal":
                              title = "Recuperación"
                              break
                            case "block":
                              title = "Tapa"
                              break
                            case "timeout":
                              title = "Tiempo muerto"
                              break
                            default:
                              title = "Acción"
                          }
                        }

                        const victimPlayer =
                          (e.type === "foul" || e.type === "block") && e.victimPlayerId
                            ? [...homePlayers, ...awayPlayers].find((p) => p.id === e.victimPlayerId)
                            : undefined

                        const victimLabel = victimPlayer
                          ? `${victimPlayer.jerseyNumber != null ? `#${victimPlayer.jerseyNumber} ` : ""}${victimPlayer.lastName.toUpperCase()}, ${victimPlayer.firstName}`
                          : null

                        // Para faltas con víctima, renderizamos dos filas: recibida (última acción) y cometida.
                        if (e.type === "foul" && victimLabel) {
                          const victimTeamName = isHome ? awayTeam.name : homeTeam.name

                          return (
                            <Fragment key={e.id}>
                              {/* Primero la falta recibida (última acción en el tiempo) */}
                              <div
                                className="flex items-center justify-between gap-3 rounded-md border px-3 py-2"
                              >
                                <div className="flex items-start gap-2 min-w-0">
                                  <HistoryEventBadge type="foul_received" color={isHome ? awayColor : homeColor} />
                                  <div className="min-w-0">
                                    <div className="text-sm font-semibold truncate">Falta recibida</div>
                                    <div className="text-xs text-muted-foreground truncate">
                                      {e.gameTime} | {victimTeamName} | {victimLabel}
                                    </div>
                                  </div>
                                </div>
                              </div>

                              {/* Luego la falta cometida (acción inmediatamente anterior) */}
                              <div
                                className="flex items-center justify-between gap-3 rounded-md border px-3 py-2"
                              >
                                <div className="flex items-start gap-2 min-w-0">
                                  <HistoryEventBadge type="foul" color={isHome ? homeColor : awayColor} />
                                  <div className="min-w-0">
                                    <div className="text-sm font-semibold truncate">{title}</div>
                                    <div className="text-xs text-muted-foreground truncate">
                                      {e.gameTime} | {teamName}
                                      {personName && ` | ${personName}`}
                                    </div>
                                    {subtitleExtra && (
                                      <div className="text-xs text-muted-foreground truncate">{subtitleExtra}</div>
                                    )}
                                  </div>
                                </div>
                              </div>
                            </Fragment>
                          )
                        }

                        // Para tapas con víctima, renderizamos dos filas: tapa recibida (última acción) y tapa.
                        if (e.type === "block" && victimLabel) {
                          const victimTeamName = isHome ? awayTeam.name : homeTeam.name

                          return (
                            <Fragment key={e.id}>
                              {/* Primero la tapa recibida (última acción en el tiempo) */}
                              <div
                                className="flex items-center justify-between gap-3 rounded-md border px-3 py-2"
                              >
                                <div className="flex items-start gap-2 min-w-0">
                                  <HistoryEventBadge type="block_received" color={isHome ? awayColor : homeColor} />
                                  <div className="min-w-0">
                                    <div className="text-sm font-semibold truncate">Tapa recibida</div>
                                    <div className="text-xs text-muted-foreground truncate">
                                      {e.gameTime} | {victimTeamName} | {victimLabel}
                                    </div>
                                  </div>
                                </div>
                              </div>

                              {/* Luego la tapa (acción del bloqueador) */}
                              <div
                                className="flex items-center justify-between gap-3 rounded-md border px-3 py-2"
                              >
                                <div className="flex items-start gap-2 min-w-0">
                                  <HistoryEventBadge type="block" color={isHome ? homeColor : awayColor} />
                                  <div className="min-w-0">
                                    <div className="text-sm font-semibold truncate">Tapa</div>
                                    <div className="text-xs text-muted-foreground truncate">
                                      {e.gameTime} | {teamName}
                                      {personName && ` | ${personName}`}
                                    </div>
                                  </div>
                                </div>
                              </div>
                            </Fragment>
                          )
                        }

                        // Resto de eventos (y faltas sin víctima explícita) en una sola fila
                        return (
                          <div
                            key={e.id}
                            className="flex items-center justify-between gap-3 rounded-md border px-3 py-2"
                          >
                            <div className="flex items-start gap-2 min-w-0">
                              <HistoryEventBadge
                                type={e.type}
                                color={isHome ? homeColor : awayColor}
                                made={e.made}
                              />
                              <div className="min-w-0">
                                <div className="text-sm font-semibold truncate">{title}</div>
                                <div className="text-xs text-muted-foreground truncate">
                                  {e.gameTime} | {teamName}
                                  {personName && ` | ${personName}`}
                                </div>
                                {subtitleExtra && (
                                  <div className="text-xs text-muted-foreground truncate">{subtitleExtra}</div>
                                )}
                              </div>
                            </div>
                          </div>
                        )
                      })}
                  </div>
                )}
              </div>
            </div>
          </TabsContent>

          <TabsContent value="otros" className="m-0 h-full overflow-auto p-3">
            <div className="grid gap-3 lg:grid-cols-2">
              {!storeMatch && (
                <div className="rounded-lg border bg-card p-2 sm:p-3 lg:col-span-2">
                  <div className="text-sm font-semibold">Dorsales del partido</div>
                  <p className="text-xs text-muted-foreground">Tocá un dorsal para cambiarlo.</p>
                  {!isOnline && <p className="mt-1 text-xs text-muted-foreground">Sin conexión, los cambios quedan pendientes en este dispositivo. Podés seguir registrando jugadas.</p>}
                  <div className="mt-2 grid gap-3 md:grid-cols-2 md:gap-4">
                    {([
                      { side: "home" as const, team: homeTeam, roster: homePlayers },
                      { side: "away" as const, team: awayTeam, roster: awayPlayers },
                    ]).map(({ side, team, roster }) => (
                      <div key={side} className="min-w-0">
                        <div className="flex items-center justify-between gap-2 border-b pb-1 text-sm font-semibold">
                          <span className="truncate">{team.name}</span>
                          <span className="shrink-0 text-xs font-normal tabular-nums text-muted-foreground">{roster.length} jugadores</span>
                        </div>
                        {getLiveJerseyConflicts(side).length > 0 && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="mt-2 min-h-11 text-xs text-amber-900"
                            disabled={match.status !== "en_juego" || jerseySyncing}
                            aria-label={`Resolver dorsales repetidos de ${team.name}`}
                            onClick={() => setJerseyConflictDialog({ side, edits: {}, error: null })}
                          >
                            Resolver dorsales repetidos
                          </Button>
                        )}
                        <div className="grid gap-x-2 min-[360px]:grid-cols-2 md:max-h-[calc(100dvh-13rem)] md:overflow-y-auto">
                          {roster.map((player) => {
                            const pending = pendingJerseyChanges.some((entry) => entry.playerId === player.id)
                            return (
                              <div key={player.id} className="flex min-h-12 min-w-0 items-center gap-1.5 border-b">
                                <Button
                                  type="button"
                                  size="icon"
                                  variant="outline"
                                  className={`size-11 shrink-0 flex-col gap-0 text-xs font-semibold tabular-nums ${pending ? "border-amber-500 bg-amber-50 text-amber-900" : ""}`}
                                  disabled={match.status !== "en_juego" || jerseySyncing}
                                  aria-label={`Cambiar dorsal ${player.jerseyNumber} de ${player.firstName} ${player.lastName}${pending ? ", pendiente de sincronizar" : ""}`}
                                  onClick={() => {
                                    if (getLiveJerseyConflicts(side).length) {
                                      setJerseyConflictDialog({ side, edits: {}, error: null })
                                      return
                                    }
                                    setJerseyEditor({ side, playerId: player.id })
                                    setJerseyInput(String(player.jerseyNumber))
                                    setJerseyError(null)
                                  }}
                                >
                                  <span>#{player.jerseyNumber}</span>
                                  {pending && <span className="text-[10px] leading-none">pend.</span>}
                                </Button>
                                <span className="min-w-0 line-clamp-2 break-words text-xs leading-tight" title={`${player.firstName} ${player.lastName}`}>
                                  {player.firstName} {player.lastName}
                                </span>
                              </div>
                            )
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </TabsContent>

          <TabsContent value="configuracion" className="m-0 h-full overflow-auto p-3">
            <div className="rounded-lg border bg-card">
              <div className="border-b px-3 py-2 text-sm font-semibold">Configuración</div>
              <div className="p-3 grid gap-3 lg:grid-cols-2">
                <div className="rounded-md border p-3 flex flex-col items-center gap-3">
                  <div className="text-center">
                    <div className="text-sm font-semibold">Reloj</div>
                    <div className="text-xs text-muted-foreground">Editar cuando está detenido</div>
                  </div>

                  <div className="h-12 w-[140px] rounded-md border bg-muted/60 flex items-center justify-center font-mono text-2xl font-bold">
                    {formatTime(gameTime)}
                  </div>

                  {showClockEditor && (
                    <div className="flex items-center gap-3 mt-1">
                      {/* Dígitos de minutos y segundos MM:SS */}
                      {[0, 1, 2, 3].map((pos) => {
                        const minutes = Math.floor(gameTime / 60)
                        const seconds = gameTime % 60
                        const str = `${minutes.toString().padStart(2, "0")}${seconds
                          .toString()
                          .padStart(2, "0")}`
                        const digit = str[pos]

                        return (
                          <div key={pos} className="flex flex-col items-center">
                            <button
                              type="button"
                              className="h-5 w-7 flex items-center justify-center text-xs rounded hover:bg-muted disabled:opacity-50"
                              disabled={isRunning}
                              onClick={() => adjustTimeDigit(pos as 0 | 1 | 2 | 3, 1)}
                            >
                              ▲
                            </button>
                            <div className="h-8 w-7 flex items-center justify-center font-mono text-lg font-semibold border rounded">
                              {digit}
                            </div>
                            <button
                              type="button"
                              className="h-5 w-7 flex items-center justify-center text-xs rounded hover:bg-muted disabled:opacity-50"
                              disabled={isRunning}
                              onClick={() => adjustTimeDigit(pos as 0 | 1 | 2 | 3, -1)}
                            >
                              ▼
                            </button>
                          </div>
                        )
                      })}
                      <div className="text-lg font-mono font-semibold">:</div>
                    </div>
                  )}

                  <Button
                    size="sm"
                    variant="outline"
                    disabled={isRunning}
                    onClick={() => setShowClockEditor((v) => !v)}
                  >
                    {showClockEditor ? "Cerrar edición" : "Editar"}
                  </Button>
                </div>
                <div className="rounded-md border p-3">
                  <div className="text-sm font-semibold">Colores de equipo (solo este partido)</div>
                  <div className="mt-2 space-y-3 text-xs text-muted-foreground">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex flex-col">
                        <span className="text-xs font-medium text-foreground">Local</span>
                        <span className="text-[11px] truncate max-w-[140px]">{homeTeam.name}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="color"
                          value={homeColor}
                          onChange={(e) => setHomeColorOverride(e.target.value)}
                          className="h-8 w-8 cursor-pointer rounded-full border bg-transparent p-0"
                        />
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-[11px] px-2"
                          onClick={() => setHomeColorOverride(null)}
                          disabled={!homeColorOverride}
                        >
                          Reset
                        </Button>
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex flex-col">
                        <span className="text-xs font-medium text-foreground">Visitante</span>
                        <span className="text-[11px] truncate max-w-[140px] text-right">{awayTeam.name}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="color"
                          value={awayColor}
                          onChange={(e) => setAwayColorOverride(e.target.value)}
                          className="h-8 w-8 cursor-pointer rounded-full border bg-transparent p-0"
                        />
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-[11px] px-2"
                          onClick={() => setAwayColorOverride(null)}
                          disabled={!awayColorOverride}
                        >
                          Reset
                        </Button>
                      </div>
                    </div>
                  </div>
                </div>
                <div className="rounded-md border p-3 flex flex-col gap-3">
                  <div>
                    <div className="text-sm font-semibold">Lados de equipos</div>
                    <div className="text-xs text-muted-foreground">
                      Cambia qué equipo se muestra a la izquierda o derecha en la pestaña Cancha. No afecta quién es
                      local o visitante.
                    </div>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setFlipSides((prev) => !prev)}
                  >
                    {flipSides ? "Mostrar local a la izquierda" : "Mostrar local a la derecha"}
                  </Button>
                </div>
                <div className="rounded-md border p-3">
                  <div className="text-sm font-semibold">Acciones</div>
                  <div className="mt-2 grid gap-2">
                    <Button variant="outline" onClick={undoLastAction} disabled={localEvents.length === 0 || pendingSyncing}>
                      Deshacer
                    </Button>
                    <Button
                      variant={match.status === "en_juego" ? "destructive" : "secondary"}
                      disabled={match.status !== "en_juego"}
                      onClick={() => (match.status === "en_juego" ? setShowEndDialog(true) : null)}
                    >
                      Finalizar Partido
                    </Button>
                  </div>
                </div>

                <div className="rounded-md border p-3 flex flex-col gap-3">
                  <div>
                    <div className="text-sm font-semibold">Arancel y pagos</div>
                    <div className="text-xs text-muted-foreground mt-1">
                      El arancel de la sede es una referencia. Registrá el monto recibido en efectivo y/o transferencia, sin límites.
                    </div>
                  </div>

                  <div className="text-xs text-muted-foreground">
                    <span className="font-semibold">Arancel por equipo (base sede): </span>
                    {venueFee != null
                      ? `ARS ${venueFee.toLocaleString("es-AR", { maximumFractionDigits: 2 })}`
                      : "Sin arancel configurado"}
                  </div>

                  <div className="grid gap-3 md:grid-cols-2">
                    <div className="space-y-2 text-sm">
                      <div className="font-semibold flex flex-col gap-1">
                        <span>
                          Local – {homeTeam.name}
                          {venueFee != null && (
                            <span className="text-xs text-muted-foreground ml-1">
                              (Referencia: $
                              {(homeMembershipRemainingGames > 0 ? 0 : venueFee).toLocaleString("es-AR", {
                                maximumFractionDigits: 2,
                              })}
                              )
                            </span>
                          )}
                        </span>
                        {homeMembershipRemainingGames > 0 && (
                          <span className="inline-flex items-center rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-medium text-emerald-800">
                            Membresía activa – partidos restantes: {homeMembershipRemainingGames}
                          </span>
                        )}
                      </div>
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <label className="text-xs text-muted-foreground" htmlFor="home-cash">
                            Efectivo Local
                          </label>
                          <input
                            id="home-cash"
                            type="number"
                            step="any"
                            className="h-8 w-32 rounded border px-2 text-right text-sm bg-background"
                            value={homeCashInput}
                            disabled={paymentsSaving}
                            onChange={(e) => { setHomeCashInput(e.target.value); setPaymentsSaved(false) }}
                          />
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <label className="text-xs text-muted-foreground" htmlFor="home-transfer">
                            Transferencia Local
                          </label>
                          <input
                            id="home-transfer"
                            type="number"
                            step="any"
                            className="h-8 w-32 rounded border px-2 text-right text-sm bg-background"
                            value={homeTransferInput}
                            disabled={paymentsSaving}
                            onChange={(e) => { setHomeTransferInput(e.target.value); setPaymentsSaved(false) }}
                          />
                        </div>
                      </div>
                    </div>

                    <div className="space-y-2 text-sm">
                      <div className="font-semibold flex flex-col gap-1">
                        <span>
                          Visitante – {awayTeam.name}
                          {venueFee != null && (
                            <span className="text-xs text-muted-foreground ml-1">
                              (Referencia: $
                              {(awayMembershipRemainingGames > 0 ? 0 : venueFee).toLocaleString("es-AR", {
                                maximumFractionDigits: 2,
                              })}
                              )
                            </span>
                          )}
                        </span>
                        {awayMembershipRemainingGames > 0 && (
                          <span className="inline-flex items-center rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-medium text-emerald-800">
                            Membresía activa – partidos restantes: {awayMembershipRemainingGames}
                          </span>
                        )}
                      </div>
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <label className="text-xs text-muted-foreground" htmlFor="away-cash">
                            Efectivo Visitante
                          </label>
                          <input
                            id="away-cash"
                            type="number"
                            step="any"
                            className="h-8 w-32 rounded border px-2 text-right text-sm bg-background"
                            value={awayCashInput}
                            disabled={paymentsSaving}
                            onChange={(e) => { setAwayCashInput(e.target.value); setPaymentsSaved(false) }}
                          />
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <label className="text-xs text-muted-foreground" htmlFor="away-transfer">
                            Transferencia Visitante
                          </label>
                          <input
                            id="away-transfer"
                            type="number"
                            step="any"
                            className="h-8 w-32 rounded border px-2 text-right text-sm bg-background"
                            value={awayTransferInput}
                            disabled={paymentsSaving}
                            onChange={(e) => { setAwayTransferInput(e.target.value); setPaymentsSaved(false) }}
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1 text-sm">
                    <label className="text-xs text-muted-foreground" htmlFor="receiver-name">
                      Nombre de quien recibió la plata
                    </label>
                    <input
                      id="receiver-name"
                      type="text"
                      className="h-8 w-full rounded border px-2 text-sm bg-background"
                      value={receiverNameInput}
                      disabled={paymentsSaving}
                      onChange={(e) => { setReceiverNameInput(e.target.value); setPaymentsSaved(false) }}
                      placeholder="Ej: Juan Pérez"
                    />
                  </div>

                  {paymentsError && <p className="text-xs text-destructive">{paymentsError}</p>}

                  <div className="flex items-center justify-end gap-2">
                    {paymentsSaved && <span role="status" className="text-xs font-medium text-emerald-700">Pagos guardados</span>}
                    {paymentsLoading && (
                      <span className="text-xs text-muted-foreground">Cargando arancel/pagos...</span>
                    )}
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={handleSavePayments}
                      disabled={paymentsSaving || paymentsLoading}
                    >
                      {paymentsSaving ? "Guardando..." : "Guardar pagos"}
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          </TabsContent>

          <TabsContent value="estadisticas" className="m-0 h-full overflow-auto p-3">
            <div className="grid gap-3 lg:grid-cols-2">
              {/* Local */}
              <div className="rounded-lg border bg-card overflow-auto">
                <div className="border-b px-3 py-2 text-sm font-semibold">{homeTeam.name} – Estadísticas</div>
                <div className="p-3">
                  <div className="min-w-[900px] overflow-x-auto">
                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className="border-b text-[11px] text-muted-foreground">
                          <th className="px-2 py-1 text-left w-10">#</th>
                          <th className="px-2 py-1 text-left w-40">Jugador</th>
                          <th className="px-2 py-1 text-right w-12">Min</th>
                          <th className="px-2 py-1 text-right w-12">Pts</th>
                          <th className="px-2 py-1 text-right w-16">T1</th>
                          <th className="px-2 py-1 text-right w-16">T2</th>
                          <th className="px-2 py-1 text-right w-16">T3</th>
                          <th className="px-2 py-1 text-right w-16">Reb</th>
                          <th className="px-2 py-1 text-right w-16">Asis</th>
                          <th className="px-2 py-1 text-right w-16">Rec</th>
                          <th className="px-2 py-1 text-right w-16">Per</th>
                          <th className="px-2 py-1 text-right w-16">Tap C</th>
                          <th className="px-2 py-1 text-right w-16">Tap R</th>
                          <th className="px-2 py-1 text-right w-16">FC</th>
                          <th className="px-2 py-1 text-right w-16">FR</th>
                          <th className="px-2 py-1 text-right w-16">Val</th>
                        </tr>
                      </thead>
                      <tbody>
                        {homePlayers
                          .slice()
                          .sort((a, b) => (a.jerseyNumber ?? 0) - (b.jerseyNumber ?? 0))
                          .map((player, index) => {
                          const {
                            minutes,
                            points,
                            t1Made,
                            t1Att,
                            t2Made,
                            t2Att,
                            t3Made,
                            t3Att,
                            rebounds,
                            assists,
                            steals,
                            turnovers,
                            blocksCommitted,
                            blocksReceived,
                            foulsCommitted,
                            foulsReceived,
                            rating,
                          } = getPlayerStats(player.id)

                          const minutesDisplay = `${Math.floor(minutes)
                            .toString()
                            .padStart(2, "0")}:${Math.floor((minutes % 1) * 60)
                            .toString()
                            .padStart(2, "0")}`

                          return (
                            <tr
                              key={player.id}
                              className={`border-b last:border-0 ${index % 2 === 0 ? "bg-background" : "bg-muted/40"}`}
                            >
                              <td className="px-2 py-1 text-left font-semibold">{player.jerseyNumber}</td>
                              <td className="px-2 py-1 text-left whitespace-nowrap">{player.lastName.toUpperCase()}, {player.firstName}</td>
                              <td className="px-2 py-1 text-right">{minutesDisplay}</td>
                              <td className="px-2 py-1 text-right font-semibold">{points}</td>
                              <td className="px-2 py-1 text-right">{t1Made}/{t1Att}</td>
                              <td className="px-2 py-1 text-right">{t2Made}/{t2Att}</td>
                              <td className="px-2 py-1 text-right">{t3Made}/{t3Att}</td>
                              <td className="px-2 py-1 text-right">{rebounds}</td>
                              <td className="px-2 py-1 text-right">{assists}</td>
                              <td className="px-2 py-1 text-right">{steals}</td>
                              <td className="px-2 py-1 text-right">{turnovers}</td>
                              <td className="px-2 py-1 text-right">{blocksCommitted}</td>
                              <td className="px-2 py-1 text-right">{blocksReceived}</td>
                              <td className="px-2 py-1 text-right">{foulsCommitted}</td>
                              <td className="px-2 py-1 text-right">{foulsReceived}</td>
                              <td className="px-2 py-1 text-right font-semibold">{rating}</td>
                            </tr>
                            )
                          })}

                        {/* Fila de totales equipo local */}
                        {homePlayers.length > 0 && (() => {
                          let totalMinutes = 0
                          let totalPoints = 0
                          let totalT1Made = 0
                          let totalT1Att = 0
                          let totalT2Made = 0
                          let totalT2Att = 0
                          let totalT3Made = 0
                          let totalT3Att = 0
                          let totalReb = 0
                          let totalAst = 0
                          let totalStl = 0
                          let totalTo = 0
                          let totalBlkC = 0
                          let totalBlkR = 0
                          let totalFc = 0
                          let totalFr = 0
                          let totalVal = 0

                          for (const p of homePlayers) {
                            const s = getPlayerStats(p.id)
                            totalMinutes += s.minutes
                            totalPoints += s.points
                            totalT1Made += s.t1Made
                            totalT1Att += s.t1Att
                            totalT2Made += s.t2Made
                            totalT2Att += s.t2Att
                            totalT3Made += s.t3Made
                            totalT3Att += s.t3Att
                            totalReb += s.rebounds
                            totalAst += s.assists
                            totalStl += s.steals
                            totalTo += s.turnovers
                            totalBlkC += s.blocksCommitted
                            totalBlkR += s.blocksReceived
                            totalFc += s.foulsCommitted
                            totalFr += s.foulsReceived
                            totalVal += s.rating
                          }

                          const totalMinutesDisplay = `${Math.floor(totalMinutes)
                            .toString()
                            .padStart(2, "0")}:${Math.floor((totalMinutes % 1) * 60)
                            .toString()
                            .padStart(2, "0")}`

                          return (
                            <tr className="border-t bg-muted/60 font-semibold">
                              <td className="px-2 py-1 text-left" colSpan={2}>
                                Total
                              </td>
                              <td className="px-2 py-1 text-right">{totalMinutesDisplay}</td>
                              <td className="px-2 py-1 text-right">{totalPoints}</td>
                              <td className="px-2 py-1 text-right">{totalT1Made}/{totalT1Att}</td>
                              <td className="px-2 py-1 text-right">{totalT2Made}/{totalT2Att}</td>
                              <td className="px-2 py-1 text-right">{totalT3Made}/{totalT3Att}</td>
                              <td className="px-2 py-1 text-right">{totalReb}</td>
                              <td className="px-2 py-1 text-right">{totalAst}</td>
                              <td className="px-2 py-1 text-right">{totalStl}</td>
                              <td className="px-2 py-1 text-right">{totalTo}</td>
                              <td className="px-2 py-1 text-right">{totalBlkC}</td>
                              <td className="px-2 py-1 text-right">{totalBlkR}</td>
                              <td className="px-2 py-1 text-right">{totalFc}</td>
                              <td className="px-2 py-1 text-right">{totalFr}</td>
                              <td className="px-2 py-1 text-right">{totalVal}</td>
                            </tr>
                          )
                        })()}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              {/* Visitante */}
              <div className="rounded-lg border bg-card overflow-auto">
                <div className="border-b px-3 py-2 text-sm font-semibold">{awayTeam.name} – Estadísticas</div>
                <div className="p-3">
                  <div className="min-w-[900px] overflow-x-auto">
                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className="border-b text-[11px] text-muted-foreground">
                          <th className="px-2 py-1 text-left w-10">#</th>
                          <th className="px-2 py-1 text-left w-40">Jugador</th>
                          <th className="px-2 py-1 text-right w-12">Min</th>
                          <th className="px-2 py-1 text-right w-12">Pts</th>
                          <th className="px-2 py-1 text-right w-16">T1</th>
                          <th className="px-2 py-1 text-right w-16">T2</th>
                          <th className="px-2 py-1 text-right w-16">T3</th>
                          <th className="px-2 py-1 text-right w-16">Reb</th>
                          <th className="px-2 py-1 text-right w-16">Asis</th>
                          <th className="px-2 py-1 text-right w-16">Rec</th>
                          <th className="px-2 py-1 text-right w-16">Per</th>
                          <th className="px-2 py-1 text-right w-16">Tap C</th>
                          <th className="px-2 py-1 text-right w-16">Tap R</th>
                          <th className="px-2 py-1 text-right w-16">FC</th>
                          <th className="px-2 py-1 text-right w-16">FR</th>
                          <th className="px-2 py-1 text-right w-16">Val</th>
                        </tr>
                      </thead>
                      <tbody>
                        {awayPlayers
                          .slice()
                          .sort((a, b) => (a.jerseyNumber ?? 0) - (b.jerseyNumber ?? 0))
                          .map((player, index) => {
                          const {
                            minutes,
                            points,
                            t1Made,
                            t1Att,
                            t2Made,
                            t2Att,
                            t3Made,
                            t3Att,
                            rebounds,
                            assists,
                            steals,
                            turnovers,
                            blocksCommitted,
                            blocksReceived,
                            foulsCommitted,
                            foulsReceived,
                            rating,
                          } = getPlayerStats(player.id)

                          const minutesDisplay = `${Math.floor(minutes)
                            .toString()
                            .padStart(2, "0")}:${Math.floor((minutes % 1) * 60)
                            .toString()
                            .padStart(2, "0")}`
                          return (
                            <tr
                              key={player.id}
                              className={`border-b last:border-0 ${index % 2 === 0 ? "bg-background" : "bg-muted/40"}`}
                            >
                              <td className="px-2 py-1 text-left font-semibold">{player.jerseyNumber}</td>
                              <td className="px-2 py-1 text-left whitespace-nowrap">{player.lastName.toUpperCase()}, {player.firstName}</td>
                              <td className="px-2 py-1 text-right">{minutesDisplay}</td>
                              <td className="px-2 py-1 text-right font-semibold">{points}</td>
                              <td className="px-2 py-1 text-right">{t1Made}/{t1Att}</td>
                              <td className="px-2 py-1 text-right">{t2Made}/{t2Att}</td>
                              <td className="px-2 py-1 text-right">{t3Made}/{t3Att}</td>
                              <td className="px-2 py-1 text-right">{rebounds}</td>
                              <td className="px-2 py-1 text-right">{assists}</td>
                              <td className="px-2 py-1 text-right">{steals}</td>
                              <td className="px-2 py-1 text-right">{turnovers}</td>
                              <td className="px-2 py-1 text-right">{blocksCommitted}</td>
                              <td className="px-2 py-1 text-right">{blocksReceived}</td>
                              <td className="px-2 py-1 text-right">{foulsCommitted}</td>
                              <td className="px-2 py-1 text-right">{foulsReceived}</td>
                              <td className="px-2 py-1 text-right font-semibold">{rating}</td>
                            </tr>
                          )
                        })}

                        {/* Fila de totales equipo visitante */}
                        {awayPlayers.length > 0 && (() => {
                          let totalMinutes = 0
                          let totalPoints = 0
                          let totalT1Made = 0
                          let totalT1Att = 0
                          let totalT2Made = 0
                          let totalT2Att = 0
                          let totalT3Made = 0
                          let totalT3Att = 0
                          let totalReb = 0
                          let totalAst = 0
                          let totalStl = 0
                          let totalTo = 0
                          let totalBlkC = 0
                          let totalBlkR = 0
                          let totalFc = 0
                          let totalFr = 0
                          let totalVal = 0

                          for (const p of awayPlayers) {
                            const s = getPlayerStats(p.id)
                            totalMinutes += s.minutes
                            totalPoints += s.points
                            totalT1Made += s.t1Made
                            totalT1Att += s.t1Att
                            totalT2Made += s.t2Made
                            totalT2Att += s.t2Att
                            totalT3Made += s.t3Made
                            totalT3Att += s.t3Att
                            totalReb += s.rebounds
                            totalAst += s.assists
                            totalStl += s.steals
                            totalTo += s.turnovers
                            totalBlkC += s.blocksCommitted
                            totalBlkR += s.blocksReceived
                            totalFc += s.foulsCommitted
                            totalFr += s.foulsReceived
                            totalVal += s.rating
                          }

                          const totalMinutesDisplay = `${Math.floor(totalMinutes)
                            .toString()
                            .padStart(2, "0")}:${Math.floor((totalMinutes % 1) * 60)
                            .toString()
                            .padStart(2, "0")}`

                          return (
                            <tr className="border-t bg-muted/60 font-semibold">
                              <td className="px-2 py-1 text-left" colSpan={2}>
                                Total
                              </td>
                              <td className="px-2 py-1 text-right">{totalMinutesDisplay}</td>
                              <td className="px-2 py-1 text-right">{totalPoints}</td>
                              <td className="px-2 py-1 text-right">{totalT1Made}/{totalT1Att}</td>
                              <td className="px-2 py-1 text-right">{totalT2Made}/{totalT2Att}</td>
                              <td className="px-2 py-1 text-right">{totalT3Made}/{totalT3Att}</td>
                              <td className="px-2 py-1 text-right">{totalReb}</td>
                              <td className="px-2 py-1 text-right">{totalAst}</td>
                              <td className="px-2 py-1 text-right">{totalStl}</td>
                              <td className="px-2 py-1 text-right">{totalTo}</td>
                              <td className="px-2 py-1 text-right">{totalBlkC}</td>
                              <td className="px-2 py-1 text-right">{totalBlkR}</td>
                              <td className="px-2 py-1 text-right">{totalFc}</td>
                              <td className="px-2 py-1 text-right">{totalFr}</td>
                              <td className="px-2 py-1 text-right">{totalVal}</td>
                            </tr>
                          )
                        })()}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          </TabsContent>
        </Tabs>
      </div>

      <Dialog open={!!jerseyEditor} onOpenChange={(open) => {
        if (!open && !jerseySyncing) {
          setJerseyEditor(null)
          setJerseyError(null)
        }
      }}>
        <DialogContent className="max-w-sm">
          <form noValidate onSubmit={(event) => { event.preventDefault(); void saveLiveJersey() }} className="space-y-4">
            <DialogHeader>
              <DialogTitle>Cambiar dorsal</DialogTitle>
            </DialogHeader>
            <p className="text-sm">{editingJerseyPlayer?.firstName} {editingJerseyPlayer?.lastName}</p>
            <div className="space-y-2">
              <label htmlFor="live-jersey-number" className="text-sm font-medium">Nuevo dorsal</label>
              <Input
                id="live-jersey-number"
                type="number"
                inputMode="numeric"
                min={0}
                max={999}
                step={1}
                value={jerseyInput}
                className="h-11"
                disabled={jerseySyncing}
                aria-invalid={!!jerseyError}
                aria-describedby={jerseyError ? "live-jersey-error" : undefined}
                onChange={(event) => { setJerseyInput(event.target.value); setJerseyError(null) }}
                onBlur={() => {
                  const number = Number(jerseyInput.trim())
                  if (jerseyInput.trim() && (!Number.isInteger(number) || number < 0 || number > 999)) {
                    setJerseyError("Ingresá un dorsal entero entre 0 y 999.")
                  }
                }}
              />
            </div>
            {!isOnline && <p className="text-sm text-muted-foreground">El cambio quedará pendiente aquí. Las jugadas y el reloj siguen funcionando.</p>}
            {jerseyError && <p id="live-jersey-error" role="alert" className="text-sm text-destructive">{jerseyError}</p>}
            <DialogFooter>
              <Button type="button" variant="outline" className="min-h-11" disabled={jerseySyncing} onClick={() => setJerseyEditor(null)}>
                Cancelar
              </Button>
              <Button type="submit" className="min-h-11" disabled={jerseySyncing}>
                {isOnline ? "Aplicar dorsal" : "Guardar pendiente"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={!!jerseyConflictDialog} onOpenChange={(open) => {
        if (!open && !jerseySyncing) setJerseyConflictDialog(null)
      }}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-md">
          <form noValidate onSubmit={(event) => { event.preventDefault(); saveConflictJerseys() }} className="space-y-3">
            <DialogHeader>
              <DialogTitle>Dorsales repetidos - {conflictSide === "home" ? homeTeam.name : awayTeam.name}</DialogTitle>
            </DialogHeader>
            <p className="text-sm text-muted-foreground">
              Corregí los números indicados. Si uno nuevo ya está ocupado, aparecerá también su jugador.
            </p>
            <div aria-live="polite" className="space-y-2">
              {currentJerseyConflicts.map((group) => (
                <p key={group.number} className="rounded-md bg-amber-100 px-3 py-2 text-sm text-amber-950">
                  Dorsal {group.number}: {group.playerIds.map((id) => {
                    const player = conflictRoster.find((candidate) => candidate.id === id)
                    return player ? `${player.firstName} ${player.lastName}` : id
                  }).join(", ")}
                </p>
              ))}
            </div>
            <div className="space-y-2">
              {editableJerseyIds.map((id) => {
                const player = conflictRoster.find((candidate) => candidate.id === id)
                if (!player) return null
                const selectedIds = prePlanillaData?.[conflictSide!]?.selectedPlayerIds ??
                  (conflictSide === "home" ? homePlayers : awayPlayers).map((candidate) => candidate.id)
                return (
                  <div key={id} className="flex min-h-11 items-center gap-2">
                    <label htmlFor={`live-conflict-${id}`} className="min-w-0 flex-1 text-sm">
                      <span className="block truncate">{player.firstName} {player.lastName}</span>
                      {!selectedIds.includes(id) && <span className="text-xs text-muted-foreground">Fuera del acta</span>}
                    </label>
                    <Input
                      id={`live-conflict-${id}`}
                      className="h-11 w-20 shrink-0 text-center tabular-nums"
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={999}
                      step={1}
                      disabled={jerseySyncing}
                      value={jerseyConflictDialog?.edits[id] ??
                        String(prePlanillaData?.[conflictSide!]?.jerseyByPlayerId?.[id] ?? player.jerseyNumber)}
                      onChange={(event) => setJerseyConflictDialog((prev) => prev && {
                        ...prev, edits: { ...prev.edits, [id]: event.target.value }, error: null,
                      })}
                    />
                  </div>
                )
              })}
            </div>
            {!isOnline && <p className="text-sm text-muted-foreground">Sin conexión, quedarán pendientes. Podés seguir llevando el partido.</p>}
            {jerseyConflictDialog?.error && <p role="alert" className="text-sm text-destructive">{jerseyConflictDialog.error}</p>}
            <DialogFooter>
              <Button type="button" variant="outline" className="min-h-11" disabled={jerseySyncing} onClick={() => setJerseyConflictDialog(null)}>
                Cancelar
              </Button>
              <Button type="submit" className="min-h-11" disabled={jerseySyncing || match.status !== "en_juego"}>
                {isOnline ? "Aplicar dorsales" : "Guardar pendientes"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Diálogo de Tiempo Muerto */}
      <AlertDialog open={timeoutDialogTeamSide !== null} onOpenChange={(open) => {
        if (!open) setTimeoutDialogTeamSide(null)
      }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Solicitar tiempo muerto</AlertDialogTitle>
            <AlertDialogDescription>
              {timeoutDialogTeamSide === "home"
                ? `¿Querés pedir un tiempo muerto para ${homeTeam.name}?`
                : timeoutDialogTeamSide === "away"
                  ? `¿Querés pedir un tiempo muerto para ${awayTeam.name}?`
                  : "¿Querés pedir un tiempo muerto para este equipo?"}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              onClick={() => {
                setTimeoutDialogTeamSide(null)
              }}
            >
              Cancelar
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (!timeoutDialogTeamSide) return
                const ok = requestTimeout(timeoutDialogTeamSide)
                if (ok) {
                  setTimeoutTeamSide(timeoutDialogTeamSide)
                  setTimeoutCountdown(60)
                }
                setTimeoutDialogTeamSide(null)
              }}
            >
              Confirmar tiempo muerto
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Advertencia: no se puede iniciar reloj mientras se edita en Configuración */}
      <AlertDialog open={!!teamFoulAlert} onOpenChange={(open) => !open && setTeamFoulAlert(null)}>
        <AlertDialogContent className="max-w-[480px]">
          <AlertDialogHeader>
            <AlertDialogTitle>Equipo en infracción</AlertDialogTitle>
          </AlertDialogHeader>
          {teamFoulAlert && (
            <div className="py-4 text-center text-base">
              <p>
                El equipo <span className="font-semibold">{foulAlertSideLabel}</span>{" "}<span className="font-semibold">{foulAlertTeamName}</span> entra en infracción
              </p>
            </div>
          )}
          <AlertDialogFooter>
            <AlertDialogAction className="w-full sm:w-auto" onClick={() => setTeamFoulAlert(null)}>
              Entendido
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* End Match Dialog */}
      <AlertDialog open={showEndDialog} onOpenChange={setShowEndDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Finalizar Partido</AlertDialogTitle>
            <AlertDialogDescription>
              ¿Confirmas que deseas finalizar el partido con el marcador actual?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="my-4 space-y-4">
            <div className="flex items-center justify-center gap-8 text-foreground">
              <div className="text-center">
                <div className="font-semibold">{homeTeam.name}</div>
                <div className="text-4xl font-bold">{homeScore}</div>
              </div>
              <span className="text-2xl text-muted-foreground">-</span>
              <div className="text-center">
                <div className="font-semibold">{awayTeam.name}</div>
                <div className="text-4xl font-bold">{awayScore}</div>
              </div>
            </div>

            <div className="space-y-2 border-t pt-3 mt-2">
              <div className="flex items-center gap-2">
                <Checkbox
                  id="signed-under-protest"
                  checked={signedUnderProtest}
                  onCheckedChange={(val) => setSignedUnderProtest(val === true)}
                />
                <label htmlFor="signed-under-protest" className="text-sm font-medium leading-none cursor-pointer">
                  Partido firmado bajo protesta
                </label>
              </div>
              <div className="space-y-1">
                <label htmlFor="match-observations" className="text-xs text-muted-foreground">
                  Observaciones (lesiones, incidentes, detalles de la protesta, etc.)
                </label>
                <Textarea
                  id="match-observations"
                  value={observations}
                  onChange={(e) => setObservations(e.target.value)}
                  rows={3}
                  placeholder="Escribí aquí cualquier observación relevante antes de cerrar la planilla"
                />
              </div>
            </div>
          </div>
          <AlertDialogFooter>
            {endError && <p role="alert" className="text-sm text-destructive">{endError}</p>}
            <AlertDialogCancel disabled={ending}>Continuar Partido</AlertDialogCancel>
            <AlertDialogAction disabled={ending} onClick={(event) => {
              event.preventDefault()
              void endMatch()
            }}>{ending ? "Guardando..." : "Confirmar y Finalizar"}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={showAdvanceDialog} onOpenChange={setShowAdvanceDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{period <= 4 ? "Finalizó el cuarto" : "Finalizó la prórroga"}</AlertDialogTitle>
            <AlertDialogDescription>
              {period < 4
                ? `¿Continuar al Período ${period + 1}?`
                : `¿Continuar a ${period === 4 ? "Prórroga 1" : `Prórroga ${period - 3}`}?`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              onClick={() => {
                setShowAdvanceDialog(false)
              }}
            >
              Cancelar
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const nextPeriod = period + 1
                setPeriodMarkers((prev) => recordPeriodMarker(prev, period, "end", new Date().toISOString()))
                setPeriod(nextPeriod)
                setGameTime(getPeriodDurationSeconds(nextPeriod))
                setShowAdvanceDialog(false)
              }}
            >
              Continuar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog
        open={showFreeThrowDialog}
        onOpenChange={(open) => {
          if (!open) {
            if (pendingFreeThrow && !Object.values(freeThrowAttempts).some(Boolean)) {
              setPendingFreeThrow(null)
            }
            setShowFreeThrowDialog(false)
            setFreeThrowAttempts({ 1: null, 2: null, 3: null })
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Tiros Libres</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <div className="text-xs text-muted-foreground mb-1">Situación</div>
              <Select
                value={selectedFreeThrowFoulId ?? undefined}
                onValueChange={(value) => {
                  setSelectedFreeThrowFoulId(value)
                  const foul = opponentFoulsForFreeThrows.find((f) => f.id === value)
                  if (foul) {
                    setFreeThrowTotal(getFreeThrowCountForFoul(foul))
                  }
                }}
                disabled={opponentFoulsForFreeThrows.length === 0}
              >
                <SelectTrigger className="h-9 text-sm">
                  <SelectValue
                    placeholder={
                      opponentFoulsForFreeThrows.length === 0
                        ? "Sin faltas del equipo rival todavía"
                        : "Elegí la falta que origina los tiros libres"
                    }
                  />
                </SelectTrigger>
                <SelectContent>
                  {opponentFoulsForFreeThrows.map((foul) => {
                    const player = [...homePlayers, ...awayPlayers].find((p) => p.id === foul.playerId)
                    const jersey = player?.jerseyNumber != null ? `#${player.jerseyNumber} ` : ""
                    const name = player ? `${player.firstName} ${player.lastName}` : "Jugador desconocido"
                    const base = `${jersey}${name} ${foul.gameTime ?? ""}`
                    const foulTypeLabel =
                      foul.foulType === "technical"
                        ? "TECNICA"
                        : foul.foulType === "unsportsmanlike"
                          ? "ANTIDEPORTIVA"
                          : "PERSONAL"
                    const label = `${base} – ${foulTypeLabel}`
                    return (
                      <SelectItem key={foul.id} value={foul.id} className="text-xs">
                        {label}
                      </SelectItem>
                    )
                  })}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2 text-sm">
              {[1, 2, 3].map((n) => {
                const prevAllSet = [1, 2, 3]
                  .slice(0, n - 1)
                  .every((k) => !!freeThrowAttempts[k as 1 | 2 | 3])
                const isEnabled = n <= freeThrowTotal && prevAllSet
                const label = `Tiro ${n}`
                const state = freeThrowAttempts[n as 1 | 2 | 3]
                return (
                  <div key={n} className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="w-14 text-xs text-muted-foreground">{label}</span>
                      {state && (
                        <span className="text-xs font-medium text-muted-foreground">
                          {state === "made" ? "Anotado" : "Fallado"}
                        </span>
                      )}
                    </div>
                    <div className="flex gap-2">
                      <Button
                        size="icon"
                        variant={state === "made" ? "outline" : "outline"}
                        className={
                          state === "made"
                            ? "border-emerald-500 bg-emerald-500 text-emerald-50 hover:bg-emerald-600 hover:border-emerald-600"
                            : ""
                        }
                        disabled={!isEnabled}
                        onClick={() => {
                          setFreeThrowAttempts((prev) => ({ ...prev, [n]: "made" }))
                        }}
                      >
                        <Check className="h-4 w-4" />
                      </Button>
                      <Button
                        size="icon"
                        variant={state === "missed" ? "destructive" : "outline"}
                        disabled={!isEnabled}
                        onClick={() => {
                          setFreeThrowAttempts((prev) => ({ ...prev, [n]: "missed" }))
                        }}
                      >
                        <XIcon className="h-4 w-4" />
                      </Button>
                  </div>
                  </div>
                )
              })}
            </div>
          </div>
          <DialogFooter className="mt-4">
            <Button
              variant="outline"
              onClick={() => {
                // Cierra sin aplicar nada al marcador
                setShowFreeThrowDialog(false)
                setFreeThrowAttempts({ 1: null, 2: null, 3: null })
              }}
            >
              Cancelar
            </Button>
            <Button
              onClick={() => {
                const sequence: ("made" | "missed")[] = []
                ;[1, 2, 3].forEach((n) => {
                  const s = freeThrowAttempts[n as 1 | 2 | 3]
                  if (s && sequence.length < freeThrowTotal) sequence.push(s)
                })
                if (sequence.length === 0 || !freeThrowDialogPlayer) {
                  setShowFreeThrowDialog(false)
                  setFreeThrowAttempts({ 1: null, 2: null, 3: null })
                  return
                }

                // Jugador y equipo del tirador desde el diálogo
                const playerTeam = getPlayerTeam(freeThrowDialogPlayer.id)
                if (!playerTeam) {
                  setShowFreeThrowDialog(false)
                  setFreeThrowAttempts({ 1: null, 2: null, 3: null })
                  return
                }

                if (match.status !== "en_juego") {
                  setShowFreeThrowDialog(false)
                  setFreeThrowAttempts({ 1: null, 2: null, 3: null })
                  return
                }

                // Limpiar rebote pendiente previo a esta serie
                setPendingReboundTeamId(null)

                const newEvents: MatchEvent[] = []
                sequence.forEach((s, idx) => {
                  const made = s === "made"
                  const ev: MatchEvent = {
                    id: newEventId(),
                    matchId,
                    playerId: freeThrowDialogPlayer.id,
                    teamId: playerTeam.teamId,
                    type: "free_throw",
                    made,
                    period,
                    timestamp: new Date(),
                    gameTime: formatTime(gameTime),
                  }
                  newEvents.push(ev)

                  if (made) {
                    if (playerTeam.teamSide === "home") setHomeScore((prev) => prev + 1)
                    else setAwayScore((prev) => prev + 1)
                  } else if (idx === sequence.length - 1) {
                    // último tiro fallado: rebote pendiente para el equipo del tirador
                    setPendingReboundTeamId(playerTeam.teamId)
                  }
                })

                setLocalEvents((prev) => [...prev, ...newEvents])
                newEvents.forEach((ev) => addMatchEvent(ev))
                setSyncStatus("pending")

                if (!isOnline) {
                  console.log("[events] Free-throw series created offline, marking as pending", {
                    ids: newEvents.map((e) => e.id),
                  })
                  setPendingEventIds((prev) => {
                    const next = [...prev]
                    newEvents.forEach((ev) => {
                      if (!next.includes(ev.id)) next.push(ev.id)
                    })
                    return next
                  })
                } else {
                  void (async () => {
                    const failed: string[] = []
                    for (const ev of newEvents) {
                      const ok = await sendEventToServer(ev)
                      if (!ok) failed.push(ev.id)
                    }
                    if (failed.length) {
                      console.log("[events] Some free-throw events failed to send, marking as pending", { failed })
                      setPendingEventIds((prev) => {
                        const next = [...prev]
                        failed.forEach((id) => {
                          if (!next.includes(id)) next.push(id)
                        })
                        return next
                      })
                    }
                  })()
                }

                setShowFreeThrowDialog(false)
                setFreeThrowAttempts({ 1: null, 2: null, 3: null })
              }}
            >
              Aceptar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Diálogo de Sustituciones */}
      <Dialog open={showSubsDialog} onOpenChange={setShowSubsDialog}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>
              Sustituciones – {subsDialogTeamSide === "home" ? homeTeam.name : awayTeam.name}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <p className="text-xs text-muted-foreground">
              Tocá los jugadores para ponerlos o sacarlos de la cancha. Entre 2 y 5 en cancha.
            </p>
            <div className="flex flex-wrap gap-2">
              {(subsDialogTeamSide === "home" ? homePlayers : awayPlayers)
                .slice()
                .sort((a, b) => (a.jerseyNumber ?? 0) - (b.jerseyNumber ?? 0))
                .map((player) => {
                const isDisqualified = isEntityDisqualified(player.id)
                const selected = subsSelection.includes(player.id) && !isDisqualified

                return (
                  <button
                    key={player.id}
                    type="button"
                    className={`flex flex-col items-center justify-center rounded-md border px-2 py-1 text-xs min-w-[48px] ${
                      isDisqualified
                        ? "border-red-500 bg-red-50 text-red-700"
                        : selected
                          ? "border-emerald-500 bg-emerald-50"
                          : "border-muted bg-background"
                    }`}
                    disabled={isDisqualified}
                    onClick={() => {
                      if (isDisqualified) return
                      setSubsSelection((prev) => {
                        // Asegurarnos de que ningún expulsado quede en la selección
                        const cleaned = prev.filter((id) => !isEntityDisqualified(id))
                        const isOn = cleaned.includes(player.id)
                        const count = cleaned.length

                        if (isOn) {
                          // No permitir menos de 2 jugadores en cancha
                          if (count <= 2) return cleaned
                          return cleaned.filter((id) => id !== player.id)
                        }

                        // Máximo 5 jugadores en cancha (solo contando habilitados)
                        if (count >= 5) return cleaned
                        return [...cleaned, player.id]
                      })
                    }}
                  >
                    <span className="text-xs font-semibold">#{player.jerseyNumber}</span>
                    <span className="text-[11px] truncate max-w-[72px]">
                      {player.lastName.toUpperCase()}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
          {subsSelection.filter((id) => !isEntityDisqualified(id)).length < 2 && (
            <p className="text-xs text-destructive">Seleccioná al menos 2 jugadores antes de aplicar los cambios.</p>
          )}
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setShowSubsDialog(false)
                setSubsSelection([])
              }}
            >
              Cancelar
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                setSubsSelection([])
              }}
            >
              Limpiar
            </Button>
            <Button
              disabled={subsSelection.filter((id) => !isEntityDisqualified(id)).length < 2}
              onClick={() => {
                const teamSide = subsDialogTeamSide
                // Jugadores que consideramos actualmente en cancha: excluir descalificados por seguridad
                const before = onCourtPlayers[teamSide].filter((id) => !isEntityDisqualified(id))
                // Selección final: también ignorar cualquier id descalificado que pudiera haberse colado
                const after = subsSelection.filter((id) => !isEntityDisqualified(id))
                const teamId = teamSide === "home" ? homeTeam.id : awayTeam.id

                const events: MatchEvent[] = []

                // jugadores que salen
                before
                  .filter((id) => !after.includes(id))
                  .forEach((playerId) => {
                    events.push({
                      id: newEventId(),
                      matchId,
                      playerId,
                      teamId,
                      type: "substitution_out",
                      period,
                      timestamp: new Date(),
                      gameTime: formatTime(gameTime),
                    })
                  })

                // jugadores que entran
                after
                  .filter((id) => !before.includes(id))
                  .forEach((playerId) => {
                    events.push({
                      id: newEventId(),
                      matchId,
                      playerId,
                      teamId,
                      type: "substitution_in",
                      period,
                      timestamp: new Date(),
                      gameTime: formatTime(gameTime),
                    })
                  })

                if (events.length) {
                  setLocalEvents((prev) => [...prev, ...events])
                  events.forEach((ev) => addMatchEvent(ev))
                  setSyncStatus("pending")

                  if (!isOnline) {
                    console.log("[events] Substitutions created offline, marking as pending", {
                      ids: events.map((e) => e.id),
                    })
                    setPendingEventIds((prev) => {
                      const next = [...prev]
                      events.forEach((ev) => {
                        if (!next.includes(ev.id)) next.push(ev.id)
                      })
                      return next
                    })
                  } else {
                    void (async () => {
                      const failed: string[] = []
                      for (const ev of events) {
                        const ok = await sendEventToServer(ev)
                        if (!ok) failed.push(ev.id)
                      }
                      if (failed.length) {
                        console.log("[events] Some substitution events failed to send, marking as pending", {
                          failed,
                        })
                        setPendingEventIds((prev) => {
                          const next = [...prev]
                          failed.forEach((id) => {
                            if (!next.includes(id)) next.push(id)
                          })
                          return next
                        })
                      }
                    })()
                  }
                }

                setOnCourtPlayers((prev) => ({ ...prev, [teamSide]: after }))
                setShowSubsDialog(false)
                setSubsSelection([])
              }}
            >
              Aplicar cambios
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Diálogo de Faltas Personales */}
      <Dialog open={showPersonalFoulDialog} onOpenChange={setShowPersonalFoulDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Falta Personal</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <div className="text-sm text-muted-foreground mb-2">
                Jugador que cometió la falta:{" "}
                {personalFoulPlayerId && (() => {
                  const player = [...homePlayers, ...awayPlayers].find(p => p.id === personalFoulPlayerId)
                  return player ? `${player.firstName} ${player.lastName}` : ""
                })()}
              </div>
            </div>
            
            {/* Información sobre tiros libres por infracción de equipo */}
            {personalFoulTeamSide && (
              <div className={`p-2 rounded text-xs ${teamFoulWarning[personalFoulTeamSide] ? "bg-red-50 text-red-700 border border-red-200" : "bg-blue-50 text-blue-700 border border-blue-200"}`}>
                {teamFoulWarning[personalFoulTeamSide] 
                  ? `⚠️ Equipo en infracción: ${teamFoulsInPeriod[personalFoulTeamSide]}/5 faltas. Próxima falta = 2 tiros libres`
                  : `Equipo con ${teamFoulsInPeriod[personalFoulTeamSide]}/4 faltas. A las 4 faltas entra en infracción`
                }
              </div>
            )}
            
            <div>
              <div className="text-xs text-muted-foreground mb-1">Seleccionar jugador rival que recibió la falta</div>
              <div className="space-y-2 max-h-60 overflow-auto">
                {(personalFoulTeamSide === "home" ? awayPlayers : homePlayers).map((player) => (
                  <Button
                    key={player.id}
                    variant="outline"
                    className="w-full justify-start"
                    onClick={() => {
                      if (personalFoulPlayerId && personalFoulTeamSide) {
                        const targetTeamSide: "home" | "away" =
                          personalFoulTeamSide === "home" ? "away" : "home"
                        setPendingPersonalFoul({
                          committerId: personalFoulPlayerId,
                          committerTeamSide: personalFoulTeamSide,
                          targetTeamSide,
                          foulType: "personal",
                        })
                        setShowPersonalFoulDialog(false)
                        setPersonalFoulPlayerId(null)
                        setPersonalFoulTeamSide(null)
                      }
                    }}
                  >
                    <div className="flex items-center gap-2">
                      <span className="h-6 w-6 rounded-full bg-muted flex items-center justify-center font-bold text-xs">
                        {player.jerseyNumber}
                      </span>
                      <span className="text-sm">
                        {player.firstName} {player.lastName}
                      </span>
                    </div>
                  </Button>
                ))}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => {
              setShowPersonalFoulDialog(false)
              setPersonalFoulPlayerId(null)
              setPersonalFoulTeamSide(null)
            }}>
              Cancelar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Diálogo de Otras Faltas */}
      <Dialog open={showOtherFoulDialog} onOpenChange={setShowOtherFoulDialog}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Otras Faltas</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            {/* Paso 1: Seleccionar tipo de falta */}
            <div>
              <div className="text-sm font-semibold mb-2">Tipo de falta</div>
              <div className="grid grid-cols-2 gap-2">
                <Button
                  variant={selectedFoulType === "unsportsmanlike" ? "default" : "outline"}
                  size="sm"
                  onClick={() => setSelectedFoulType("unsportsmanlike")}
                >
                  Antideportiva
                </Button>
                <Button
                  variant={selectedFoulType === "disqualifying" ? "default" : "outline"}
                  size="sm"
                  onClick={() => setSelectedFoulType("disqualifying")}
                >
                  Descalificante
                </Button>
                <Button
                  variant={selectedFoulType === "fight" ? "default" : "outline"}
                  size="sm"
                  onClick={() => setSelectedFoulType("fight")}
                >
                  Reyerta
                </Button>
                <Button
                  variant={selectedFoulType === "technical" ? "default" : "outline"}
                  size="sm"
                  onClick={() => setSelectedFoulType("technical")}
                >
                  Técnica
                </Button>
              </div>
            </div>

            {/* Paso 2: Seleccionar equipo */}
            <div>
              <div className="text-sm font-semibold mb-2">Equipo</div>
              <div className="grid grid-cols-2 gap-2">
                <Button
                  variant={selectedFoulTeam === "home" ? "default" : "outline"}
                  size="sm"
                  onClick={() => setSelectedFoulTeam("home")}
                  style={selectedFoulTeam === "home" ? { backgroundColor: homeTeam?.primaryColor } : {}}
                  disabled={!homeTeam}
                >
                  {homeTeam?.name || "Local"}
                </Button>
                <Button
                  variant={selectedFoulTeam === "away" ? "default" : "outline"}
                  size="sm"
                  onClick={() => setSelectedFoulTeam("away")}
                  style={selectedFoulTeam === "away" ? { backgroundColor: awayTeam?.primaryColor } : {}}
                  disabled={!awayTeam}
                >
                  {awayTeam?.name || "Visitante"}
                </Button>
              </div>
            </div>

            {/* Paso 3: Seleccionar persona */}
            <div>
              <div className="text-sm font-semibold mb-2">
                {/* Para reyerta mostramos solo jugadores; para el resto, jugadores y personal técnico */}
                {selectedFoulType === "fight" ? "Jugadores" : "Jugadores y Personal Técnico"}
              </div>

              {/* Rama simple: reyerta -> sólo jugadores */}
              {selectedFoulType === "fight" ? (
                <div className="space-y-1 max-h-48 overflow-auto">
                  {(selectedFoulTeam === "home" ? homePlayers : awayPlayers).map((player) => (
                    <Button
                      key={player.id}
                      variant="outline"
                      size="sm"
                      className="w-full justify-start text-xs"
                      onClick={() => {
                        // Para estos tipos que no requieren víctima, registramos directo
                        addFoul(player.id, selectedFoulTeam, selectedFoulType)
                        setShowOtherFoulDialog(false)
                      }}
                      disabled={isEntityDisqualified(player.id)}
                    >
                      <div className="flex items-center gap-2">
                        <span className="w-6 text-center font-medium">{player.jerseyNumber}</span>
                        <span>{player.lastName.toUpperCase()}, {player.firstName}</span>
                      </div>
                    </Button>
                  ))}
                </div>
              ) : (
                // Faltas técnicas, antideportivas y descalificantes: jugadores + staff (+ banca para técnicas)
                <div className="space-y-2">
                  <div>
                    <div className="text-xs font-medium text-muted-foreground mb-1">
                      Jugadores y Personal Técnico
                    </div>
                    <div className="space-y-1 max-h-56 overflow-auto">
                      {/* Jugadores */}
                      {(selectedFoulTeam === "home" ? homePlayers : awayPlayers).map((player) => (
                        <Button
                          key={player.id}
                          variant="outline"
                          size="sm"
                          className="w-full justify-start text-xs"
                          onClick={() => {
                            if (selectedFoulType === "unsportsmanlike" || selectedFoulType === "disqualifying") {
                              const targetTeamSide: "home" | "away" =
                                selectedFoulTeam === "home" ? "away" : "home"
                              setPendingPersonalFoul({
                                committerId: player.id,
                                committerTeamSide: selectedFoulTeam,
                                targetTeamSide,
                                foulType: selectedFoulType,
                              })
                              setShowOtherFoulDialog(false)
                            } else {
                              addFoul(player.id, selectedFoulTeam, selectedFoulType)
                              setShowOtherFoulDialog(false)
                            }
                          }}
                          disabled={isEntityDisqualified(player.id)}
                        >
                          <div className="flex items-center gap-2">
                            <span className="w-6 text-center font-medium">{player.jerseyNumber}</span>
                            <span>{player.lastName.toUpperCase()}, {player.firstName}</span>
                          </div>
                        </Button>
                      ))}

                      {/* Personal técnico (solo cuando no es antideportiva) */}
                      {selectedFoulType !== "unsportsmanlike" && (() => {
                        const selectedStaff = getSelectedStaff()
                        const staffIds = selectedFoulTeam === "home" ? selectedStaff.homeStaff : selectedStaff.awayStaff

                        const items = staffIds.map((staffId: string) => {
                          const staff = staffData[staffId]
                          if (!staff) return null

                          const isTechnical = staff.role === "tecnico"
                          const staffType = isTechnical ? "tech" : "assist"
                          const staffIdFull = `${staffType}-${selectedFoulTeam === "home" ? homeTeam?.id : awayTeam?.id}`

                          return (
                            <Button
                              key={staff.id}
                              variant="outline"
                              className="w-full justify-start text-xs"
                              onClick={() => {
                                if (homeTeam && awayTeam) {
                                  addFoul(staffIdFull, selectedFoulTeam, selectedFoulType)
                                  setShowOtherFoulDialog(false)
                                }
                              }}
                              disabled={!homeTeam || !awayTeam || isEntityDisqualified(staffIdFull)}
                            >
                              <div className="flex items-center gap-2">
                                <span className="text-xs font-medium text-primary">
                                  {isTechnical ? "DT" : "AS"}
                                </span>
                                <span>
                                  {staff.last_name.toUpperCase()}, {staff.first_name}
                                </span>
                              </div>
                            </Button>
                          )
                        })

                        return items.filter(Boolean)
                      })()}
                    </div>

                    {/* Técnico a la banca como una fila más; sólo para faltas técnicas con teamId resuelto */}
                    {selectedFoulType === "technical" && (() => {
                      const rawTeamId = selectedFoulTeam === "home"
                        ? homeTeam?.id || storeMatch?.homeTeamId || dbMatch?.homeTeamId
                        : awayTeam?.id || storeMatch?.awayTeamId || dbMatch?.awayTeamId

                      const teamId = rawTeamId ? String(rawTeamId) : null
                      const benchId = teamId ? `bench-${teamId}` : null
                      const canClick = Boolean(teamId && benchId && !isEntityDisqualified(benchId))

                      return (
                        <Button
                          variant="outline"
                          className="w-full justify-start text-xs mt-1"
                          onClick={() => {
                            if (!canClick || !benchId) return
                            addFoul(benchId, selectedFoulTeam, "technical")
                            setShowOtherFoulDialog(false)
                          }}
                          disabled={!canClick}
                        >
                          <div className="flex items-center gap-2">
                            <span className="w-6 text-center font-medium">B</span>
                            <span className="text-xs font-medium text-primary">Técnico a la banca</span>
                          </div>
                        </Button>
                      )
                    })()}
                  </div>
                </div>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowOtherFoulDialog(false)}>
              Cancelar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function ShotMap({
  disabled,
  onShot,
}: {
  disabled: boolean
  onShot: (x: number, y: number, made: boolean) => void
}) {
  const [pressTimeoutId, setPressTimeoutId] = useState<number | null>(null)
  const [pressPos, setPressPos] = useState<{ x: number; y: number } | null>(null)
  const [longPressTriggered, setLongPressTriggered] = useState(false)

  const clearPressTimeout = () => {
    if (pressTimeoutId) window.clearTimeout(pressTimeoutId)
    setPressTimeoutId(null)
  }

  const computePos = (el: HTMLElement, clientX: number, clientY: number) => {
    const rect = el.getBoundingClientRect()
    const x = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width))
    const y = Math.min(1, Math.max(0, (clientY - rect.top) / rect.height))
    return { x, y }
  }

  const mapToModelCoords = (pos: { x: number; y: number }) => {
    return { x: 1 - pos.y, y: pos.x }
  }

  return (
    <div className={`mx-auto w-full max-w-[980px] select-none ${disabled ? "opacity-60" : ""}`}>
      <div className="rounded-xl bg-[#1f4aa8] p-2 shadow-sm">
        <div
          className="relative w-full rounded-lg"
          style={{ aspectRatio: "28 / 15" }}
          onContextMenu={(e) => e.preventDefault()}
          onPointerDown={(e) => {
            if (disabled) return
            const el = e.currentTarget as unknown as HTMLElement
            const pos = computePos(el, e.clientX, e.clientY)
            setPressPos(pos)
            setLongPressTriggered(false)

            const modelPos = mapToModelCoords(pos)

            const id = window.setTimeout(() => {
              setLongPressTriggered(true)
              onShot(modelPos.x, modelPos.y, true)
            }, 380)
            setPressTimeoutId(id)
          }}
          onPointerUp={() => {
            if (disabled) return
            if (!pressPos) return

            clearPressTimeout()
            if (!longPressTriggered) {
              const modelPos = mapToModelCoords(pressPos)
              onShot(modelPos.x, modelPos.y, false)
            }
            setPressPos(null)
          }}
          onPointerCancel={() => {
            clearPressTimeout()
            setPressPos(null)
          }}
        >
          <div className="absolute inset-0 overflow-hidden rounded-lg bg-[repeating-linear-gradient(90deg,#d9b47d_0px,#d9b47d_24px,#d0aa74_24px,#d0aa74_48px)]">
            <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(255,255,255,0.22)_0%,rgba(255,255,255,0.06)_36%,rgba(0,0,0,0.05)_100%)]" />
            <svg
              className="absolute inset-0 pointer-events-none"
              viewBox="0 0 1000 536"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <line x1="500" y1="18" x2="500" y2="518" stroke="rgba(255,255,255,0.95)" strokeWidth="6" />
              <circle cx="500" cy="268" r="110" fill="none" stroke="rgba(255,255,255,0.6)" strokeWidth="6" />

              <g>
                <rect x="18" y="158" width="190" height="220" fill="#2a5bd7" fillOpacity="0.95" stroke="rgba(255,255,255,0.95)" strokeWidth="6" />
                <line x1="208" y1="158" x2="208" y2="378" stroke="rgba(255,255,255,0.95)" strokeWidth="6" />
                <path d="M 208 208 A 60 60 0 0 1 208 328" fill="none" stroke="rgba(255,255,255,0.75)" strokeWidth="6" />
                <circle cx="55" cy="268" r="7" fill="none" stroke="rgba(255,255,255,0.95)" strokeWidth="3" />
                <line x1="18" y1="52" x2="200" y2="52" stroke="rgba(255,255,255,0.9)" strokeWidth="6" />
                <line x1="18" y1="484" x2="200" y2="484" stroke="rgba(255,255,255,0.9)" strokeWidth="6" />
                <path d="M 200 52 A 260 260 0 0 1 200 484" fill="none" stroke="rgba(255,255,255,0.9)" strokeWidth="6" />
              </g>

              <g transform="translate(1000 0) scale(-1 1)">
                <rect x="18" y="158" width="190" height="220" fill="#2a5bd7" fillOpacity="0.95" stroke="rgba(255,255,255,0.95)" strokeWidth="6" />
                <line x1="208" y1="158" x2="208" y2="378" stroke="rgba(255,255,255,0.95)" strokeWidth="6" />
                <path d="M 208 208 A 60 60 0 0 1 208 328" fill="none" stroke="rgba(255,255,255,0.75)" strokeWidth="6" />
                <circle cx="55" cy="268" r="7" fill="none" stroke="rgba(255,255,255,0.95)" strokeWidth="3" />
                <line x1="18" y1="52" x2="200" y2="52" stroke="rgba(255,255,255,0.9)" strokeWidth="6" />
                <line x1="18" y1="484" x2="200" y2="484" stroke="rgba(255,255,255,0.9)" strokeWidth="6" />
                <path d="M 200 52 A 260 260 0 0 1 200 484" fill="none" stroke="rgba(255,255,255,0.9)" strokeWidth="6" />
              </g>

              <rect x="18" y="18" width="964" height="500" fill="none" stroke="rgba(255,255,255,0.95)" strokeWidth="10" />
            </svg>

            {pressPos && !disabled && (
              <div
                className="absolute h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-red-600"
                style={{ left: `${pressPos.x * 100}%`, top: `${pressPos.y * 100}%` }}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
