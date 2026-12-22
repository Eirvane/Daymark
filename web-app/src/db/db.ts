import Dexie, { type Table } from 'dexie'
import type {
  AppData,
  CheckInLog,
  LegacyBackup,
  LegacyEvent,
  LegacyTask,
  PlannerSettings,
  Plan,
} from '../types'
import {
  REMINDER_OPTIONS,
  legacyCheckInToLog,
  legacyEventToPlan,
  legacyTaskToPlan,
} from '../types'
import { ACCENT_SEEDS } from '../theme/theme'
import { addDays, isoWeekday, localStamp, startOfWeek, todayIso } from '../date'

/**
 * 唯一本地库 PlannerExpressiveDB。
 * version(1)：旧版 6 表（groups/goals/krs/tasks/events/checkIns）。
 * version(2)：极简两表 plans + checkIns；upgrade 时把旧 tasks / events 迁移成 plans，
 *             旧打卡日志转成 {planId,date,completed}，旧目标三表随 null 一并移除。
 */
class PlannerDB extends Dexie {
  plans!: Table<Plan, string>
  checkIns!: Table<CheckInLog, string>
  settings!: Table<PlannerSettings & { id: string }, string>

  constructor() {
    super('PlannerExpressiveDB')
    this.version(1).stores({
      groups: 'id, order, name',
      goals: 'id, groupId, status, updatedAt',
      krs: 'id, goalId',
      tasks: 'id, goalId, category, archived',
      checkIns: 'id, taskId, date, completed, [taskId+date]',
      events: 'id, date, calendarType',
      settings: 'id',
    })
    this.version(2)
      .stores({
        // null = 删除旧表（目标 / 目标组 / KR / 旧任务 / 旧日程）
        groups: null,
        goals: null,
        krs: null,
        tasks: null,
        events: null,
        plans: 'id, startDate, repeatType, archived',
        checkIns: 'id, planId, date, completed, [planId+date]',
        settings: 'id',
      })
      .upgrade(async (tx) => {
        const now = localStamp()
        const tasks = (await tx.table('tasks').toArray()) as LegacyTask[]
        const events = (await tx.table('events').toArray()) as LegacyEvent[]
        const plans: Plan[] = [
          ...tasks.map(legacyTaskToPlan),
          ...events.map(legacyEventToPlan),
        ]
        if (plans.length) await tx.table('plans').bulkPut(plans)

        const oldLogs = await tx.table('checkIns').toArray()
        const logs = oldLogs
          .map((row) => legacyCheckInToLog(row as Parameters<typeof legacyCheckInToLog>[0], now))
          .filter((log) => log.planId && log.date)
        await tx.table('checkIns').clear()
        if (logs.length) await tx.table('checkIns').bulkPut(logs)
      })
  }
}

export const db = new PlannerDB()

export const defaultSettings = (): PlannerSettings => ({
  themeMode: 'system',
  seedHex: ACCENT_SEEDS[0],
  reduceMotion: false,
  haptics: true,
  weekStart: 1,
  contrastLevel: 0,
  defaultReminderOffsetMinutes: 5,
  showDailyHabitsInCalendar: false,
})

/** 给任意 AppData 补上 O(1) 打卡索引，避免各处手写 */
export function withIndex(data: Omit<AppData, 'checkInMap'>): AppData {
  const map = new Map<string, CheckInLog>()
  for (const log of data.checkIns) map.set(`${log.planId}_${log.date}`, log)
  return { ...data, checkInMap: map }
}

/* ------------------------------------------------------------------ seed */

const KEY_SETTINGS = 'app'
const clampWeekday = (day: number): number => ((day - 1 + 7) % 7) + 1
const shiftWeekday = (weekday: number, offset: number): number => clampWeekday(weekday + offset)

/**
 * 精简演示数据（100% 自洽，所有统计都从 checkIns 派生）：
 * - 5 个日常习惯（每 N 天，无结束日期 → 无限期）
 * - 5 条带起止日期的长期计划：3 条今天有排期、2 条今天无排期（验证「今日置顶 + 顺排补位」）
 * - 若干单次特殊计划（今天 / 未来 / 过去），验证月、周视图的主次与完成态
 * - 打卡历史按「当日完成率」分 5 档生成，确保热力图 5 档色阶与本周四态都有样本
 */
