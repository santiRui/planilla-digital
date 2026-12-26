import { ArrowDownRight, ArrowUpRight, Hand, MoveRight, Shield, Timer } from "lucide-react"
import type { MatchEvent } from "@/lib/types"

type HistoryBadgeType = MatchEvent["type"] | "foul_received" | "block_received"

function ShotIcon({ scored, color }: { scored: boolean; color: string }) {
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

function PossessionIcon({ recovered, color }: { recovered: boolean; color: string }) {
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

function FoulIcon({ received }: { received: boolean }) {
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

function ReboundIcon({ color }: { color: string }) {
  return (
    <svg className="size-10" viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M41 5v26M21 15h20M24 16l2 10h12l2-10" />
      <path d="M25 18l12 8m2-8-12 8m3-9 1 9m4-9-1 9" strokeWidth="1.5" />
      <circle cx="21" cy="25" r="6" fill={color} />
      <path d="M15 25h12M21 19v12" />
    </svg>
  )
}

export function HistoryEventBadge({ type, color, made }: {
  type: HistoryBadgeType
  color: string
  made?: boolean | null
}) {
  const isShot = type === "points" || type === "shot" || type === "free_throw"
  let icon: React.ReactNode
  if (isShot) icon = <ShotIcon scored={type === "points" || !!made} color={color} />
  else if (type === "rebound") icon = <ReboundIcon color={color} />
  else if (type === "foul" || type === "foul_received") icon = <FoulIcon received={type === "foul_received"} />
  else if (type === "turnover" || type === "steal") icon = <PossessionIcon recovered={type === "steal"} color={color} />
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
