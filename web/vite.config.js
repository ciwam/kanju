import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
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
