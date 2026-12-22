import type { AppData, CheckInLog, Plan } from '../types'
import { addDays, diffDays, isoWeekday, minutesOf, startOfWeek, todayIso } from '../date'

/**
 * 纯函数派生层：所有 KPI、进度、热力图、周统计都只能从这里取数。
 * 打卡事实来源永远是 CheckInLog；checkInOn 走 AppData.checkInMap 为 O(1)。
 */

export const clamp01 = (v: number): number => Math.min(1, Math.max(0, v))

/* ------------------------------------------------------------ 排期规则 */

export function occursOn(plan: Plan, date: string): boolean {
  if (plan.archived) return false
  if (date < plan.startDate) return false
  if (plan.endDate && date > plan.endDate) return false
  if (plan.exDates?.includes(date)) return false
  if (plan.repeatType === 'once') return date === plan.startDate
  if (plan.repeatType === 'interval') {
    const n = Math.max(1, plan.intervalDays ?? 1)
    const diff = diffDays(plan.startDate, date)
    return diff >= 0 && diff % n === 0
  }
  return (plan.daysOfWeek ?? []).includes(isoWeekday(date))
}

export function occurrencesBetween(plan: Plan, from: string, to: string): number {
  if (to < from) return 0
  let n = 0
  for (let d = from; d <= to; d = addDays(d, 1)) {
    if (occursOn(plan, d)) n++
    if (diffDays(from, d) > 366 * 3) break
  }
  return n
}

/**
 * 日常习惯：每 1 天重复的计划（无论是否填写结束日期）。
 * 月/周视图默认隐藏的对象；旧版「晚间复盘」因带结束日期曾被漏判，这里按「每 1 天」统一识别。
 */
export function isDailyHabit(plan: Plan): boolean {
  return plan.repeatType === 'interval' && (plan.intervalDays ?? 1) === 1
}

/** 长期计划：重复计划且填写了结束日期（进入概览长期进度区） */
export function isLongTerm(plan: Plan): boolean {
  return plan.repeatType !== 'once' && Boolean(plan.startDate) && Boolean(plan.endDate)
}

/* ------------------------------------------------------------ 打卡查询 */

export function checkInOn(data: AppData, planId: string, date: string): CheckInLog | undefined {
  return data.checkInMap.get(`${planId}_${date}`)
}

export interface PlanInstance {
  plan: Plan
  date: string
  log?: CheckInLog
  done: boolean
}

export function instanceOf(data: AppData, plan: Plan, date: string): PlanInstance {
  const log = checkInOn(data, plan.id, date)
  return { plan, date, log, done: Boolean(log?.completed) }
}

/** 当天全部计划：有时间点的按开始时间升序，全天/不限时间的排在最后 */
export function plansOn(data: AppData, date: string): PlanInstance[] {
  return data.plans
    .filter((plan) => occursOn(plan, date))
    .map((plan) => instanceOf(data, plan, date))
    .sort((a, b) => {
      const aTimed = a.plan.isAllDay ? 1 : 0
      const bTimed = b.plan.isAllDay ? 1 : 0
      if (aTimed !== bTimed) return aTimed - bTimed
      const byTime = (a.plan.startTime ?? '').localeCompare(b.plan.startTime ?? '')
      if (byTime !== 0) return byTime
      return a.plan.title.localeCompare(b.plan.title, 'zh-CN')
    })
}

export function dayStats(data: AppData, date: string): { done: number; total: number } {
  const list = plansOn(data, date)
  let done = 0
  for (const item of list) if (item.done) done++
  return { done, total: list.length }
}

/* ------------------------------------------------------------ 概览：三状态方块 */

export interface TodayStatus {
  total: number
  active: number
  pending: number
}

/**
 * - total   今日计划总数
 * - active  当前时刻正在进行（时间窗覆盖 now 且尚未打卡）
 * - pending 今日尚未打卡数
 */
export function todayStatus(data: AppData, date: string, nowMin: number): TodayStatus {
  const list = plansOn(data, date)
  let active = 0
  let pending = 0
  for (const item of list) {
    if (item.done) continue
    pending++
    if (!item.plan.isAllDay && item.plan.startTime) {
      const start = minutesOf(item.plan.startTime)
      const end = item.plan.endTime ? minutesOf(item.plan.endTime) : start + 30
      if (nowMin >= start && nowMin < end) active++
    }
  }
  return { total: list.length, active, pending }
}

/* ------------------------------------------------------------ 概览：即时焦点 */

export type FocusState = 'overdue' | 'active' | 'next'

