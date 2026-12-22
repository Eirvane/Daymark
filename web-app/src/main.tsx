import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { SnackbarProvider } from './components/ui'
import { bootstrap } from './store/store'
import { applyTheme, readInitialTheme } from './theme/theme'
import './styles/global.css'
import './styles/app.css'

/**
 * 首帧主题：在 React 挂载前按 localStorage 镜像（themeMode / seedHex / contrastLevel）
 * + 系统深浅色同步写入唯一 style 标签，避免启动首帧闪白或颜色跳变。
 */
try {
  const initial = readInitialTheme()
  applyTheme(initial.seedHex, initial.dark, initial.contrast)
} catch {
  /* 主题库异常时保留 color.css 里的静态兜底值 */
}

const container = document.getElementById('root')
if (!container) throw new Error('#root not found')

createRoot(container).render(
  <StrictMode>
    <SnackbarProvider>
      <App />
    </SnackbarProvider>
  </StrictMode>,
)

// 数据初始化放在首帧渲染之后：IndexedDB 打开/播种可能耗时，先让骨架可见。
void bootstrap()
