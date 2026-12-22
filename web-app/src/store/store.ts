import { useSyncExternalStore } from 'react'
import type { AppData, Plan, PlannerSettings } from '../types'
import { newId } from '../types'
import {
  clearAll,
  db,
  defaultSettings,
  ensureSeed,
  exportPayload,
  loadAll,
  replaceAll,
  reseed,
  saveSettings,
  validateBackup,
  withIndex,
} from '../db/db'
import { localStamp, todayIso } from '../date'
import { haptic, cancelReminder, scheduleReminder } from '../bridge/android'
import { writeThemeMirror } from '../theme/theme'

/**
 * 单一数据源：内存快照只由 loadAll() / 写后重读生成。
 * 任何写操作先落 IndexedDB 再刷新快照，UI 永远看到库里真实的样子。
 */

let snapshot: AppData | null = null
let undoSnapshot: AppData | null = null
let ready = false
const listeners = new Set<() => void>()

function emit(): void {
  listeners.forEach((fn) => fn())
}

function setData(next: AppData): void {
  snapshot = next
  emit()
}

export function subscribe(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function getSnapshot(): AppData | null {
  return snapshot
}

export function isReady(): boolean {
  return ready
}

export function useAppData(): AppData | null {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

export async function bootstrap(): Promise<void> {
  await ensureSeed()
  const data = await loadAll()
  setData(data)
  ready = true
  emit()
  // 启动自动同步：把仍开启提醒且未归档的计划重新登记到系统闹钟，
  // 保证重启 App / 隔天打开后「最近一次排期」的提醒仍然存在
  for (const plan of data.plans) {
    if (plan.reminderEnabled && !plan.archived) scheduleReminder(plan)
  }
}

async function refresh(): Promise<void> {
  setData(await loadAll())
}

function rememberUndo(data: AppData | null): void {
  undoSnapshot = data
    ? ({
        plans: structuredClone(data.plans),
        checkIns: structuredClone(data.checkIns),
        settings: structuredClone(data.settings),
        checkInMap: new Map(data.checkInMap),
      } as AppData)
    : null
}

export function canUndo(): boolean {
  return undoSnapshot !== null
}

/** 只回滚数据层（plans / checkIns）并保留当前设置，避免把主题误撤回 */
export async function undo(): Promise<boolean> {
  if (!undoSnapshot) return false
  const prev = undoSnapshot
  undoSnapshot = null
  const currentSettings = snapshot?.settings ?? defaultSettings()
  await replaceAll({ ...prev, settings: currentSettings })
  setData(await loadAll())
  return true
}

/* --------------------------------------------------------------- 打卡 */

/**
 * 唯一打卡方式：点圆圈整项完成 / 再点撤销。
 * 写入 CheckInLog（id = `${planId}_${date}`），同时同步原生提醒：完成后取消当天剩余闹钟由原生按 id 覆盖。
 */
export async function togglePlan(planId: string, date: string): Promise<void> {
  const data = snapshot
  if (!data) return
  const plan = data.plans.find((item) => item.id === planId)
  if (!plan) return
  const existing = data.checkInMap.get(`${planId}_${date}`)
  rememberUndo(data)
  const id = `${planId}_${date}`
  if (existing?.completed) {
    if (data.settings.haptics) haptic('light')
    await db.checkIns.delete(id)
  } else {
    if (data.settings.haptics) haptic('success')
    await db.checkIns.put({
      id,
      planId,
      date,
      completed: true,
      completedAt: localStamp(),
    })
    if (plan.reminderEnabled) scheduleReminder(plan)
  }
  await refresh()
}

/* --------------------------------------------------------------- 计划增删改 */

/** 新建/编辑共用草稿：id 为空即新建 */
export type PlanDraft = Omit<Plan, 'id' | 'createdAt'> & { id?: string }

export async function savePlan(draft: PlanDraft): Promise<Plan> {
  const data = snapshot
  rememberUndo(data)
  const existing = draft.id ? data?.plans.find((item) => item.id === draft.id) : undefined
  const plan: Plan = {
    ...draft,
    id: draft.id ?? newId('p'),
    title: draft.title.trim(),
    intervalDays: draft.repeatType === 'interval' ? Math.max(1, Math.round(draft.intervalDays ?? 1)) : undefined,
    daysOfWeek: draft.repeatType === 'weekly' ? Array.from(new Set(draft.daysOfWeek ?? [])).sort((a, b) => a - b) : undefined,
    endDate: draft.repeatType === 'once' ? undefined : draft.endDate || undefined,
    startTime: draft.isAllDay ? undefined : draft.startTime || undefined,
    endTime: draft.isAllDay ? undefined : draft.endTime || undefined,
    reminderOffsetMinutes: draft.reminderEnabled ? (draft.reminderOffsetMinutes ?? 0) : undefined,
    createdAt: existing?.createdAt ?? todayIso(),
  }
  await db.plans.put(plan)
  // 提醒桥接：开启则按最近一次排期写入闹钟，关闭则取消
  if (plan.reminderEnabled) scheduleReminder(plan)
  else cancelReminder(plan.id)
  await refresh()
  return plan
}

export async function deletePlan(planId: string): Promise<void> {
  const data = snapshot
  rememberUndo(data)
  const plan = data?.plans.find((item) => item.id === planId)
  await db.transaction('rw', db.plans, db.checkIns, async () => {
    await db.plans.delete(planId)
    await db.checkIns.where('planId').equals(planId).delete()
  })
  if (plan && data?.settings.haptics) haptic('medium')
  cancelReminder(planId)
  await refresh()
}

/**
 * 顺延到次日：
 * - 单次计划：直接改 startDate 并把打卡记录迁到新日期；
 * - 重复计划：给当天加 exDate（跳过这一次），另建一条同标题的单次计划放到目标日期。
 */
export async function postponePlanDay(planId: string, from: string, to: string): Promise<void> {
  const data = snapshot
  if (!data) return
  const plan = data.plans.find((item) => item.id === planId)
  if (!plan) return
  rememberUndo(data)
  const logId = `${planId}_${from}`
  if (plan.repeatType === 'once') {
    await db.plans.put({ ...plan, startDate: to })
    await db.checkIns.delete(logId)
    await refresh()
    if (plan.reminderEnabled) scheduleReminder({ ...plan, startDate: to })
    return
  }
  const exDates = Array.from(new Set([...(plan.exDates ?? []), from]))
  await db.plans.put({ ...plan, exDates })
  await db.checkIns.delete(logId)
  // 顺延生成的单次副本继承原计划的提醒配置，并立即为副本预约闹钟；
  // 原计划因跳过了当天排期，也需要按新的 exDates 重算下一次提醒
  const moved: Plan = {
    ...plan,
    id: newId('p'),
    startDate: to,
    endDate: undefined,
    repeatType: 'once',
    intervalDays: undefined,
    daysOfWeek: undefined,
    exDates: [],
    reminderEnabled: plan.reminderEnabled,
    reminderOffsetMinutes: plan.reminderEnabled ? plan.reminderOffsetMinutes : undefined,
    createdAt: todayIso(),
  }
  await db.plans.put(moved)
  await refresh()
  if (moved.reminderEnabled) scheduleReminder(moved)
  if (plan.reminderEnabled) scheduleReminder({ ...plan, exDates })
}

/* --------------------------------------------------------------- 设置 */

export async function updateSettings(patch: Partial<PlannerSettings>): Promise<void> {
  const data = snapshot
  if (!data) return
  const settings = { ...data.settings, ...patch }
  await saveSettings(settings)
  writeThemeMirror(settings)
  setData({ ...data, settings })
}

/* --------------------------------------------------------------- 数据备份 */

export function exportJson(): string {
  const data = snapshot
  if (!data) return '{}'
  return JSON.stringify(exportPayload(data), null, 2)
}

export async function importJson(text: string): Promise<{ ok: boolean; message: string }> {
  try {
    const parsed: unknown = JSON.parse(text)
    const validated = validateBackup(parsed)
    if (!validated) return { ok: false, message: '文件结构不合法：缺少必要的计划或打卡数据' }
    await replaceAll(validated)
    setData(await loadAll())
    writeThemeMirror(validated.settings)
    applySettings()
    return { ok: true, message: `导入完成：${validated.plans.length} 个计划 · ${validated.checkIns.length} 条打卡` }
  } catch (error) {
    return { ok: false, message: `解析失败：${(error as Error).message}` }
  }
}

export async function loadDemoData(): Promise<void> {
  // 保留用户当前的外观与偏好（主题模式、配色、高对比度、触感、每周起始日等），只替换计划与打卡
  const keepSettings = snapshot?.settings
  const seed = await reseed(keepSettings)
  setData(seed)
  if (keepSettings) {
    writeThemeMirror(keepSettings)
    applySettings()
  }
}

export async function wipeAll(): Promise<void> {
  const empty = await clearAll()
  setData(withIndex({ plans: [], checkIns: [], settings: empty.settings }))
}

export function dataCounts(): { plans: number; checkIns: number } {
  const data = snapshot
  if (!data) return { plans: 0, checkIns: 0 }
  return { plans: data.plans.length, checkIns: data.checkIns.length }
}

/** 设置变更后立刻应用与主题无关的根属性（reduceMotion） */
export function applySettings(): void {
  const data = snapshot
  if (!data) return
  document.documentElement.dataset.reduceMotion = String(data.settings.reduceMotion)
}

export { defaultSettings }
