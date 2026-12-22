import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import type { AppData } from '../types'
import { planBadges } from '../types'
import { Button, Check, Empty, Icon, IconButton, Popover, useSnackbar, type AnchorRect } from '../components/ui'
import type { OpenPlan } from '../components/forms'
import { plansOn, timeRangeLabel, type PlanInstance } from '../store/selectors'
import { deletePlan, postponePlanDay, togglePlan, undo } from '../store/store'
import { navigate, path, resetScrollTop, resolveDateParam, useRoute } from '../router/router'
import { addDays, mdLabel, minutesOf, nowMinutes, todayIso, weekdayCn, weekDays } from '../date'

function useMinuteNow(): number {
  const [now, setNow] = useState(() => nowMinutes())
  useEffect(() => {
    let interval = 0
    const delay = 60000 - (Date.now() % 60000)
    const timeout = window.setTimeout(() => {
      setNow(nowMinutes())
      interval = window.setInterval(() => setNow(nowMinutes()), 60000)
    }, delay + 20)
    return () => {
      window.clearTimeout(timeout)
      window.clearInterval(interval)
    }
  }, [])
  return now
}

/**
 * 仅「今天」才判断进行中 / 已超时：
 * 过去日期不贴「进行中」，未来日期不贴任何实时标签（此前未校验 date 导致未来日期误报超时）。
 */
function liveStateOf(item: PlanInstance, nowMin: number, date: string, today: string): 'overdue' | 'active' | null {
  if (date !== today || item.done || item.plan.isAllDay || !item.plan.startTime) return null
  const start = minutesOf(item.plan.startTime)
  const end = item.plan.endTime ? minutesOf(item.plan.endTime) : start + 30
  if (nowMin >= start && nowMin < end) return 'active'
  if (nowMin >= end) return 'overdue'
  return null
}