export function buildSeed(): AppData {
  const today = todayIso()
  const wd = isoWeekday(today) // 1..7

  const plan = (
    id: string,
    title: string,
    startDate: string,
    opts: Partial<Plan> & Pick<Plan, 'repeatType'>,
  ): Plan => ({
    id,
    title,
    startDate,
    isAllDay: true,
    reminderEnabled: false,
    createdAt: startDate,
    ...opts,
  })

  /* ---- 5 个日常习惯（无限期 → 不进入长期计划进度区） ---- */
  const habits: Plan[] = [
    plan('h_stretch', '晨间拉伸', addDays(today, -40), {
      isAllDay: false,
      startTime: '07:00',
      endTime: '07:10',
      repeatType: 'interval',
      intervalDays: 1,
      reminderEnabled: true,
      reminderOffsetMinutes: 0,
    }),
    plan('h_words', '背单词', addDays(today, -40), {
      isAllDay: false,
      startTime: '07:30',
      endTime: '08:00',
      repeatType: 'interval',
      intervalDays: 1,
    }),
    plan('h_read', '阅读 30 分钟', addDays(today, -40), {
      isAllDay: false,
      startTime: '21:00',
      endTime: '21:30',
      repeatType: 'interval',
      intervalDays: 1,
      reminderEnabled: true,
      reminderOffsetMinutes: 5,
    }),
    plan('h_expense', '记录每日开销', addDays(today, -40), {
      repeatType: 'interval',
      intervalDays: 1,
    }),
    plan('h_water', '喝够 8 杯水', addDays(today, -40), {
      repeatType: 'interval',
      intervalDays: 1,
    }),
  ]

  /* ---- 5 条长期计划：规则相对「今天」的星期几构造，保证两种排序场景恒成立 ---- */
  const longTerm: Plan[] = [
    plan('l_run', '晨跑 3 公里', addDays(today, -21), {
      endDate: addDays(today, 60),
      isAllDay: false,
      startTime: '06:45',
      endTime: '07:20',
      repeatType: 'weekly',
      // 今天 +1 与 +3 天 → 今天没有排期
      daysOfWeek: [shiftWeekday(wd, 1), shiftWeekday(wd, 3)],
    }),
    plan('l_jp', '日语听力', addDays(today, -14), {
      endDate: addDays(today, 45),
      isAllDay: false,
      startTime: '09:30',
      endTime: '10:15',
      repeatType: 'weekly',
      // 今天与今天 +2 天 → 今天有排期
      daysOfWeek: [wd, shiftWeekday(wd, 2)],
      reminderEnabled: true,
      reminderOffsetMinutes: 10,
    }),
    plan('l_review', '晚间复盘', addDays(today, -20), {
      endDate: addDays(today, 30),
      isAllDay: false,
      startTime: '22:00',
      endTime: '22:15',
      repeatType: 'interval',
      intervalDays: 1,
      daysOfWeek: undefined,
    }),
    plan('l_strength', '隔天力量训练', addDays(today, -20), {
      endDate: addDays(today, 40),
      isAllDay: false,
      startTime: '18:30',
      endTime: '19:10',
      repeatType: 'interval',
      intervalDays: 2,
    }),
    plan('l_bill', '每周整理账单', addDays(today, -19), {
      endDate: addDays(today, 90),
      repeatType: 'interval',
      intervalDays: 3,
    }),
  ]

  /* ---- 单次特殊计划：今天若干 + 未来 + 过去 ---- */
  const once: Plan[] = [
    plan('s_reading', '早读 · 英语精读', today, {
      isAllDay: false,
      startTime: '08:00',
      endTime: '08:40',
      repeatType: 'once',
    }),
    plan('s_meeting', '项目评审会', today, {
      isAllDay: false,
      startTime: '14:00',
      endTime: '15:30',
      repeatType: 'once',
    }),
    plan('s_dentist', '预约牙医', today, { repeatType: 'once' }),
    plan('s_desk', '整理书桌', today, {
      isAllDay: false,
      startTime: '19:30',
      endTime: '20:00',
      repeatType: 'once',
    }),
    plan('s_walk', '晚间散步', today, {
      isAllDay: false,
      startTime: '22:30',
      endTime: '22:45',
      repeatType: 'once',
    }),
    plan('s_report', '写周报提纲', addDays(today, 1), {
      isAllDay: false,
      startTime: '09:00',
      endTime: '10:00',
      repeatType: 'once',
    }),
    plan('s_seminar', '小组讨论', addDays(today, 2), {
      isAllDay: false,
      startTime: '15:00',
      endTime: '16:00',
      repeatType: 'once',
    }),
    plan('s_party', '朋友聚餐', addDays(today, 2), {
      isAllDay: false,
      startTime: '18:00',
      endTime: '20:00',
      repeatType: 'once',
    }),
    plan('s_bookclub', '读书会分享', addDays(today, 3), {
      isAllDay: false,
      startTime: '20:00',
      endTime: '21:00',
      repeatType: 'once',
    }),
    plan('s_rent', '交房租', addDays(today, 5), { repeatType: 'once' }),
    plan('s_checkup', '年度体检', addDays(today, 7), {
      isAllDay: false,
      startTime: '08:30',
      endTime: '10:00',
      repeatType: 'once',
    }),
    plan('s_photo', '整理旧照片', addDays(today, -2), {
      isAllDay: false,
      startTime: '20:00',
      endTime: '20:30',
      repeatType: 'once',
    }),
    plan('s_utility', '缴纳水电费', addDays(today, -4), { repeatType: 'once' }),
  ]

  const plans: Plan[] = [...habits, ...longTerm, ...once]
  const checkIns = buildSeedCheckIns(plans, today)

  return withIndex({
    plans,
    checkIns,
    settings: defaultSettings(),
  })
}

