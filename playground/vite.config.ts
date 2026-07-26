import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Pinned to 5173 explicitly so later milestones can rely on a stable, known port.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
  },
})
