import { Routes, Route, Navigate } from 'react-router-dom'
import { ConsolePage } from './pages/ConsolePage'
import { ReportPage } from './pages/ReportPage'

/** One console plus the after-action report (spec 11.9). The old Compare page is gone. */
function App() {
  return (
    <Routes>
      <Route path="/console" element={<ConsolePage />} />
      <Route path="/report" element={<ReportPage />} />
      <Route path="/compare" element={<Navigate to="/report" replace />} />
      <Route path="*" element={<Navigate to="/console" replace />} />
    </Routes>
  )
}

export default App
