import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The Rust API runs separately in dev; proxying /api keeps the client's fetch
// calls origin-relative so the exact same code works against the production
// build, where the Rust server serves this bundle itself.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // src/players.ts imports players.csv from outside this folder.
    fs: { allow: ['.', '../backend/data'] },
    proxy: {
      '/api': {
        target: process.env.TOK_API_URL ?? 'http://localhost:8080',
        changeOrigin: true,
        // The live draft talks over a WebSocket at /api/draft/ws.
        ws: true,
      },
    },
  },
})
