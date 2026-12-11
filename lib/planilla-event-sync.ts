export function pendingEventBatches<T extends { id: string }>(
  localEvents: readonly T[],
  pendingIds: readonly string[],
  size = 40,
): T[][] {
  const pending = new Set(pendingIds)
  const events = localEvents.filter((event) => pending.has(event.id))
  if (events.length !== pending.size) {
    throw new Error("Faltan jugadas en este dispositivo. No cierres el acta; recuperá la copia local.")
  }
  const batches: T[][] = []
  for (let index = 0; index < events.length; index += size) {
    batches.push(events.slice(index, index + size))
  }
  return batches
}