export function TasksPage({ data, onOpenPlan }: { data: AppData; onOpenPlan: OpenPlan }) {
  const route = useRoute()
  const snackbar = useSnackbar()
  const today = todayIso()
  const date = resolveDateParam(route.params.get('date'), today)
  const anchorParam = route.params.get('anchor')
  const nowMin = useMinuteNow()

  const [doneOpen, setDoneOpen] = useState(false)
  const [menu, setMenu] = useState<{ item: PlanInstance; anchor: AnchorRect } | null>(null)
  const anchorToken = useRef('')

  const days = useMemo(() => weekDays(date, data.settings.weekStart), [date, data.settings.weekStart])
  const items = useMemo(() => plansOn(data, date), [data, date])

  const isToday = date === today
  const isPast = date < today

  /**
   * 三段分区规则：
   * - 今天：进行中 / 已超时、待完成、已完成；
   * - 未来：不出现「进行中 / 已超时」分区与标签，未打卡统一进「待完成」；
   * - 过去：不出现「进行中」标签，未打卡统一进「未完成」，已完成进「已完成」。
   */
  const classified = useMemo(() => {
    const active: PlanInstance[] = []
    const pending: PlanInstance[] = []
    const done: PlanInstance[] = []
    for (const item of items) {
      if (item.done) {
        done.push(item)
        continue
      }
      if (isToday) {
        const live = liveStateOf(item, nowMin, date, today)
        if (live) active.push(item)
        else pending.push(item)
      } else {
        pending.push(item)
      }
    }
    return { active, pending, done }
  }, [items, nowMin, date, today, isToday])

  const { active, pending, done } = classified
  const allDone = items.length > 0 && active.length === 0 && pending.length === 0

  // 全部完成时自动展开已完成列表（庆祝横幅下方立即可见）；切到其他日期时恢复该日期的默认折叠态
  useEffect(() => {
    setDoneOpen(allDone)
  }, [date, allDone])

  const anchor = anchorParam === 'active' || anchorParam === 'pending' || anchorParam === 'all' ? anchorParam : null

  // 锚点定位：进入带 anchor 的 URL 时滚动到对应分区并短暂高亮
  useEffect(() => {
    if (!anchor) return
    anchorToken.current = anchor
    const token = anchor
    const timer = window.setTimeout(() => {
      if (anchorToken.current !== token) return
      if (anchor === 'all') {
        resetScrollTop()
        return
      }
      const el = document.querySelector<HTMLElement>(`[data-section="${anchor}"]`)
      if (!el) {
        resetScrollTop()
        return
      }
      el.scrollIntoView({ behavior: 'smooth', block: 'start' })
      el.classList.remove('section-flash')
      void el.offsetWidth
      el.classList.add('section-flash')
      window.setTimeout(() => el.classList.remove('section-flash'), 1500)
    }, 90)
    return () => window.clearTimeout(timer)
  }, [anchor, date, items.length])

  const goDate = (next: string): void => {
    navigate(path('tasks', { date: next }), { replace: true })
  }

  const onToggle = async (item: PlanInstance): Promise<void> => {
    await togglePlan(item.plan.id, date)
    snackbar.show({
      message: item.done ? '已取消完成' : '已完成 · 撤销',
      actionLabel: '撤销',
      duration: 3000,
      onAction: () => {
        void undo()
      },
    })
  }

  const openMenu = (event: MouseEvent<HTMLElement>, item: PlanInstance): void => {
    const rect = event.currentTarget.getBoundingClientRect()
    setMenu({
      item,
      anchor: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height },
    })
  }

  const renderRows = (list: PlanInstance[]) => (
    <div className="plan-list">
      {list.map((item) => (
        <PlanRow
          key={`${item.plan.id}@${date}`}
          item={item}
          date={date}
          today={today}
          nowMin={nowMin}
          onToggle={() => void onToggle(item)}
          onEdit={() => onOpenPlan({ editing: item.plan, date })}
          onMore={(event) => openMenu(event, item)}
        />
      ))}
    </div>
  )

  return (
    <div className="page tasks-page">
      <div className="tasks-wrap">
        <div className="tasks-toolbar">
          <div className="row" style={{ gap: 2 }}>
            <IconButton icon="chevron_left" label="上一周" onClick={() => goDate(addDays(date, -7))} />
            <span className="md-label-large tnum tasks-week-label">
              {mdLabel(days[0])} – {mdLabel(days[6])}
            </span>
            <IconButton icon="chevron_right" label="下一周" onClick={() => goDate(addDays(date, 7))} />
            {!days.includes(today) ? (
              <Button variant="text" small icon="today" onClick={() => goDate(today)}>
                回到今天
              </Button>
            ) : null}
          </div>
          <span className="spacer" />
          <Button variant="filled" small icon="add" onClick={() => onOpenPlan({ date })}>
            新建计划
          </Button>
        </div>

        {/* 7 天周选择器：已完成=绿圈对勾，未完成/进行中/未来=空心圆（严禁红叉） */}
        <div className="day-strip" role="group" aria-label="选择日期">
          {days.map((day) => {
            const dayItems = plansOn(data, day)
            const doneCount = dayItems.filter((item) => item.done).length
            const totalCount = dayItems.length
            const complete = totalCount > 0 && doneCount === totalCount
            return (
              <button
                key={day}
                type="button"
                className="day-pill"
                data-selected={day === date ? 'true' : 'false'}
                aria-current={day === today ? 'date' : undefined}
                onClick={() => goDate(day)}
                aria-label={`${mdLabel(day)} 周${weekdayCn(day).replace('周', '')}，完成 ${doneCount}/${totalCount}`}
              >
                <span className="day-pill__meta">周{weekdayCn(day).replace('周', '')}</span>
                <span className="day-pill__num tnum">{Number(day.slice(-2))}</span>
                <span className="day-pill__foot">
                  <span
                    className={`day-mark ${complete ? 'day-mark--complete' : 'day-mark--hollow'}`}
                    aria-hidden="true"
                  >
                    {complete ? <Icon name="check" size={10} /> : null}
                  </span>
                  <span className="day-pill__count tnum">{totalCount === 0 ? '—' : `${doneCount}/${totalCount}`}</span>
                </span>
              </button>
            )
          })}
        </div>

        {items.length === 0 ? (
          <section className="panel">
            <Empty
              icon="event_available"
              title="这一天还没有安排"
              text="新建一条计划，或者切换上方日期看看其他日子。"
              action={
                <Button variant="tonal" icon="add" onClick={() => onOpenPlan({ date })}>
                  新建计划
                </Button>
              }
            />
          </section>
        ) : (
          <>
            {allDone ? (
              <div className="done-banner" data-tone="success">
                <Icon name="task_alt" size={20} fill />
                <span>
                  {date === today ? '今日计划已全部完成' : `${mdLabel(date)} 的计划已全部完成`} · 共 {items.length} 项
                </span>
              </div>
            ) : null}

            {isToday && active.length > 0 ? (
              <section className="panel section-block" data-section="active">
                <div className="panel__head">
                  <h2 className="panel__title">进行中 / 已超时</h2>
                  <span className="panel__count tnum">{active.length}</span>
                </div>
                {renderRows(active)}
              </section>
            ) : null}

            {pending.length > 0 ? (
              <section className="panel section-block" data-section="pending">
                <div className="panel__head">
                  <h2 className="panel__title">{isPast ? '未完成' : '待完成'}</h2>
                  <span className="panel__count tnum">{pending.length}</span>
                </div>
                {renderRows(pending)}
              </section>
            ) : null}

            {done.length > 0 ? (
              <section className="panel section-block" data-section="done">
                <button
                  type="button"
                  className="panel__head panel__head--button"
                  onClick={() => setDoneOpen((v) => !v)}
                  aria-expanded={doneOpen}
                >
                  <h2 className="panel__title">已完成</h2>
                  <span className="panel__count tnum">{done.length}</span>
                  <span className="spacer" />
                  <Icon name={doneOpen ? 'expand_less' : 'expand_more'} size={20} className="dim" />
                </button>
                {doneOpen ? renderRows(done) : null}
              </section>
            ) : null}
          </>
        )}
      </div>

      <Popover open={menu !== null} anchor={menu?.anchor ?? null} onClose={() => setMenu(null)} label="计划操作">
        {menu ? (
          <div className="menu">
            <div className="menu__title truncate">{menu.item.plan.title}</div>
            <button
              type="button"
              className="menu__item"
              onClick={() => {
                const plan = menu.item.plan
                setMenu(null)
                onOpenPlan({ editing: plan, date })
              }}
            >
              <Icon name="edit" size={18} /> 编辑
            </button>
            <button
              type="button"
              className="menu__item"
              onClick={async () => {
                const plan = menu.item.plan
                setMenu(null)
                await postponePlanDay(plan.id, date, addDays(date, 1))
                snackbar.show({
                  message: plan.repeatType === 'once' ? '已顺延到明天' : '这一天已跳过，并顺延到明天',
                  actionLabel: '撤销',
                  onAction: () => {
                    void undo()
                  },
                })
              }}
            >
              <Icon name="arrow_forward" size={18} /> 顺延到明天
            </button>
            <button
              type="button"
              className="menu__item menu__item--danger"
              onClick={async () => {
                const plan = menu.item.plan
                setMenu(null)
                await deletePlan(plan.id)
                snackbar.show({
                  message: '计划已删除',
                  actionLabel: '撤销',
                  onAction: () => {
                    void undo()
                  },
                })
              }}
            >
              <Icon name="delete" size={18} /> 删除
            </button>
          </div>
        ) : null}
      </Popover>
    </div>
  )
}

