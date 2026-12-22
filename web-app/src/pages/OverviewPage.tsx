import { useEffect, useMemo, useRef, useState } from 'react'
import type { AppData, Plan } from '../types'
import { Bar, Button, Check, Icon, Ring, Sheet, useCompact, useSnackbar } from '../components/ui'
import { PercentHeatmap } from '../components/charts'
import type { OpenPlan } from '../components/forms'
import {
  dayStats,
  focusPlans,
  longTermProgress,
  percentHeatmap,
  streakDays,
  timeRangeLabel,
  todayStatus,
  weekStats,
  weekStrip,
  type FocusItem,
  type LongTermProgress,
} from '../store/selectors'
import { togglePlan, undo } from '../store/store'
import { navigate, path } from '../router/router'
import { mdLabel, todayIso, weekdayCn, weekDays } from '../date'

const pad = (n: number): string => (n < 10 ? `0${n}` : `${n}`)

/** 勾选后卡片淡出右移 + 收拢高度的时长（毫秒）；动画结束后才真正落库 */
const EXIT_MS = 300

function greetingOf(hour: number): string {
  if (hour < 6) return '夜深了'
  if (hour < 11) return '早上好'
  if (hour < 14) return '中午好'
  if (hour < 18) return '下午好'
  return '晚上好'
}

/** 整分钟自动刷新：不显示秒，只在 :00 后触发一次状态重算 */
function useMinuteClock(): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    let interval = 0
    const delay = 60000 - (Date.now() % 60000)
    const timeout = window.setTimeout(() => {
      setNow(new Date())
      interval = window.setInterval(() => setNow(new Date()), 60000)
    }, delay + 20)
    return () => {
      window.clearTimeout(timeout)
      window.clearInterval(interval)
    }
  }, [])
  return now
}

