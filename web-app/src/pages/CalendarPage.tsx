import { useEffect, useMemo, useRef, useState } from 'react'
import type { AppData } from '../types'
import { planBadges } from '../types'
import {
  Button,
  Check,
  Empty,
  Icon,
  IconButton,
  Popover,
  Segmented,
  Sheet,
  useCompact,
  useSnackbar,
  useWidth,
  type AnchorRect,
} from '../components/ui'
import type { OpenPlan } from '../components/forms'
import {
  heatLevelOf,
  isDailyHabit,
  monthCells,
  plansOn,
  timeRangeLabel,
  type PlanInstance,
} from '../store/selectors'
import { deletePlan, togglePlan, undo, updateSettings } from '../store/store'
import { navigate, path, resetScrollTop, resolveDateParam, useRoute } from '../router/router'
import {
  addDays,
  addMonths,
  dayOf,
  hhmmOf,
  mdLabel,
  minutesOf,
  monthGrid,
  monthOf,
  monthTitle,
  nowMinutes,
  todayIso,
  weekdayCn,
  weekDays,
  yearOf,
} from '../date'

type ViewMode = 'day' | 'week' | 'month' | 'year'

/** 每小时行高：68–72px（手册 6.3），取 70px */
const HOUR_HEIGHT = 70

function parseView(raw: string | null, compact: boolean): ViewMode {
  if (raw === 'day' || raw === 'week' || raw === 'month' || raw === 'year') return raw
  return compact ? 'day' : 'week'
}

