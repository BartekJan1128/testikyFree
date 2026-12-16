import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { HashRouter, Link, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { AuthProvider, useAuth } from '@/lib/auth'
import { ThemeProvider } from '@/lib/theme'
import Layout from '@/components/Layout'
import { Loading } from '@/components/common'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import AuthPage from '@/pages/AuthPage'
import Dashboard from '@/pages/Dashboard'
import TakeTest from '@/pages/TakeTest'
import AttemptReview from '@/pages/AttemptReview'
import History from '@/pages/History'
import Leaderboard from '@/pages/Leaderboard'
import AdminTests from '@/pages/admin/AdminTests'
import AdminTestDetail from '@/pages/admin/AdminTestDetail'
import AdminUsers from '@/pages/admin/AdminUsers'

const SearchTest = lazy(() => import('@/pages/SearchTest'))

function WaitingForAuth() {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 5000)
    return () => clearTimeout(timer)
  }, [])
  return (
    <div className="grid min-h-screen place-content-center justify-items-center gap-4 p-6 text-center">
      <p>{slow ? 'Připojení trvá déle než obvykle. Hledat můžeš i bez přihlášení.' : 'Ověřuji přihlášení…'}</p>
      <Button asChild><Link to="/search">Test hledání</Link></Button>
      {slow && <Button variant="outline" onClick={() => window.location.reload()}>Zkusit znovu</Button>}
    </div>
  )
}

function AdminOnly({ children }: { children: ReactNode }) {
  const { profile } = useAuth()
  if (!profile?.is_admin) return <Navigate to="/" replace />
  return <>{children}</>
}

function Gate() {
  const { session, loading } = useAuth()
  const { pathname } = useLocation()
  if (pathname === '/search') {
    return <Layout><Suspense fallback={<Loading />}><SearchTest /></Suspense></Layout>
  }
  if (loading) return <WaitingForAuth />
  if (!session) return <AuthPage />
  return (
    <Layout>
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/test/:id" element={<TakeTest />} />
        <Route path="/attempt/:id" element={<AttemptReview />} />
        <Route path="/history" element={<History />} />
        <Route path="/leaderboard/:id" element={<Leaderboard />} />
        <Route path="/admin" element={<AdminOnly><AdminTests /></AdminOnly>} />
        <Route path="/admin/users" element={<AdminOnly><AdminUsers /></AdminOnly>} />
        <Route path="/admin/tests/:id" element={<AdminOnly><AdminTestDetail /></AdminOnly>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  )
}

export default function App() {
  return (
    <ThemeProvider>
      <TooltipProvider delayDuration={250}>
        <HashRouter>
          <AuthProvider>
            <Gate />
          </AuthProvider>
        </HashRouter>
        <Toaster position="bottom-right" />
      </TooltipProvider>
    </ThemeProvider>
  )
}
