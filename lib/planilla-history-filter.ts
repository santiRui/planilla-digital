type NamedPlayer = { id: string; firstName: string; lastName: string }
type HistoryEvent = {
  id: string
  playerId: string | null
  victimPlayerId?: string | null
  teamId: string
  gameTime?: string
  timestamp: Date
  type: string
}

const normalize = (value: string) =>
  value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase().trim().replace(/\s+/g, " ")

export function filterPlayerHistory<T extends HistoryEvent>(
  events: readonly T[],
  players: readonly NamedPlayer[],
  query: string,
): T[] {
  const term = normalize(query)
  if (!term) return [...events]
  const ids = new Set(players.filter((player) =>
    normalize(`${player.firstName} ${player.lastName}`).includes(term) ||
    normalize(`${player.lastName} ${player.firstName}`).includes(term),
  ).map((player) => player.id))
  if (!ids.size) return []

  const pairedIns = new Set(events.filter((event) =>
    event.type === "substitution_in" && events.some((out) =>
      out.type === "substitution_out" && ids.has(out.playerId ?? "") &&
      out.teamId === event.teamId && out.gameTime === event.gameTime &&
      Math.abs(new Date(out.timestamp).getTime() - new Date(event.timestamp).getTime()) < 2000,
    ),
  ).map((event) => event.id))

  return events.filter((event) =>
    (event.type !== "substitution_out" && ids.has(event.playerId ?? "")) ||
    ids.has(event.victimPlayerId ?? "") ||
    pairedIns.has(event.id),
  )
}
