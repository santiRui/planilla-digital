export type PeriodMarker = {
  period: number
  kind: "start" | "end"
  timestamp: string
}

export function mergePeriodMarkers(...sources: unknown[]): PeriodMarker[] {
  const byBoundary = new Map<string, PeriodMarker>()
  for (const source of sources) {
    if (!Array.isArray(source)) continue
    for (const item of source) {
      if (!item || typeof item !== "object") continue
      const marker = item as Partial<PeriodMarker>
      if (!Number.isInteger(marker.period) || (marker.period ?? 0) < 1 ||
        (marker.kind !== "start" && marker.kind !== "end") ||
        typeof marker.timestamp !== "string" || !Number.isFinite(Date.parse(marker.timestamp))) continue
      const normalized = { period: marker.period!, kind: marker.kind, timestamp: new Date(marker.timestamp).toISOString() }
      const key = `${normalized.period}:${normalized.kind}`
      const previous = byBoundary.get(key)
      if (!previous || (normalized.kind === "start" ? normalized.timestamp < previous.timestamp : normalized.timestamp > previous.timestamp)) {
        byBoundary.set(key, normalized)
      }
    }
  }
  return [...byBoundary.values()].sort((a, b) =>
    a.timestamp.localeCompare(b.timestamp) || a.period - b.period || (a.kind === "start" ? -1 : 1))
}

export function recordPeriodMarker(
  markers: PeriodMarker[],
  period: number,
  kind: PeriodMarker["kind"],
  timestamp: string,
): PeriodMarker[] {
  if (markers.some((marker) => marker.period === period && marker.kind === kind)) return markers
  return mergePeriodMarkers(markers, [{ period, kind, timestamp }])
}

export function periodMarkerTitle({ period, kind }: Pick<PeriodMarker, "period" | "kind">): string {
  return `${kind === "start" ? "INICIO" : "FINAL"} ${period <= 4 ? `DEL PER\u00cdODO ${period}` : `DE LA PR\u00d3RROGA ${period - 4}`}`
}

export type PeriodHistoryEntry<T> =
  | { kind: "event"; event: T }
  | { kind: "marker"; marker: PeriodMarker }

export function periodHistoryEntries<T extends { period: number; timestamp: Date }>(
  events: readonly T[],
  markers: readonly PeriodMarker[],
  onlyPeriodsWithEvents = false,
): PeriodHistoryEntry<T>[] {
  const periods = new Set(events.map((event) => event.period))
  const entries: PeriodHistoryEntry<T>[] = [
    ...events.map((event): PeriodHistoryEntry<T> => ({ kind: "event", event })),
    ...markers.filter((marker) => !onlyPeriodsWithEvents || periods.has(marker.period))
      .map((marker): PeriodHistoryEntry<T> => ({ kind: "marker", marker })),
  ]
  const time = (entry: PeriodHistoryEntry<T>) =>
    entry.kind === "event" ? entry.event.timestamp.getTime() : Date.parse(entry.marker.timestamp)
  const period = (entry: PeriodHistoryEntry<T>) =>
    entry.kind === "event" ? entry.event.period : entry.marker.period
  const order = (entry: PeriodHistoryEntry<T>) =>
    entry.kind === "event" ? 0 : entry.marker.kind === "start" ? -1 : 1
  return entries.sort((a, b) => time(a) - time(b) || period(a) - period(b) || order(a) - order(b))
}