export function CalendarPage({ data, onOpenPlan }: { data: AppData; onOpenPlan: OpenPlan }) {
  const route = useRoute()
  const compact = useCompact()
  const width = useWidth()
  const wide = width >= 900
  const snackbar = useSnackbar()
  const today = todayIso()

  const view = parseView(route.params.get('view'), compact)
  const anchor = resolveDateParam(route.params.get('date'), today)

  const showHabits = data.settings.showDailyHabitsInCalendar
  const [selectedDate, setSelectedDate] = useState(anchor)
  const [daySheet, setDaySheet] = useState<string | null>(null)
  const [popover, setPopover] = useState<{ item: PlanInstance; anchor: AnchorRect } | null>(null)

  useEffect(() => {
    setSelectedDate(anchor)
  }, [anchor])

  // 视图切换立即回顶
  useEffect(() => {
    resetScrollTop()
  }, [view])

  const days = view === 'day' ? [anchor] : weekDays(anchor, data.settings.weekStart)
  const title = (() => {
    if (view === 'day') return `${mdLabel(anchor)} ${weekdayCn(anchor)}`
    if (view === 'week') return `${mdLabel(days[0])} – ${mdLabel(days[6])}`
    if (view === 'month') return monthTitle(yearOf(anchor), monthOf(anchor))
    return `${yearOf(anchor)} 年`
  })()

  const goAnchor = (next: string): void => {
    navigate(path('calendar', { view, date: next }), { replace: true })
  }
  const goView = (next: ViewMode): void => {
    navigate(path('calendar', { view: next, date: anchor }), { replace: true })
  }
  const step = (direction: 1 | -1): void => {
    if (view === 'day') goAnchor(addDays(anchor, direction))
    else if (view === 'week') goAnchor(addDays(anchor, 7 * direction))
    else if (view === 'month') goAnchor(addMonths(anchor, direction))
    else goAnchor(addMonths(anchor, 12 * direction))
  }

  const openPick = (item: PlanInstance, element: HTMLElement): void => {
    const rect = element.getBoundingClientRect()
    setPopover({
      item,
      anchor: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height },
    })
  }

  const createAt = (date: string, start?: string): void => {
    onOpenPlan({ date, start })
  }

  const createDate = view === 'month' ? selectedDate : anchor

  return (
    <div className="page calendar-page" data-view={view}>
      {/* 6.1 顶栏单排化：移除分类筛选与文字提示 */}
      <div className="cal-toolbar">
        <div className="row" style={{ gap: 2, minWidth: 0 }}>
          <IconButton icon="chevron_left" label="上一段" onClick={() => step(-1)} />
          <span className="cal-toolbar__title tnum">{title}</span>
          <IconButton icon="chevron_right" label="下一段" onClick={() => step(1)} />
        </div>
        <Button variant="tonal" small icon="today" onClick={() => goAnchor(today)}>
          今天
        </Button>
        <span className="spacer" />
        <button
          type="button"
          className="habit-toggle"
          role="switch"
          aria-checked={showHabits}
          aria-label="显示每日习惯"
          onClick={() => void updateSettings({ showDailyHabitsInCalendar: !showHabits })}
        >
          <span>显示每日习惯</span>
          <span className="switch switch--mini" data-on={showHabits ? 'true' : 'false'} aria-hidden="true" />
        </button>
        <Segmented
          label="日历视图"
          value={view}
          onChange={goView}
          options={[
            { value: 'day', label: '日' },
            { value: 'week', label: '周' },
            { value: 'month', label: '月' },
            { value: 'year', label: '年' },
          ]}
        />
        <Button variant="filled" small icon="add" onClick={() => createAt(createDate, view === 'day' || view === 'week' ? '09:00' : undefined)}>
          新建计划
        </Button>
      </div>

      {(view === 'week' || view === 'day') && (() => {
        const grid = (
          <TimeGridView
            data={data}
            days={days}
            showHabits={showHabits}
            anchor={anchor}
            onCreateAt={createAt}
            onPick={openPick}
            onOpenDay={(date) => {
              if (view === 'week') navigate(path('calendar', { view: 'day', date }))
            }}
          />
        )
        if (view === 'day' && wide) {
          return (
            <div className="day-layout">
              <div className="day-layout__timeline">{grid}</div>
              <aside className="day-layout__side">
                <DayPanel
                  data={data}
                  date={anchor}
                  showHabits={showHabits}
                  onToggle={async (item) => {
                    await togglePlan(item.plan.id, anchor)
                    snackbar.show({
                      message: item.done ? '已取消完成' : '已完成 · 撤销',
                      actionLabel: '撤销',
                      duration: 3000,
                      onAction: () => void undo(),
                    })
                  }}
                  onEdit={(item) => onOpenPlan({ editing: item.plan, date: anchor })}
                  onCreate={() => createAt(anchor, '09:00')}
                />
              </aside>
            </div>
          )
        }
        return grid
      })()}

      {view === 'month' ? (
        <MonthView
          data={data}
          anchor={anchor}
          today={today}
          showHabits={showHabits}
          wide={wide}
          selectedDate={selectedDate}
          onSelect={setSelectedDate}
          onOpenDay={(date) => setDaySheet(date)}
          onToggle={async (item, date) => {
            await togglePlan(item.plan.id, date)
            snackbar.show({
              message: item.done ? '已取消完成' : '已完成 · 撤销',
              actionLabel: '撤销',
              duration: 3000,
              onAction: () => void undo(),
            })
          }}
          onEdit={(item, date) => onOpenPlan({ editing: item.plan, date })}
          onCreate={(date) => createAt(date)}
        />
      ) : null}

      {view === 'year' ? (
        <YearView
          data={data}
          year={yearOf(anchor)}
          weekStart={data.settings.weekStart}
          today={today}
          onOpenMonth={(month) => {
            navigate(path('calendar', { view: 'month', date: `${yearOf(anchor)}-${String(month).padStart(2, '0')}-01` }), { replace: true })
          }}
        />
      ) : null}

      {/* 迷你快捷气泡：点周/日视图事件块弹出 */}
      <Popover open={popover !== null} anchor={popover?.anchor ?? null} onClose={() => setPopover(null)} label="计划快捷操作">
        {popover ? (
          <div className="menu">
            <div className="menu__title">{popover.item.plan.title}</div>
            <div className="menu__sub">
              {mdLabel(popover.item.date)} {weekdayCn(popover.item.date)} · {timeRangeLabel(popover.item.plan)}
            </div>
            <button
              type="button"
              className="menu__item"
              onClick={async () => {
                const item = popover.item
                setPopover(null)
                await togglePlan(item.plan.id, item.date)
                snackbar.show({
                  message: item.done ? '已取消打卡' : '已打卡完成',
                  actionLabel: '撤销',
                  duration: 3000,
                  onAction: () => void undo(),
                })
              }}
            >
              <Icon name={popover.item.done ? 'undo' : 'check_circle'} size={18} />
              {popover.item.done ? '取消打卡' : '打卡完成'}
            </button>
            <button
              type="button"
              className="menu__item"
              onClick={() => {
                const item = popover.item
                setPopover(null)
                onOpenPlan({ editing: item.plan, date: item.date })
              }}
            >
              <Icon name="edit" size={18} /> 编辑
            </button>
            <button
              type="button"
              className="menu__item menu__item--danger"
              onClick={async () => {
                const item = popover.item
                setPopover(null)
                await deletePlan(item.plan.id)
                snackbar.show({ message: '计划已删除', actionLabel: '撤销', onAction: () => void undo() })
              }}
            >
              <Icon name="delete" size={18} /> 删除
            </button>
          </div>
        ) : null}
      </Popover>

      {/* 手机端月视图点日期 → 底部抽屉 */}
      <Sheet
        open={daySheet !== null}
        onClose={() => setDaySheet(null)}
        title={daySheet ? `${mdLabel(daySheet)} ${weekdayCn(daySheet)}` : ''}
        subtitle={
          daySheet
            ? `共 ${plansOn(data, daySheet).filter((item) => showHabits || !isDailyHabit(item.plan)).length} 项计划`
            : ''
        }
        variant="bottom"
        actions={
          <Button variant="text" onClick={() => setDaySheet(null)}>
            关闭
          </Button>
        }
      >
        {daySheet ? (
          <DayPanel
            data={data}
            date={daySheet}
            showHabits={showHabits}
            onToggle={async (item) => {
              await togglePlan(item.plan.id, daySheet)
              snackbar.show({
                message: item.done ? '已取消完成' : '已完成 · 撤销',
                actionLabel: '撤销',
                duration: 3000,
                onAction: () => void undo(),
              })
            }}
            onEdit={(item) => {
              const date = daySheet
              setDaySheet(null)
              onOpenPlan({ editing: item.plan, date })
            }}
            onCreate={() => {
              const date = daySheet
              setDaySheet(null)
              createAt(date, '09:00')
            }}
          />
        ) : null}
      </Sheet>
    </div>
  )
}

