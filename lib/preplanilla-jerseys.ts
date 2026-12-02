export type JerseyPlayer = { id: string; jerseyNumber: number }

export function jerseyConflicts(
  roster: readonly JerseyPlayer[],
  selectedIds: readonly string[],
  overrides: Readonly<Record<string, number>>,
) {
  const selected = new Set(selectedIds)
  const byNumber = new Map<number, string[]>()
  for (const player of roster) {
    const number = overrides[player.id] ?? player.jerseyNumber
    const ids = byNumber.get(number) ?? []
    ids.push(player.id)
    byNumber.set(number, ids)
  }
  return [...byNumber.entries()]
    .filter(([, ids]) => ids.length > 1 && ids.some((id) => selected.has(id) || id in overrides))
    .map(([number, playerIds]) => ({ number, playerIds }))
    .sort((a, b) => a.number - b.number)
}