function hash(seed: string): number {
  let h = 2166136261
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return Math.abs(h)
}

/** 与 selectors.occursOn 独立的最小排期判定：seed 期不依赖派生层，避免循环引用 */
function seedOccurs(plan: Plan, date: string): boolean {
  if (date < plan.startDate) return false
  if (plan.endDate && date > plan.endDate) return false
  if (plan.exDates?.includes(date)) return false
  if (plan.repeatType === 'once') return date === plan.startDate
  if (plan.repeatType === 'interval') {
    const n = Math.max(1, plan.intervalDays ?? 1)
    const [sy, sm, sd] = plan.startDate.split('-').map(Number)
    const [dy, dm, dd] = date.split('-').map(Number)
    const diff = Math.round((Date.UTC(dy, dm - 1, dd) - Date.UTC(sy, sm - 1, sd)) / 86400000)
    return diff >= 0 && diff % n === 0
  }
  return (plan.daysOfWeek ?? []).includes(isoWeekday(date))
}

function buildSeedCheckIns(plans: Plan[], today: string): CheckInLog[] {
  const logs: CheckInLog[] = []
  const log = (plan: Plan, date: string, completedAt: string): void => {
    logs.push({
      id: `${plan.id}_${date}`,
      planId: plan.id,
      date,
      completed: true,
      completedAt: `${date} ${completedAt}`,
    })
  }

  // 今天：只完成早间三项，留下「进行中 / 已超时 / 下一项」给焦点区展示
  const doneToday = new Set(['h_stretch', 'h_words', 's_reading'])
  for (const plan of plans) {
    if (!seedOccurs(plan, today)) continue
    if (doneToday.has(plan.id)) log(plan, today, '20:30')
  }

  // 昨天 100% 完成（本周日历条的绿圈对勾样本）
  const yesterday = addDays(today, -1)
  for (const plan of plans) if (seedOccurs(plan, yesterday)) log(plan, yesterday, '21:40')

  // 过去 120 天：按「当日目标完成率」分 5 档，任选 k 项完成
  // 本周内的更早日期（前天及以前）固定为约 60% 完成 → 保证本周日历条出现「红叉（已过去未完成）」样本
  const thisWeekStart = startOfWeek(today, 1)
  for (let back = 2; back <= 120; back++) {
    const date = addDays(today, -back)
    const dayPlans = plans.filter((plan) => seedOccurs(plan, date))
    if (dayPlans.length === 0) continue
    const roll = hash(`rate:${date}`) % 100
    // 18% 全空 / 20% 约 35% / 20% 约 65% / 20% 约 90% / 22% 全清
    let ratio = roll < 18 ? 0 : roll < 38 ? 0.35 : roll < 58 ? 0.65 : roll < 78 ? 0.9 : 1
    if (back >= 2 && date >= thisWeekStart) ratio = 0.6
    const k = Math.round(dayPlans.length * ratio)
    // 用 hash 排序做确定性的「完成哪几项」
    const picked = dayPlans
      .slice()
      .sort((a, b) => hash(`${a.id}:${date}`) - hash(`${b.id}:${date}`))
      .slice(0, k)
    for (const plan of picked) log(plan, date, '21:00')
  }

  return logs
}

