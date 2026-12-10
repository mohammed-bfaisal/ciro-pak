import { lazy, Suspense } from 'react'
import { Routes, Route } from 'react-router-dom'
import { Shell } from './components/layout/Shell'
import { Dashboard } from './pages/Dashboard'
const SignalsPage = lazy(() => import('./pages/SignalsPage').then((m) => ({ default: m.SignalsPage })))
const CrisesPage = lazy(() => import('./pages/CrisesPage').then((m) => ({ default: m.CrisesPage })))
const ResourcesPage = lazy(() => import('./pages/ResourcesPage').then((m) => ({ default: m.ResourcesPage })))
const TracePage = lazy(() => import('./pages/TracePage').then((m) => ({ default: m.TracePage })))
const ComparePage = lazy(() => import('./pages/ComparePage').then((m) => ({ default: m.ComparePage })))
const SettingsPage = lazy(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })))

function App() {
  return (
    <Shell>
      <Suspense fallback={null}>
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/signals" element={<SignalsPage />} />
        <Route path="/crises" element={<CrisesPage />} />
        <Route path="/resources" element={<ResourcesPage />} />
        <Route path="/trace" element={<TracePage />} />
        <Route path="/compare" element={<ComparePage />} />
        <Route path="/settings" element={<SettingsPage />} />
      </Routes>
      </Suspense>
    </Shell>
  )
}

export default App