export interface FocusItem {
  plan: Plan
  date: string
  done: boolean
  state: FocusState
  /** 仅 next：距离开始还有多少分钟 */
  minutesUntil?: number
}

export function timeRangeLabel(plan: Plan): string {
  if (plan.isAllDay || !plan.startTime) return '全天'
  return plan.endTime ? `${plan.startTime} - ${plan.endTime}` : `${plan.startTime} 起`
}

/**
 * 今日即时焦点（严格最多 3 条，只取有时间点的非全天计划）：
 * 1) 已超时未完成：仅取最早超时（结束时刻最早）的 1 条；
 * 2) 当前正在进行：取 1 条；
 * 3) 接下来即将开始：存在进行中任务时只取 1 条，否则取 2 条；
 * 不强行凑数 —— 没有超时计划时，最多只展示其余 2 条。
 */
export function focusPlans(data: AppData, date: string, nowMin: number): FocusItem[] {
  const list = plansOn(data, date).filter((item) => !item.plan.isAllDay && item.plan.startTime)
  const overdue: Array<{ plan: Plan; end: number }> = []
  const active: Array<{ plan: Plan; start: number }> = []
  const upcoming: Array<{ plan: Plan; start: number }> = []

  for (const item of list) {
    if (item.done) continue
    const start = minutesOf(item.plan.startTime!)
    const end = item.plan.endTime ? minutesOf(item.plan.endTime) : start + 30
    if (end <= start) {
      // 异常时间（结束早于开始）按单点处理，避免永远判为超时
      if (nowMin < start) upcoming.push({ plan: item.plan, start })
      continue
    }
    if (nowMin >= end) {
      overdue.push({ plan: item.plan, end })
    } else if (nowMin >= start) {
      active.push({ plan: item.plan, start })
    } else {
      upcoming.push({ plan: item.plan, start })
    }
  }

  overdue.sort((a, b) => a.end - b.end || (a.plan.startTime ?? '').localeCompare(b.plan.startTime ?? ''))
  active.sort((a, b) => a.start - b.start || a.plan.title.localeCompare(b.plan.title, 'zh-CN'))
  upcoming.sort((a, b) => a.start - b.start || a.plan.title.localeCompare(b.plan.title, 'zh-CN'))

  const picked: FocusItem[] = []
  const firstOverdue = overdue[0]
  if (firstOverdue) {
    picked.push({ plan: firstOverdue.plan, date, done: false, state: 'overdue' })
  }
  const firstActive = active[0]
  if (firstActive) {
    picked.push({ plan: firstActive.plan, date, done: false, state: 'active' })
  }
  const nextCount = firstActive ? 1 : 2
  for (const { plan, start } of upcoming.slice(0, nextCount)) {
    picked.push({
      plan,
      date,
      done: false,
      state: 'next',
      minutesUntil: Math.max(0, start - nowMin),
    })
  }
  return picked
}

/* ------------------------------------------------------------ 概览：周统计 */

export interface WeekStats {
  due: number
  done: number
}

/** 本周应打卡（整周排期次数）与本週已打卡（本周内已完成日志条数） */
export function weekStats(data: AppData, date: string, weekStart: 1 | 7): WeekStats {
  const start = startOfWeek(date, weekStart)
  const end = addDays(start, 6)
  let due = 0
  let done = 0
  for (let d = start; d <= end; d = addDays(d, 1)) {
    for (const plan of data.plans) {
      if (occursOn(plan, d)) due++
    }
    done += data.checkIns.filter((log) => log.date === d && log.completed).length
  }
  return { due, done }
}

/* ------------------------------------------------------------ 概览：长期计划进度 */

export interface LongTermProgress {
  plan: Plan
  done: number
  total: number
  ratio: number
  occursToday: boolean
}

/**
 * 进度 = 周期内已完成次数 ÷ 周期内总应排期次数。
 * 排序：今天有排期的置顶，其后按截止时间升序补位。
 */
export function longTermProgress(data: AppData, today: string): LongTermProgress[] {
  const doneByPlan = new Map<string, number>()
  for (const log of data.checkIns) {
    if (!log.completed) continue
    doneByPlan.set(log.planId, (doneByPlan.get(log.planId) ?? 0) + 1)
  }
  return data.plans
    .filter((plan) => isLongTerm(plan) && !plan.archived)
    .map((plan) => {
      const total = occurrencesBetween(plan, plan.startDate, plan.endDate!)
      const done = Math.min(total, doneByPlan.get(plan.id) ?? 0)
      return {
        plan,
        done,
        total,
        ratio: total > 0 ? clamp01(done / total) : 0,
        occursToday: occursOn(plan, today),
      }
    })
    .sort((a, b) => {
      if (a.occursToday !== b.occursToday) return a.occursToday ? -1 : 1
      const byEnd = (a.plan.endDate ?? '').localeCompare(b.plan.endDate ?? '')
      if (byEnd !== 0) return byEnd
      return a.plan.title.localeCompare(b.plan.title, 'zh-CN')
    })
}

