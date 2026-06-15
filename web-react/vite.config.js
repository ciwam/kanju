import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    port: 3000,
    proxy: {
      '/api': {
        target: 'http://localhost:28088',
        changeOrigin: true
      }
    }
  },
  build: {
    chunkSizeWarningLimit: 600
  }
})
