import type { Plan } from '../types'
import { occursOn } from '../store/selectors'
import { addDays, parseIso, todayIso } from '../date'

/**
 * Web ↔ Android 桥接层。
 * 纯浏览器环境自动优雅降级：触感静默、导出走 Blob 下载、导入走 file input、
 * 提醒仅把配置镜像到 localStorage 并静默忽略（不报错、不影响保存）。
 */

export interface AndroidBridge {
  haptic: (type: 'light' | 'medium' | 'success') => void
  setSystemBarTheme: (isDark: boolean) => void
  exportJson: (filename: string, json: string) => void
  importJson: () => void
  runtime: () => string
  version: () => string
  /** 原生闹钟提醒：triggerAtMillis 为本地时区 UTC 毫秒时间戳 */
  scheduleReminder: (id: string, title: string, triggerAtMillis: number) => void
  cancelReminder: (id: string) => void
  /** 权限诊断：返回 JSON 字符串 {"notifications":bool,"exactAlarm":bool,"sdk":int} */
  getReminderPermissionStatus?: () => string
  /** 跳系统通知设置页 */
  openNotificationSettings?: () => void
  /** 跳系统精确闹钟设置页 */
  openExactAlarmSettings?: () => void
  /** 3 秒后弹出一条真实系统测试通知 */
  sendTestReminder?: () => void
}

declare global {
  interface Window {
    AndroidBridge?: AndroidBridge
    __plannerImportResult?: (payload: string) => void
    __handleAndroidBack?: () => boolean
  }
}

export function bridge(): AndroidBridge | undefined {
  return typeof window !== 'undefined' ? window.AndroidBridge : undefined
}

export function isShell(): boolean {
  return Boolean(bridge())
}

export function runtimeLabel(): string {
  const b = bridge()
  if (!b) return 'Web Browser'
  try {
    return `Android WebView Shell · ${b.version?.() ?? '2.1'}`
  } catch {
    return 'Android WebView Shell'
  }
}

/** 触感：仅套壳内生效，浏览器静默 */
export function haptic(type: 'light' | 'medium' | 'success' = 'light'): void {
  try {
    bridge()?.haptic(type)
  } catch {
    /* 忽略：浏览器无振动 API 时不影响交互 */
  }
}

export function syncSystemBar(isDark: boolean): void {
  try {
    bridge()?.setSystemBarTheme(isDark)
  } catch {
    /* 忽略 */
  }
}

/* ------------------------------------------------------------------ 文件备份 */

/** 导出 JSON：优先 SAF，浏览器退回 Blob 下载 */
export function exportJsonFile(filename: string, json: string): void {
  const b = bridge()
  if (b) {
    try {
      b.exportJson(filename, json)
      return
    } catch {
      /* 落到浏览器方案 */
    }
  }
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

/** 导入 JSON：套壳内唤起 SAF 选择器，浏览器用 file input */
export function pickImportJson(): Promise<string | null> {
  const b = bridge()
  if (b) {
    return new Promise<string | null>((resolve) => {
      let settled = false
      window.__plannerImportResult = (payload: string) => {
        settled = true
        window.__plannerImportResult = undefined
        resolve(payload && payload.length > 0 ? payload : null)
      }
      try {
        b.importJson()
      } catch {
        resolve(null)
      }
      // SAF 被取消时原生侧会回调空串；这里再兜一层超时，避免 Promise 永久挂起
      setTimeout(() => {
        if (!settled) {
          window.__plannerImportResult = undefined
          resolve(null)
        }
      }, 120000)
    })
  }
  return new Promise<string | null>((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'application/json,.json'
    input.onchange = () => {
      const file = input.files?.[0]
      if (!file) return resolve(null)
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result ?? ''))
      reader.onerror = () => resolve(null)
      reader.readAsText(file)
    }
    input.click()
  })
}

/* ------------------------------------------------------------------ 提醒桥接 */

const REMINDER_MIRROR_KEY = 'planner.reminders'

interface ReminderMirror {
  id: string
  title: string
  triggerAtMillis: number
}

function readMirror(): Record<string, ReminderMirror> {
  try {
    const raw = localStorage.getItem(REMINDER_MIRROR_KEY)
    return raw ? (JSON.parse(raw) as Record<string, ReminderMirror>) : {}
  } catch {
    return {}
  }
}

function writeMirror(next: Record<string, ReminderMirror>): void {
  try {
    localStorage.setItem(REMINDER_MIRROR_KEY, JSON.stringify(next))
  } catch {
    /* 隐私模式下写不进去也不影响主流程 */
  }
}

