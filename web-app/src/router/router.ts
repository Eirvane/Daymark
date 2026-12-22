import { useSyncExternalStore } from 'react'

export type PageName = 'overview' | 'tasks' | 'calendar' | 'settings'

export const PAGE_PATHS: Record<PageName, string> = {
  overview: '/overview',
  tasks: '/tasks',
  calendar: '/calendar',
  settings: '/settings',
}

export interface Route {
  page: PageName
  params: URLSearchParams
  path: string
}

const listeners = new Set<() => void>()

function parseHash(hash: string): Route {
  const raw = hash.replace(/^#/, '') || '/overview'
  const [pathPart, queryPart] = raw.split('?')
  const path = pathPart || '/overview'
  const name = (Object.keys(PAGE_PATHS) as PageName[]).find((key) => PAGE_PATHS[key] === path)
  return {
    page: name ?? 'overview',
    params: new URLSearchParams(queryPart ?? ''),
    path,
  }
}

let current: Route = parseHash(typeof window === 'undefined' ? '' : window.location.hash)
let cachedHash = typeof window === 'undefined' ? '' : window.location.hash

function sync(): void {
  const hash = window.location.hash || '#/overview'
  if (hash === cachedHash) return
  cachedHash = hash
  current = parseHash(hash)
  listeners.forEach((fn) => fn())
}

if (typeof window !== 'undefined') {
  window.addEventListener('hashchange', sync)
  // 首帧没有 hash 时补一个，保证刷新后路由稳定
  if (!window.location.hash) {
    window.history.replaceState(null, '', '#/overview')
    cachedHash = '#/overview'
    current = parseHash('#/overview')
  }
}

export function subscribeRoute(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function getRoute(): Route {
  return current
}

export function useRoute(): Route {
  return useSyncExternalStore(subscribeRoute, getRoute, getRoute)
}

/** 构造带 query 的路径（undefined / null / 空串会被忽略） */
export function path(page: PageName, query?: Record<string, string | number | undefined | null>): string {
  const base = PAGE_PATHS[page]
  if (!query) return base
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue
    params.set(key, String(value))
  }
  const qs = params.toString()
  return qs ? `${base}?${qs}` : base
}

export function navigate(to: string, options: { replace?: boolean } = {}): void {
  const target = `#${to.startsWith('/') ? to : `/${to}`}`
  if (window.location.hash === target) return
  if (options.replace) {
    window.history.replaceState(null, '', target)
    sync()
  } else {
    window.location.hash = target
  }
}

/** 切页 / 切日历视图后立即回顶：主滚动容器与 window 一并重置为 instant */
export function resetScrollTop(): void {
  const main = document.querySelector<HTMLElement>('.app__main')
  try {
    main?.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior })
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior })
  } catch {
    if (main) main.scrollTop = 0
    window.scrollTo(0, 0)
  }
}

/** 把 URL 里的 date 参数解析成 ISO 日期；支持 today 别名与非法值兜底 */
export function resolveDateParam(param: string | null, fallback: string): string {
  if (!param) return fallback
  if (param === 'today') return fallback
  return /^\d{4}-\d{2}-\d{2}$/.test(param) ? param : fallback
}