export function OverviewPage({ data, onOpenPlan }: { data: AppData; onOpenPlan: OpenPlan }) {
  const snackbar = useSnackbar()
  const compact = useCompact()
  const [allProgressOpen, setAllProgressOpen] = useState(false)
  /** 正在播放「勾选退出」动画的焦点计划 id 集合 */
  const [exitingIds, setExitingIds] = useState<Set<string>>(() => new Set())
  const exitingRef = useRef<Set<string>>(new Set())
  const timersRef = useRef<number[]>([])
  const now = useMinuteClock()

  useEffect(() => {
    const timers = timersRef.current
    return () => {
      for (const id of timers) window.clearTimeout(id)
    }
  }, [])

  const today = todayIso()
  const nowMin = now.getHours() * 60 + now.getMinutes()
  const clock = `${pad(now.getHours())}:${pad(now.getMinutes())}`

  const stats = dayStats(data, today)
  const status = todayStatus(data, today, nowMin)
  const week = weekStats(data, today, data.settings.weekStart)
  const progress = stats.total > 0 ? stats.done / stats.total : 0
  const focus = focusPlans(data, today, nowMin)
  const streak = streakDays(data, today)
  const longTerm = useMemo(() => longTermProgress(data, today), [data, today])
  const topLongTerm = longTerm.slice(0, 4)
  const heat = useMemo(
    () => percentHeatmap(data, 12, data.settings.weekStart, today),
    [data, today, data.settings.weekStart],
  )
  const strip = useMemo(
    () => weekStrip(data, weekDays(today, data.settings.weekStart), today),
    [data, today, data.settings.weekStart],
  )

  const statusText =
    stats.total === 0
      ? '今天还没有安排'
      : status.pending === 0
        ? '今日计划已全部完成'
        : `今日还有 ${status.pending} 项待办`

  /**
   * 勾选平滑移除：
   * 立即进入退出态（显示对勾 → 300ms 内淡出右移、高度收拢，下方卡片自然上移），
   * 动画结束后才调用 togglePlan 落库并弹出 3 秒「已完成 · 撤销」。
   */
  const onToggleFocus = (plan: Plan): void => {
    if (exitingRef.current.has(plan.id)) return
    exitingRef.current.add(plan.id)
    setExitingIds(new Set(exitingRef.current))
    const timer = window.setTimeout(() => {
      void (async () => {
        await togglePlan(plan.id, today)
        snackbar.show({
          message: '已完成 · 撤销',
          actionLabel: '撤销',
          duration: 3000,
          onAction: () => {
            void undo()
          },
        })
        exitingRef.current.delete(plan.id)
        setExitingIds(new Set(exitingRef.current))
      })()
    }, EXIT_MS)
    timersRef.current.push(timer)
  }

  return (
    <div className="page ov">
      {/* 顶部单行 Header：实时时钟前置 + 问候语 + 精简副标题；右侧唯一「新建计划」 */}
      <header className="ov-head">
        <div className="ov-head__lead">
          <span className="ov-head__time tnum" aria-label={`当前时间 ${clock}`}>
            {clock}
          </span>
          <div className="ov-head__text">
            <h1 className="ov-head__greet">{greetingOf(now.getHours())}</h1>
            <div className="ov-head__sub">
              {mdLabel(today)} {weekdayCn(today)} · {statusText}
            </div>
          </div>
        </div>
        <Button variant="filled" small icon="add" onClick={() => onOpenPlan({ date: today })}>
          新建计划
        </Button>
      </header>

      {/* 第一行：顶部 3 个状态方块；数量为 0 时显示「当前无计划」并禁用点击 */}
      <div className="stat-grid" role="group" aria-label="今日状态">
        <StatBox
          icon="today"
          label="今日计划"
          value={status.total}
          sub={status.total === 0 ? '当前无计划' : '点击查看全部'}
          onClick={() => navigate(path('tasks', { date: 'today', anchor: 'all' }))}
        />
        <StatBox
          icon="play_circle"
          label="今日进行中的计划"
          value={status.active}
          sub={status.active === 0 ? '当前无计划' : '正在进行中'}
          accent="var(--accent-1-container)"
          onAccent="var(--accent-1-on-container)"
          onClick={() => navigate(path('tasks', { date: 'today', anchor: 'active' }))}
        />
        <StatBox
          icon="pending_actions"
          label="未完成的计划"
          value={status.pending}
          sub={status.pending === 0 ? '当前无计划' : '尚未打卡'}
          accent="var(--accent-4-container)"
          onAccent="var(--accent-4-on-container)"
          onClick={() => navigate(path('tasks', { date: 'today', anchor: 'pending' }))}
        />
      </div>

      {/* 第二行：左 40% 今日完成进度环 + 本周概览（纯展示），右 60% 即时焦点（仅复选框可操作） */}
      <div className="ov-row ov-row--40-60">
        <section className="ov-card ov-progress" aria-label="今日完成进度与本周统计">
          <Ring
            value={progress}
            size={compact ? 112 : 132}
            thickness={14}
            label={`${Math.round(progress * 100)}%`}
            sublabel="今日完成"
          />
          <div className="ov-progress__facts">
            <div className="ov-fact">
              <span className="ov-fact__label">本周应打卡</span>
              <span className="ov-fact__value tnum">
                {week.due}
                <small> 次</small>
              </span>
            </div>
            <div className="ov-fact">
              <span className="ov-fact__label">本周已打卡</span>
              <span className="ov-fact__value tnum">
                {week.done}
                <small> 次</small>
              </span>
            </div>
            <div className="ov-progress__note">
              今日已完成 {stats.done} / {stats.total} 项
            </div>
          </div>
        </section>

        <section className="ov-card ov-focus" aria-label="即时焦点">
          <div className="ov-card__head">
            <h2 className="ov-card__title">即时焦点</h2>
            <span className="ov-card__sub">最多 3 条 · 只支持原地打卡，不跳转</span>
          </div>
          {focus.length === 0 ? (
            <div className="done-banner" data-tone={stats.total > 0 && status.pending === 0 ? 'success' : 'neutral'}>
              <Icon
                name={stats.total > 0 && status.pending === 0 ? 'task_alt' : 'event_available'}
                size={20}
                fill
              />
              <span>
                {stats.total === 0
                  ? '今天还没有计划，点「新建计划」开始安排'
                  : status.pending === 0
                    ? `今日计划已全部完成 · 共 ${stats.total} 项`
                    : `剩余 ${status.pending} 项全天计划待完成，可到「今日任务」查看`}
              </span>
            </div>
          ) : (
            <div className="focus-list">
              {focus.map((item) => (
                <FocusRow
                  key={`${item.state}-${item.plan.id}`}
                  item={item}
                  exiting={exitingIds.has(item.plan.id)}
                  onToggle={() => onToggleFocus(item.plan)}
                />
              ))}
            </div>
          )}
        </section>
      </div>

      {/* 第三行：左 60% 长期计划进度条（最多 4 条），右 40% 紧凑百分比热力图 */}
      <div className="ov-row ov-row--60-40">
        <section className="ov-card ov-longterm" aria-label="长期计划进度">
          <div className="ov-card__head">
            <h2 className="ov-card__title">长期计划进度</h2>
            <span className="ov-card__sub">
              {longTerm.length > 0 ? `${longTerm.length} 条 · 今日有排期置顶` : '填写结束日期的重复计划会出现在这里'}
            </span>
            <span className="spacer" />
            {longTerm.length > 4 ? (
              <Button variant="text" small icon="chevron_right" onClick={() => setAllProgressOpen(true)}>
                查看全部进度
              </Button>
            ) : null}
          </div>
          {topLongTerm.length === 0 ? (
            <div className="ov-hint">还没有长期计划。新建重复计划时填写「结束日期」，即可自动计算周期进度。</div>
          ) : (
            <div className="lt-list">
              {topLongTerm.map((item) => (
                <LongTermRow key={item.plan.id} item={item} />
              ))}
            </div>
          )}
        </section>

        <section className="ov-card ov-heat" aria-label="打卡热力图">
          <div className="ov-card__head">
            <h2 className="ov-card__title">打卡热力图</h2>
            <span className="ov-card__sub">近 12 周 · 连续 {streak} 天</span>
          </div>
          <PercentHeatmap columns={heat} weekStart={data.settings.weekStart} />
        </section>
      </div>

      {/* 第四行：本周日历条（全站唯一允许出现红叉的位置） */}
      <section className="ov-card ov-week" aria-label="本周日历条">
        <div className="ov-card__head">
          <h2 className="ov-card__title">本周日历条</h2>
          <span className="ov-card__sub">点任意一天查看当天计划</span>
        </div>
        <div className="wk-strip">
          {strip.map((cell) => (
            <button
              key={cell.date}
              type="button"
              className="wk-day"
              data-mark={cell.mark}
              data-selected={cell.date === today ? 'true' : 'false'}
              onClick={() => navigate(path('tasks', { date: cell.date }))}
              aria-label={`${mdLabel(cell.date)} 周${weekdayCn(cell.date).replace('周', '')}，完成 ${cell.done}/${cell.total}`}
            >
              <span className="wk-day__wd">周{weekdayCn(cell.date).replace('周', '')}</span>
              <span className="wk-day__num tnum">{Number(cell.date.slice(-2))}</span>
              <DayMarkIcon mark={cell.mark} />
            </button>
          ))}
        </div>
      </section>

      <Sheet
        open={allProgressOpen}
        onClose={() => setAllProgressOpen(false)}
        title="全部长期计划进度"
        subtitle={`共 ${longTerm.length} 条 · 今日有排期优先，其后按截止时间排列`}
        variant={compact ? 'bottom' : 'dialog'}
        actions={
          <Button variant="filled" onClick={() => setAllProgressOpen(false)}>
            完成
          </Button>
        }
      >
        <div className="lt-list">
          {longTerm.map((item) => (
            <LongTermRow key={item.plan.id} item={item} showEnd />
          ))}
        </div>
      </Sheet>
    </div>
  )
}