/* --------------------------------------------------------------- 读写封装 */

export async function loadAll(): Promise<AppData> {
  const [plans, checkIns, settingsRow] = await Promise.all([
    db.plans.toArray(),
    db.checkIns.toArray(),
    db.settings.get(KEY_SETTINGS),
  ])
  const settings: PlannerSettings = settingsRow
    ? { ...defaultSettings(), ...stripId(settingsRow) }
    : defaultSettings()
  return withIndex({ plans, checkIns, settings })
}

function stripId(row: PlannerSettings & { id: string }): PlannerSettings {
  const { id: _id, ...rest } = row
  return rest
}

export async function saveSettings(settings: PlannerSettings): Promise<void> {
  await db.settings.put({ ...settings, id: KEY_SETTINGS })
}

/**
 * 首次启动或「加载演示数据」时重置。
 * 传入 keepSettings 时（用户手动加载演示数据）保留用户当前的主题、配色与各类偏好，
 * 仅重置 plans / checkIns；首次启动不传则使用默认设置。
 */
export async function reseed(keepSettings?: PlannerSettings): Promise<AppData> {
  const seed = buildSeed()
  const settings = keepSettings ?? seed.settings
  await db.transaction('rw', [db.plans, db.checkIns, db.settings], async () => {
    await Promise.all([db.plans.clear(), db.checkIns.clear()])
    await db.plans.bulkAdd(seed.plans)
    await db.checkIns.bulkAdd(seed.checkIns)
    await db.settings.put({ ...settings, id: KEY_SETTINGS })
  })
  return withIndex({ plans: seed.plans, checkIns: seed.checkIns, settings })
}

export async function clearAll(): Promise<AppData> {
  await db.transaction('rw', [db.plans, db.checkIns, db.settings], async () => {
    await Promise.all([db.plans.clear(), db.checkIns.clear(), db.settings.clear()])
  })
  const empty: AppData = withIndex({
    plans: [],
    checkIns: [],
    settings: defaultSettings(),
  })
  await db.settings.put({ ...empty.settings, id: KEY_SETTINGS })
  return empty
}

/** 覆盖导入：整库替换 */
export async function replaceAll(data: AppData): Promise<AppData> {
  await db.transaction('rw', [db.plans, db.checkIns, db.settings], async () => {
    await Promise.all([db.plans.clear(), db.checkIns.clear()])
    await db.plans.bulkAdd(data.plans)
    await db.checkIns.bulkAdd(data.checkIns)
    await db.settings.put({ ...data.settings, id: KEY_SETTINGS })
  })
  return withIndex({ plans: data.plans, checkIns: data.checkIns, settings: data.settings })
}

