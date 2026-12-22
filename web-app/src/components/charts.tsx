import { useMemo, type CSSProperties } from 'react'
import type { PercentCell } from '../store/selectors'
import { monthOf } from '../date'

/**
 * 百分比制打卡热力图（纯展示、无任何点击交互）：
 * - 列 = 周，行 = 周起始日起的 7 天（遵守 settings.weekStart）；
 * - 格子宽度自适应撑满卡片（grid 1fr 列），不再固定像素；
 * - 月份标签只在跨月列出现，且与上一个标签至少间隔 3 列，杜绝「9月10月」重叠。
 */
export function PercentHeatmap({ columns, weekStart }: { columns: PercentCell[][]; weekStart: 1 | 7 }) {
  const weeks = columns.length
  const weekdays = useMemo(
    () => [0, 1, 2, 3, 4, 5, 6].map((row) => (((weekStart - 1 + row) % 7) + 1)),
    [weekStart],
  )

  const labels = useMemo(() => {
    const out: string[] = []
    let lastLabelCol = -99
    for (let i = 0; i < columns.length; i++) {
      const first = columns[i][0]?.date
      if (!first) {
        out.push('')
        continue
      }
      const prevFirst = columns[i - 1]?.[0]?.date
      const isChange = !prevFirst || monthOf(prevFirst) !== monthOf(first)
      if (isChange && i - lastLabelCol >= 3) {
        out.push(`${monthOf(first)} 月`)
        lastLabelCol = i
      } else if (isChange && i === 0) {
        out.push(`${monthOf(first)} 月`)
        lastLabelCol = i
      } else {
        out.push('')
      }
    }
    return out
  }, [columns])

  const gridStyle = { ['--weeks' as string]: weeks } as CSSProperties

  return (
    <div className="pheat">
      <div className="pheat__months" style={gridStyle} aria-hidden="true">
        <span className="pheat__months-spacer" />
        <div className="pheat__months-grid">
          {labels.map((label, index) => (
            <span key={index}>{label}</span>
          ))}
        </div>
      </div>
      <div className="pheat__body">
        <div className="pheat__row-labels" aria-hidden="true">
          {weekdays.map((weekday) => (
            <span key={weekday} className={weekday % 2 === 1 ? '' : 'faint'}>
              {['', '一', '', '三', '', '五', ''][weekday - 1]}
            </span>
          ))}
        </div>
        <div className="pheat__grid" style={gridStyle} role="img" aria-label="近 12 周每日完成率热力图">
          {columns.map((column) =>
            column.map((cell) => (
              <span
                key={cell.date}
                className="pheat__cell"
                data-level={cell.level}
                data-future={cell.future ? 'true' : 'false'}
                title={
                  cell.future
                    ? `${cell.date} · 未到`
                    : cell.total === 0
                      ? `${cell.date} · 无计划`
                      : `${cell.date} · 完成 ${cell.done}/${cell.total}（${Math.round(cell.pct * 100)}%）`
                }
              />
            )),
          )}
        </div>
      </div>
      <div className="heatmap-legend" aria-hidden="true">
        <span>少</span>
        {[0, 1, 2, 3, 4].map((level) => (
          <i key={level} data-level={level} />
        ))}
        <span>多</span>
        <span style={{ marginLeft: 'auto' }}>按当日完成率着色 · 100% 全清为最高档</span>
      </div>
    </div>
  )
}
