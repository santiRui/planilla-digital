export function isStaffActorId(id: string | null | undefined): boolean {
  return typeof id === "string" && /^(tech|assist|bench)-/.test(id)
}

export function playerFoulStatus(
  events: readonly { playerId?: string | null; type: string; foulType?: string | null }[],
  playerId: string,
): {
  count: number
  disqualified: boolean
} {
  if (isStaffActorId(playerId)) return { count: 0, disqualified: false }
  let count = 0
  let technicals = 0
  let unsportsmanlikes = 0
  let immediateDisqualification = false
  for (const event of events) {
    if (event.type !== "foul" || event.playerId !== playerId) continue
    const kind = event.foulType ?? "personal"
    if (kind === "personal" || kind === "technical" || kind === "unsportsmanlike") count++
    if (kind === "technical") technicals++
    if (kind === "unsportsmanlike") unsportsmanlikes++
    if (kind === "disqualifying" || kind === "fight") immediateDisqualification = true
  }
  return {
    count,
    disqualified: count >= 5 || technicals + unsportsmanlikes >= 2 || immediateDisqualification,
  }
}

export function coachEjectedByTechnicals(coachTechnicals: number, benchTechnicals: number): boolean {
  return coachTechnicals >= 2 || benchTechnicals >= 3 ||
    (coachTechnicals >= 1 && benchTechnicals >= 2)
}
