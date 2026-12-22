/**
 * 数据模型（V2 极简版）：
 * 全站只有一种「计划」Plan —— 任务与日程已合并，不再区分。
 * CheckInLog 依然是所有进度 / 热力图 / 统计的唯一事实来源。
 */

export type RepeatType = 'once' | 'interval' | 'weekly'

export interface Plan {
  id: string
  title: string
  /** 首次（或唯一一次）日期 YYYY-MM-DD */
  startDate: string
  /** 可选结束日期：重复计划填写后自动成为「长期计划」，进入概览进度区 */
  endDate?: string
  /** true = 全天 / 不限时间，归入日历顶部全天区；false = 时间轴上按 startTime/endTime 渲染 */
  isAllDay: boolean
  /** HH:mm，仅 isAllDay=false 时存在 */
  startTime?: string
  /** HH:mm，可选：留空表示只填了开始时间点 */
  endTime?: string
  repeatType: RepeatType
  /** repeatType='interval'：每隔 N 天一次（1 即每天） */
  intervalDays?: number
  /** repeatType='weekly'：1=周一 … 7=周日 */
  daysOfWeek?: number[]
  reminderEnabled: boolean
  /** 提前量（分钟）：0=准时 / 1 / 5 / 10 / 30 / 1440=提前 1 天 */
  reminderOffsetMinutes?: number
  /** 例外日期：被「顺延」跳过的那些天 */
  exDates?: string[]
  archived?: boolean
  createdAt: string
}

/** 打卡日志：id 固定为 `${planId}_${date}`，每条计划每天最多一条 */
export interface CheckInLog {
  id: string
  planId: string
  date: string
  completed: boolean
  completedAt?: string
}

export interface PlannerSettings {
  themeMode: 'system' | 'light' | 'dark'
  seedHex: string
  reduceMotion: boolean
  haptics: boolean
  weekStart: 1 | 7
  contrastLevel: 0 | 0.5 | 1
  /** 新建计划打开「提醒」开关时预选的提前量（分钟），默认 5 */
  defaultReminderOffsetMinutes: number
  /** 日历月视图 / 周（日）视图是否显示「每日习惯」（每 1 天重复的计划），默认关闭 */
  showDailyHabitsInCalendar: boolean
}

export interface AppData {
  plans: Plan[]
  checkIns: CheckInLog[]
  settings: PlannerSettings
  /** 快照内预建的 `${planId}_${date}` → 日志 索引，让 checkInOn 为 O(1)（不落库） */
  checkInMap: Map<string, CheckInLog>
}

export const REMINDER_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 0, label: '准时提醒' },
  { value: 1, label: '提前 1 分钟' },
  { value: 5, label: '提前 5 分钟' },
  { value: 10, label: '提前 10 分钟' },
  { value: 30, label: '提前 30 分钟' },
  { value: 1440, label: '提前 1 天' },
]

export const WEEKDAY_NAMES = ['一', '二', '三', '四', '五', '六', '日']

export function reminderLabel(minutes: number | undefined): string {
  return REMINDER_OPTIONS.find((item) => item.value === (minutes ?? 0))?.label ?? '准时提醒'
}

/** 计划行的极简微标：仅在重复或开启提醒时返回内容 */
export function planBadges(plan: Plan): { repeat?: string; reminder?: boolean } {
  const repeat =
    plan.repeatType === 'once'
      ? undefined
      : plan.repeatType === 'interval'
        ? (plan.intervalDays ?? 1) <= 1
          ? '每天'
          : `每 ${plan.intervalDays ?? 1} 天`
        : (() => {
            const days = (plan.daysOfWeek ?? []).slice().sort((a, b) => a - b)
            if (days.length === 7) return '每天'
            return `每周${days.map((d) => WEEKDAY_NAMES[d - 1] ?? '').join('')}`
          })()
  return { repeat, reminder: plan.reminderEnabled }
}

export function newId(prefix = ''): string {
  const rand = Math.random().toString(36).slice(2, 8)
  return `${prefix}${Date.now().toString(36)}${rand}`
}

/* ------------------------------------------------------------------ 旧版（v1）类型：仅迁移与导入兼容使用 */

export interface LegacyRepeatRule {
  type: 'once' | 'daily' | 'weekdays' | 'custom_days'
  daysOfWeek?: number[]
  startDate: string
  endDate?: string
}

export interface LegacyTask {
  id: string
  title: string
  goalId?: string
  keyResultId?: string
  category?: string
  startTime?: string
  endTime?: string
  repeatRule: LegacyRepeatRule
  targetCount?: number
  unit?: string
  archived?: boolean
  exDates?: string[]
  createdAt?: string
}

export interface LegacyEvent {
  id: string
  title: string
  calendarType?: string
  date: string
  isAllDay: boolean
  startTime?: string
  endTime?: string
  note?: string
}

export interface LegacyCheckIn {
  id?: string
  taskId?: string
  planId?: string
  date: string
  currentCount?: number
  targetCount?: number
  completed: boolean
  completedAt?: string
}

export interface LegacyBackup {
  version?: number
  plans?: Plan[]
  checkIns?: LegacyCheckIn[]
  tasks?: LegacyTask[]
  events?: LegacyEvent[]
  groups?: unknown[]
  goals?: unknown[]
  krs?: unknown[]
  settings?: Partial<PlannerSettings> & Record<string, unknown>
}

/** v1 Task / Event → v2 Plan（迁移与旧备份导入共用） */
export function legacyTaskToPlan(task: LegacyTask): Plan {
  const rule = task.repeatRule ?? { type: 'once', startDate: task.createdAt ?? '2026-01-01' }
  let repeatType: RepeatType = 'once'
  let intervalDays: number | undefined
  let daysOfWeek: number[] | undefined
  if (rule.type === 'daily') {
    repeatType = 'interval'
    intervalDays = 1
  } else if (rule.type === 'weekdays') {
    repeatType = 'weekly'
    daysOfWeek = [1, 2, 3, 4, 5]
  } else if (rule.type === 'custom_days') {
    repeatType = 'weekly'
    daysOfWeek = rule.daysOfWeek ?? []
  }
  return {
    id: task.id,
    title: task.title,
    startDate: rule.startDate,
    endDate: rule.endDate,
    isAllDay: !task.startTime,
    startTime: task.startTime,
    endTime: task.startTime ? task.endTime : undefined,
    repeatType,
    intervalDays,
    daysOfWeek,
    reminderEnabled: false,
    exDates: task.exDates,
    archived: task.archived,
    createdAt: task.createdAt ?? rule.startDate,
  }
}

export function legacyEventToPlan(event: LegacyEvent): Plan {
  return {
    id: event.id,
    title: event.title,
    startDate: event.date,
    isAllDay: event.isAllDay || !event.startTime,
    startTime: event.isAllDay ? undefined : event.startTime,
    endTime: event.isAllDay ? undefined : event.endTime,
    repeatType: 'once',
    reminderEnabled: false,
    createdAt: event.date,
  }
}

export function legacyCheckInToLog(log: LegacyCheckIn, now: string): CheckInLog {
  const planId = log.planId ?? log.taskId ?? ''
  const date = log.date
  const done = Boolean(log.completed)
  return {
    id: `${planId}_${date}`,
    planId,
    date,
    completed: done,
    completedAt: log.completedAt ?? (done ? now : undefined),
  }
}
