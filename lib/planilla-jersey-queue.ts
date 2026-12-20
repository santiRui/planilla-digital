export type PendingJerseyChange = {
  playerId: string
  side: "home" | "away"
  jerseyNumber: number
}

export function parsePendingJerseys(raw: string | null): PendingJerseyChange[] {
  if (!raw) return []
  const value: unknown = JSON.parse(raw)
  if (!Array.isArray(value) || value.length > 30 || value.some((change) =>
    !change || typeof change.playerId !== "string" || !change.playerId ||
    (change.side !== "home" && change.side !== "away") ||
    !Number.isInteger(change.jerseyNumber) || change.jerseyNumber < 0 || change.jerseyNumber > 999
  )) throw new Error("La copia de dorsales pendientes no es válida.")
  if (new Set(value.map((change) => change.playerId)).size !== value.length) {
    throw new Error("La copia de dorsales pendientes tiene jugadores repetidos.")
  }
  return value as PendingJerseyChange[]
}

export function queueJerseyChange(
  pending: readonly PendingJerseyChange[],
  change: PendingJerseyChange,
  confirmedNumber: number,
): PendingJerseyChange[] {
  const otherChanges = pending.filter((entry) => entry.playerId !== change.playerId)
  return change.jerseyNumber === confirmedNumber ? otherChanges : [...otherChanges, change]
}

export function queueJerseyCorrections(
  pending: readonly PendingJerseyChange[],
  side: PendingJerseyChange["side"],
  roster: readonly { id: string; jerseyNumber: number }[],
  confirmedNumbers: Readonly<Record<string, number>>,
  proposedNumbers: Readonly<Record<string, number>>,
): PendingJerseyChange[] {
  let next = [...pending]
  for (const player of roster) {
    const proposed = proposedNumbers[player.id] ?? player.jerseyNumber
    const confirmed = confirmedNumbers[player.id] ?? player.jerseyNumber
    // Un numero ya confirmado en la preplanilla puede seguir distinto en players.
    const baseline = proposed !== confirmed ? confirmed : player.jerseyNumber
    next = queueJerseyChange(next, { side, playerId: player.id, jerseyNumber: proposed }, baseline)
  }
  return next
}

export function withPendingJerseys<T extends {
  home: { jerseyByPlayerId: Record<string, number> }
  away: { jerseyByPlayerId: Record<string, number> }
}>(confirmed: T | null, pending: readonly PendingJerseyChange[]): T | null {
  if (!confirmed || !pending.length) return confirmed
  return {
    ...confirmed,
    home: {
      ...confirmed.home,
      jerseyByPlayerId: {
        ...confirmed.home.jerseyByPlayerId,
        ...Object.fromEntries(pending.filter((entry) => entry.side === "home")
          .map((entry) => [entry.playerId, entry.jerseyNumber])),
      },
    },
    away: {
      ...confirmed.away,
      jerseyByPlayerId: {
        ...confirmed.away.jerseyByPlayerId,
        ...Object.fromEntries(pending.filter((entry) => entry.side === "away")
          .map((entry) => [entry.playerId, entry.jerseyNumber])),
      },
    },
  } as T
}
