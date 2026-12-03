import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/context'
import { isDemoUser } from '../lib/demo'
import { useTheme } from '../lib/theme'
import { projectColor, useMyProjects, type NavProject } from '../lib/useMyProjects'
import { CommandPalette } from './CommandPalette'
import { NewProjectDialog } from './NewProjectDialog'
import { NotificationsMenu } from './NotificationsMenu'
import { Avatar, Logo, SearchIcon } from './ui'

const navItems = [
  { to: '/tableau-de-bord', label: 'Tableau de bord', icon: '⌂' },
  { to: '/projets', label: 'Mes projets', icon: '▦', end: true },
]

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
const shortcut = isMac ? '⌘K' : 'Ctrl K'

/**
 * Coque de l'application : barre latérale (navigation + projets) à gauche,
 * barre d'outils en haut, page au centre. Sur téléphone, la barre latérale
 * s'ouvre en tiroir.
 */
export function AppLayout() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const projects = useMyProjects()
  const [drawer, setDrawer] = useState(false)
  const [palette, setPalette] = useState(false)
  const [creating, setCreating] = useState(false)

  const demo = isDemoUser(user)
  // le planning profite de toute la largeur de l'écran
  const wide = /^\/projets\/[^/]+\/?$/.test(pathname)
  const width = wide ? 'max-w-none' : 'max-w-6xl'

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPalette((v) => !v)
      } else if (e.key === 'Escape') setDrawer(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const closePalette = useCallback(() => setPalette(false), [])
  const openNewProject = useCallback(() => setCreating(true), [])

  const sidebar = (
    <Sidebar
      projects={projects}
      pathname={pathname}
      onNavigate={() => setDrawer(false)}
      onSearch={() => {
        setDrawer(false)
        setPalette(true)
      }}
      onNewProject={() => {
        setDrawer(false)
        setCreating(true)
      }}
    />
  )

  return (
    <div className="flex min-h-dvh">
      {/* grand écran : barre latérale fixe */}
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 border-r border-slate-200 bg-white lg:block dark:border-slate-800 dark:bg-slate-900">
        {sidebar}
      </aside>
      {/* téléphone et tablette : tiroir */}
      {drawer && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-slate-950/40" onClick={() => setDrawer(false)} aria-hidden />
          <aside
            className="absolute inset-y-0 left-0 w-72 max-w-[85vw] bg-white shadow-xl dark:bg-slate-900"
            role="dialog"
            aria-modal="true"
            aria-label="Navigation"
          >
            {sidebar}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/90 backdrop-blur dark:border-slate-800 dark:bg-slate-900/90">
          <div className={`mx-auto flex h-14 ${width} items-center gap-2 px-4`}>
            <button
              type="button"
              onClick={() => setDrawer(true)}
              className="-ml-2 rounded-md p-2 text-slate-600 hover:bg-slate-100 lg:hidden dark:text-slate-300 dark:hover:bg-slate-800"
              aria-label="Ouvrir la navigation"
            >
              <span aria-hidden className="text-lg leading-none">
                ☰
              </span>
            </button>
            <Link to="/tableau-de-bord" className="text-lg lg:hidden">
              <Logo />
            </Link>
            <button
              type="button"
              onClick={() => setPalette(true)}
              className="ml-auto flex h-9 items-center gap-2 rounded-lg px-2 text-sm text-slate-500 ring-1 ring-slate-200 hover:bg-slate-50 sm:w-72 sm:px-3 lg:ml-0 dark:ring-slate-700 dark:hover:bg-slate-800"
              aria-label="Rechercher"
              aria-keyshortcuts={isMac ? 'Meta+K' : 'Control+K'}
            >
              <SearchIcon />
              <span className="hidden flex-1 text-left sm:inline">Rechercher…</span>
              <kbd className="hidden rounded border border-slate-200 px-1.5 font-sans text-[10px] sm:inline dark:border-slate-700">{shortcut}</kbd>
            </button>
            <div className="flex items-center gap-1 sm:gap-2 lg:ml-auto">
              <NotificationsMenu />
              <ThemeButton />
              <AccountMenu />
            </div>
          </div>
        </header>
        {demo && (
          <div className="border-b border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-100">
            <p className={`mx-auto flex ${width} flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-sm`}>
              <span>
                <strong className="font-semibold">Mode démo</strong> : Léa, Hugo et Mme Durand sont des coéquipiers fictifs. Ton espace est gardé 7 jours.
              </span>
              <Link to="/profil#compte" className="font-medium underline underline-offset-2 hover:no-underline">
                Créer mon compte et garder mon travail
              </Link>
            </p>
          </div>
        )}
        <main className={`mx-auto w-full ${width} flex-1 px-4 py-6 sm:py-8`}>
          <Outlet />
        </main>
      </div>

      {palette && <CommandPalette projects={projects ?? []} onClose={closePalette} onNewProject={openNewProject} />}
      {creating && (
        <NewProjectDialog
          onClose={() => setCreating(false)}
          onCreated={(id) => {
            setCreating(false)
            navigate(`/projets/${id}`)
          }}
        />
      )}
    </div>
  )
}

function Sidebar({
  projects,
  pathname,
  onNavigate,
  onSearch,
  onNewProject,
}: {
  projects: NavProject[] | null
  pathname: string
  onNavigate: () => void
  onSearch: () => void
  onNewProject: () => void
}) {
  const active = pathname.match(/^\/projets\/([^/]+)/)?.[1]
  const list = (projects ?? []).filter((p) => !p.archived || p.id === active)
  const link = (on: boolean) =>
    `flex items-center gap-3 rounded-lg px-3 py-2 text-sm ${
      on ? 'bg-brand-50 font-medium text-brand-700 dark:bg-slate-800 dark:text-white' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white'
    }`

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-14 shrink-0 items-center px-4">
        <Link to="/tableau-de-bord" onClick={onNavigate} className="text-lg">
          <Logo />
        </Link>
      </div>
      <nav className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-3 pb-4" aria-label="Navigation principale">
        <ul className="space-y-0.5">
          <li className="lg:hidden">
            <button type="button" onClick={onSearch} className={`${link(false)} w-full`}>
              <span className="flex w-4 justify-center">
                <SearchIcon />
              </span>
              Rechercher
            </button>
          </li>
          {navItems.map((item) => (
            <li key={item.to}>
              <NavLink to={item.to} end={item.end} onClick={onNavigate} className={({ isActive }) => link(isActive)}>
                <span aria-hidden className="w-4 text-center">
                  {item.icon}
                </span>
                {item.label}
              </NavLink>
            </li>
          ))}
        </ul>

        <div>
          <div className="mb-1 flex items-center justify-between px-3">
            <h2 className="text-[11px] font-semibold tracking-wide text-slate-400 uppercase">Projets</h2>
            <button
              type="button"
              onClick={onNewProject}
              className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              aria-label="Nouveau projet"
              title="Nouveau projet"
            >
              <span aria-hidden className="block size-4 leading-4">
                +
              </span>
            </button>
          </div>
          {projects === null ? (
            <ul className="space-y-1 px-3" aria-hidden>
              {[0, 1, 2].map((i) => (
                <li key={i} className="h-8 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
              ))}
            </ul>
          ) : list.length === 0 ? (
            <button type="button" onClick={onNewProject} className="mx-3 text-left text-sm text-slate-500 hover:text-brand-700 dark:hover:text-white">
              Aucun projet pour l’instant. <span className="underline underline-offset-2">En créer un</span>
            </button>
          ) : (
            <ul className="space-y-0.5">
              {list.map((p) => (
                <li key={p.id}>
                  <Link to={`/projets/${p.id}`} onClick={onNavigate} className={link(p.id === active)} aria-current={p.id === active ? 'page' : undefined} title={p.name}>
                    <span aria-hidden className="flex w-4 justify-center">
                      <span className="size-2.5 rounded-sm" style={{ background: projectColor(p.id) }} />
                    </span>
                    <span className="truncate">{p.name}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </nav>
    </div>
  )
}

function ThemeButton() {
  const { theme, toggle } = useTheme()
  return (
    <button
      type="button"
      onClick={toggle}
      className="rounded-md p-2 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
      aria-label={theme === 'dark' ? 'Passer au thème clair' : 'Passer au thème sombre'}
    >
      {theme === 'dark' ? '☀︎' : '☾'}
    </button>
  )
}

function AccountMenu() {
  const { profile, user, signOut } = useAuth()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const name = profile?.pseudo ?? user?.email ?? ''
  const demo = isDemoUser(user)

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !menuRef.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', close)
    }
  }, [open])

  const logout = async () => {
    if (demo && !window.confirm('Tu es en mode démo : en te déconnectant, tu ne pourras plus revenir à cet espace. Continuer ?')) return
    await signOut()
    navigate('/connexion')
  }

  return (
    <div className="relative" ref={menuRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="flex items-center gap-2 rounded-full p-0.5 hover:ring-2 hover:ring-slate-200 dark:hover:ring-slate-700"
      >
        <Avatar name={name} color={profile?.color ?? '#6366f1'} size="sm" />
        <span className="sr-only">Menu du compte</span>
      </button>
      {open && (
        <div role="menu" className="absolute right-0 z-30 mt-2 w-56 origin-top-right rounded-xl bg-white py-1 shadow-lg ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-800">
          <div className="border-b border-slate-100 px-4 py-2 dark:border-slate-800">
            <p className="truncate text-sm font-medium">{name}</p>
            <p className="truncate text-xs text-slate-500">{demo ? 'Compte de démo' : user?.email}</p>
          </div>
          <Link role="menuitem" to="/profil" onClick={() => setOpen(false)} className="block px-4 py-2 text-sm hover:bg-slate-50 dark:hover:bg-slate-800">
            Mon profil
          </Link>
          <button role="menuitem" type="button" onClick={() => void logout()} className="block w-full px-4 py-2 text-left text-sm hover:bg-slate-50 dark:hover:bg-slate-800">
            Se déconnecter
          </button>
        </div>
      )}
    </div>
  )
}
