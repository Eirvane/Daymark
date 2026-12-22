import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'

/* ------------------------------------------------------------------ Icon */

export function Icon({
  name,
  fill = false,
  size,
  weight,
  className = '',
  style,
}: {
  name: string
  fill?: boolean
  size?: number
  weight?: number
  className?: string
  style?: CSSProperties
}) {
  return (
    <span
      aria-hidden="true"
      className={`ms ${className}`}
      style={{
        ...(size ? { fontSize: `${size}px` } : null),
        ...(fill ? { ['--icon-fill' as string]: 1 } : null),
        ...(weight ? { ['--icon-weight' as string]: weight } : null),
        ...style,
      }}
    >
      {name}
    </span>
  )
}

/* ------------------------------------------------------------------ Button */

type ButtonVariant = 'filled' | 'tonal' | 'outlined' | 'text' | 'danger'

export function Button({
  children,
  variant = 'filled',
  icon,
  onClick,
  disabled,
  type = 'button',
  small,
  className = '',
  title,
}: {
  children?: ReactNode
  variant?: ButtonVariant
  icon?: string
  onClick?: () => void
  disabled?: boolean
  type?: 'button' | 'submit'
  small?: boolean
  className?: string
  title?: string
}) {
  return (
    <button
      type={type}
      className={`btn btn--${variant}${small ? ' btn--small' : ''} ${className}`}
      onClick={onClick}
      disabled={disabled}
      title={title}
    >
      {icon ? <Icon name={icon} /> : null}
      {children}
    </button>
  )
}

export function IconButton({
  icon,
  label,
  onClick,
  selected,
  fill,
  className = '',
  disabled,
}: {
  icon: string
  label: string
  onClick?: () => void
  selected?: boolean
  fill?: boolean
  className?: string
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      className={`icon-btn ${className}`}
      aria-label={label}
      title={label}
      aria-pressed={selected}
      data-selected={selected ? 'true' : 'false'}
      onClick={onClick}
      disabled={disabled}
    >
      <Icon name={icon} fill={fill ?? selected} />
    </button>
  )
}

/* ------------------------------------------------------------------ Card */

export function Card({
  children,
  variant,
  className = '',
  style,
  as = 'div',
  onClick,
  ariaLabel,
}: {
  children: ReactNode
  variant?: 'hero' | 'high' | 'low' | 'flat' | 'tonal'
  className?: string
  style?: CSSProperties
  as?: 'div' | 'section' | 'article'
  onClick?: () => void
  ariaLabel?: string
}) {
  const classes = `card${variant ? ` card--${variant}` : ''} ${className}`
  if (onClick) {
    return (
      <button type="button" className={classes} style={style} onClick={onClick} aria-label={ariaLabel}>
        {children}
      </button>
    )
  }
  const Tag = as
  return (
    <Tag className={classes} style={style}>
      {children}
    </Tag>
  )
}

export function CardHead({
  title,
  subtitle,
  icon,
  action,
  onClick,
}: {
  title: ReactNode
  subtitle?: ReactNode
  icon?: string
  action?: ReactNode
  onClick?: () => void
}) {
  const content = (
    <>
      {icon ? (
        <span className="kpi__icon" style={{ width: 26, height: 26 }}>
          <Icon name={icon} size={16} />
        </span>
      ) : null}
      <span className="card__title">{title}</span>
      {subtitle ? <span className="card__sub">{subtitle}</span> : null}
      <span className="spacer" />
      {action}
      {onClick ? <Icon name="chevron_right" size={18} className="dim" /> : null}
    </>
  )
  if (onClick) {
    return (
      <button type="button" className="card__head" onClick={onClick} style={{ width: '100%', textAlign: 'left' }}>
        {content}
      </button>
    )
  }
  return <div className="card__head">{content}</div>
}

/* ------------------------------------------------------------------ Chip / Tag */

