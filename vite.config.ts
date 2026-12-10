import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'

export default defineConfig({
  plugins: [react()],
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
})
