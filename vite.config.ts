/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  // Tauri dev가 이 포트를 바라본다 (src-tauri/tauri.conf.json의 devUrl)
  server: {
    port: 5173,
    strictPort: true,
    // 개발용: 브라우저 CORS를 피해 로컬 미꾸라지 대시보드로 프록시.
    // 기본은 로컬 8282. 원격 개발(SSH 터널 등)은 MUD_TARGET 환경변수로 포트 지정.
    proxy: {
      '/mud': {
        // 실사용자 기본값은 로컬 대시보드(8282). 원격 개발은 MUD_TARGET로 터널 포트 지정.
        // eslint-disable-next-line no-undef -- vite.config는 Node 컨텍스트에서 실행됨
        target: (globalThis as { process?: { env: Record<string, string> } }).process?.env.MUD_TARGET ?? 'http://127.0.0.1:8282',
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/mud/, ''),
      },
    },
  },
  clearScreen: false,
  test: {
    environment: 'node', // scoring은 순수 로직 — DOM 불필요
    include: ['src/**/*.test.ts'],
  },
})
