import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { GuestOnly, RequireAuth } from './auth/guards'
import { AppLayout } from './components/AppLayout'
import { SetupNotice } from './components/SetupNotice'
import { FullPageSpinner } from './components/ui'
import { isSupabaseConfigured } from './lib/supabase'
import { DashboardPage } from './pages/DashboardPage'
import { DemoPage } from './pages/DemoPage'
import { ForgotPasswordPage } from './pages/ForgotPasswordPage'
import { emailEnabled } from './lib/features'
import { InvitationPage } from './pages/InvitationPage'
import { JoinLinkPage } from './pages/JoinLinkPage'
import { LoginPage } from './pages/LoginPage'
import { NotFoundPage } from './pages/NotFoundPage'
import { PrivacyPage } from './pages/PrivacyPage'
import { ProfilePage } from './pages/ProfilePage'
import { ProjectKanbanPage } from './pages/ProjectKanbanPage'
import { ProjectMembersPage } from './pages/ProjectMembersPage'
import { ProjectsPage } from './pages/ProjectsPage'
import { ResetPasswordPage } from './pages/ResetPasswordPage'
import { SignupPage } from './pages/SignupPage'

// Le Gantt (SVAR) est volumineux : on ne le charge qu'à l'ouverture d'un projet.
const ProjectPage = lazy(() => import('./pages/ProjectPage').then((m) => ({ default: m.ProjectPage })))

export default function App() {
  if (!isSupabaseConfigured) return <SetupNotice />

  return (
    <Routes>
      <Route path="/" element={<Navigate to="/tableau-de-bord" replace />} />
      <Route element={<GuestOnly />}>
        <Route path="/connexion" element={<LoginPage />} />
        <Route path="/inscription" element={<SignupPage />} />
        <Route path="/mot-de-passe-oublie" element={emailEnabled ? <ForgotPasswordPage /> : <Navigate to="/connexion" replace />} />
      </Route>
      <Route path="/reinitialiser" element={<ResetPasswordPage />} />
      <Route path="/invitation/:token" element={<InvitationPage />} />
      <Route path="/rejoindre/:token" element={<JoinLinkPage />} />
      <Route path="/confidentialite" element={<PrivacyPage />} />
      <Route path="/demo" element={<DemoPage />} />
      <Route element={<RequireAuth />}>
        <Route element={<AppLayout />}>
          <Route path="/tableau-de-bord" element={<DashboardPage />} />
          <Route path="/projets" element={<ProjectsPage />} />
          <Route
            path="/projets/:projectId"
            element={
              <Suspense fallback={<FullPageSpinner />}>
                <ProjectPage />
              </Suspense>
            }
          />
          <Route path="/projets/:projectId/kanban" element={<ProjectKanbanPage />} />
          <Route path="/projets/:projectId/membres" element={<ProjectMembersPage />} />
          <Route path="/profil" element={<ProfilePage />} />
        </Route>
      </Route>
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  )
}