/**
 * 下一次提醒触发时间（本地时区毫秒时间戳）：
 * 从今天（或 startDate）向后找第一个排期日，取该日 startTime（全天计划按 09:00）减去提前量；
 * 若算出的时刻已经过去，则跳过本次排期、继续找下一个排期日。找不到返回 null。
 */
export function reminderTriggerMillis(plan: Plan): number | null {
  if (!plan.reminderEnabled) return null
  const today = todayIso()
  const offset = Math.max(0, plan.reminderOffsetMinutes ?? 0)
  let cursor = plan.startDate > today ? plan.startDate : today
  for (let i = 0; i < 60; i++) {
    if (plan.endDate && cursor > plan.endDate) return null
    if (occursOn(plan, cursor)) {
      const [h, m] = (plan.isAllDay ? '09:00' : plan.startTime ?? '09:00').split(':').map(Number)
      const d = parseIso(cursor)
      d.setHours(h || 0, m || 0, 0, 0)
      const trigger = d.getTime() - offset * 60000
      if (trigger > Date.now() + 1000) return trigger
    }
    cursor = addDays(cursor, 1)
  }
  return null
}

/** 写入 / 覆盖一条提醒；浏览器环境只写 localStorage 镜像，静默降级 */
export function scheduleReminder(plan: Plan): void {
  const trigger = reminderTriggerMillis(plan)
  if (trigger === null) {
    cancelReminder(plan.id)
    return
  }
  const mirror = readMirror()
  mirror[plan.id] = { id: plan.id, title: plan.title, triggerAtMillis: trigger }
  writeMirror(mirror)
  try {
    bridge()?.scheduleReminder(plan.id, plan.title, trigger)
  } catch {
    /* 浏览器或旧版套壳：静默降级，配置仍保存在计划本身 */
  }
}

export function cancelReminder(planId: string): void {
  const mirror = readMirror()
  if (mirror[planId]) {
    delete mirror[planId]
    writeMirror(mirror)
  }
  try {
    bridge()?.cancelReminder(planId)
  } catch {
    /* 忽略 */
  }
}

/** 设置页「运行环境」可展示的提醒配置条数（浏览器侧镜像） */
export function scheduledReminderCount(): number {
  return Object.keys(readMirror()).length
}

/* ------------------------------------------------------------------ 提醒权限诊断 */

export interface ReminderPermissionStatus {
  notifications: boolean
  exactAlarm: boolean
}

/** 读取原生通知 / 精确闹钟权限状态；浏览器或旧版套壳返回 null */
export function reminderPermissionStatus(): ReminderPermissionStatus | null {
  const b = bridge()
  if (!b?.getReminderPermissionStatus) return null
  try {
    const raw = b.getReminderPermissionStatus()
    const parsed = JSON.parse(raw) as Partial<ReminderPermissionStatus>
    return { notifications: Boolean(parsed.notifications), exactAlarm: Boolean(parsed.exactAlarm) }
  } catch {
    return null
  }
}

/** 跳转系统应用通知设置；浏览器返回 false */
export function openNotificationSettings(): boolean {
  const b = bridge()
  if (!b?.openNotificationSettings) return false
  try {
    b.openNotificationSettings()
    return true
  } catch {
    return false
  }
}

/** 跳转系统精确闹钟设置；浏览器返回 false */
export function openExactAlarmSettings(): boolean {
  const b = bridge()
  if (!b?.openExactAlarmSettings) return false
  try {
    b.openExactAlarmSettings()
    return true
  } catch {
    return false
  }
}

/** 3 秒后弹出一条真实系统测试通知；浏览器返回 false */
export function sendTestReminder(): boolean {
  const b = bridge()
  if (!b?.sendTestReminder) return false
  try {
    b.sendTestReminder()
    return true
  } catch {
    return false
  }
}

/** 安卓物理/手势返回：由前端决定是否消费 */
export function installBackHandler(handler: () => boolean): () => void {
  window.__handleAndroidBack = handler
  return () => {
    if (window.__handleAndroidBack === handler) window.__handleAndroidBack = undefined
  }
}

/** 安全区：原生注入 CSS 变量，Web 端用 env() 兜底 */
export function applySafeArea(topPx: number, bottomPx: number): void {
  const root = document.documentElement
  root.style.setProperty('--safe-area-top', `${topPx}px`)
  root.style.setProperty('--safe-area-bottom', `${bottomPx}px`)
}
