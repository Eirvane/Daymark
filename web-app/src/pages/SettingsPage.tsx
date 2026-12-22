import { useCallback, useEffect, useState } from 'react'
import type { AppData } from '../types'
import { REMINDER_OPTIONS } from '../types'
import { Button, Card, CardHead, Chip, Icon, Segmented, Sheet, SwitchRow, Tag, useCompact, useSnackbar } from '../components/ui'
import { SEED_PRESETS, isHexColor } from '../theme/theme'
import {
  dataCounts,
  exportJson,
  importJson,
  loadDemoData,
  updateSettings,
  wipeAll,
} from '../store/store'
import {
  exportJsonFile,
  isShell,
  openExactAlarmSettings,
  openNotificationSettings,
  pickImportJson,
  reminderPermissionStatus,
  runtimeLabel,
  scheduledReminderCount,
  sendTestReminder,
  type ReminderPermissionStatus,
} from '../bridge/android'
import { todayIso } from '../date'

const APP_VERSION = '2.2.0'
const REPO_URL = 'https://github.com/Eirvane/Daymark'

/**
 * 设置与数据：780px 居中单栏，四个清爽区块
 * 1. 外观与手感（主题模式 / 色板 + 自定义 HEX / 体验开关）
 * 2. 计划与日历偏好（每周起始日 / 默认提醒提前量 / 每日习惯显示）
 * 3. 提醒与权限（Android 原生诊断 + 测试提醒）
 * 4. 数据与关于（备份三按钮 / 弱化演示数据 / Daymark 关于 + 折叠诊断）
 */
