import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'

// ADR-005. In dev the browser talks to one origin and Vite forwards /api and /ws to the
// orchestrator, so there is no CORS and routes no longer fall back to straight lines.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const target = env.ORCHESTRATOR_PROXY_TARGET || 'http://127.0.0.1:8000'
  return {
  plugins: [react()],
  server: {
    proxy: {
      '/api': { target, changeOrigin: true },
      '/ws': { target, ws: true, changeOrigin: true },
    },
  },
  base: './',        // CRITICAL — relative paths for Capacitor WebView
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'maplibre', test: /node_modules[\/]maplibre-gl/ },
            { name: 'charts', test: /node_modules[\/](recharts|d3-|victory-vendor)/ },
            { name: 'motion', test: /node_modules[\/]framer-motion/ },
          ],
        },
      },
    },
  },
}
})
