import {
  argbFromHex,
  hexFromArgb,
  Hct,
  Blend,
  MaterialDynamicColors as MDC,
  SchemeTonalSpot,
  TonalPalette,
  type DynamicColor,
} from '@material/material-color-utilities'
import type { PlannerSettings } from '../types'

/**
 * 动态配色：以 seed 生成完整语义色方案（浅色 / 深色 / 对比度等级）。
 * From M3: 角色来自 MaterialDynamicColors（color.md / color-schemes.md）。
 *
 * Project Design Decision：继续使用 SchemeTonalSpot 而非 SchemeExpressive——
 * 后者会把主色板 hue 旋转 +240°，用户选 #5B6AE0 会看到绿色界面；表达力由形状 / 动效 /
 * 字体 / 布局承担，不靠翻转色相。
 */

export type ThemeMode = 'system' | 'light' | 'dark'

export interface SeedPreset {
  id: string
  name: string
  hex: string
}

export const SEED_PRESETS: SeedPreset[] = [
  { id: 'indigo', name: '星夜靛蓝', hex: '#5B6AE0' },
  { id: 'sage', name: '鼠尾草绿', hex: '#3D7A5E' },
  { id: 'terracotta', name: '暖陶赤赭', hex: '#B85D3B' },
  { id: 'teal', name: '深海青釉', hex: '#2B6E7D' },
  { id: 'iris', name: '鸢尾柔紫', hex: '#7C5CBF' },
]

/** 组色 / 强调色原始种子（日历块、强调条使用） */
export const ACCENT_SEEDS = [
  '#5B6AE0',
  '#3D7A5E',
  '#2B6E7D',
  '#9A6B1F',
  '#B85D3B',
  '#7C5CBF',
  '#A34A67',
  '#61695C',
]

const ROLE_PAIRS: Array<[string, DynamicColor]> = [
  ['primary', MDC.primary],
  ['on-primary', MDC.onPrimary],
  ['primary-container', MDC.primaryContainer],
  ['on-primary-container', MDC.onPrimaryContainer],
  ['secondary', MDC.secondary],
  ['on-secondary', MDC.onSecondary],
  ['secondary-container', MDC.secondaryContainer],
  ['on-secondary-container', MDC.onSecondaryContainer],
  ['tertiary', MDC.tertiary],
  ['on-tertiary', MDC.onTertiary],
  ['tertiary-container', MDC.tertiaryContainer],
  ['on-tertiary-container', MDC.onTertiaryContainer],
  ['error', MDC.error],
  ['on-error', MDC.onError],
  ['error-container', MDC.errorContainer],
  ['on-error-container', MDC.onErrorContainer],
  ['surface', MDC.surface],
  ['surface-dim', MDC.surfaceDim],
  ['surface-bright', MDC.surfaceBright],
  ['surface-container-lowest', MDC.surfaceContainerLowest],
  ['surface-container-low', MDC.surfaceContainerLow],
  ['surface-container', MDC.surfaceContainer],
  ['surface-container-high', MDC.surfaceContainerHigh],
  ['surface-container-highest', MDC.surfaceContainerHighest],
  ['surface-variant', MDC.surfaceVariant],
  ['on-surface', MDC.onSurface],
  ['on-surface-variant', MDC.onSurfaceVariant],
  ['inverse-surface', MDC.inverseSurface],
  ['inverse-on-surface', MDC.inverseOnSurface],
  ['inverse-primary', MDC.inversePrimary],
  ['outline', MDC.outline],
  ['outline-variant', MDC.outlineVariant],
  ['shadow', MDC.shadow],
  ['scrim', MDC.scrim],
  ['surface-tint', MDC.surfaceTint],
]

export interface ResolvedTheme {
  dark: boolean
  seedHex: string
  roles: Record<string, string>
  accents: Array<{ base: string; container: string; onContainer: string }>
}

/** 单例缓存：同一 seed/dark/contrast 不必重复跑 HCT 算法 */
const cache = new Map<string, ResolvedTheme>()

export function resolveTheme(seedHex: string, dark: boolean, contrast = 0): ResolvedTheme {
  const key = `${seedHex}|${dark}|${contrast}`
  const hit = cache.get(key)
  if (hit) return hit

  const scheme = new SchemeTonalSpot(Hct.fromInt(argbFromHex(seedHex)), dark, contrast)
  const roles: Record<string, string> = {}
  for (const [name, color] of ROLE_PAIRS) {
    roles[name] = hexFromArgb(color.getArgb(scheme))
  }

  const accents = ACCENT_SEEDS.map((hex) => {
    // From M3: Blend.harmonize 让强调色向当前主题主色轻微靠拢
    const harmonized = Blend.harmonize(argbFromHex(hex), argbFromHex(seedHex))
    const palette = TonalPalette.fromHct(Hct.fromInt(harmonized))
    return {
      base: hexFromArgb(palette.tone(dark ? 80 : 40)),
      container: hexFromArgb(palette.tone(dark ? 30 : 90)),
      onContainer: hexFromArgb(palette.tone(dark ? 90 : 10)),
    }
  })

  const resolved: ResolvedTheme = { dark, seedHex, roles, accents }
  cache.set(key, resolved)
  return resolved
}