export function Chip({
  children,
  selected,
  onClick,
  icon,
  className = '',
  container,
  onContainer,
}: {
  children: ReactNode
  selected?: boolean
  onClick?: () => void
  icon?: string
  className?: string
  container?: string
  onContainer?: string
}) {
  const accent = container
    ? ({ ['--chip-container' as string]: container, ['--chip-on-container' as string]: onContainer } as CSSProperties)
    : undefined
  return (
    <button
      type="button"
      className={`chip${container ? ' chip--accent' : ''} ${className}`}
      data-selected={selected ? 'true' : 'false'}
      aria-pressed={selected}
      onClick={onClick}
      style={accent}
    >
      {selected && !container ? <Icon name="check" size={16} /> : null}
      {icon ? <Icon name={icon} size={16} /> : null}
      {children}
    </button>
  )
}

export function Tag({
  children,
  container,
  onContainer,
  dot,
  className = '',
}: {
  children: ReactNode
  container?: string
  onContainer?: string
  dot?: string
  className?: string
}) {
  return (
    <span
      className={`tag ${className}`}
      style={{
        ...(container ? { ['--tag-container' as string]: container } : null),
        ...(onContainer ? { ['--tag-on-container' as string]: onContainer } : null),
      }}
    >
      {dot ? <span className="dot" style={{ background: dot }} /> : null}
      {children}
    </span>
  )
}

/* ------------------------------------------------------------------ Progress */

export function Bar({ value, color, thin, thick }: { value: number; color?: string; thin?: boolean; thick?: boolean }) {
  const pct = Math.min(100, Math.max(0, value * 100))
  return (
    <div
      className={`bar${thin ? ' bar--thin' : ''}${thick ? ' bar--thick' : ''}`}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pct)}
    >
      <div
        className="bar__fill"
        style={{ width: `${pct}%`, ...(color ? { ['--bar-color' as string]: color } : null) }}
      />
    </div>
  )
}

export function Ring({
  value,
  size = 132,
  thickness = 14,
  color,
  label,
  sublabel,
}: {
  value: number
  size?: number
  thickness?: number
  color?: string
  label?: string
  sublabel?: string
}) {
  const pct = Math.min(1, Math.max(0, value))
  const r = (size - thickness) / 2
  const c = 2 * Math.PI * r
  const stroke = color ?? 'var(--md-sys-color-primary)'
  return (
    <div className="ring" style={{ width: size, height: size }}>
      <svg width={size} height={size} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--md-sys-color-surface-container-highest)" strokeWidth={thickness} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={stroke}
          strokeWidth={thickness}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - pct)}
          style={{ transition: 'stroke-dashoffset var(--motion-spatial)' }}
        />
      </svg>
      <div className="ring__value">
        <div>
          <div className="ring__num tnum">{label ?? `${Math.round(pct * 100)}%`}</div>
          {sublabel ? <div className="ring__unit">{sublabel}</div> : null}
        </div>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ Check（48px 热区 + 形状变形） */

export function Check({
  checked,
  onChange,
  color,
  label,
}: {
  checked: boolean
  onChange: () => void
  color?: string
  label: string
}) {
  return (
    <button
      type="button"
      className="check"
      data-checked={checked ? 'true' : 'false'}
      aria-pressed={checked}
      aria-label={label}
      title={label}
      onClick={(event) => {
        event.stopPropagation()
        onChange()
      }}
      style={color ? { ['--check-color' as string]: color } : undefined}
    >
      <span className="check__ring">
        <Icon name="check" />
      </span>
    </button>
  )
}

/* ------------------------------------------------------------------ 浮层栈（返回键优先关闭最上层） */

const sheetStack: Array<() => void> = []

export function closeTopSheet(): boolean {
  const close = sheetStack[sheetStack.length - 1]
  if (!close) return false
  close()
  return true
}

/* ------------------------------------------------------------------ Sheet */

export type SheetVariant = 'side' | 'bottom' | 'dialog'

