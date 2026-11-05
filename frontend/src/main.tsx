import './index.css'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, NavLink, Route, Routes } from 'react-router'
import { Toaster } from 'sonner'
import { api } from './api'
import { cn } from './components/ui'
import { EditorPage } from './pages/Editor'
import { ProjectsPage } from './pages/Projects'
import { SettingsPage } from './pages/Settings'

const queryClient = new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false } } })

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn('display inline-flex items-center gap-[2px] text-[22px] leading-none', className)}>
      <span className="pop-block px-1.5 pb-[3px] pt-[1px]">pop</span>
      <span>caps</span>
    </span>
  )
}

function Header() {
  const health = useQuery({ queryKey: ['health'], queryFn: api.health, refetchInterval: 5000 })
  const busy = (health.data?.queue.running ?? 0) + (health.data?.queue.queued ?? 0)
  const broken = health.data?.checks.some((c) => c.required && !c.ok)
  const tab = ({ isActive }: { isActive: boolean }) =>
    cn(
      'rounded-[8px] px-2.5 py-1.5 text-[14.5px] font-semibold transition-colors',
      isActive ? 'bg-ink text-white' : 'text-ink-soft hover:bg-mist hover:text-ink',
    )
  return (
    <header className="sticky top-0 z-40 border-b border-rule bg-paper/90 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-[1500px] items-center gap-4 px-4 sm:gap-6 sm:px-6">
        <Link to="/" aria-label="popcaps home">
          <Wordmark />
        </Link>
        <nav className="flex items-center gap-1">
          <NavLink to="/" end className={tab}>
            Projects
          </NavLink>
          <NavLink to="/settings" className={tab}>
            Settings
          </NavLink>
        </nav>
        <div className="ml-auto flex items-center gap-4">
          {health.data && (
            <Link to="/settings#system" className="hidden items-center gap-2 text-[13.5px] text-ink-soft hover:text-ink sm:flex">
              <span className={cn('h-2 w-2 rounded-full', broken ? 'bg-bad' : busy ? 'animate-pulse bg-pop' : 'bg-ok')} />
              {broken ? 'Setup needed' : busy ? `Working on ${busy} ${busy === 1 ? 'job' : 'jobs'}` : 'Ready'}
            </Link>
          )}
          <a href="https://github.com/T3-Venture-Labs-Limited/popcaps" target="_blank" rel="noreferrer" className="hidden text-[13.5px] text-ink-soft hover:text-ink sm:inline">
            GitHub ↗
          </a>
        </div>
      </div>
    </header>
  )
}

function App() {
  return (
    <div className="flex min-h-screen flex-col">
      <Header />
      <Routes>
        <Route path="/" element={<ProjectsPage />} />
        <Route path="/p/:projectId" element={<EditorPage />} />
        <Route path="/settings" element={<SettingsPage />} />
      </Routes>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
        <Toaster position="bottom-center" toastOptions={{ classNames: { toast: '!rounded-[14px] !font-sans !text-[14.5px]' } }} />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
)
