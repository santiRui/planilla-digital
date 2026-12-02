import { NextResponse } from "next/server"
import { createSupabaseAdminClient } from "@/lib/supabase/admin"
import { loadTournamentLeaders } from "@/lib/tournament-leaders"

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id: tournamentId } = await ctx.params
    const admin = createSupabaseAdminClient()

    const { rows: _rows, ...leaders } = await loadTournamentLeaders(admin, tournamentId)
    return NextResponse.json(leaders, { headers: { "Cache-Control": "no-store" } })
  } catch (e) {
    const message = e instanceof Error ? e.message : "Error interno"
    console.error("GET /api/public/tournaments/[id]/leaders failed:", e)
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