const STYLE_ID = 'planner-theme-vars'
const SWITCHING_CLASS = 'theme-switching'

/**
 * 原子化主题切换（防止深/浅切换时出现方块闪光）：
 * 1. <html> 加 theme-switching → 全局 transition/animation 暂停；
 * 2. 把全部 CSS 变量拼成一个字符串一次性写入 <style id="planner-theme-vars">.textContent；
 * 3. 同步 data-theme / color-scheme；
 * 4. 等两帧 rAF 后再移除 theme-switching。
 */
export function applyTheme(seedHex: string, dark: boolean, contrast = 0): ResolvedTheme {
  const theme = resolveTheme(seedHex, dark, contrast)
  const root = document.documentElement
  root.classList.add(SWITCHING_CLASS)

  let style = document.getElementById(STYLE_ID) as HTMLStyleElement | null
  if (!style) {
    style = document.createElement('style')
    style.id = STYLE_ID
    document.head.appendChild(style)
  }
  let css = `:root{color-scheme:${dark ? 'dark' : 'light'};`
  for (const [name, value] of Object.entries(theme.roles)) {
    css += `--md-sys-color-${name}:${value};`
  }
  theme.accents.forEach((accent, index) => {
    css += `--accent-${index}:${accent.base};--accent-${index}-container:${accent.container};--accent-${index}-on-container:${accent.onContainer};`
  })
  css += '}'
  style.textContent = css

  root.style.colorScheme = dark ? 'dark' : 'light'
  root.dataset.theme = dark ? 'dark' : 'light'
  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.setAttribute('content', theme.roles['surface'])

  const release = (): void => {
    root.classList.remove(SWITCHING_CLASS)
  }
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => requestAnimationFrame(release))
  } else {
    release()
  }
  return theme
}

/* ------------------------------------------------------------ 首帧镜像（防启动闪烁） */

const MIRROR = {
  themeMode: 'planner.themeMode',
  seedHex: 'planner.seedHex',
  contrastLevel: 'planner.contrastLevel',
} as const

/** 设置变更时同步写入 localStorage 镜像，供 main.tsx 在 React 渲染前同步预读 */
export function writeThemeMirror(settings: Pick<PlannerSettings, 'themeMode' | 'seedHex' | 'contrastLevel'>): void {
  try {
    localStorage.setItem(MIRROR.themeMode, settings.themeMode)
    localStorage.setItem(MIRROR.seedHex, settings.seedHex)
    localStorage.setItem(MIRROR.contrastLevel, String(settings.contrastLevel))
  } catch {
    /* 隐私模式忽略 */
  }
}

export interface InitialTheme {
  seedHex: string
  dark: boolean
  contrast: number
}

/** 首帧主题：读镜像 + 系统深浅色，无镜像时回落默认靛蓝 */
export function readInitialTheme(): InitialTheme {
  let mode: string | null = null
  let seedHex: string | null = null
  let contrastRaw: string | null = null
  try {
    mode = localStorage.getItem(MIRROR.themeMode)
    seedHex = localStorage.getItem(MIRROR.seedHex)
    contrastRaw = localStorage.getItem(MIRROR.contrastLevel)
  } catch {
    /* 忽略 */
  }
  const dark = mode === 'dark' || (mode !== 'light' && prefersDark())
  const contrast = contrastRaw === '1' ? 1 : contrastRaw === '0.5' ? 0.5 : 0
  return {
    seedHex: seedHex && isHexColor(seedHex) ? seedHex.toUpperCase() : SEED_PRESETS[0].hex,
    dark,
    contrast,
  }
}

export function accentIndex(index: number): number {
  return ((index % ACCENT_SEEDS.length) + ACCENT_SEEDS.length) % ACCENT_SEEDS.length
}

export function accentVar(index: number, part: 'base' | 'container' | 'onContainer' = 'base'): string {
  const i = accentIndex(index)
  if (part === 'container') return `var(--accent-${i}-container)`
  if (part === 'onContainer') return `var(--accent-${i}-on-container)`
  return `var(--accent-${i})`
}

export function prefersDark(): boolean {
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

export function isHexColor(value: string): boolean {
  return /^#([0-9a-fA-F]{6})$/.test(value.trim())
}