/** 校验并归一化备份 JSON（同时支持 v2 plans 与 v1 tasks/events 旧备份） */
export function validateBackup(raw: unknown): AppData | null {
  if (!raw || typeof raw !== 'object') return null
  const data = raw as LegacyBackup
  const now = todayIso()
  let plans: Plan[]
  let logs: CheckInLog[]

  if (Array.isArray(data.plans)) {
    if (data.plans.some((item) => !item || typeof item.id !== 'string')) return null
    plans = data.plans.map(normalizePlan)
  } else if (Array.isArray(data.tasks) || Array.isArray(data.events)) {
    const tasks = Array.isArray(data.tasks) ? data.tasks : []
    const events = Array.isArray(data.events) ? data.events : []
    plans = [...tasks.map(legacyTaskToPlan), ...events.map(legacyEventToPlan)]
  } else {
    return null
  }

  if (!Array.isArray(data.checkIns)) return null
  if (data.checkIns.some((item) => !item || typeof item.date !== 'string')) return null
  logs = data.checkIns
    .map((row) => legacyCheckInToLog(row, now))
    .filter((row) => row.planId)

  // 只保留仍存在计划的日志，避免孤儿记录污染统计
  const alive = new Set(plans.map((item) => item.id))
  logs = logs.filter((row) => alive.has(row.planId))

  if (!data.settings || typeof data.settings !== 'object') return null
  return withIndex({
    plans,
    checkIns: logs,
    settings: { ...defaultSettings(), ...sanitizeSettings(data.settings) },
  })
}

function sanitizeSettings(raw: Partial<PlannerSettings> & Record<string, unknown>): PlannerSettings {
  const base = defaultSettings()
  const offsets = REMINDER_OPTIONS.map((item) => item.value)
  return {
    themeMode: raw.themeMode === 'light' || raw.themeMode === 'dark' ? raw.themeMode : 'system',
    seedHex: typeof raw.seedHex === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.seedHex) ? raw.seedHex.toUpperCase() : base.seedHex,
    reduceMotion: Boolean(raw.reduceMotion),
    haptics: raw.haptics === undefined ? base.haptics : Boolean(raw.haptics),
    weekStart: raw.weekStart === 7 ? 7 : 1,
    contrastLevel: raw.contrastLevel === 1 || raw.contrastLevel === 0.5 ? raw.contrastLevel : 0,
    defaultReminderOffsetMinutes:
      typeof raw.defaultReminderOffsetMinutes === 'number' && offsets.includes(raw.defaultReminderOffsetMinutes)
        ? raw.defaultReminderOffsetMinutes
        : base.defaultReminderOffsetMinutes,
    showDailyHabitsInCalendar:
      raw.showDailyHabitsInCalendar === undefined ? base.showDailyHabitsInCalendar : Boolean(raw.showDailyHabitsInCalendar),
  }
}

function normalizePlan(plan: Plan): Plan {
  const repeatType = plan.repeatType === 'interval' || plan.repeatType === 'weekly' ? plan.repeatType : 'once'
  return {
    ...plan,
    id: String(plan.id),
    title: String(plan.title ?? ''),
    startDate: plan.startDate || plan.createdAt || todayIso(),
    repeatType,
    isAllDay: Boolean(plan.isAllDay),
    intervalDays: repeatType === 'interval' ? Math.max(1, Number(plan.intervalDays) || 1) : undefined,
    daysOfWeek: repeatType === 'weekly' ? (plan.daysOfWeek ?? []).filter((d) => d >= 1 && d <= 7) : undefined,
    reminderEnabled: Boolean(plan.reminderEnabled),
    reminderOffsetMinutes: plan.reminderEnabled ? Number(plan.reminderOffsetMinutes) || 0 : undefined,
    createdAt: plan.createdAt || plan.startDate || todayIso(),
  }
}

/** 兼容别名：store 导入时统一走 validateBackup */
export const normalizeBackup = validateBackup

export function exportPayload(data: AppData): { app: string; version: number; exportedAt: string; plans: Plan[]; checkIns: CheckInLog[]; settings: PlannerSettings } {
  return {
    app: 'planner-expressive',
    version: 2,
    exportedAt: localStamp(),
    plans: data.plans,
    checkIns: data.checkIns,
    settings: data.settings,
  }
}

export async function ensureSeed(): Promise<void> {
  const count = await db.plans.count()
  if (count === 0) await reseed()
}
