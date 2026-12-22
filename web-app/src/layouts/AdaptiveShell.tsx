import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Icon, IconButton, useWidth } from '../components/ui'
import { navigate, path, type PageName, type Route } from '../router/router'
import { mdLabel, todayIso, weekdayCn } from '../date'

const NAV: Array<{ page: PageName; label: string; icon: string }> = [
  { page: 'overview', label: '概览', icon: 'dashboard' },
  { page: 'tasks', label: '今日任务', icon: 'check_circle' },
  { page: 'calendar', label: '日历', icon: 'calendar_month' },
]

/** 几何矢量 Logo：圆角方框 + 对勾（替代旧版纯文字「计」） */
export function BrandLogo({ size = 40 }: { size?: number }) {
  return (
    <span className="brand__mark" style={{ width: size, height: size }} aria-hidden="true">
      <svg
        viewBox="0 0 24 24"
        width={Math.round(size * 0.62)}
        height={Math.round(size * 0.62)}
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <rect x="3.5" y="4.5" width="17" height="16" rx="4.5" />
        <path d="M8 11.6l2.6 2.6L16 8.8" />
      </svg>
    </span>
  )
}

export function AdaptiveShell({
  route,
  title,
  subtitle,
  onThemeToggle,
  themeIcon,
  themeLabel,
  onNewPlan,
  children,
}: {
  route: Route
  title: string
  subtitle?: string
  onThemeToggle: () => void
  themeIcon: string
  themeLabel: string
  /** 仅手机竖屏 FAB 使用：直接打开「新建计划」 */
  onNewPlan: () => void
  children: ReactNode
}) {
  const width = useWidth()
  const compact = width < 600
  const expanded = width >= 840
  const [collapsed, setCollapsed] = useState(false)
  const mainRef = useRef<HTMLElement>(null)
  const today = todayIso()
  // 概览页自带单行 Header（时钟 + 问候语 + 新建计划），非手机端隐藏重复的 AppBar 标题行，省出垂直空间
  const hideAppbar = route.page === 'overview' && !compact

  // 窗口从窄变宽时确保侧栏状态合理（无副作用）
  useEffect(() => {
    if (!expanded) setCollapsed(false)
  }, [expanded])

  return (
    <div className="app">
      {!compact ? (
        <aside className="app__side" data-collapsed={expanded && collapsed ? 'true' : 'false'}>
          <div className="brand">
            <BrandLogo size={40} />
            <div className="brand__text">
              <span className="brand__title">Daymark</span>
              <span className="brand__sub">
                {mdLabel(today)} {weekdayCn(today)}
              </span>
            </div>
            <IconButton icon={themeIcon} label={`主题：${themeLabel}（点击切换）`} onClick={onThemeToggle} />
            {expanded ? (
              <IconButton
                icon={collapsed ? 'left_panel_open' : 'left_panel_close'}
                label={collapsed ? '展开侧边栏' : '收起侧边栏'}
                onClick={() => setCollapsed((v) => !v)}
              />
            ) : null}
          </div>

          <nav aria-label="主导航" className="side-nav">
            {NAV.map((item) => (
              <button
                key={item.page}
                type="button"
                className="nav-item"
                aria-current={route.page === item.page ? 'page' : undefined}
                onClick={() => navigate(path(item.page))}
                title={item.label}
              >
                <Icon name={item.icon} fill={route.page === item.page} />
                <span>{item.label}</span>
              </button>
            ))}
          </nav>

          <span className="spacer" />

          <button
            type="button"
            className="nav-item"
            aria-current={route.page === 'settings' ? 'page' : undefined}
            onClick={() => navigate(path('settings'))}
            title="设置与数据"
          >
            <Icon name="settings" fill={route.page === 'settings'} />
            <span>设置与数据</span>
          </button>
        </aside>
      ) : null}

      <main className="app__main" ref={mainRef}>
        {!hideAppbar ? (
          <header className="appbar">
            {compact ? <BrandLogo size={32} /> : null}
            <div className="appbar__titles">
              <h1 className="appbar__title">{title}</h1>
              {subtitle ? <div className="appbar__sub">{subtitle}</div> : null}
            </div>
            <div className="appbar__actions">
              {compact ? <IconButton icon={themeIcon} label={`主题：${themeLabel}（点击切换）`} onClick={onThemeToggle} /> : null}
            </div>
          </header>
        ) : null}
        {children}
      </main>

      {compact ? (
        <nav className="bottom-nav" aria-label="主导航">
          {[...NAV, { page: 'settings' as PageName, label: '设置', icon: 'settings' }].map((item) => (
            <button
              key={item.page}
              type="button"
              aria-current={route.page === item.page ? 'page' : undefined}
              onClick={() => navigate(path(item.page))}
            >
              <span className="bottom-nav__pill">
                <Icon name={item.icon} fill={route.page === item.page} />
              </span>
              {item.label}
            </button>
          ))}
        </nav>
      ) : null}

      {compact && route.page !== 'settings' ? (
        <button type="button" className="fab fab--round" aria-label="新建计划" title="新建计划" onClick={onNewPlan}>
          <Icon name="add" size={26} />
        </button>
      ) : null}
    </div>
  )
}
