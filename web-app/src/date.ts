/**
 * 本地时区日期工具。
 * 铁律：禁止 `new Date('YYYY-MM-DD')`（会被解析为 UTC 午夜，跨时区错一天）。
 * 所有日期键一律用本地年月日拼出的 'YYYY-MM-DD' 字符串。
 */

const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`)

export function isoOf(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export function parseIso(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number)
  if (!y || !m || !d) return new Date()
  return new Date(y, m - 1, d, 0, 0, 0, 0)
}

export function todayIso(): string {
  return isoOf(new Date())
}

export function addDays(iso: string, days: number): string {
  const d = parseIso(iso)
  d.setDate(d.getDate() + days)
  return isoOf(d)
}

export function addMonths(iso: string, months: number): string {
  const d = parseIso(iso)
  const day = d.getDate()
  d.setDate(1)
  d.setMonth(d.getMonth() + months)
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
  d.setDate(Math.min(day, last))
  return isoOf(d)
}

export function addYears(iso: string, years: number): string {
  return addMonths(iso, years * 12)
}

export function diffDays(from: string, to: string): number {
  const a = parseIso(from).getTime()
  const b = parseIso(to).getTime()
  return Math.round((b - a) / 86400000)
}

/** ISO 星期：1=周一 … 7=周日 */
export function isoWeekday(iso: string): number {
  const wd = parseIso(iso).getDay()
  return wd === 0 ? 7 : wd
}

export function startOfWeek(iso: string, weekStart: 1 | 7 = 1): string {
  const wd = isoWeekday(iso)
  const offset = weekStart === 1 ? wd - 1 : wd === 7 ? 0 : wd
  return addDays(iso, -offset)
}

export function weekDays(iso: string, weekStart: 1 | 7 = 1): string[] {
  const start = startOfWeek(iso, weekStart)
  return Array.from({ length: 7 }, (_, i) => addDays(start, i))
}

export function monthGrid(year: number, month: number, weekStart: 1 | 7 = 1): string[] {
  const first = `${year}-${pad(month)}-01`
  const gridStart = startOfWeek(first, weekStart)
  return Array.from({ length: 42 }, (_, i) => addDays(gridStart, i))
}

export function yearOf(iso: string): number {
  return parseIso(iso).getFullYear()
}

export function monthOf(iso: string): number {
  return parseIso(iso).getMonth() + 1
}

export function dayOf(iso: string): number {
  return parseIso(iso).getDate()
}

const WEEKDAY_CN = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
const WEEKDAY_SHORT = ['日', '一', '二', '三', '四', '五', '六']

export function weekdayCn(iso: string): string {
  return WEEKDAY_CN[parseIso(iso).getDay()]
}

export function weekdayShort(iso: string): string {
  return WEEKDAY_SHORT[parseIso(iso).getDay()]
}

export function mdLabel(iso: string): string {
  const d = parseIso(iso)
  return `${d.getMonth() + 1} 月 ${d.getDate()} 日`
}

export function ymdLabel(iso: string): string {
  const d = parseIso(iso)
  return `${d.getFullYear()} 年 ${d.getMonth() + 1} 月 ${d.getDate()} 日`
}

export function monthTitle(year: number, month: number): string {
  return `${year} 年 ${month} 月`
}

export function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number)
  if (Number.isNaN(h)) return 9 * 60
  return Math.min(Math.max(h, 0), 23) * 60 + Math.min(Math.max(m || 0, 0), 59)
}

export function hhmmOf(minutes: number): string {
  const m = Math.max(0, Math.min(minutes, 24 * 60 - 1))
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`
}

export function durationLabel(start: string, end: string): string {
  const d = Math.max(0, minutesOf(end) - minutesOf(start))
  if (d >= 60) {
    const h = Math.floor(d / 60)
    const m = d % 60
    return m > 0 ? `${h} 小时 ${m} 分` : `${h} 小时`
  }
  return `${d} 分钟`
}

export function daysLeft(endIso?: string): number {
  if (!endIso) return 0
  return diffDays(todayIso(), endIso)
}

/** 当前时刻（分钟），仅用于日历当前时间线 */
export function nowMinutes(): number {
  const d = new Date()
  return d.getHours() * 60 + d.getMinutes()
}

/** 本地时间戳，形如 2026-12-14 22:30（不使用 toISOString 以免 UTC 偏移） */
export function localStamp(): string {
  const d = new Date()
  return `${isoOf(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function percent(value: number, digits = 1): string {
  return `${(value * 100).toFixed(digits)}%`
}
