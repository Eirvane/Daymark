import { useEffect, useMemo, useState } from 'react'
import type { AppData, Plan } from './types'
import { AdaptiveShell } from './layouts/AdaptiveShell'
import { closeTopSheet, useSnackbar } from './components/ui'
import { PlanFormSheet } from './components/forms'
import { OverviewPage } from './pages/OverviewPage'
import { TasksPage } from './pages/TasksPage'
import { CalendarPage } from './pages/CalendarPage'
import { SettingsPage } from './pages/SettingsPage'
import { PAGE_PATHS, navigate, resetScrollTop, resolveDateParam, useRoute } from './router/router'
import { applyTheme, prefersDark, writeThemeMirror } from './theme/theme'
import { applySettings, updateSettings, useAppData } from './store/store'
import { installBackHandler, syncSystemBar } from './bridge/android'
import { dayStats } from './store/selectors'
import { mdLabel, todayIso, weekdayCn } from './date'

const THEME_ICON: Record<string, string> = {
  system: 'contrast',
  light: 'light_mode',
  dark: 'dark_mode',
}

type PlanFormState = { open: boolean; editing: Plan | null; date?: string; start?: string }

export function App() {
  const data = useAppData()
  const route = useRoute()
  const snackbar = useSnackbar()
  const [planForm, setPlanForm] = useState<PlanFormState>({ open: false, editing: null })
  const [exitHint, setExitHint] = useState(false)
  const [systemDark, setSystemDark] = useState(() => prefersDark())
  const [clockTick, setClockTick] = useState(0)

  // 系统主题变化：仅在「跟随系统」时影响渲染
  useEffect(() => {
    const query = window.matchMedia('(prefers-color-scheme: dark)')
    const handler = () => setSystemDark(query.matches)
    query.addEventListener('change', handler)
    return () => query.removeEventListener('change', handler)
  }, [])

  // 整分钟节拍：保证跨分钟时概览（以及副标题）的状态判定自动重算
  useEffect(() => {
    let interval = 0
    const delay = 60000 - (Date.now() % 60000)
    const timeout = window.setTimeout(() => {
      setClockTick((n) => n + 1)
      interval = window.setInterval(() => setClockTick((n) => n + 1), 60000)
    }, delay + 20)
    return () => {
      window.clearTimeout(timeout)
      window.clearInterval(interval)
    }
  }, [])

  const seedHex = data?.settings.seedHex
  const contrastLevel = data?.settings.contrastLevel
  const reduceMotion = data?.settings.reduceMotion
  const themeMode = data?.settings.themeMode
  const dark = themeMode === 'dark' || (themeMode !== 'light' && systemDark)

  // 主题应用：只依赖与主题相关的标量，打卡等数据变化不会触发重写主题
  useEffect(() => {
    if (!seedHex) return
    applyTheme(seedHex, dark, contrastLevel ?? 0)
    document.documentElement.dataset.reduceMotion = String(Boolean(reduceMotion))
    syncSystemBar(dark)
  }, [seedHex, contrastLevel, reduceMotion, dark])

  // 首次拿到数据时把设置镜像进 localStorage，供下次启动首帧预读
  useEffect(() => {
    if (!data) return
    writeThemeMirror(data.settings)
  }, [data?.settings.themeMode, data?.settings.seedHex, data?.settings.contrastLevel])

  useEffect(() => {
    applySettings()
  }, [reduceMotion])

  // 切页强制回顶
  useEffect(() => {
    resetScrollTop()
  }, [route.page])

  // 安卓返回键：先关浮层，再回概览，顶层概览交给原生做「双击退出」
  useEffect(() => {
    const dispose = installBackHandler(() => {
      if (closeTopSheet()) return true
      if (route.page !== 'overview') {
        navigate(PAGE_PATHS.overview)
        return true
      }
      if (!exitHint) {
        setExitHint(true)
        snackbar.show({ message: '再按一次返回键退出计划表', duration: 2000 })
        window.setTimeout(() => setExitHint(false), 2000)
        return true
      }
      return false
    })
    return dispose
  }, [route.page, exitHint, snackbar])

  const openPlan = (options: { editing?: Plan | null; date?: string; start?: string } = {}) => {
    setPlanForm({ open: true, editing: options.editing ?? null, date: options.date, start: options.start })
  }

  const chrome = useMemo(() => buildChrome(data, route, clockTick), [data, route, clockTick])

  if (!data) {
    return (
      <div className="boot" role="status">
        <span className="md-body-medium dim">正在载入 Daymark…</span>
      </div>
    )
  }

  return (
    <>
      <AdaptiveShell
        route={route}
        title={chrome.title}
        subtitle={chrome.subtitle}
        onThemeToggle={() => {
          const order: Array<'system' | 'light' | 'dark'> = ['light', 'dark', 'system']
          const next = order[(order.indexOf(data.settings.themeMode) + 1) % order.length]
          void updateSettings({ themeMode: next })
        }}
        themeIcon={THEME_ICON[data.settings.themeMode] ?? 'contrast'}
        themeLabel={data.settings.themeMode === 'light' ? '浅色' : data.settings.themeMode === 'dark' ? '深色' : '跟随系统'}
        onNewPlan={() => openPlan({ date: todayIso() })}
      >
        {route.page === 'overview' ? <OverviewPage data={data} onOpenPlan={openPlan} /> : null}
        {route.page === 'tasks' ? <TasksPage data={data} onOpenPlan={openPlan} /> : null}
        {route.page === 'calendar' ? <CalendarPage data={data} onOpenPlan={openPlan} /> : null}
        {route.page === 'settings' ? <SettingsPage data={data} /> : null}
      </AdaptiveShell>

      <PlanFormSheet
        open={planForm.open}
        onClose={() => setPlanForm({ open: false, editing: null })}
        editing={planForm.editing}
        defaultDate={planForm.date}
        defaultStart={planForm.start}
      />
    </>
  )
}

/** 顶栏标题与副标题：全部由 URL 参数 + 当前时刻实时计算，切日期立即同步 */
function buildChrome(data: AppData | null, route: ReturnType<typeof useRoute>, _tick: number): { title: string; subtitle: string } {
  if (!data) return { title: 'Daymark', subtitle: '' }
  const today = todayIso()
  switch (route.page) {
    case 'tasks': {
      const date = resolveDateParam(route.params.get('date'), today)
      const stats = dayStats(data, date)
      return {
        title: '今日任务',
        subtitle: `${mdLabel(date)} ${weekdayCn(date)} · 完成 ${stats.done}/${stats.total} · 待办 ${Math.max(0, stats.total - stats.done)}`,
      }
    }
    case 'calendar': {
      const stats = dayStats(data, today)
      return {
        title: '日历',
        subtitle: `${mdLabel(today)} ${weekdayCn(today)} · 今日 ${stats.total} 项计划`,
      }
    }
    case 'settings':
      return {
        title: '设置与数据',
        subtitle: '外观、偏好、提醒与数据备份',
      }
    default:
      // 概览页的问候语、副标题与实时时钟由 OverviewPage 顶部 Header 自行渲染
      return { title: '概览', subtitle: '' }
  }
}