/* ================================================================== 时间网格（周 / 日） */

function TimeGridView({
  data,
  days,
  showHabits,
  anchor,
  onCreateAt,
  onPick,
  onOpenDay,
}: {
  data: AppData
  days: string[]
  showHabits: boolean
  anchor: string
  onCreateAt: (date: string, start?: string) => void
  onPick: (item: PlanInstance, element: HTMLElement) => void
  onOpenDay: (date: string) => void
}) {
  const today = todayIso()
  // 当前时间线随真实时间整分钟走动（与概览 / 顶栏节拍一致）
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
  const scrollRef = useRef<HTMLDivElement>(null)
  const [allDayExpanded, setAllDayExpanded] = useState(false)

  const visibleOf = useMemo(() => {
    return (date: string): PlanInstance[] =>
      plansOn(data, date).filter((item) => showHabits || !isDailyHabit(item.plan))
  }, [data, showHabits])

  const entriesByDay = useMemo(() => {
    const map = new Map<string, PlanInstance[]>()
    for (const day of days) map.set(day, visibleOf(day))
    return map
  }, [days, visibleOf])

  const allDayMax = useMemo(() => {
    let max = 0
    for (const day of days) {
      const count = (entriesByDay.get(day) ?? []).filter((item) => item.plan.isAllDay).length
      max = Math.max(max, count)
    }
    return max
  }, [days, entriesByDay])

  // 智能初始滚动：凌晨 00:00–06:30 定位到当天首个有时间的计划前 1 小时（默认 07:00），其余时段定位到当前时刻前 2 小时
  const scrollKey = `${days.join(',')}|${anchor}`
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    let targetMin: number
    if (now < 6 * 60 + 30) {
      const firstTimed = days
        .flatMap((day) => entriesByDay.get(day) ?? [])
        .filter((item) => !item.plan.isAllDay && item.plan.startTime)
        .map((item) => minutesOf(item.plan.startTime!))
        .sort((a, b) => a - b)[0]
      targetMin = firstTimed !== undefined ? Math.max(0, firstTimed - 60) : 7 * 60
    } else {
      targetMin = Math.max(0, now - 120)
    }
    el.scrollTop = (targetMin / 60) * HOUR_HEIGHT
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scrollKey])

  const visibleAllDay = allDayExpanded ? allDayMax : Math.min(allDayMax, 2)

  return (
    <div className="tgrid">
      <div className="cal-head" style={{ gridTemplateColumns: `54px repeat(${days.length}, minmax(0, 1fr))` }}>
        <div className="cal-head__gutter" aria-hidden="true" />
        {days.map((day) => (
          <button
            key={`head-${day}`}
            type="button"
            className="cal-week__headcell"
            data-today={day === today ? 'true' : 'false'}
            onClick={() => onOpenDay(day)}
          >
            <span className="cal-week__pill">
              {mdLabel(day).replace(' ', '')} 周{weekdayCn(day).replace('周', '')}
            </span>
          </button>
        ))}
      </div>

      {allDayMax > 0 ? (
        <div className="cal-allday" style={{ gridTemplateColumns: `54px repeat(${days.length}, minmax(0, 1fr))` }}>
          <div className="cal-allday__label">全天</div>
          {days.map((day) => (
            <div key={day} className="cal-allday__cell">
              {(entriesByDay.get(day) ?? [])
                .filter((item) => item.plan.isAllDay)
                .slice(0, visibleAllDay)
                .map((item) => (
                  <button
                    key={item.plan.id}
                    type="button"
                    className="mini-entry"
                    data-done={item.done ? 'true' : 'false'}
                    data-weight={isDailyHabit(item.plan) ? 'habit' : 'primary'}
                    onClick={(event) => onPick(item, event.currentTarget)}
                  >
                    {item.plan.title}
                  </button>
                ))}
            </div>
          ))}
        </div>
      ) : null}

      {allDayMax > 2 && !allDayExpanded ? (
        <Button variant="text" small icon="expand_more" onClick={() => setAllDayExpanded(true)}>
          展开全部 {allDayMax} 条全天计划
        </Button>
      ) : null}

      <div className="cal-scroll" ref={scrollRef}>
        <div
          className="cal-grid"
          style={{ height: 24 * HOUR_HEIGHT + 16, gridTemplateColumns: `54px repeat(${days.length}, minmax(0, 1fr))` }}
        >
          <div className="cal-gutter" style={{ gridColumn: 1, gridRow: 1, height: 24 * HOUR_HEIGHT }}>
            {Array.from({ length: 24 }, (_, hour) => (
              <div key={hour} className="cal-hour-label" style={{ top: hour * HOUR_HEIGHT }}>
                {`${String(hour).padStart(2, '0')}:00`}
              </div>
            ))}
          </div>
          {days.map((day, index) => (
            <DayColumn
              key={day}
              day={day}
              entries={entriesByDay.get(day) ?? []}
              isToday={day === today}
              now={now}
              column={index + 2}
              onCreateAt={onCreateAt}
              onPick={onPick}
            />
          ))}
        </div>
      </div>
    </div>
  )
}

