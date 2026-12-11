import { Routes, Route } from 'react-router-dom'
import { Shell } from './components/layout/Shell'
import { Dashboard } from './pages/Dashboard'
import { SignalsPage } from './pages/SignalsPage'
import { CrisesPage } from './pages/CrisesPage'
import { ResourcesPage } from './pages/ResourcesPage'
import { TracePage } from './pages/TracePage'
import { ComparePage } from './pages/ComparePage'
import { SettingsPage } from './pages/SettingsPage'
import { ConsolePage } from './pages/ConsolePage'

function App() {
  return (
    <Routes>
      <Route path="/console" element={<ConsolePage />} />
      <Route path="*" element={<Shell><LegacyRoutes /></Shell>} />
    </Routes>
  )
}

function LegacyRoutes() {
  return (
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/signals" element={<SignalsPage />} />
        <Route path="/crises" element={<CrisesPage />} />
        <Route path="/resources" element={<ResourcesPage />} />
        <Route path="/trace" element={<TracePage />} />
        <Route path="/compare" element={<ComparePage />} />
        <Route path="/settings" element={<SettingsPage />} />
      </Routes>
  )
}

export default App
