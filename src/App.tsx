import { Routes, Route, Navigate, Link } from 'react-router-dom'
import { ComparePage } from './pages/ComparePage'
import { ConsolePage } from './pages/ConsolePage'

/** One console. Compare stays reachable at /compare until the after-action report replaces it (T-35). */
function App() {
  return (
    <Routes>
      <Route path="/console" element={<ConsolePage />} />
      <Route
        path="/compare"
        element={(
          <div className="flex h-[100dvh] flex-col bg-[#080808]">
            <Link to="/console" className="px-4 py-2 text-xs text-amber-400 hover:underline">Back to the console</Link>
            <div className="min-h-0 flex-1"><ComparePage /></div>
          </div>
        )}
      />
      <Route path="*" element={<Navigate to="/console" replace />} />
    </Routes>
  )
}

export default App