function DayColumn({
  day,
  entries,
  isToday,
  now,
  column,
  onCreateAt,
  onPick,
}: {
  day: string
  entries: PlanInstance[]
  isToday: boolean
  now: number
  column: number
  onCreateAt: (date: string, start?: string) => void
  onPick: (item: PlanInstance, element: HTMLElement) => void
}) {
  const timed = entries.filter((item) => !item.plan.isAllDay && item.plan.startTime)
  const placed = layout(timed)

  return (
    <div
      className="cal-col"
      style={{ gridColumn: column, gridRow: 1, height: 24 * HOUR_HEIGHT }}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return
        const rect = event.currentTarget.getBoundingClientRect()
        const offset = event.clientY - rect.top
        const minutes = Math.round((offset / HOUR_HEIGHT) * 60 / 15) * 15
        onCreateAt(day, hhmmOf(Math.max(0, Math.min(minutes, 23 * 60 + 45))))
      }}
    >
      {Array.from({ length: 24 }, (_, hour) => (
        <div key={hour} className="cal-slot-line" style={{ top: hour * HOUR_HEIGHT }} aria-hidden="true" />
      ))}
      {isToday ? <div className="cal-now" style={{ top: (now / 60) * HOUR_HEIGHT }} aria-hidden="true" /> : null}

      {placed.map(({ item, start, end, lane, lanes }) => {
        const plan = item.plan
        const top = (start / 60) * HOUR_HEIGHT
        const height = Math.max(26, ((end - start) / 60) * HOUR_HEIGHT - 4)
        const widthPct = 100 / lanes
        // 分列变窄或时长较短时隐藏时间副标题，避免文字折行叠压
        const showTime = lanes === 1 && height >= 46
        const longBlock = end - start >= 120
        return (
          <button
            key={plan.id}
            type="button"
            className="cal-event"
            data-done={item.done ? 'true' : 'false'}
            data-weight={isDailyHabit(plan) ? 'habit' : 'primary'}
            data-long={longBlock ? 'true' : 'false'}
            style={{
              top,
              height,
              left: `calc(${lane * widthPct}% + 2px)`,
              width: `calc(${widthPct}% - 4px)`,
              ['--entry-accent' as string]: isDailyHabit(plan) ? 'var(--md-sys-color-outline)' : 'var(--md-sys-color-primary)',
            }}
            onClick={(event) => {
              event.stopPropagation()
              onPick(item, event.currentTarget)
            }}
            aria-label={`${plan.title}，${item.done ? '已完成' : '未完成'}`}
          >
            <span className="cal-event__title">
              {item.done ? <Icon name="check" size={12} className="cal-event__tick" /> : null}
              {plan.title}
            </span>
            {showTime ? <span className="cal-event__time tnum">{timeRangeLabel(plan)}</span> : null}
          </button>
        )
      })}
    </div>
  )
}

