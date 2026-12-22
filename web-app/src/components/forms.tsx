import { useEffect, useState } from 'react'
import type { Plan, RepeatType } from '../types'
import { REMINDER_OPTIONS, WEEKDAY_NAMES } from '../types'
import { Button, Chip, Field, Sheet, SwitchRow, useCompact } from './ui'
import { savePlan, useAppData } from '../store/store'
import { todayIso } from '../date'

/** 页面打开「新建/编辑计划」抽屉的统一回调（由 App 注入同一个表单实例） */
export type OpenPlan = (options: { editing?: Plan | null; date?: string; start?: string }) => void

/**
 * 全站唯一的「新建 / 编辑计划」表单抽屉：
 * 平板 / 桌面端统一右侧 side，手机竖屏统一底部 bottom。
 * 仅保留 4 组配置：计划名、日期与时间、重复频率（+可选结束日期）、提醒开关。
 */
export function PlanFormSheet({
  open,
  onClose,
  editing,
  defaultDate,
  defaultStart,
}: {
  open: boolean
  onClose: () => void
  editing?: Plan | null
  defaultDate?: string
  defaultStart?: string
}) {
  const compact = useCompact()
  const data = useAppData()
  const defaultOffset = data?.settings.defaultReminderOffsetMinutes ?? 5
  const [title, setTitle] = useState('')
  const [date, setDate] = useState(todayIso())
  const [allDay, setAllDay] = useState(false)
  const [startTime, setStartTime] = useState('09:00')
  const [endTime, setEndTime] = useState('')
  const [repeatType, setRepeatType] = useState<RepeatType>('once')
  const [intervalDays, setIntervalDays] = useState('1')
  const [days, setDays] = useState<number[]>([])
  const [endDate, setEndDate] = useState('')
  const [reminderEnabled, setReminderEnabled] = useState(false)
  const [offset, setOffset] = useState(0)
  const [error, setError] = useState('')
  const [timeError, setTimeError] = useState('')

  useEffect(() => {
    if (!open) return
    if (editing) {
      setTitle(editing.title)
      setDate(editing.startDate)
      setAllDay(editing.isAllDay)
      setStartTime(editing.startTime ?? '09:00')
      setEndTime(editing.endTime ?? '')
      setRepeatType(editing.repeatType)
      setIntervalDays(String(editing.intervalDays ?? 1))
      setDays(editing.daysOfWeek ?? [])
      setEndDate(editing.endDate ?? '')
      setReminderEnabled(editing.reminderEnabled)
      setOffset(editing.reminderOffsetMinutes ?? 0)
    } else {
      setTitle('')
      setDate(defaultDate ?? todayIso())
      setAllDay(false)
      setStartTime(defaultStart ?? '09:00')
      setEndTime('')
      setRepeatType('once')
      setIntervalDays('1')
      setDays([])
      setEndDate('')
      setReminderEnabled(false)
      setOffset(defaultOffset)
    }
    setError('')
    setTimeError('')
  }, [open, editing, defaultDate, defaultStart, defaultOffset])

  const submit = async () => {
    if (!title.trim()) {
      setError('请填写计划名称')
      return
    }
    if (!allDay && endTime && endTime <= startTime) {
      setTimeError('结束时间需要晚于开始时间')
      return
    }
    const interval = Math.max(1, Math.round(Number(intervalDays) || 1))
    if (repeatType === 'weekly' && days.length === 0) {
      setError('「每周固定日」至少选择一天')
      return
    }
    if (repeatType !== 'once' && endDate && endDate < date) {
      setError('结束日期不能早于开始日期')
      return
    }
    await savePlan({
      id: editing?.id,
      title: title.trim(),
      startDate: date,
      endDate: repeatType === 'once' ? undefined : endDate || undefined,
      isAllDay: allDay,
      startTime: allDay ? undefined : startTime,
      endTime: allDay ? undefined : endTime || undefined,
      repeatType,
      intervalDays: repeatType === 'interval' ? interval : undefined,
      daysOfWeek: repeatType === 'weekly' ? days : undefined,
      reminderEnabled,
      reminderOffsetMinutes: reminderEnabled ? offset : undefined,
      exDates: editing?.exDates,
      archived: editing?.archived,
    })
    onClose()
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={editing ? '编辑计划' : '新建计划'}
      variant={compact ? 'bottom' : 'side'}
      actions={
        <>
          <Button variant="text" onClick={onClose}>
            取消
          </Button>
          <Button variant="filled" icon="check" onClick={() => void submit()}>
            保存
          </Button>
        </>
      }
    >
      {/* 1. 计划名 */}
      <Field label="计划名称" value={title} onChange={setTitle} placeholder="例如：背单词 / 项目评审会" error={error} />

      {/* 2. 日期与时间 */}
      <Field label={repeatType === 'once' ? '日期' : '开始日期'} type="date" value={date} onChange={setDate} />
      <SwitchRow title="全天 / 不限时间" checked={allDay} onChange={setAllDay} />
      {!allDay ? (
        <div className="field">
          <div className="grid-2">
            <Field label="开始时间" type="time" value={startTime} onChange={setStartTime} />
            <Field label="结束时间（可选）" type="time" value={endTime} onChange={setEndTime} />
          </div>
          {timeError ? <span className="field__error">{timeError}</span> : null}
        </div>
      ) : null}

      {/* 3. 重复频率 */}
      <div className="field">
        <span className="field__label">重复频率</span>
        <div className="scroll-x" role="group" aria-label="重复频率">
          <Chip selected={repeatType === 'once'} onClick={() => setRepeatType('once')}>
            仅今天
          </Chip>
          <Chip selected={repeatType === 'interval'} onClick={() => setRepeatType('interval')}>
            每隔几天
          </Chip>
          <Chip selected={repeatType === 'weekly'} onClick={() => setRepeatType('weekly')}>
            每周固定日
          </Chip>
        </div>
      </div>

      {repeatType === 'interval' ? (
        <div className="repeat-inline">
          <span>每</span>
          <input
            className="input input--dense repeat-inline__num tnum"
            inputMode="numeric"
            value={intervalDays}
            aria-label="间隔天数"
            onChange={(event) => setIntervalDays(event.target.value.replace(/[^\d]/g, ''))}
          />
          <span>天一次</span>
        </div>
      ) : null}

      {repeatType === 'weekly' ? (
        <div className="field">
          <span className="field__label">每周固定的日子</span>
          <div className="weekday-picker" role="group" aria-label="每周固定日">
            {WEEKDAY_NAMES.map((name, index) => {
              const value = index + 1
              const selected = days.includes(value)
              return (
                <button
                  key={name}
                  type="button"
                  className="day-toggle"
                  data-selected={selected ? 'true' : 'false'}
                  aria-pressed={selected}
                  aria-label={`周${name}`}
                  onClick={() =>
                    setDays(selected ? days.filter((d) => d !== value) : [...days, value].sort((a, b) => a - b))
                  }
                >
                  {name}
                </button>
              )
            })}
          </div>
        </div>
      ) : null}

      {repeatType !== 'once' ? (
        <Field label="结束日期（可选）" type="date" value={endDate} onChange={setEndDate} />
      ) : null}

      {/* 4. 提醒开关 */}
      <SwitchRow
        title="提醒"
        checked={reminderEnabled}
        onChange={(next) => {
          setReminderEnabled(next)
          if (next) setOffset(defaultOffset)
        }}
      />
      {reminderEnabled ? (
        <div className="reminder-reveal" role="group" aria-label="提醒提前量">
          <div className="scroll-x">
            {REMINDER_OPTIONS.map((option) => (
              <Chip key={option.value} selected={offset === option.value} onClick={() => setOffset(option.value)}>
                {option.label}
              </Chip>
            ))}
          </div>
        </div>
      ) : null}
    </Sheet>
  )
}