/* ------------------------------------------------------------ 概览：百分比热力图 */

export type HeatLevel = 0 | 1 | 2 | 3 | 4

export interface PercentCell {
  date: string
  done: number
  total: number
  pct: number
  level: HeatLevel
  future: boolean
}

/** 当日完成率 → 5 档：0% 无高亮；1–39% 档 1；40–79% 档 2；80–99% 档 3；100% 档 4 */
export function percentLevel(done: number, total: number): HeatLevel {
  if (total <= 0 || done <= 0) return 0
  const pct = done / total
  if (pct >= 1) return 4
  if (pct >= 0.8) return 3
  if (pct >= 0.4) return 2
  return 1
}

export function heatLevelOf(data: AppData, date: string, today = todayIso()): PercentCell {
  const future = date > today
  const stats = future ? { done: 0, total: 0 } : dayStats(data, date)
  const pct = stats.total > 0 ? stats.done / stats.total : 0
  return {
    date,
    done: stats.done,
    total: stats.total,
    pct,
    level: future ? 0 : percentLevel(stats.done, stats.total),
    future,
  }
}

/**
 * 近 N 周百分比热力图。
 * 返回 columns[col][row]：列 = 周；行 0..6 按 settings.weekStart 顺序排列（周一…日 或 周日…六）。
 */
export function percentHeatmap(data: AppData, weeks: number, weekStart: 1 | 7, today = todayIso()): PercentCell[][] {
  const weekStartDate = startOfWeek(today, weekStart)
  const end = addDays(weekStartDate, 6)
  const first = addDays(end, -(weeks * 7 - 1))
  const columns: PercentCell[][] = []
  for (let col = 0; col < weeks; col++) {
    const cells: PercentCell[] = []
    for (let row = 0; row < 7; row++) {
      const date = addDays(first, col * 7 + row)
      cells.push(heatLevelOf(data, date, today))
    }
    columns.push(cells)
  }
  return columns
}

/* ------------------------------------------------------------ 概览：本周日历条四态 */

export type DayMark = 'complete' | 'missed' | 'today' | 'future' | 'none'

export interface WeekStripCell {
  date: string
  done: number
  total: number
  mark: DayMark
}

/** 四态：已完成→绿圈对勾；已过去未完成→红叉（全站唯一允许出现红叉处）；今天→空心圆；未来/无计划→极淡空心圆/留白 */
export function weekStrip(data: AppData, days: string[], today = todayIso()): WeekStripCell[] {
  return days.map((date) => {
    const { done, total } = dayStats(data, date)
    let mark: DayMark
    if (date > today) mark = 'future'
    else if (date === today) mark = 'today'
    else if (total > 0 && done >= total) mark = 'complete'
    else if (total > 0) mark = 'missed'
    else mark = 'none'
    return { date, done, total, mark }
  })
}

/* ------------------------------------------------------------ 其他 */

/** 连续打卡天数：今天已打卡从今天起算，否则从昨天起算；以「当天至少完成过一项」为准 */
export function streakDays(data: AppData, today = todayIso()): number {
  const done = new Set<string>()
  for (const log of data.checkIns) if (log.completed) done.add(log.date)
  let cursor = today
  if (!done.has(cursor)) cursor = addDays(cursor, -1)
  let n = 0
  while (done.has(cursor) && n < 3660) {
    n++
    cursor = addDays(cursor, -1)
  }
  return n
}

/* ------------------------------------------------------------ 日历：月视图格子 */

export interface MonthCell {
  date: string
  entries: PlanInstance[]
  total: number
  done: number
  allDone: boolean
}

export function monthCells(data: AppData, dates: string[], showHabits: boolean): MonthCell[] {
  return dates.map((date) => {
    const all = plansOn(data, date)
    const entries = showHabits ? all : all.filter((item) => !isDailyHabit(item.plan))
    const done = entries.filter((item) => item.done).length
    return {
      date,
      entries,
      total: entries.length,
      done,
      allDone: entries.length > 0 && done === entries.length,
    }
  })
}