function StatBox({
  icon,
  label,
  value,
  sub,
  onClick,
  accent,
  onAccent,
}: {
  icon: string
  label: string
  value: number
  sub: string
  onClick: () => void
  accent?: string
  onAccent?: string
}) {
  const empty = value === 0
  return (
    <button
      type="button"
      className="stat-box"
      data-empty={empty ? 'true' : 'false'}
      disabled={empty}
      aria-disabled={empty}
      onClick={empty ? undefined : onClick}
    >
      <span
        className="stat-box__icon"
        style={
          accent
            ? { ['--kpi-container' as string]: accent, ['--kpi-on-container' as string]: onAccent }
            : undefined
        }
      >
        <Icon name={icon} fill />
      </span>
      <span className="stat-box__label">{label}</span>
      <span className="stat-box__value tnum">{value}</span>
      <span className="stat-box__sub">{sub}</span>
      {!empty ? <Icon name="arrow_outward" size={16} className="stat-box__arrow" /> : null}
    </button>
  )
}

function FocusRow({ item, exiting, onToggle }: { item: FocusItem; exiting: boolean; onToggle: () => void }) {
  const pill =
    item.state === 'overdue'
      ? '已超时'
      : item.state === 'active'
        ? '进行中'
        : item.minutesUntil && item.minutesUntil > 0
          ? `下一项 · 还有 ${item.minutesUntil} 分钟`
          : '下一项 · 即将开始'
  return (
    <div className="focus-row" data-state={item.state} data-exiting={exiting ? 'true' : 'false'} aria-hidden={exiting || undefined}>
      <Check checked={exiting} label={`完成 ${item.plan.title}`} onChange={exiting ? () => undefined : onToggle} />
      <div className="focus-row__body">
        <div className="focus-row__title">{item.plan.title}</div>
        <div className="focus-row__time tnum">{timeRangeLabel(item.plan)}</div>
      </div>
      <span className="focus-pill" data-state={item.state}>
        {pill}
      </span>
    </div>
  )
}

function LongTermRow({ item, showEnd = false }: { item: LongTermProgress; showEnd?: boolean }) {
  const pct = Math.round(item.ratio * 100)
  return (
    <div className="lt-row" data-today={item.occursToday ? 'true' : 'false'}>
      <div className="lt-row__top">
        <span className="lt-row__title truncate">{item.plan.title}</span>
        {item.occursToday ? <span className="lt-row__today">今天有排期</span> : null}
        <span className="spacer" />
        <span className="lt-row__count tnum">
          {item.done}/{item.total}
        </span>
        <span className="lt-row__pct tnum">{pct}%</span>
      </div>
      <Bar value={item.ratio} thick />
      {showEnd ? (
        <div className="lt-row__meta">
          {item.plan.startDate} 至 {item.plan.endDate}
        </div>
      ) : null}
    </div>
  )
}

function DayMarkIcon({ mark }: { mark: 'complete' | 'missed' | 'today' | 'future' | 'none' }) {
  if (mark === 'complete') {
    return (
      <span className="wk-mark wk-mark--complete" aria-label="已完成">
        <Icon name="check" size={12} />
      </span>
    )
  }
  if (mark === 'missed') {
    return (
      <span className="wk-mark wk-mark--missed" aria-label="未完成">
        <Icon name="close" size={14} />
      </span>
    )
  }
  return <span className={`wk-mark ${mark === 'today' ? 'wk-mark--today' : 'wk-mark--faint'}`} aria-hidden="true" />
}
