import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// The dev server is the app's only origin. Everything under /api is proxied
// server-side to java-backend, so the browser never makes a cross-origin
// request and there is no CORS configuration anywhere in this project.
//
// API_PROXY_TARGET is set to http://java-backend:8080 by docker-compose (service
// name on the compose network). The localhost default covers running `npm run
// dev` directly on the host against a published backend port.
const proxyTarget = process.env.API_PROXY_TARGET ?? 'http://localhost:8080'

export default defineConfig({
  plugins: [react()],
  server: {
    // 0.0.0.0, so the container's published port is reachable from other devices
    // on the LAN (iPhone/iPad Safari) and not just from inside the container.
    host: true,
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        target: proxyTarget,
        changeOrigin: true,
      },
    },
    watch: {
      // Bind mounts from Windows into a Linux container do not deliver inotify
      // events; without polling, edits on the host never trigger HMR.
      usePolling: true,
      interval: 300,
    },
  },
  preview: {
    host: true,
    port: 5173,
  },
})