function PlanRow({
  item,
  date,
  today,
  nowMin,
  onToggle,
  onEdit,
  onMore,
}: {
  item: PlanInstance
  date: string
  today: string
  nowMin: number
  onToggle: () => void
  onEdit: () => void
  onMore: (event: MouseEvent<HTMLElement>) => void
}) {
  const badges = planBadges(item.plan)
  const live = liveStateOf(item, nowMin, date, today)
  void date
  return (
    <div className="plan-row" data-done={item.done ? 'true' : 'false'} data-live={live ?? 'none'}>
      <Check
        checked={item.done}
        label={item.done ? `撤销完成 ${item.plan.title}` : `完成 ${item.plan.title}`}
        onChange={onToggle}
      />
      <button type="button" className="plan-row__body" onClick={onEdit} aria-label={`编辑 ${item.plan.title}`}>
        <span className="plan-row__title">{item.plan.title}</span>
        <span className="plan-row__meta">
          <span className="tnum">{item.plan.isAllDay ? '全天' : timeRangeLabel(item.plan)}</span>
          {live === 'overdue' ? <span className="mini-pill mini-pill--overdue">已超时</span> : null}
          {live === 'active' ? <span className="mini-pill mini-pill--active">进行中</span> : null}
          {badges.repeat ? (
            <span className="micro-tag">
              <Icon name="repeat" size={12} /> {badges.repeat}
            </span>
          ) : null}
          {badges.reminder ? (
            <span className="micro-tag" title="已开启提醒">
              <Icon name="notifications_active" size={12} /> 提醒
            </span>
          ) : null}
        </span>
      </button>
      <button
        type="button"
        className="icon-btn plan-row__more"
        aria-label={`${item.plan.title} 的更多操作`}
        title="更多操作"
        onClick={onMore}
      >
        <Icon name="more_vert" />
      </button>
    </div>
  )
}
