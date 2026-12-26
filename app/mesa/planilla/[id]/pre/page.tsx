"use client"

import { useEffect, useMemo, useState, type ChangeEvent } from "react"
import { useParams, useRouter, useSearchParams } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Checkbox } from "@/components/ui/checkbox"
import { createSupabaseBrowserClient } from "@/lib/supabase/browser"
import type { Player } from "@/lib/types"
import { MAX_STARTERS, MIN_STARTERS, snapshotTeamNumbers } from "@/lib/preplanilla-state"
import { jerseyConflicts } from "@/lib/preplanilla-jerseys"
import { ArrowLeft, CheckCircle2, Circle, Play } from "lucide-react"

type Side = "home" | "away"

type StaffRole = "tecnico" | "asistente"

type StaffRow = {
  id: string
  teamId: string
  firstName: string
  lastName: string
  role: StaffRole
}

type TeamInfo = {
  id: string
  name: string
  primaryColor: string
}

type PrePlanillaTeamState = {
  staffIds: string[]
  selectedPlayerIds: string[]
  jerseyByPlayerId: Record<string, number>
  starters: string[]
  captainId: string | null
  confirmed: boolean
}

type PrePlanillaState = {
  home: PrePlanillaTeamState
  away: PrePlanillaTeamState
}

type DbMatchRow = {
  id: string
  home_team_id: string
  away_team_id: string
  status: "programado" | "en_juego" | "finalizado" | "suspendido" | "demorado"
}

type DbTeamRow = {
  id: string
  name: string
  primary_color: string
}

const emptyTeamState = (): PrePlanillaTeamState => ({
  staffIds: [],
  selectedPlayerIds: [],
  jerseyByPlayerId: {},
  starters: [],
  captainId: null,
  confirmed: false,
})

const defaultState = (): PrePlanillaState => ({
  home: emptyTeamState(),
  away: emptyTeamState(),
})

async function fetchWithTimeout(url: string, options: RequestInit) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 15000)
  try {
    return await fetch(url, { ...options, signal: controller.signal })
  } catch (error) {
    if (controller.signal.aborted) throw new Error("La conexión tardó demasiado. Revisá internet e intentá de nuevo.")
    throw error
  } finally {
    clearTimeout(timer)
  }
}

