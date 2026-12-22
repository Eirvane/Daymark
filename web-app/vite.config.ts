import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

/**
 * 相对 base（'./'）：构建产物可直接放在 assets/www 下由 WebViewAssetLoader
 * 以 https://appassets.androidplatform.net/assets/ 提供服务，不需要改动路径。
 *
 * V2 追加 vendor 拆分（manualChunks）：
 * - vendor-react / vendor-dexie / vendor-color / vendor 各自独立缓存，
 *   业务代码迭代时不必让用户重新下载整包依赖。
 */
export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    target: 'es2020',
    cssCodeSplit: false,
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          if (!id.includes('node_modules')) return undefined
          if (id.includes('@material/material-color-utilities')) return 'vendor-color'
          if (id.includes('dexie')) return 'vendor-dexie'
          if (id.includes('react') || id.includes('scheduler')) return 'vendor-react'
          return 'vendor'
        },
      },
    },
  },
  server: { host: true, port: 5190 },
})