export function Sheet({
  open,
  onClose,
  title,
  subtitle,
  children,
  actions,
  variant = 'side',
  labelledBy,
}: {
  open: boolean
  onClose: () => void
  title: ReactNode
  subtitle?: ReactNode
  children: ReactNode
  actions?: ReactNode
  variant?: SheetVariant
  labelledBy?: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const autoId = useId()
  const titleId = labelledBy ?? autoId
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useEffect(() => {
    if (!open) return
    const close = () => closeRef.current()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        close()
      }
    }
    document.addEventListener('keydown', onKey)
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    sheetStack.push(close)
    const timer = window.setTimeout(() => {
      const focusable = ref.current?.querySelector<HTMLElement>(
        'input, textarea, select, button, [tabindex]:not([tabindex="-1"])',
      )
      focusable?.focus()
    }, 60)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = previousOverflow
      const index = sheetStack.lastIndexOf(close)
      if (index >= 0) sheetStack.splice(index, 1)
      window.clearTimeout(timer)
    }
  }, [open])

  if (!open) return null

  return createPortal(
    <>
      <div className="scrim" onClick={onClose} aria-hidden="true" />
      <div
        ref={ref}
        className={`sheet sheet--${variant}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="sheet__head">
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="sheet__title" id={titleId}>
              {title}
            </div>
            {subtitle ? <div className="sheet__sub">{subtitle}</div> : null}
          </div>
          <IconButton icon="close" label="关闭" onClick={onClose} />
        </div>
        <div className="sheet__body">{children}</div>
        {actions ? <div className="sheet__actions">{actions}</div> : null}
      </div>
    </>,
    document.body,
  )
}

/* ------------------------------------------------------------------ Popover（迷你快捷气泡） */

export interface AnchorRect {
  left: number
  top: number
  right: number
  bottom: number
  width: number
  height: number
}

export function Popover({
  open,
  anchor,
  onClose,
  children,
  label,
  width = 248,
}: {
  open: boolean
  anchor: AnchorRect | null
  onClose: () => void
  children: ReactNode
  label: string
  width?: number
}) {
  const ref = useRef<HTMLDivElement>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)

  useEffect(() => {
    if (!open) return
    const close = () => closeRef.current()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        close()
      }
    }
    document.addEventListener('keydown', onKey)
    sheetStack.push(close)
    return () => {
      document.removeEventListener('keydown', onKey)
      const index = sheetStack.lastIndexOf(close)
      if (index >= 0) sheetStack.splice(index, 1)
    }
  }, [open])

  useLayoutEffect(() => {
    if (!open || !anchor) {
      setPos(null)
      return
    }
    const height = ref.current?.offsetHeight ?? 200
    const margin = 8
    const vw = window.innerWidth
    const vh = window.innerHeight
    let left = Math.min(Math.max(margin, anchor.left), Math.max(margin, vw - width - margin))
    let top = anchor.bottom + 6
    if (top + height > vh - margin) {
      const above = anchor.top - height - 6
      top = above >= margin ? above : Math.max(margin, vh - height - margin)
    }
    setPos({ left, top })
  }, [open, anchor, width, children])

  if (!open || !anchor) return null

  return createPortal(
    <>
      <div className="popover-scrim" onClick={onClose} aria-hidden="true" />
      <div
        ref={ref}
        className="popover"
        role="dialog"
        aria-label={label}
        style={{ width, left: pos?.left ?? -9999, top: pos?.top ?? -9999, visibility: pos ? 'visible' : 'hidden' }}
      >
        {children}
      </div>
    </>,
    document.body,
  )
}

/* ------------------------------------------------------------------ Field */

export function Field({
  label,
  value,
  onChange,
  placeholder,
  hint,
  error,
  textarea,
  type = 'text',
  min,
  max,
  id: idProp,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  placeholder?: string
  hint?: string
  error?: string
  textarea?: boolean
  type?: string
  min?: number | string
  max?: number | string
  id?: string
}) {
  const autoId = useId()
  const id = idProp ?? autoId
  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>
        {label}
      </label>
      {textarea ? (
        <textarea
          id={id}
          className="input"
          rows={3}
          value={value}
          placeholder={placeholder}
          onChange={(event) => onChange(event.target.value)}
          aria-invalid={Boolean(error)}
        />
      ) : (
        <input
          id={id}
          className="input"
          type={type}
          value={value}
          placeholder={placeholder}
          onChange={(event) => onChange(event.target.value)}
          aria-invalid={Boolean(error)}
          min={min}
          max={max}
        />
      )}
      {error ? <span className="field__error">{error}</span> : null}
      {!error && hint ? <span className="field__hint">{hint}</span> : null}
    </div>
  )
}

export function SwitchRow({
  title,
  subtitle,
  checked,
  onChange,
}: {
  title: string
  subtitle?: string
  checked: boolean
  onChange: (next: boolean) => void
}) {
  return (
    <div className="switch-row">
      <div className="switch-row__text">
        <div className="switch-row__title">{title}</div>
        {subtitle ? <div className="switch-row__sub">{subtitle}</div> : null}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={title}
        className="switch"
        onClick={() => onChange(!checked)}
      />
    </div>
  )
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: Array<{ value: T; label: string; icon?: string }>
  value: T
  onChange: (value: T) => void
  label: string
}) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.icon ? <Icon name={option.icon} size={16} style={{ marginRight: 6 }} /> : null}
          {option.label}
        </button>
      ))}
    </div>
  )
}

/* ------------------------------------------------------------------ Empty */

export function Empty({ icon = 'inbox', title, text, action }: { icon?: string; title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="empty">
      <span className="empty__icon">
        <Icon name={icon} fill />
      </span>
      <div className="empty__title">{title}</div>
      {text ? <div className="empty__text">{text}</div> : null}
      {action}
    </div>
  )
}

/* ------------------------------------------------------------------ Snackbar */

interface SnackState {
  message: string
  actionLabel?: string
  onAction?: () => void
  /** 毫秒；不传默认 5000，概览打卡撤销用 3000 */
  duration?: number
}

interface SnackContextValue {
  show: (state: SnackState) => void
  hide: () => void
}

const SnackContext = createContext<SnackContextValue>({ show: () => undefined, hide: () => undefined })

export function SnackbarProvider({ children }: { children: ReactNode }) {
  const [snack, setSnack] = useState<SnackState | null>(null)
  const timer = useRef<number | undefined>(undefined)

  const hide = useCallback(() => {
    window.clearTimeout(timer.current)
    setSnack(null)
  }, [])

  const show = useCallback((state: SnackState) => {
    setSnack(state)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setSnack(null), state.duration ?? 5000)
  }, [])

  const value = useMemo(() => ({ show, hide }), [show, hide])

  return (
    <SnackContext.Provider value={value}>
      {children}
      {snack
        ? createPortal(
            <div className="snackbar" role="status" aria-live="polite">
              <span style={{ flex: 1 }}>{snack.message}</span>
              {snack.actionLabel ? (
                <button
                  type="button"
                  className="snackbar__action"
                  onClick={() => {
                    snack.onAction?.()
                    hide()
                  }}
                >
                  {snack.actionLabel}
                </button>
              ) : null}
              <button
                type="button"
                className="icon-btn"
                style={{ width: 28, height: 28, color: 'inherit' }}
                aria-label="关闭提示"
                onClick={hide}
              >
                <Icon name="close" size={16} />
              </button>
            </div>,
            document.body,
          )
        : null}
    </SnackContext.Provider>
  )
}

export function useSnackbar(): SnackContextValue {
  return useContext(SnackContext)
}

/* ------------------------------------------------------------------ hooks */

export function useCompact(): boolean {
  const [compact, setCompact] = useState(() => window.innerWidth < 600)
  useEffect(() => {
    const query = window.matchMedia('(max-width: 599px)')
    const handler = () => setCompact(query.matches)
    handler()
    query.addEventListener('change', handler)
    return () => query.removeEventListener('change', handler)
  }, [])
  return compact
}

export function useWidth(): number {
  const [width, setWidth] = useState(() => window.innerWidth)
  useEffect(() => {
    const handler = () => setWidth(window.innerWidth)
    window.addEventListener('resize', handler)
    return () => window.removeEventListener('resize', handler)
  }, [])
  return width
}