export function SettingsPage({ data }: { data: AppData }) {
  const compact = useCompact()
  const snackbar = useSnackbar()
  const counts = dataCounts()
  const settings = data.settings
  const [customSeed, setCustomSeed] = useState('')
  const [seedError, setSeedError] = useState('')
  const [showCustom, setShowCustom] = useState(false)
  const [importPreview, setImportPreview] = useState<{ text: string; summary: string } | null>(null)
  const [confirmWipe, setConfirmWipe] = useState(false)
  const [confirmDemo, setConfirmDemo] = useState(false)
  const [perm, setPerm] = useState<ReminderPermissionStatus | null>(null)

  const refreshPerm = useCallback(() => {
    setPerm(reminderPermissionStatus())
  }, [])

  useEffect(() => {
    refreshPerm()
    const onVisible = () => {
      if (document.visibilityState === 'visible') refreshPerm()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onVisible)
    }
  }, [refreshPerm])

  const doExport = () => {
    const json = exportJson()
    const filename = `Daymark_备份_${todayIso().replace(/-/g, '')}.json`
    exportJsonFile(filename, json)
    snackbar.show({ message: isShell() ? '已调起系统文件选择器保存备份' : '备份 JSON 已开始下载' })
  }

  const doImport = async () => {
    const text = await pickImportJson()
    if (!text) {
      snackbar.show({ message: '没有读取到文件' })
      return
    }
    let summary = ''
    try {
      const parsed = JSON.parse(text) as { plans?: unknown[]; checkIns?: unknown[]; tasks?: unknown[]; events?: unknown[] }
      const planCount = Array.isArray(parsed.plans)
        ? parsed.plans.length
        : (Array.isArray(parsed.tasks) ? parsed.tasks.length : 0) + (Array.isArray(parsed.events) ? parsed.events.length : 0)
      summary = `计划 ${planCount} 个 · 打卡 ${Array.isArray(parsed.checkIns) ? parsed.checkIns.length : 0} 条`
    } catch {
      snackbar.show({ message: '文件不是合法 JSON，已取消导入' })
      return
    }
    setImportPreview({ text, summary })
  }

  const applySeed = async (hex: string) => {
    const normalized = hex.trim().toUpperCase()
    if (!isHexColor(normalized)) {
      setSeedError('请输入 #RRGGBB 格式的颜色')
      return
    }
    setSeedError('')
    await updateSettings({ seedHex: normalized })
  }

  const doTestReminder = () => {
    if (sendTestReminder()) {
      snackbar.show({ message: '3 秒后将弹出一条系统测试通知' })
      return
    }
    snackbar.show({ message: '测试提醒仅在 Daymark App 内可用，浏览器环境请以系统通知为准' })
  }

  const isCustomSeed = !SEED_PRESETS.some((preset) => preset.hex.toUpperCase() === settings.seedHex.toUpperCase())

  return (
    <div className="page settings-page">
      {/* 1. 外观与手感 */}
      <Card>
        <CardHead title="外观与手感" />
        <div className="field">
          <span className="field__label">主题模式</span>
          <Segmented
            label="主题模式"
            value={settings.themeMode}
            onChange={(value) => void updateSettings({ themeMode: value })}
            options={[
              { value: 'system', label: '跟随系统', icon: 'contrast' },
              { value: 'light', label: '浅色', icon: 'light_mode' },
              { value: 'dark', label: '深色', icon: 'dark_mode' },
            ]}
          />
        </div>

        <div className="field" style={{ marginTop: 14 }}>
          <span className="field__label">主题色板</span>
          <div className="swatch-row">
            {SEED_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className="swatch"
                style={{ background: preset.hex }}
                data-selected={settings.seedHex.toUpperCase() === preset.hex.toUpperCase() ? 'true' : 'false'}
                aria-label={`切换到${preset.name}`}
                title={`${preset.name} ${preset.hex}`}
                onClick={() => void applySeed(preset.hex)}
              >
                {settings.seedHex.toUpperCase() === preset.hex.toUpperCase() ? <Icon name="check" /> : null}
              </button>
            ))}
            <button
              type="button"
              className="swatch swatch--add"
              data-selected={showCustom || isCustomSeed ? 'true' : 'false'}
              aria-label="自定义主题色"
              aria-expanded={showCustom}
              title="自定义主题色"
              onClick={() => setShowCustom((value) => !value)}
            >
              <Icon name={showCustom ? 'close' : 'add'} />
            </button>
          </div>
          <div className="swatch-custom" data-open={showCustom ? 'true' : 'false'} aria-hidden={!showCustom}>
            <div className="swatch-custom__inner">
              <span
                className="swatch-custom__preview"
                style={{ background: isHexColor(customSeed.trim()) ? customSeed.trim().toUpperCase() : settings.seedHex }}
                aria-hidden="true"
              />
              <input
                className="input input--dense swatch-custom__input"
                placeholder="#5B6AE0"
                value={customSeed}
                tabIndex={showCustom ? 0 : -1}
                onChange={(event) => setCustomSeed(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') void applySeed(customSeed)
                }}
                aria-label="自定义颜色 HEX"
              />
              <Button variant="tonal" small onClick={() => void applySeed(customSeed)}>
                应用
              </Button>
            </div>
            {seedError ? <span className="field__error">{seedError}</span> : null}
          </div>
        </div>

        <SwitchRow
          title="减弱动态效果"
          subtitle="减少界面过渡与弹性动画"
          checked={settings.reduceMotion}
          onChange={(value) => void updateSettings({ reduceMotion: value })}
        />
        <SwitchRow
          title="触感反馈"
          subtitle={isShell() ? '打卡与操作时提供细腻震动反馈' : '打卡与操作时提供细腻震动反馈（仅 App 端生效）'}
          checked={settings.haptics}
          onChange={(value) => void updateSettings({ haptics: value })}
        />
        <SwitchRow
          title="高对比度"
          subtitle="增强文字与控件对比度，强光环境下更清晰"
          checked={settings.contrastLevel === 1}
          onChange={(value) => void updateSettings({ contrastLevel: value ? 1 : 0 })}
        />
      </Card>

      {/* 2. 计划与日历偏好 */}
      <Card>
        <CardHead title="计划与日历偏好" />
        <div className="field">
          <span className="field__label">每周起始日</span>
          <Segmented
            label="每周起始日"
            value={String(settings.weekStart) as '1' | '7'}
            onChange={(value) => void updateSettings({ weekStart: value === '7' ? 7 : 1 })}
            options={[
              { value: '1', label: '周一' },
              { value: '7', label: '周日' },
            ]}
          />
        </div>

        <div className="field" style={{ marginTop: 14 }}>
          <span className="field__label">默认提醒提前量</span>
          <div className="chip-wrap" role="group" aria-label="默认提醒提前量">
            {REMINDER_OPTIONS.map((option) => (
              <Chip
                key={option.value}
                selected={settings.defaultReminderOffsetMinutes === option.value}
                onClick={() => void updateSettings({ defaultReminderOffsetMinutes: option.value })}
              >
                {option.label}
              </Chip>
            ))}
          </div>
          <span className="field__hint">新建计划打开提醒时自动采用此提前量。</span>
        </div>

        <SwitchRow
          title="日历默认显示每日习惯"
          subtitle="控制月视图与周视图中是否出现每日重复的计划"
          checked={settings.showDailyHabitsInCalendar}
          onChange={(value) => void updateSettings({ showDailyHabitsInCalendar: value })}
        />
      </Card>

      {/* 3. 提醒与权限 */}
      <Card>
        <CardHead title="提醒与权限" subtitle={isShell() ? undefined : '浏览器环境由系统通知接管，以下诊断仅在 App 内可用'} />
        {isShell() ? (
          <div className="stack" style={{ gap: 10 }}>
            <PermRow
              label="通知权限"
              ok={perm?.notifications ?? true}
              okText="已开启"
              offText="未开启"
              action="去设置"
              onAction={() => {
                openNotificationSettings()
              }}
            />
            <PermRow
              label="精确闹钟"
              ok={perm?.exactAlarm ?? true}
              okText="已开启"
              offText="未开启"
              action="去设置"
              onAction={() => {
                openExactAlarmSettings()
              }}
            />
            <div className="perm-row perm-row--action">
              <div className="perm-row__text">
                <span className="perm-row__label">测试提醒</span>
                <span className="perm-row__sub">3 秒后弹出一条系统测试通知</span>
              </div>
              <Button variant="tonal" small icon="notifications_active" onClick={doTestReminder}>
                发送测试提醒
              </Button>
            </div>
          </div>
        ) : (
          <div className="stack" style={{ gap: 10 }}>
            <p className="md-body-small faint" style={{ margin: 0 }}>
              当前在浏览器中运行，通知由浏览器与操作系统直接管理；安装为 Android App 后可在此查看通知与精确闹钟权限，并一键跳转系统设置。
            </p>
            <div className="perm-row perm-row--action">
              <div className="perm-row__text">
                <span className="perm-row__label">测试提醒</span>
                <span className="perm-row__sub">在 App 内 3 秒后弹出系统通知</span>
              </div>
              <Button variant="tonal" small icon="notifications_active" onClick={doTestReminder}>
                发送测试提醒
              </Button>
            </div>
          </div>
        )}
      </Card>

      {/* 4. 数据与关于 */}
      <Card>
        <CardHead title="数据管理" />
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <Button variant="filled" icon="download" onClick={doExport}>
            导出备份
          </Button>
          <Button variant="tonal" icon="upload" onClick={() => void doImport()}>
            导入恢复
          </Button>
          <Button variant="danger" icon="delete_forever" onClick={() => setConfirmWipe(true)}>
            清空全部数据
          </Button>
        </div>
        <p className="md-body-small faint" style={{ marginTop: 10 }}>
          导出文件包含版本号与导出时间；导入会整体替换现有数据。
        </p>
        <div className="row" style={{ marginTop: 4 }}>
          <button type="button" className="text-btn" onClick={() => setConfirmDemo(true)}>
            加载演示数据
          </button>
        </div>
      </Card>

      <Card variant="low">
        <div className="about-head">
          <span className="about-logo" aria-hidden="true">
            <svg viewBox="0 0 64 64" width="40" height="40">
              <rect width="64" height="64" rx="18" fill="var(--md-sys-color-primary)" />
              <rect x="14" y="17" width="36" height="8" rx="4" fill="var(--md-sys-color-on-primary)" opacity="0.94" />
              <rect x="14" y="29" width="26" height="8" rx="4" fill="var(--md-sys-color-on-primary)" opacity="0.68" />
              <rect x="14" y="41" width="18" height="8" rx="4" fill="var(--md-sys-color-on-primary)" opacity="0.46" />
            </svg>
          </span>
          <div className="about-head__text">
            <div className="about-head__name">Daymark</div>
            <div className="about-head__meta">v{APP_VERSION} · 计划打卡与专注看板</div>
          </div>
          <a className="about-link" href={REPO_URL} target="_blank" rel="noreferrer">
            <Icon name="code" size={18} />
            <span>GitHub</span>
          </a>
        </div>

        <details className="diag-details">
          <summary>存储与诊断信息</summary>
          <div className="stack" style={{ gap: 8, marginTop: 10 }}>
            <Row label="运行模式" value={runtimeLabel()} />
            <Row label="版本" value={`${APP_VERSION} (Daymark)`} />
            <Row label="计划" value={`${counts.plans} 个`} />
            <Row label="打卡记录" value={`${counts.checkIns} 条`} />
            <Row label="已预约提醒" value={`${scheduledReminderCount()} 条`} />
            <Row label="数据库" value="IndexedDB · PlannerExpressiveDB (v2)" />
            <div className="row" style={{ gap: 8, marginTop: 4, flexWrap: 'wrap' }}>
              <Tag container="var(--md-sys-color-secondary-container)" onContainer="var(--md-sys-color-on-secondary-container)">
                M3 Expressive
              </Tag>
              <Tag>Material Symbols 离线字体</Tag>
              <Tag>Material Color Utilities</Tag>
            </div>
          </div>
        </details>
      </Card>

      <Sheet
        open={importPreview !== null}
        onClose={() => setImportPreview(null)}
        title="确认导入"
        subtitle="覆盖恢复会替换当前所有数据"
        variant={compact ? 'bottom' : 'dialog'}
        actions={
          <>
            <Button variant="text" onClick={() => setImportPreview(null)}>
              取消
            </Button>
            <Button
              variant="filled"
              onClick={async () => {
                if (importPreview) {
                  const result = await importJson(importPreview.text)
                  snackbar.show({ message: result.message })
                }
                setImportPreview(null)
              }}
            >
              覆盖恢复
            </Button>
          </>
        }
      >
        <p className="md-body-medium">文件内容：{importPreview?.summary}</p>
        <p className="md-body-small faint">导入后所有统计会按新数据重新派生；旧版备份会自动迁移为统一计划。</p>
      </Sheet>

      <Sheet
        open={confirmDemo}
        onClose={() => setConfirmDemo(false)}
        title="加载演示数据"
        subtitle="会替换当前全部计划与打卡记录，但保留你的外观与偏好设置"
        variant={compact ? 'bottom' : 'dialog'}
        actions={
          <>
            <Button variant="text" onClick={() => setConfirmDemo(false)}>
              取消
            </Button>
            <Button
              variant="filled"
              onClick={async () => {
                await loadDemoData()
                setConfirmDemo(false)
                snackbar.show({ message: '已加载演示数据，外观设置保持不变' })
              }}
            >
              加载演示数据
            </Button>
          </>
        }
      >
        <p className="md-body-medium">当前数据将被演示数据覆盖，主题、配色、触感与每周起始日会保留。</p>
      </Sheet>

      <Sheet
        open={confirmWipe}
        onClose={() => setConfirmWipe(false)}
        title="清空全部数据"
        subtitle="该操作不可撤销"
        variant={compact ? 'bottom' : 'dialog'}
        actions={
          <>
            <Button variant="text" onClick={() => setConfirmWipe(false)}>
              取消
            </Button>
            <Button
              variant="danger"
              onClick={async () => {
                await wipeAll()
                setConfirmWipe(false)
                snackbar.show({ message: '数据已清空，可随时加载演示数据' })
              }}
            >
              确认清空
            </Button>
          </>
        }
      >
        <p className="md-body-medium">将删除全部计划与打卡记录。建议先导出备份。</p>
      </Sheet>
    </div>
  )
}

function PermRow({
  label,
  ok,
  okText,
  offText,
  action,
  onAction,
}: {
  label: string
  ok: boolean
  okText: string
  offText: string
  action: string
  onAction: () => void
}) {
  return (
    <div className="perm-row" data-ok={ok ? 'true' : 'false'}>
      <div className="perm-row__text">
        <span className="perm-row__label">{label}</span>
        <span className="perm-row__state">{ok ? okText : offText}</span>
      </div>
      {!ok ? (
        <Button variant="outlined" small onClick={onAction}>
          {action}
        </Button>
      ) : (
        <span className="perm-row__check" aria-hidden="true">
          <Icon name="check_circle" size={20} />
        </span>
      )}
    </div>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="row" style={{ gap: 8 }}>
      <span className="md-body-medium faint">{label}</span>
      <span className="spacer" />
      <span className="md-body-medium tnum" style={{ textAlign: 'right' }}>
        {value}
      </span>
    </div>
  )
}
