import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/context'
import { isDemoUser } from '../lib/demo'
import { useTheme } from '../lib/theme'
import { NotificationsMenu } from './NotificationsMenu'
import { Avatar, Logo } from './ui'

const navItems = [
  { to: '/tableau-de-bord', label: 'Tableau de bord' },
  { to: '/projets', label: 'Mes projets' },
]

export function AppLayout() {
  const { profile, user, signOut } = useAuth()
  const { theme, toggle } = useTheme()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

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

  const name = profile?.pseudo ?? user?.email ?? ''
  const demo = isDemoUser(user)
  // le planning profite de toute la largeur des grands écrans
  const width = /^\/projets\/[^/]+\/?$/.test(useLocation().pathname) ? 'max-w-[100rem]' : 'max-w-6xl'

  const logout = async () => {
    if (demo && !window.confirm('Tu es en mode démo : en te déconnectant, tu ne pourras plus revenir à cet espace. Continuer ?')) return
    await signOut()
    navigate('/connexion')
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/90 backdrop-blur dark:border-slate-800 dark:bg-slate-900/90">
        <div className={`mx-auto flex h-14 ${width} items-center gap-4 px-4`}>
          <Link to="/tableau-de-bord" className="text-lg">
            <Logo />
          </Link>
          <nav className="hidden gap-1 sm:flex">
            {navItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `rounded-md px-3 py-1.5 text-sm font-medium ${isActive ? 'bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-white' : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'}`
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <NotificationsMenu />
            <button
              type="button"
              onClick={toggle}
              className="rounded-md p-2 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              aria-label={theme === 'dark' ? 'Passer au thème clair' : 'Passer au thème sombre'}
            >
              {theme === 'dark' ? '☀︎' : '☾'}
            </button>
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
                <div
                  role="menu"
                  className="absolute right-0 mt-2 w-56 origin-top-right rounded-xl bg-white py-1 shadow-lg ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-800"
                >
                  <div className="border-b border-slate-100 px-4 py-2 dark:border-slate-800">
                    <p className="truncate text-sm font-medium">{name}</p>
                    <p className="truncate text-xs text-slate-500">{demo ? 'Compte de démo' : user?.email}</p>
                  </div>
                  {/* sur téléphone, la navigation passe dans ce menu */}
                  {navItems.map((item) => (
                    <Link
                      key={item.to}
                      role="menuitem"
                      to={item.to}
                      onClick={() => setOpen(false)}
                      className="block px-4 py-2 text-sm hover:bg-slate-50 sm:hidden dark:hover:bg-slate-800"
                    >
                      {item.label}
                    </Link>
                  ))}
                  <Link role="menuitem" to="/profil" onClick={() => setOpen(false)} className="block px-4 py-2 text-sm hover:bg-slate-50 dark:hover:bg-slate-800">
                    Mon profil
                  </Link>
                  <button
                    role="menuitem"
                    type="button"
                    onClick={() => void logout()}
                    className="block w-full px-4 py-2 text-left text-sm hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    Se déconnecter
                  </button>
                </div>
              )}
            </div>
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
  )
}
