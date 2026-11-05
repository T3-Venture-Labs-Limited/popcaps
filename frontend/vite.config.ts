import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The caption preview (JASSUB) runs libass in a threaded WebAssembly worker, which needs a
// cross-origin isolated page; the API sends the same headers in production.
const isolation = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' }

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: { outDir: '../src/popcaps/web', emptyOutDir: true, chunkSizeWarningLimit: 1200 },
  server: { port: 5173, headers: isolation, proxy: { '/api': 'http://127.0.0.1:8000' } },
  preview: { headers: isolation },
  optimizeDeps: { exclude: ['jassub'] },
})