export default function PrePlanillaPage() {
  const params = useParams()
  const router = useRouter()
  const searchParams = useSearchParams()
  const matchId = params.id as string

  const supabase = useMemo(() => createSupabaseBrowserClient(), [])

  const [profileRole, setProfileRole] = useState<"admin" | "arbitro" | "oficial_mesa" | null>(null)
  const [profileChecked, setProfileChecked] = useState(false)
  const [assignmentRole, setAssignmentRole] = useState<"arbitro" | "oficial_mesa" | null>(null)
  const [assignmentChecked, setAssignmentChecked] = useState(false)

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [match, setMatch] = useState<DbMatchRow | null>(null)
  const [homeTeam, setHomeTeam] = useState<TeamInfo | null>(null)
  const [awayTeam, setAwayTeam] = useState<TeamInfo | null>(null)
  const [homePlayers, setHomePlayers] = useState<Player[]>([])
  const [awayPlayers, setAwayPlayers] = useState<Player[]>([])
  const [staffByTeamId, setStaffByTeamId] = useState<Record<string, StaffRow[]>>({})

  const [step, setStep] = useState<"teams" | "roster" | "starters">("teams")
  const [activeSide, setActiveSide] = useState<Side>("home")

  const [noShowDialogOpen, setNoShowDialogOpen] = useState(false)
  const [noShowAbsentSide, setNoShowAbsentSide] = useState<Side | "both">("home")
  const [noShowSubmitting, setNoShowSubmitting] = useState(false)
  const [noShowError, setNoShowError] = useState<string | null>(null)

  const [sendSubmitting, setSendSubmitting] = useState(false)
  const [sendError, setSendError] = useState<string | null>(null)
  const [sendSuccess, setSendSuccess] = useState(false)
  const [storageError, setStorageError] = useState(false)
  const [serverSavedState, setServerSavedState] = useState<string | null>(null)
  const [preplanillaLoaded, setPreplanillaLoaded] = useState(false)

  const [state, setState] = useState<PrePlanillaState>(() => {
    if (typeof window === "undefined") return defaultState()
    try {
      const raw = window.localStorage.getItem(`preplanilla:${matchId}`)
      if (!raw) return defaultState()
      const parsed = JSON.parse(raw)

      const migrateTeam = (team: any): PrePlanillaTeamState => {
        const migrated: any = { ...team }
        if (Array.isArray(migrated.staffIds)) {
          // ok
        } else if (typeof migrated.staffId === "string" && migrated.staffId.length > 0) {
          migrated.staffIds = [migrated.staffId]
        } else {
          migrated.staffIds = []
        }
        delete migrated.staffId

        return { ...emptyTeamState(), ...migrated } satisfies PrePlanillaTeamState
      }

      return {
        home: migrateTeam(parsed.home ?? {}),
        away: migrateTeam(parsed.away ?? {}),
      } satisfies PrePlanillaState
    } catch {
      return defaultState()
    }
  })

  const finalizeNoShow = async () => {
    setNoShowError(null)
    setNoShowSubmitting(true)

    const homeScore = noShowAbsentSide === "away" ? 20 : 0
    const awayScore = noShowAbsentSide === "home" ? 20 : 0

    try {
      const { data: sessionData } = await supabase.auth.getSession()
      const token = sessionData.session?.access_token
      if (!token) {
        setNoShowError("No autorizado")
        setNoShowSubmitting(false)
        return
      }

      const res = await fetch(`/api/mesa/matches/${matchId}`, {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          status: "finalizado",
          homeScore,
          awayScore,
          statusReason: `no_presentacion:${noShowAbsentSide}`,
        }),
      })

      if (!res.ok) {
        setNoShowError("No se pudo finalizar el partido")
        setNoShowSubmitting(false)
        return
      }

      setNoShowDialogOpen(false)
      router.push("/mesa")
    } catch {
      setNoShowError("No se pudo finalizar el partido")
    } finally {
      setNoShowSubmitting(false)
    }
  }

  useEffect(() => {
    if (typeof window === "undefined" || !preplanillaLoaded) return
    const key = `preplanilla:${matchId}`
    try {
      window.localStorage.setItem(key, JSON.stringify(state))
      setStorageError((previous) => previous ? false : previous)
    } catch (e) {
      console.warn("[preplanilla] No se pudo guardar en localStorage", e)
      setStorageError((previous) => previous ? previous : true)
    }
  }, [state, matchId, preplanillaLoaded])

  // Si no hay estado local, intentar cargar el remoto al entrar en la pre-planilla.
  // Esto permite continuar desde otro dispositivo.
  useEffect(() => {
    const run = async () => {
      if (typeof window === "undefined") return
      let raw: string | null = null
      try {
        raw = window.localStorage.getItem(`preplanilla:${matchId}`)
        if (raw) {
          const parsed = JSON.parse(raw)
          if (parsed?.home && parsed?.away) {
            setPreplanillaLoaded(true)
            return
          }
        }
      } catch {
        // El estado local no está disponible; intentamos recuperar el remoto.
      }

      try {
        const { data: sessionData } = await supabase.auth.getSession()
        const token = sessionData.session?.access_token
        if (!token) throw new Error("Iniciá sesión nuevamente para cargar la preplanilla.")

        const res = await fetchWithTimeout(`/api/mesa/matches/${matchId}/preplanilla`, {
          headers: {
            authorization: `Bearer ${token}`,
          },
        })

        if (res.status === 404) {
          setPreplanillaLoaded(true)
          return
        }
        if (!res.ok) throw new Error("No se pudo recuperar la preplanilla. Actualizá la página para reintentar.")
        const json = (await res.json().catch(() => null)) as any
        if (!json?.homeState || !json?.awayState) throw new Error("La preplanilla guardada está incompleta.")

        const nextState: PrePlanillaState = {
          home: { ...emptyTeamState(), ...(json.homeState ?? {}) },
          away: { ...emptyTeamState(), ...(json.awayState ?? {}) },
        }
        setServerSavedState(JSON.stringify(nextState))
        try {
          window.localStorage.setItem(`preplanilla:${matchId}`, JSON.stringify(nextState))
        } catch (e) {
          console.warn("[preplanilla] No se pudo inicializar estado en localStorage", e)
          setStorageError(true)
        }
        setState(nextState)
        setPreplanillaLoaded(true)
      } catch (error) {
        setError(error instanceof Error ? error.message : "No se pudo recuperar la preplanilla.")
      }
    }

    run()
  }, [supabase, matchId])

  const firstConflictSide = (selection: PrePlanillaState): Side | null => {
    for (const side of ["home", "away"] as const) {
      const roster = side === "home" ? homePlayers : awayPlayers
      if (jerseyConflicts(roster, selection[side].selectedPlayerIds, selection[side].jerseyByPlayerId).length) return side
    }
    return null
  }

  const persistPreplanilla = async (
    token: string,
    selection: PrePlanillaState,
    alreadySaved: Readonly<Record<string, number>> = {},
  ) => {
    const snapshot: PrePlanillaState = {
      home: snapshotTeamNumbers(selection.home, homePlayers),
      away: snapshotTeamNumbers(selection.away, awayPlayers),
    }

    for (const side of ["home", "away"] as const) {
      const roster = side === "home" ? homePlayers : awayPlayers
      const changes: { playerId: string; jerseyNumber: number }[] = []
      for (const [playerId, jerseyNumber] of Object.entries(snapshot[side].jerseyByPlayerId)) {
        const player = roster.find((candidate) => candidate.id === playerId)
        if (!player) throw new Error("Hay un dorsal asignado a un jugador que no pertenece al equipo.")
        if (player.jerseyNumber !== jerseyNumber && alreadySaved[playerId] !== jerseyNumber) {
          changes.push({ playerId, jerseyNumber })
        }
      }
      if (changes.length) {
        const jerseyResponse = await fetchWithTimeout(`/api/mesa/matches/${matchId}/jerseys`, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
          body: JSON.stringify({ changes }),
        })
        if (!jerseyResponse.ok) {
          const result = await jerseyResponse.json().catch(() => null)
          throw new Error(result?.error ?? "No se pudieron guardar los dorsales.")
        }
        const byId = new Map(changes.map((change) => [change.playerId, change.jerseyNumber]))
        const updatePlayers = (previous: Player[]) =>
          previous.map((candidate) => byId.has(candidate.id)
            ? { ...candidate, jerseyNumber: byId.get(candidate.id)! } : candidate)
        if (side === "home") setHomePlayers((previous) =>
          updatePlayers(previous))
        else setAwayPlayers((previous) =>
          updatePlayers(previous))
      }
    }

    const response = await fetchWithTimeout(`/api/mesa/matches/${matchId}/preplanilla`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ homeState: snapshot.home, awayState: snapshot.away }),
    })
    if (!response.ok) {
      const result = await response.json().catch(() => null)
      throw new Error(result?.error ?? "No se pudo guardar la preplanilla completa.")
    }
    setServerSavedState(JSON.stringify(snapshot))
    setState(snapshot)
    return snapshot
  }

  const sendData = async (
    selection: PrePlanillaState = state,
    alreadySaved: Readonly<Record<string, number>> = {},
  ) => {
    if (sendSubmitting) return
    setSendError(null)
    setSendSuccess(false)
    if (!selection.home.confirmed || !selection.away.confirmed) {
      setSendError("Confirmá entre 3 y 5 iniciales con capitán/a por equipo antes de enviar los datos.")
      return
    }
    const conflictSide = firstConflictSide(selection)
    if (conflictSide) {
      openConflictDialog(conflictSide, "send")
      return
    }
    setSendSubmitting(true)
    try {
      const { data: sessionData } = await supabase.auth.getSession()
      const token = sessionData.session?.access_token
      if (!token) throw new Error("Sesión expirada. Volvé a iniciar sesión.")
      await persistPreplanilla(token, selection, alreadySaved)

      setSendSuccess(true)
      setTimeout(() => {
        setSendSuccess(false)
      }, 2500)
    } catch (error) {
      setSendError(error instanceof Error ? error.message : "No se pudieron enviar los datos.")
    } finally {
      setSendSubmitting(false)
    }
  }

  const startGame = async (
    selection: PrePlanillaState = state,
    alreadySaved: Readonly<Record<string, number>> = {},
  ) => {
    if (sendSubmitting) return
    const conflictSide = firstConflictSide(selection)
    if (conflictSide) {
      openConflictDialog(conflictSide, "play")
      return
    }
    setSendSubmitting(true)
    setSendError(null)
    try {
      const { data: sessionData } = await supabase.auth.getSession()
      const token = sessionData.session?.access_token
      if (!token) throw new Error("La sesión expiró. Volvé a iniciar sesión.")

      await persistPreplanilla(token, selection, alreadySaved)
      if (match?.status !== "en_juego") {
        const startResponse = await fetchWithTimeout(`/api/mesa/matches/${matchId}`, {
          method: "PATCH",
          headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
          body: JSON.stringify({ status: "en_juego" }),
        })
        if (!startResponse.ok) {
          const result = await startResponse.json().catch(() => null)
          throw new Error(result?.error ?? "No se pudo iniciar el partido.")
        }
      }
      router.push(`/mesa/planilla/${matchId}?resume=1`)
    } catch (error) {
      setSendError(error instanceof Error ? error.message : "Error de conexión. Intentá de nuevo.")
    } finally {
      setSendSubmitting(false)
    }
  }

  useEffect(() => {
    const run = async () => {
      setLoading(true)
      setError(null)

      const { data: matchRow, error: matchError } = await supabase
        .from("matches")
        .select("id, home_team_id, away_team_id, status")
        .eq("id", matchId)
        .maybeSingle()

      if (matchError || !matchRow) {
        setError(matchError?.message ?? "Partido no encontrado")
        setLoading(false)
        return
      }

      const dbMatch = matchRow as any
      const mappedMatch: DbMatchRow = {
        id: dbMatch.id,
        home_team_id: dbMatch.home_team_id,
        away_team_id: dbMatch.away_team_id,
        status: dbMatch.status,
      }
      setMatch(mappedMatch)

      const [teamsRes, playersRes, staffRes] = await Promise.all([
        supabase
          .from("teams")
          .select("id, name, primary_color")
          .in("id", [mappedMatch.home_team_id, mappedMatch.away_team_id]),
        supabase
          .from("players")
          .select("id, team_id, first_name, last_name, jersey_number, is_federated, photo_url")
          .in("team_id", [mappedMatch.home_team_id, mappedMatch.away_team_id]),
        supabase
          .from("coaching_staff")
          .select("id, team_id, first_name, last_name, role")
          .in("team_id", [mappedMatch.home_team_id, mappedMatch.away_team_id])
          .in("role", ["tecnico", "asistente"]),
      ])

      if (teamsRes.error) setError((prev: string | null) => prev ?? teamsRes.error.message)
      if (playersRes.error) setError((prev: string | null) => prev ?? playersRes.error.message)

      const teams = (teamsRes.data ?? []) as any[]
      const homeDbTeam = teams.find((t) => t.id === mappedMatch.home_team_id)
      const awayDbTeam = teams.find((t) => t.id === mappedMatch.away_team_id)

      setHomeTeam(
        homeDbTeam
          ? { id: homeDbTeam.id, name: homeDbTeam.name, primaryColor: homeDbTeam.primary_color ?? "#666" }
          : null,
      )
      setAwayTeam(
        awayDbTeam
          ? { id: awayDbTeam.id, name: awayDbTeam.name, primaryColor: awayDbTeam.primary_color ?? "#666" }
          : null,
      )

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
          photoUrl: p.photo_url ?? undefined,
        }
        return mapped
      })

      const home = allPlayers.filter((p: Player) => p.teamId === mappedMatch.home_team_id)
      const away = allPlayers.filter((p: Player) => p.teamId === mappedMatch.away_team_id)
      setHomePlayers(home)
      setAwayPlayers(away)

      const grouped: Record<string, StaffRow[]> = {}
      const staffRows = (staffRes.data ?? []) as any[]
      staffRows.forEach((r) => {
        const row: StaffRow = {
          id: r.id,
          teamId: r.team_id,
          firstName: r.first_name,
          lastName: r.last_name,
          role: r.role,
        }
        grouped[row.teamId] = grouped[row.teamId] ? [...grouped[row.teamId], row] : [row]
      })
      setStaffByTeamId(grouped)

      setLoading(false)
    }

    run()
  }, [supabase, matchId])

  useEffect(() => {
    const run = async () => {
      const { data: sessionData } = await supabase.auth.getSession()
      const session = sessionData.session
      const user = session?.user
      if (!user) {
        setProfileRole(null)
        setProfileChecked(true)
        setAssignmentRole(null)
        setAssignmentChecked(true)
        return
      }

      const { data: assignments, error: assignmentError } = await supabase
        .from("match_official_assignments")
        .select("role")
        .eq("match_id", matchId)
        .eq("user_id", user.id)
 

      if (assignmentError) {
        setAssignmentRole(null)
      } else {
        const rows = (assignments ?? []) as any[]
        const roles = rows
          .map((r) => r?.role)
          .filter((r) => r === "arbitro" || r === "oficial_mesa") as ("arbitro" | "oficial_mesa")[]

        const role = roles.includes("oficial_mesa") ? "oficial_mesa" : roles.includes("arbitro") ? "arbitro" : null
        setAssignmentRole(role)
      }
      setAssignmentChecked(true)

      const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle()
      const rawProfile = profile as any
      const role = rawProfile?.role ?? null
      if (role === "admin" || role === "arbitro" || role === "oficial_mesa") {
        setProfileRole(role)
      } else {
        setProfileRole(null)
      }
      setProfileChecked(true)
    }

    run()
  }, [supabase, matchId])

  useEffect(() => {
    if (!match) return

    const forcePre = searchParams.get("forcePre") === "1"

    if (!profileChecked) return

    if (match.status === "finalizado") {
      router.replace("/mesa")
      return
    }

    // Si venimos desde el flujo de Mesa (ej: "Cargar/Empezar acta nueva"), permitir pre-planilla sin importar rol.
    if (forcePre) return

    // Regla: la pre-planilla solo puede ser usada por oficiales de mesa asignados a ESTE partido (o admin).
    // Si el usuario está asignado como árbitro en este partido, nunca puede entrar.
    if (profileRole !== "admin") {
      if (!assignmentChecked) return
      if (assignmentRole === "arbitro") {
        setError("No tenés permisos: tu rol en este partido es de Árbitro.")
        router.replace("/mesa")
        return
      }
      if (assignmentRole !== "oficial_mesa") {
        setError("No tenés permisos para acceder a la pre-planilla de este partido.")
        router.replace("/mesa")
        return
      }
    }
  }, [assignmentChecked, assignmentRole, match, matchId, profileChecked, profileRole, router, searchParams])

  const teamForSide = (side: Side) => (side === "home" ? homeTeam : awayTeam)
  const playersForSide = (side: Side) => (side === "home" ? homePlayers : awayPlayers)

  const activeTeam = teamForSide(activeSide)
  const activePlayers = playersForSide(activeSide)
  const activeState = state[activeSide]

  const bothConfirmed = state.home.confirmed && state.away.confirmed

  const getJersey = (player: Player, teamState: PrePlanillaTeamState) => {
    const override = teamState.jerseyByPlayerId[player.id]
    if (override !== undefined && override !== null) return override
    return player.jerseyNumber
  }

  const selectedPlayers = useMemo(() => {
    const ids = new Set(activeState.selectedPlayerIds)
    return activePlayers
      .filter((p: Player) => ids.has(p.id))
      .map((p: Player) => ({ player: p, jersey: getJersey(p, activeState) }))
      .sort((a, b) => {
        const lastCmp = a.player.lastName.localeCompare(b.player.lastName, "es", { sensitivity: "base" })
        if (lastCmp !== 0) return lastCmp
        return a.player.firstName.localeCompare(b.player.firstName, "es", { sensitivity: "base" })
      })
  }, [activePlayers, activeState])

  const staffOptions = useMemo(() => {
    if (!activeTeam) return []
    return staffByTeamId[activeTeam.id] ?? []
  }, [staffByTeamId, activeTeam])

  const toggleStaffSelected = (staffId: string) => {
    setState((prev: PrePlanillaState) => {
      const cur = prev[activeSide]
      const exists = cur.staffIds.includes(staffId)
      if (exists) {
        return {
          ...prev,
          [activeSide]: {
            ...cur,
            staffIds: cur.staffIds.filter((id: string) => id !== staffId),
          },
        }
      }

      if (cur.staffIds.length >= 2) return prev

      return {
        ...prev,
        [activeSide]: {
          ...cur,
          staffIds: [...cur.staffIds, staffId],
        },
      }
    })
  }

  const [jerseyDialogOpen, setJerseyDialogOpen] = useState(false)
  const [jerseyDialogPlayer, setJerseyDialogPlayer] = useState<Player | null>(null)
  const [jerseyDialogValue, setJerseyDialogValue] = useState("")
  const [jerseyDialogError, setJerseyDialogError] = useState<string | null>(null)
  const [jerseySaving, setJerseySaving] = useState(false)
  type ConflictAction = "edit" | "roster" | "send" | "play"
  const [conflictDialog, setConflictDialog] = useState<{
    side: Side
    action: ConflictAction
    edits: Record<string, string>
    error: string | null
    saving: boolean
  } | null>(null)

  const openConflictDialog = (side: Side, action: ConflictAction, edits: Record<string, string> = {}) => {
    setConflictDialog({ side, action, edits, error: null, saving: false })
  }

  const conflictRoster = conflictDialog ? playersForSide(conflictDialog.side) : []
  const conflictState = conflictDialog ? state[conflictDialog.side] : null
  const proposedNumbers = { ...(conflictState?.jerseyByPlayerId ?? {}) }
  for (const [id, value] of Object.entries(conflictDialog?.edits ?? {})) {
    const number = Number(value.trim())
    if (value.trim() && Number.isInteger(number) && number >= 0 && number <= 999) proposedNumbers[id] = number
  }
  const currentConflicts = conflictState
    ? jerseyConflicts(conflictRoster, conflictState.selectedPlayerIds, proposedNumbers) : []
  const editableIds = [...new Set([
    ...currentConflicts.flatMap((group) => group.playerIds),
    ...Object.keys(conflictDialog?.edits ?? {}),
  ])]

  const saveConflictJerseys = async () => {
    if (!conflictDialog || conflictDialog.saving || !conflictState) return
    const { side, action, edits } = conflictDialog
    for (const value of Object.values(edits)) {
      const number = Number(value.trim())
      if (!value.trim() || !Number.isInteger(number) || number < 0 || number > 999) {
        setConflictDialog((prev) => prev && { ...prev, error: "Ingresá dorsales enteros entre 0 y 999." })
        return
      }
    }
    if (currentConflicts.length) {
      setConflictDialog((prev) => prev && {
        ...prev,
        error: `El dorsal ${currentConflicts.map((group) => group.number).join(", ")} sigue repetido. Corregí los jugadores indicados.`,
      })
      return
    }
    const changes = conflictRoster.filter((player) =>
      proposedNumbers[player.id] !== undefined && proposedNumbers[player.id] !== player.jerseyNumber)
      .map((player) => ({ playerId: player.id, jerseyNumber: proposedNumbers[player.id] }))
    setConflictDialog((prev) => prev && { ...prev, error: null, saving: true })
    try {
      if (changes.length) {
        const { data: sessionData } = await supabase.auth.getSession()
        const token = sessionData.session?.access_token
        if (!token) throw new Error("La sesión expiró. Volvé a iniciar sesión.")
        const response = await fetchWithTimeout(`/api/mesa/matches/${matchId}/jerseys`, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
          body: JSON.stringify({ changes }),
        })
        if (!response.ok) {
          const result = await response.json().catch(() => null)
          throw new Error(result?.error ?? "No se pudieron guardar los dorsales.")
        }
      }
      const updatedSide = {
        ...conflictState,
        jerseyByPlayerId: proposedNumbers,
      }
      const nextState = { ...state, [side]: updatedSide }
      setState(nextState)
      const numbersById = new Map(changes.map(({ playerId, jerseyNumber }) => [playerId, jerseyNumber]))
      const updateRoster = (previous: Player[]) => previous.map((player) =>
        numbersById.has(player.id) ? { ...player, jerseyNumber: numbersById.get(player.id)! } : player)
      if (side === "home") setHomePlayers(updateRoster)
      else setAwayPlayers(updateRoster)
      setConflictDialog(null)
      if (action === "roster") setStep("starters")
      const saved = Object.fromEntries(changes.map(({ playerId, jerseyNumber }) => [playerId, jerseyNumber]))
      if (action === "send") void sendData(nextState, saved)
      if (action === "play") void startGame(nextState, saved)
    } catch (error) {
      setConflictDialog((prev) => prev && {
        ...prev, saving: false, error: error instanceof Error ? error.message : "No se pudieron guardar los dorsales.",
      })
    }
  }

  const openJerseyDialog = (player: Player) => {
    setJerseyDialogPlayer(player)
    setJerseyDialogValue(String(getJersey(player, activeState)))
    setJerseyDialogError(null)
    setJerseyDialogOpen(true)
  }

  const commitJerseyChange = async () => {
    if (!jerseyDialogPlayer || jerseySaving) return
    const raw = jerseyDialogValue.trim()
    const next = Number(raw)

    if (!raw || !Number.isInteger(next) || next < 0 || next > 999) {
      setJerseyDialogError("Ingresá un número entero entre 0 y 999")
      return
    }

    const candidateNumbers = { ...activeState.jerseyByPlayerId, [jerseyDialogPlayer.id]: next }
    if (jerseyConflicts(activePlayers, activeState.selectedPlayerIds, candidateNumbers).length) {
      openConflictDialog(activeSide, "edit", { [jerseyDialogPlayer.id]: raw })
      setJerseyDialogOpen(false)
      return
    }

    const playerId = jerseyDialogPlayer.id
    const side = activeSide
    setJerseySaving(true)
    setJerseyDialogError(null)
    try {
      const { data: sessionData } = await supabase.auth.getSession()
      const token = sessionData.session?.access_token
      if (!token) throw new Error("Sesión expirada. Volvé a iniciar sesión.")

      const res = await fetchWithTimeout(`/api/mesa/matches/${matchId}/jerseys`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ playerId, jerseyNumber: next }),
      })

      if (!res.ok) {
        const json = (await res.json().catch(() => null)) as any
        throw new Error(json?.error ?? "No se pudo guardar el dorsal")
      }
      const saved = await res.json()
      if (saved.jerseyNumber !== next) throw new Error("La base de datos devolvió otro dorsal. Intentá nuevamente.")

      setState((prev: PrePlanillaState) => ({
        ...prev,
        [side]: {
          ...prev[side],
          jerseyByPlayerId: { ...prev[side].jerseyByPlayerId, [playerId]: next },
        },
      }))
      const updatePlayer = (players: Player[]) =>
        players.map((player) => player.id === playerId ? { ...player, jerseyNumber: next } : player)
      setHomePlayers(updatePlayer)
      setAwayPlayers(updatePlayer)
      setJerseyDialogOpen(false)
      setJerseyDialogPlayer(null)
    } catch (error) {
      setJerseyDialogError(error instanceof Error ? error.message : "No se pudo guardar el dorsal.")
    } finally {
      setJerseySaving(false)
    }
  }

  const togglePlayerSelected = (playerId: string) => {
    setState((prev: PrePlanillaState) => {
      const cur = prev[activeSide]
      const exists = cur.selectedPlayerIds.includes(playerId)

      if (exists) {
        const nextSelected = cur.selectedPlayerIds.filter((id: string) => id !== playerId)
        const nextStarters = cur.starters.filter((id: string) => id !== playerId)
        const nextCaptainId = cur.captainId === playerId ? null : cur.captainId
        return {
          ...prev,
          [activeSide]: {
            ...cur,
            selectedPlayerIds: nextSelected,
            starters: nextStarters,
            captainId: nextCaptainId,
          },
        }
      }

      const player = activePlayers.find((p: Player) => p.id === playerId)
      if (!player) return prev

      return {
        ...prev,
        [activeSide]: {
          ...cur,
          selectedPlayerIds: [...cur.selectedPlayerIds, playerId],
        },
      }
    })
  }

  const toggleStarter = (playerId: string) => {
    setState((prev: PrePlanillaState) => {
      const cur = prev[activeSide]
      if (!cur.selectedPlayerIds.includes(playerId)) return prev
      const exists = cur.starters.includes(playerId)
      if (!exists && cur.starters.length >= MAX_STARTERS) return prev
      const nextStarters = exists
        ? cur.starters.filter((id: string) => id !== playerId)
        : [...cur.starters, playerId]
      const nextCaptainId = exists && cur.captainId === playerId ? null : cur.captainId
      return { ...prev, [activeSide]: { ...cur, starters: nextStarters, captainId: nextCaptainId } }
    })
  }

  const setCaptain = (playerId: string) => {
    setState((prev: PrePlanillaState) => {
      const cur = prev[activeSide]
      if (!cur.selectedPlayerIds.includes(playerId)) return prev
      if (!cur.starters.includes(playerId) && cur.starters.length >= MAX_STARTERS) return prev
      const nextStarters = cur.starters.includes(playerId) ? cur.starters : [...cur.starters, playerId]
      return { ...prev, [activeSide]: { ...cur, starters: nextStarters, captainId: playerId } }
    })
  }

  const canContinueRoster = () => {
    if (!activeTeam) return false
    return activeState.selectedPlayerIds.length >= MIN_STARTERS
  }

  const toggleSelectAllPlayers = () => {
    if (!activeTeam) return

    setState((prev: PrePlanillaState) => {
      const cur = prev[activeSide]
      const enabledPlayers = activePlayers.filter((p: Player) => {
        // reutilizamos la misma lógica que canSelectPlayer para ver si el jugador puede marcarse
        const maxReached = cur.selectedPlayerIds.length >= 12
        const alreadySelected = cur.selectedPlayerIds.includes(p.id)
        if (alreadySelected) return true
        if (maxReached) return false
        return true
      })

      const allIds = enabledPlayers.map((p) => p.id)
      const allSelected = allIds.every((id) => cur.selectedPlayerIds.includes(id))

      const nextSelected = allSelected ? cur.selectedPlayerIds.filter((id) => !allIds.includes(id)) : Array.from(new Set([...cur.selectedPlayerIds, ...allIds]))

      return {
        ...prev,
        [activeSide]: {
          ...cur,
          selectedPlayerIds: nextSelected,
        },
      }
    })
  }

  const canContinueStarters = () => {
    if (activeState.starters.length < MIN_STARTERS || activeState.starters.length > MAX_STARTERS) return false
    if (!activeState.captainId) return false
    if (!activeState.starters.includes(activeState.captainId)) return false
    return true
  }

  const otherSide: Side = activeSide === "home" ? "away" : "home"

  const nextActionLabel = (() => {
    if (!activeTeam) return ""
    if (activeSide === "home") return "Confirmar visitante"
    return "Confirmar local"
  })()

  if (loading || (!preplanillaLoaded && !error)) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <p className="text-muted-foreground">Cargando...</p>
      </div>
    )
  }

  const forcePre = searchParams.get("forcePre") === "1"
  const savedOnServer = serverSavedState === JSON.stringify(state)

  if (((match?.status === "en_juego" && assignmentRole === "arbitro") && !forcePre) || match?.status === "finalizado") {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <p className="text-muted-foreground">Redirigiendo...</p>
      </div>
    )
  }

  if (error || !match || !homeTeam || !awayTeam) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <p className="text-muted-foreground">{error ?? "No se pudo cargar"}</p>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-background">
      {storageError && (
        <div role="alert" className={savedOnServer
          ? "bg-amber-100 px-3 py-2 text-center text-xs text-amber-950"
          : "bg-destructive px-3 py-2 text-center text-xs text-destructive-foreground"}>
          {savedOnServer
            ? "Preplanilla guardada en el servidor. Este dispositivo no tiene copia local: necesitás conexión para recuperarla."
            : "No se pudo guardar el borrador en este dispositivo. No cierres la página: confirmá ambos equipos y tocá Enviar datos para guardarlo en el servidor."}
        </div>
      )}
      <header className="sticky top-0 z-10 border-b bg-card">
        <div className="flex items-center justify-between p-3">
          <Button variant="ghost" size="icon" onClick={() => router.push("/mesa")}
            aria-label="Volver">
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div className="text-sm font-medium">Pre Planilla</div>
          <div className="w-9" />
        </div>
      </header>

      {step === "teams" && (
        <div className="p-3">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              className="rounded-lg border overflow-hidden text-left"
              onClick={() => {
                setActiveSide("home")
                setStep("roster")
              }}
            >
              <div className="p-2 text-white text-sm font-semibold" style={{ backgroundColor: "#4CAF50" }}>
                LOCAL
              </div>
              <div className="p-3 bg-card">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold">{homeTeam.name}</div>
                    <div className="text-xs text-muted-foreground">
                      {state.home.confirmed ? "Confirmado" : "Pendiente"}
                    </div>
                  </div>
                  {state.home.confirmed ? (
                    <CheckCircle2 className="h-5 w-5 text-[var(--color-success)]" />
                  ) : (
                    <Circle className="h-5 w-5 text-muted-foreground" />
                  )}
                </div>
              </div>
            </button>

            <button
              type="button"
              className="rounded-lg border overflow-hidden text-left"
              onClick={() => {
                setActiveSide("away")
                setStep("roster")
              }}
            >
              <div className="p-2 text-white text-sm font-semibold" style={{ backgroundColor: "#4CAF50" }}>
                VISITANTE
              </div>
              <div className="p-3 bg-card">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold">{awayTeam.name}</div>
                    <div className="text-xs text-muted-foreground">
                      {state.away.confirmed ? "Confirmado" : "Pendiente"}
                    </div>
                  </div>
                  {state.away.confirmed ? (
                    <CheckCircle2 className="h-5 w-5 text-[var(--color-success)]" />
                  ) : (
                    <Circle className="h-5 w-5 text-muted-foreground" />
                  )}
                </div>
              </div>
            </button>
          </div>

          <div className="mt-4 flex items-center justify-center gap-2">
            <Button variant="outline" onClick={() => setNoShowDialogOpen(true)}>
              Finalizar por no presentación
            </Button>
            <Button variant="outline" onClick={() => void sendData()} disabled={sendSubmitting || !bothConfirmed || !preplanillaLoaded}>
              Enviar datos
            </Button>
          </div>

          {sendError && <div className="mt-2 text-center text-sm text-destructive">{sendError}</div>}
          {sendSuccess && <div className="mt-2 text-center text-sm text-[var(--color-success)]">Datos enviados</div>}

          {bothConfirmed && (
            <div className="mt-6 flex items-center justify-center">
              <Button
                size="lg"
                className="h-16 w-16 rounded-full"
                disabled={sendSubmitting || !preplanillaLoaded}
                onClick={() => void startGame()}
              >
                <Play className="h-6 w-6" />
              </Button>
            </div>
          )}
        </div>
      )}

      <Dialog open={!!conflictDialog} onOpenChange={(open) => {
        if (!open && !conflictDialog?.saving) setConflictDialog(null)
      }}>
        <DialogContent className="max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Dorsales repetidos - {teamForSide(conflictDialog?.side ?? "home")?.name}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Corregí los números de los jugadores indicados. Los cambios se guardan juntos al confirmar.
          </p>
          {currentConflicts.map((group) => (
            <p key={group.number} className="rounded-md bg-amber-100 px-3 py-2 text-sm text-amber-950">
              Dorsal {group.number}: {group.playerIds.map((id) => {
                const player = conflictRoster.find((candidate) => candidate.id === id)
                return player ? `${player.firstName} ${player.lastName}` : id
              }).join(", ")}
            </p>
          ))}
          <div className="space-y-3">
            {editableIds.map((id) => {
              const player = conflictRoster.find((candidate) => candidate.id === id)
              if (!player) return null
              return (
                <div key={id} className="flex items-center gap-3">
                  <Label htmlFor={`conflict-${id}`} className="min-w-0 flex-1">
                    {player.lastName}, {player.firstName}
                  </Label>
                  <Input
                    id={`conflict-${id}`}
                    className="w-24"
                    type="number"
                    min={0}
                    max={999}
                    inputMode="numeric"
                    disabled={conflictDialog?.saving}
                    value={conflictDialog?.edits[id] ?? String(proposedNumbers[id] ?? player.jerseyNumber)}
                    onChange={(event) => setConflictDialog((prev) => prev && {
                      ...prev, edits: { ...prev.edits, [id]: event.target.value }, error: null,
                    })}
                  />
                </div>
              )
            })}
          </div>
          {conflictDialog?.error && <p role="alert" className="text-sm text-destructive">{conflictDialog.error}</p>}
          <DialogFooter>
            <Button variant="outline" disabled={conflictDialog?.saving} onClick={() => setConflictDialog(null)}>
              Cancelar
            </Button>
            <Button disabled={conflictDialog?.saving} onClick={() => void saveConflictJerseys()}>
              {conflictDialog?.saving ? "Guardando..." : "Guardar dorsales"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={noShowDialogOpen} onOpenChange={setNoShowDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Finalizar por no presentación</DialogTitle>
          </DialogHeader>

          <div className="space-y-3">
            <div className="text-sm">Seleccioná quiénes no se presentaron.</div>

            <div className="grid gap-2">
              <button
                type="button"
                className={`rounded-md border px-3 py-2 text-left ${noShowAbsentSide === "home" ? "border-primary" : ""}`}
                onClick={() => setNoShowAbsentSide("home")}
                disabled={noShowSubmitting}
              >
                <div className="text-xs text-muted-foreground">No se presentó</div>
                <div className="font-semibold">{homeTeam.name} (LOCAL)</div>
              </button>
              <button
                type="button"
                className={`rounded-md border px-3 py-2 text-left ${noShowAbsentSide === "away" ? "border-primary" : ""}`}
                onClick={() => setNoShowAbsentSide("away")}
                disabled={noShowSubmitting}
              >
                <div className="text-xs text-muted-foreground">No se presentó</div>
                <div className="font-semibold">{awayTeam.name} (VISITANTE)</div>
              </button>
              <button
                type="button"
                className={`rounded-md border px-3 py-2 text-left ${noShowAbsentSide === "both" ? "border-primary" : ""}`}
                onClick={() => setNoShowAbsentSide("both")}
                disabled={noShowSubmitting}
              >
                <div className="text-xs text-muted-foreground">No se presentó ninguno</div>
                <div className="font-semibold">Ambos equipos</div>
              </button>
            </div>

            {noShowError && <div className="text-sm text-destructive">{noShowError}</div>}

            <div className="rounded-md border bg-muted/40 p-3 text-sm">
              Resultado:
              <div className="mt-1 font-semibold">
                {noShowAbsentSide === "both"
                  ? `${homeTeam.name} 0 – 0 ${awayTeam.name}`
                  : noShowAbsentSide === "home"
                    ? `${awayTeam.name} 20 – 0 ${homeTeam.name}`
                    : `${homeTeam.name} 20 – 0 ${awayTeam.name}`}
              </div>
              <div className="mt-1 text-xs text-muted-foreground">
                {noShowAbsentSide === "both"
                  ? "Ambos equipos suman NP y ninguno obtiene puntos de tabla."
                  : "El equipo presente suma 2 puntos. El equipo ausente suma NP y 0 puntos."}
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setNoShowDialogOpen(false)} disabled={noShowSubmitting}>
              Cancelar
            </Button>
            <Button onClick={finalizeNoShow} disabled={noShowSubmitting}>
              Finalizar partido
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {step === "roster" && activeTeam && (
        <div className="p-3 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-sm font-semibold">{activeSide === "home" ? "Equipo local" : "Equipo visitante"}</div>
              <div className="text-xs text-muted-foreground">{activeTeam.name}</div>
            </div>
            <Button
              variant="outline"
              onClick={() => {
                setStep("teams")
              }}
            >
              Volver
            </Button>
          </div>

          <Card>
            <CardContent className="p-3 space-y-2">
              <Label>Entrenador / Asistente</Label>
              {staffOptions.length === 0 ? (
                <p className="text-xs text-muted-foreground">No hay técnicos/asistentes cargados para este equipo.</p>
              ) : (
                <div className="space-y-2">
                  {staffOptions.map((s: StaffRow) => {
                    const selectedIndex = activeState.staffIds.indexOf(s.id)
                    const selected = selectedIndex !== -1
                    const tag = selected ? (selectedIndex === 0 ? "DT" : "AS") : null
                    const disabled = !selected && activeState.staffIds.length >= 2

                    return (
                      <div key={s.id} className="flex items-center justify-between gap-2 rounded-md border p-2">
                        <div>
                          <div className="text-sm font-medium">
                            {s.lastName.toUpperCase()}, {s.firstName}
                          </div>
                          <div className="text-xs text-muted-foreground">{s.role === "tecnico" ? "Técnico" : "Asistente"}</div>
                        </div>
                        <div className="flex items-center gap-3">
                          {tag && <span className="text-xs font-semibold text-primary">{tag}</span>}
                          <Checkbox checked={selected} disabled={disabled} onCheckedChange={() => toggleStaffSelected(s.id)} />
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-3">
              <div className="flex items-center justify-between mb-2">
                <div className="text-sm font-medium">Jugadores</div>
                <div className="flex items-center gap-3 text-xs text-muted-foreground">
                  <div className="flex items-center gap-1">
                    <Checkbox
                      checked={activePlayers.length > 0 && activeState.selectedPlayerIds.length >= activePlayers.length}
                      onCheckedChange={toggleSelectAllPlayers}
                    />
                    <span>Todos</span>
                  </div>
                  <span>{activeState.selectedPlayerIds.length}</span>
                </div>
              </div>

              <div className="space-y-2">
                {activePlayers
                  .slice()
                  .sort((a: Player, b: Player) => {
                    const lastCmp = a.lastName.localeCompare(b.lastName, "es", { sensitivity: "base" })
                    if (lastCmp !== 0) return lastCmp
                    return a.firstName.localeCompare(b.firstName, "es", { sensitivity: "base" })
                  })
                  .map((p: Player) => {
                    const selected = activeState.selectedPlayerIds.includes(p.id)
                    const jersey = getJersey(p, activeState)
                    return (
                      <div key={p.id} className="flex items-center justify-between gap-2 rounded-md border p-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <button
                            type="button"
                            className="h-9 w-9 rounded-full bg-muted flex items-center justify-center font-bold"
                            onClick={() => openJerseyDialog(p)}
                          >
                            {jersey}
                          </button>
                          <div className="min-w-0">
                            <div className="flex min-w-0 items-center gap-2">
                              <div className="min-w-0 truncate text-sm font-medium">
                                {p.lastName.toUpperCase()}, {p.firstName}
                              </div>
                              <div
                                className={`shrink-0 rounded-full px-2 py-1 text-[11px] font-medium ${
                                  p.isFederated
                                    ? "bg-[var(--color-success)]/10 text-[var(--color-success)]"
                                    : "bg-muted text-muted-foreground"
                                }`}
                              >
                                {p.isFederated ? "Federado" : "No federado"}
                              </div>
                            </div>
                          </div>
                        </div>
                        <Checkbox checked={selected} onCheckedChange={() => togglePlayerSelected(p.id)} />
                      </div>
                    )
                  })}
              </div>
            </CardContent>
          </Card>

          <Button
            className="w-full"
            size="lg"
            disabled={!canContinueRoster()}
            onClick={() => {
              if (jerseyConflicts(activePlayers, activeState.selectedPlayerIds, activeState.jerseyByPlayerId).length) {
                openConflictDialog(activeSide, "roster")
              } else {
                setStep("starters")
              }
            }}
          >
            Seleccionar jugadores para el partido
          </Button>

          <Dialog open={jerseyDialogOpen} onOpenChange={(open) => { if (!jerseySaving) setJerseyDialogOpen(open) }}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Cambiar Dorsal</DialogTitle>
              </DialogHeader>
              <div className="space-y-2">
                <Label htmlFor="jersey">Dorsal</Label>
                <Input
                  id="jersey"
                  value={jerseyDialogValue}
                  onChange={(e: ChangeEvent<HTMLInputElement>) => setJerseyDialogValue(e.target.value)}
                  inputMode="numeric"
                />
                {jerseyDialogError && <p className="text-sm text-destructive">{jerseyDialogError}</p>}
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setJerseyDialogOpen(false)} disabled={jerseySaving}>
                  Cancelar
                </Button>
                <Button onClick={commitJerseyChange} disabled={jerseySaving}>{jerseySaving ? "Guardando..." : "Cambiar"}</Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
      )}

      {step === "starters" && activeTeam && (
        <div className="p-3 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-sm font-semibold">Iniciales y capitán</div>
              <div className="text-xs text-muted-foreground">{activeTeam.name}</div>
            </div>
            <Button variant="outline" onClick={() => setStep("roster")}>
              Volver
            </Button>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {selectedPlayers.map(({ player, jersey }: { player: Player; jersey: number }) => (
              <StarterTile
                key={player.id}
                playerId={player.id}
                jersey={jersey}
                name={`${player.lastName.toUpperCase()}, ${player.firstName}`}
                selected={activeState.starters.includes(player.id)}
                captain={activeState.captainId === player.id}
                onToggle={() => toggleStarter(player.id)}
                onCaptain={() => setCaptain(player.id)}
              />
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs text-muted-foreground">
            <div>Iniciales: {activeState.starters.length}/{MAX_STARTERS} (mín. {MIN_STARTERS})</div>
            <div>Capitán: {activeState.captainId ? "OK" : "Falta"}</div>
          </div>

          <Button
            className="w-full"
            size="lg"
            disabled={!canContinueStarters()}
            onClick={() => {
              // Marcar equipo como confirmado sin requerir firma digital
              setState((prev: PrePlanillaState) => ({
                ...prev,
                [activeSide]: {
                  ...prev[activeSide],
                  confirmed: true,
                },
              }))

              // Si el otro equipo aún no está confirmado, pasar a su roster
              if (!state[otherSide].confirmed) {
                setActiveSide(otherSide)
                setStep("roster")
              } else {
                // Ambos confirmados: volver a la pantalla principal de equipos
                setStep("teams")
              }
            }}
          >
            Confirmar equipo
          </Button>
        </div>
      )}
    </div>
  )
}

function StarterTile({
  playerId,
  jersey,
  name,
  selected,
  captain,
  onToggle,
  onCaptain,
}: {
  playerId: string
  jersey: number
  name: string
  selected: boolean
  captain: boolean
  onToggle: () => void
  onCaptain: () => void
}) {
  const [pressTimeoutId, setPressTimeoutId] = useState<number | null>(null)
  const [longPressTriggered, setLongPressTriggered] = useState(false)

  const clearPressTimeout = () => {
    if (pressTimeoutId) window.clearTimeout(pressTimeoutId)
    setPressTimeoutId(null)
  }

  return (
    <button
      type="button"
      className={`rounded-lg border p-3 text-left ${selected ? "bg-primary/10 border-primary" : "bg-card"}`}
      onPointerDown={() => {
        setLongPressTriggered(false)
        const id = window.setTimeout(() => {
          setLongPressTriggered(true)
          onCaptain()
        }, 380)
        setPressTimeoutId(id)
      }}
      onPointerUp={() => {
        clearPressTimeout()
        if (!longPressTriggered) onToggle()
      }}
      onPointerCancel={() => {
        clearPressTimeout()
      }}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="text-2xl font-bold leading-none">{jersey}</div>
        {captain && <span className="text-xs font-semibold text-primary">CAP</span>}
      </div>
      <div className="mt-1 text-xs text-muted-foreground line-clamp-2">{name}</div>
    </button>
  )
}