/** 重叠事件贪心分列，避免互相遮挡；忽略空标题脏数据 */
function layout(entries: PlanInstance[]): Array<{ item: PlanInstance; start: number; end: number; lane: number; lanes: number }> {
  const items = entries
    .filter((item) => item.plan.title.trim().length > 0 && item.plan.startTime)
    .map((item) => {
      const start = minutesOf(item.plan.startTime ?? '09:00')
      const end = Math.max(start + 20, minutesOf(item.plan.endTime ?? item.plan.startTime ?? '10:00'))
      return { item, start, end, lane: 0, lanes: 1 }
    })
    .sort((a, b) => a.start - b.start || b.end - a.end)

  let cluster: typeof items = []
  let clusterEnd = -1
  const flush = (): void => {
    const laneEnds: number[] = []
    for (const entry of cluster) {
      let lane = laneEnds.findIndex((end) => end <= entry.start)
      if (lane === -1) {
        lane = laneEnds.length
        laneEnds.push(entry.end)
      } else {
        laneEnds[lane] = entry.end
      }
      entry.lane = lane
    }
    const total = Math.max(1, laneEnds.length)
    for (const entry of cluster) entry.lanes = total
    cluster = []
    clusterEnd = -1
  }
  for (const entry of items) {
    if (cluster.length && entry.start >= clusterEnd) flush()
    cluster.push(entry)
    clusterEnd = Math.max(clusterEnd, entry.end)
  }
  if (cluster.length) flush()
  return items
}

/* ================================================================== 月视图 */

function MonthView({
  data,
  anchor,
  today,
  showHabits,
  wide,
  selectedDate,
  onSelect,
  onOpenDay,
  onToggle,
  onEdit,
  onCreate,
}: {
  data: AppData
  anchor: string
  today: string
  showHabits: boolean
  wide: boolean
  selectedDate: string
  onSelect: (date: string) => void
  onOpenDay: (date: string) => void
  onToggle: (item: PlanInstance, date: string) => void
  onEdit: (item: PlanInstance, date: string) => void
  onCreate: (date: string) => void
}) {
  const year = yearOf(anchor)
  const month = monthOf(anchor)
  const dates = useMemo(() => monthGrid(year, month, data.settings.weekStart), [year, month, data.settings.weekStart])
  const cells = useMemo(() => monthCells(data, dates, showHabits), [data, dates, showHabits])
  const weekdayNames =
    data.settings.weekStart === 1 ? ['一', '二', '三', '四', '五', '六', '日'] : ['日', '一', '二', '三', '四', '五', '六']
  const maxEntries = wide ? 3 : 2

  const grid = (
    <div className="month-grid" role="grid" aria-label={`${year} 年 ${month} 月`}>
      {weekdayNames.map((name) => (
        <div key={name} className="cal-month__wd" role="columnheader">
          周{name}
        </div>
      ))}
      {cells.map((cell) => {
        const outside = monthOf(cell.date) !== month
        const marker = cell.allDone ? 'complete' : cell.total > 0 ? 'hollow' : 'none'
        return (
          <button
            key={cell.date}
            type="button"
            role="gridcell"
            className="mcell"
            data-outside={outside ? 'true' : 'false'}
            data-today={cell.date === today ? 'true' : 'false'}
            data-selected={cell.date === selectedDate ? 'true' : 'false'}
            onClick={() => (wide ? onSelect(cell.date) : onOpenDay(cell.date))}
            aria-label={`${cell.date}，${cell.total} 项计划，完成 ${cell.done}`}
          >
            <span className="mcell__top">
              <span className="mcell__num tnum" data-today={cell.date === today ? 'true' : 'false'}>
                {dayOf(cell.date)}
              </span>
              {marker === 'complete' ? (
                <span className="wk-mark wk-mark--complete" aria-hidden="true">
                  <Icon name="check" size={11} />
                </span>
              ) : marker === 'hollow' ? (
                <span className="wk-mark wk-mark--hollow" aria-hidden="true" />
              ) : null}
            </span>
            <span className="mcell__entries">
              {cell.entries.slice(0, maxEntries).map((item) => (
                <span
                  key={item.plan.id}
                  className="mcell-entry"
                  data-done={item.done ? 'true' : 'false'}
                  data-weight={isDailyHabit(item.plan) ? 'habit' : 'primary'}
                >
                  {item.plan.title}
                </span>
              ))}
            </span>
          </button>
        )
      })}
    </div>
  )

  if (!wide) return grid

  return (
    <div className="month-layout">
      <div className="month-layout__grid">{grid}</div>
      <aside className="month-layout__side">
        <DayPanel
          data={data}
          date={selectedDate}
          showHabits={showHabits}
          onToggle={(item) => onToggle(item, selectedDate)}
          onEdit={(item) => onEdit(item, selectedDate)}
          onCreate={() => onCreate(selectedDate)}
        />
      </aside>
    </div>
  )
}

