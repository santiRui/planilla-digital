type StandingOutcome = {
  won: number
  lost: number
  np: number
  points: number
}

const neutral = (): StandingOutcome => ({ won: 0, lost: 0, np: 0, points: 0 })

export function matchStandingResult(homeScore: number, awayScore: number, statusReason?: string | null) {
  const home = neutral()
  const away = neutral()

  if (statusReason === "no_presentacion:both") {
    home.np = 1
    away.np = 1
  } else if (statusReason === "no_presentacion:home") {
    home.np = 1
    away.won = 1
    away.points = 2
  } else if (statusReason === "no_presentacion:away") {
    away.np = 1
    home.won = 1
    home.points = 2
  } else if (homeScore > awayScore) {
    home.won = 1
    home.points = 2
    away.lost = 1
    away.points = 1
  } else if (awayScore > homeScore) {
    away.won = 1
    away.points = 2
    home.lost = 1
    home.points = 1
  }

  return { home, away }
}

export function addMatchStandingResult<T extends StandingOutcome>(row: T, result: StandingOutcome) {
  row.won += result.won
  row.lost += result.lost
  row.np += result.np
  row.points += result.points
}
