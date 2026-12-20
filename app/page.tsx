"use client"

import Link from "next/link"
import Image from "next/image"
import { useEffect, useMemo, useState } from "react"
import { Barlow_Condensed } from "next/font/google"
import { ArrowDownRight, ArrowUpRight, Shield, Activity } from "lucide-react"
import { createSupabaseBrowserClient } from "@/lib/supabase/browser"
import styles from "./home.module.css"

const display = Barlow_Condensed({ subsets: ["latin"], weight: ["600", "700", "800"], display: "swap", variable: "--home-display" })

type Branch = "masculino" | "femenino" | "mixto"
type TournamentStatus = "activo" | "pendiente" | "finalizado"

type TournamentRow = {
  id: string
  name: string
  shortName: string
  description?: string | null
  year?: number | null
  branch: Branch
  ageGroup?: string | null
  status: TournamentStatus
}

const branchLabels: Record<Branch, string> = {
  masculino: "Masculino",
  femenino: "Femenino",
  mixto: "Mixto",
}

const snowflakes = Array.from({ length: 26 }, (_, index) => ({
  left: `${(index * 43 + 7) % 98}%`,
  width: `${2 + (index % 4)}px`,
  animationDelay: `-${(index * 7) % 19}s`,
  animationDuration: `${10 + (index % 5) * 2}s`,
}))

function TournamentCard({ tournament }: { tournament: TournamentRow }) {
  const content = (
    <article className={styles.tournamentCard}>
      <div className={styles.cardTop}>
        <span className={styles.cardSeason}>{tournament.year ?? "LaBaS"}</span>
        <span className={`${styles.branch} ${styles[tournament.branch] ?? styles.mixto}`}>
          {branchLabels[tournament.branch] ?? "Mixto"}
        </span>
      </div>
      <div className={styles.cardBody}>
        {tournament.shortName.trim().toLocaleLowerCase() !== tournament.name.trim().toLocaleLowerCase() && (
          <span className={styles.cardShortName}>{tournament.shortName}</span>
        )}
        <h3 className={styles.cardTitle}>{tournament.name}</h3>
        <p className={styles.cardDescription}>{tournament.description || "Campeonato de básquetbol"}</p>
        {tournament.ageGroup && <span className={styles.cardAgeGroup}>{tournament.ageGroup}</span>}
      </div>
      <div className={styles.cardBottom}>
        <span>Ver campeonato</span>
        <ArrowUpRight size={20} aria-hidden="true" />
      </div>
    </article>
  )

  return (
    <Link href={`/campeonato/${tournament.id}`} className={styles.cardLink} aria-label={`Ver campeonato ${tournament.name}`}>
      {content}
    </Link>
  )
}

export default function HomePage() {
  const supabase = useMemo(() => createSupabaseBrowserClient(), [])

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [tournaments, setTournaments] = useState<TournamentRow[]>([])

  useEffect(() => {
    const run = async () => {
      setLoading(true)
      setError(null)

      const { data, error } = await supabase
        .from("tournaments")
        .select("id, name, short_name, description, year, branch, age_group, status")
        .order("created_at", { ascending: true })

      if (error) {
        setError(error.message)
        setTournaments([])
        setLoading(false)
        return
      }

      const mapped: TournamentRow[] = (data ?? []).map((t: any) => ({
        id: t.id,
        name: t.name,
        shortName: t.short_name ?? t.name?.slice(0, 3)?.toUpperCase() ?? "T",
        description: t.description,
        year: t.year ?? null,
        branch: t.branch as Branch,
        ageGroup: t.age_group ?? null,
        status: t.status as TournamentStatus,
      }))

      setTournaments(mapped)
      setLoading(false)
    }

    run()
  }, [supabase])

  const activeChampionships = tournaments.filter((c) => c.status === "activo")

  return (
    <div className={`${styles.homePage} ${display.variable}`}>
      <header className={styles.header}>
        <div className={`${styles.container} ${styles.headerInner}`}>
          <Link href="/" className={styles.logo} aria-label="Torneos LaBaS, inicio">
            <Image
              src="/torneos-labas-logo-transparent.png"
              alt=""
              width={1024}
              height={858}
              priority
              className={styles.headerLogo}
            />
            <Image
              src="/labas-santa-hat.svg"
              alt=""
              aria-hidden="true"
              width={90}
              height={67}
              className={styles.santaHat}
            />
          </Link>
          <Link href="/login" className={styles.adminLink}><Shield size={16} aria-hidden="true" /> Administración</Link>
        </div>
      </header>

      <section className={styles.hero} aria-labelledby="hero-title">
        <div className={styles.heroGrid}>
          <div className={styles.heroCopy}>
            <h1 id="hero-title" className={styles.heroTitle}>El básquet{" "}<br /><span>se vive acá.</span></h1>
            <p className={styles.heroIdentity}>Liga Amateur de Basquet Salteño <span aria-hidden="true">/</span> Temporada 2026</p>
            <p className={styles.heroDescription}>
              Fixture, posiciones y estadísticas de cada campeonato. Elegí el tuyo y seguí cada jornada.
            </p>
            <a href="#campeonatos" className={styles.heroLink}>
              Explorar campeonatos <ArrowDownRight size={20} aria-hidden="true" />
            </a>
          </div>
          <div className={styles.heroVisual}>
            <picture className={styles.christmasFrame}>
              <source
                media="(prefers-reduced-motion: reduce)"
                srcSet="/labas-christmas-court-still.svg"
                type="image/svg+xml"
              />
              <Image
                src="/labas-christmas-court.svg"
                alt="Árbol de Navidad con luces y esferas; abajo, una pelota de básquet junto a cajas de regalos"
                width={520}
                height={430}
                priority
                className={styles.christmasScene}
              />
            </picture>
            <div className={styles.snowfall} aria-hidden="true">
              {snowflakes.map((flake, index) => (
                <span key={index} className={styles.snowflake} style={flake} />
              ))}
            </div>
          </div>
        </div>
      </section>

      <main id="campeonatos" className={`${styles.container} ${styles.main}`}>
        {error && (
          <p className={styles.error} role="alert">No se pudieron cargar los campeonatos: {error}</p>
        )}
        <section aria-labelledby="active-title" className={styles.section}>
          <div className={styles.sectionHeading}>
            <div>
              <h2 id="active-title">Campeonatos en curso</h2>
              <p>Elegí un campeonato para ver el fixture, las posiciones y mucho más.</p>
            </div>
            <span className={styles.sectionYear}>TEMPORADA 2026</span>
          </div>

          {loading ? (
            <div className={styles.cardGrid} aria-label="Cargando campeonatos" aria-busy="true">
              {[0, 1, 2].map((index) => <div key={index} className={styles.loadingCard} />)}
            </div>
          ) : activeChampionships.length === 0 ? (
            <div className={styles.emptyState}>
              <h3>No hay campeonatos activos</h3>
              <p>Los campeonatos aparecerán aquí cuando comiencen.</p>
            </div>
          ) : (
            <div className={styles.cardGrid}>
              {activeChampionships.map((championship) => (
                <TournamentCard key={championship.id} tournament={championship} />
              ))}
            </div>
          )}
        </section>

      </main>

      <footer className={styles.footer}>
        <div className={`${styles.container} ${styles.footerInner}`}>
          <span className={styles.footerBrand}><Activity size={18} aria-hidden="true" /> LaBaS</span>
          <p>Liga Amateur de Basquet Salteño <span aria-hidden="true">·</span> Temporada 2026</p>
        </div>
      </footer>
    </div>
  )
}