/* ================================================================== 某日清单面板（月视图右栏 / 日视图右栏 / 手机底部抽屉共用） */

function DayPanel({
  data,
  date,
  showHabits,
  onToggle,
  onEdit,
  onCreate,
}: {
  data: AppData
  date: string
  showHabits: boolean
  onToggle: (item: PlanInstance) => void
  onEdit: (item: PlanInstance) => void
  onCreate: () => void
}) {
  const all = plansOn(data, date)
  const items = showHabits ? all : all.filter((item) => !isDailyHabit(item.plan))
  const doneCount = items.filter((item) => item.done).length
  return (
    <section className="day-panel" aria-label={`${date} 计划清单`}>
      <header className="day-panel__head">
        <div>
          <div className="day-panel__date">{mdLabel(date)}</div>
          <div className="day-panel__sub">
            {weekdayCn(date)} · 完成 {doneCount}/{items.length}
          </div>
        </div>
        <Button variant="tonal" small icon="add" onClick={onCreate}>
          新建
        </Button>
      </header>
      {items.length === 0 ? (
        <Empty icon="event_available" title="这一天还没有安排" text="点右上角「新建」添加一条计划。" />
      ) : (
        <div className="day-panel__list">
          {items.map((item) => {
            const badges = planBadges(item.plan)
            return (
              <div key={item.plan.id} className="dp-row" data-done={item.done ? 'true' : 'false'}>
                <Check
                  checked={item.done}
                  label={item.done ? `撤销完成 ${item.plan.title}` : `完成 ${item.plan.title}`}
                  onChange={() => onToggle(item)}
                />
                <button type="button" className="dp-row__body" onClick={() => onEdit(item)}>
                  <span className="dp-row__title">{item.plan.title}</span>
                  <span className="dp-row__meta">
                    <span className="tnum">{item.plan.isAllDay ? '全天' : timeRangeLabel(item.plan)}</span>
                    {badges.repeat ? <span className="micro-tag">{badges.repeat}</span> : null}
                  </span>
                </button>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}

/* ================================================================== 年视图 */

function YearView({
  data,
  year,
  weekStart,
  today,
  onOpenMonth,
}: {
  data: AppData
  year: number
  weekStart: 1 | 7
  today: string
  onOpenMonth: (month: number) => void
}) {
  return (
    <div className="year-grid">
      {Array.from({ length: 12 }, (_, index) => {
        const month = index + 1
        const dates = monthGrid(year, month, weekStart)
        const cells = dates.map((date) => heatLevelOf(data, date, today))
        const inMonth = cells.filter((cell) => monthOf(cell.date) === month)
        const scheduled = inMonth.filter((cell) => cell.total > 0).length
        return (
          <button
            key={month}
            type="button"
            className="mini-month"
            onClick={() => onOpenMonth(month)}
            aria-label={`${month} 月，${scheduled} 天有计划`}
          >
            <div className="mini-month__head">
              <span className="mini-month__title">{month} 月</span>
            </div>
            <div className="mini-month__grid">
              {cells.map((cell) => (
                <span
                  key={cell.date}
                  className="mini-day"
                  data-level={monthOf(cell.date) === month ? cell.level : -1}
                  data-future={cell.future ? 'true' : 'false'}
                  title={cell.total > 0 ? `${cell.date} · ${Math.round(cell.pct * 100)}%` : cell.date}
                />
              ))}
            </div>
          </button>
        )
      })}
    </div>
  )
}

/** 供调试脚本读取：当前 URL 视图映射（不参与渲染） */
export const CALENDAR_HOUR_HEIGHT = HOUR_HEIGHT
