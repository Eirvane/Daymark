# Daymark

> 基于 **Material Design 3 Expressive** 的极简计划打卡与专注看板 —— 本地优先的 Web 应用，外加一层轻量 Android WebView 套壳。

<p align="center">
  <img src="docs/screenshots/desktop-overview.png" alt="Daymark 概览（1280×800）" width="820" />
</p>

<p align="center">
  <img src="docs/screenshots/mobile-overview.png" alt="Daymark 移动端（390×844）" width="230" />
  &nbsp;&nbsp;
  <img src="docs/screenshots/desktop-settings.png" alt="Daymark 设置页（780px 居中）" width="520" />
</p>

---

## 简介

**Daymark** 把「每天要做什么、做完了没有」压缩到一屏之内：

- **Web-First**：React 19 + TypeScript + Vite 7，数据全部落在浏览器 IndexedDB（Dexie 4），离线可用，零后端。
- **M3 Expressive 设计语言**：动态配色（Material Color Utilities `SchemeTonalSpot`）、M3 色彩 / 字体 / 形状 / 动效 token、Material Symbols 离线图标字体。
- **Android WebView 套壳**：`WebViewAssetLoader` 以安全上下文加载 `assets/www`，复用全部 Web 能力，并桥接原生振动、文件读写、本地闹钟提醒与系统权限诊断。

---

## 核心特性

### 概览
- 单行 Header：**实时时钟前置**（40px 等宽字体，整分钟自动刷新）+ 问候语与副标题，右侧唯一「新建计划」。
- 第一行 3 个状态方块（今日计划 / 进行中 / 未完成），数量为 0 时显示「当前无计划」并禁用跳转。
- 第二行 40:60 —— 左侧今日完成进度环 + 本周应打卡 / 已打卡（纯展示）；右侧**即时焦点**（最多 3 条：最早 1 条超时 + 进行中 + 接下来 1–2 条），勾选后卡片**淡出右滑并收拢高度**，动画结束才落库并弹出「已完成 · 撤销」。
- 第三行 60:40 —— 左侧长期计划进度条（最多 4 条，今日有排期置顶）；右侧紧凑百分比打卡热力图（12px 格）。
- 第四行本周日历条：全站**唯一**出现红叉（已过去且未全清）的位置。

### 今日任务
- 按日期分区：今天 = 进行中/已超时 + 待完成 + 已完成；未来日期**不显示**任何进行中/已超时标签；过去日期未完成统一归入「未完成」。
- 计划行支持编辑、顺延到明天（继承提醒配置）、删除。

### 日历
- 日 / 周 / 月 / 年 四视图；周视图「今天」列头主色胶囊高亮，当前时间红线按整分钟自动走动。
- 「显示每日习惯」开关持久化在设置中，关闭后月 / 周视图同步隐藏每日重复计划（如「晚间复盘」）。
- 年视图工具条 sticky 常驻；长时段事件块使用柔和渐变与内边距，不喧宾夺主。

### 新建 / 编辑计划
- 四组配置一屏完成：名称、日期与时间、重复频率（一次 / 每隔几天 / 每周固定日 + 可选结束日期）、提醒。
- 提醒默认提前量取自设置（默认提前 5 分钟），输入框遵循 `color-scheme`，深色模式下原生日期 / 时间控件同步暗色。

### 设置与数据（780px 居中四区块）
1. **外观与手感**：主题模式（跟随系统 / 浅色 / 深色）、5 颗色板 + `＋` 自定义 HEX、减弱动态效果 / 触感反馈 / 高对比度。
2. **计划与日历偏好**：每周起始日、默认提醒提前量、日历默认显示每日习惯。
3. **提醒与权限**：App 内展示通知权限与精确闹钟状态、一键跳转系统设置、**3 秒后发送测试通知**；浏览器环境优雅降级。
4. **数据与关于**：导出备份 / 导入恢复 / 清空全部数据；低调的「加载演示数据」（二次确认，保留外观设置）；Daymark 版本与 GitHub 仓库链接；默认折叠的「存储与诊断信息」。

### Android 原生桥接

| JS 调用（`window.AndroidBridge`） | 作用 |
| --- | --- |
| `haptic(type)` | 轻 / 中 / 成功三档振动 |
| `setSystemBarTheme(isDark)` | 系统栏图标明暗 + 深色下系统弹窗暗色适配 |
| `exportJson(filename, json)` / `importJson()` | SAF 文件选择器导入导出备份 |
| `scheduleReminder(id, title, triggerAtMillis)` / `cancelReminder(id)` | AlarmManager 精确定时 + 通知渠道 `planner_reminders` |
| `getReminderPermissionStatus()` | 返回通知 / 精确闹钟权限 JSON |
| `openNotificationSettings()` / `openExactAlarmSettings()` | 跳转系统通知 / 精确闹钟设置页 |
| `sendTestReminder()` | 3 秒后弹出「Daymark 测试提醒」系统通知 |

浏览器环境下所有桥接调用静默降级，不影响任何主流程。

---

## 目录结构

```text
Daymark/
├─ web-app/                         # Web 前端（React 19 + TS + Vite 7）
│  ├─ public/                       # favicon 与离线字体 / 图标字体
│  ├─ src/
│  │  ├─ bridge/android.ts          # Web ↔ Android 桥接与浏览器降级
│  │  ├─ components/                # ui.tsx / charts.tsx / forms.tsx
│  │  ├─ db/db.ts                   # Dexie 数据库、种子数据、旧备份迁移
│  │  ├─ layouts/AdaptiveShell.tsx  # 侧栏 / 底栏 / AppBar 自适应外壳
│  │  ├─ pages/                     # Overview / Tasks / Calendar / Settings
│  │  ├─ router/router.ts           # hash 路由
│  │  ├─ store/                     # store.ts（写库 + 快照）与 selectors.ts（纯函数派生）
│  │  ├─ styles/                    # global.css / app.css（M3 tokens 消费）
│  │  ├─ theme/theme.ts             # SchemeTonalSpot 动态配色与种子预设
│  │  └─ types.ts                   # Plan / PlanInstance / CheckInLog / PlannerSettings
│  └─ package.json
├─ android-shell/                   # Android WebView 套壳（Kotlin）
│  └─ app/src/main/
│     ├─ assets/www/                # 由 web-app/dist 同步而来的构建产物
│     ├─ java/com/qingxiao/planner/shell/
│     │  ├─ MainActivity.kt         # Edge-to-Edge、AssetLoader、SAF、权限
│     │  ├─ WebAppBridge.kt         # @JavascriptInterface 能力面
│     │  └─ Reminders.kt            # AlarmManager / 通知渠道 / 开机恢复
│     └─ res/                       # 主题、图标、应用名 Daymark
├─ scripts/verify-daymark-v22.mjs   # 无头浏览器验收脚本（双视口）
├─ docs/screenshots/                # README 截图
└─ README.md
```

---

## 本地开发

环境要求：Node.js ≥ 20（实测 v22）、npm ≥ 10。

```bash
cd web-app
npm install
npm run dev        # http://localhost:5190
```

其他脚本：

```bash
npm run build      # tsc --noEmit && vite build，产物在 web-app/dist
npm run preview    # http://localhost:5191 预览生产构建
```

> Windows 上若 `vite build` 清理旧 `dist` 时因 `safe-delete` 超时，可先把旧目录移走再构建。

### 自动化验收

先启动预览服务（`npm run preview`），再在仓库根目录运行：

```bash
node scripts/verify-daymark-v22.mjs http://localhost:5191/
```

脚本使用本机 Chrome 无头模式，在 **1280×800** 与 **390×844** 两个视口下检查：
标题与品牌、概览单行 Header / 分栏比例 / 热力图尺寸 / 焦点区退出动画、任务页未来日期无误报、日历习惯过滤与持久化 / 年视图工具条 / 周视图今天胶囊、设置页 780px 居中与四区块 / 演示数据保留配色 / 默认提醒提前量、深色 `color-scheme`、移动端布局与横向溢出、控制台零报错。截图与 JSON 报告输出到 `verify-shots-v2/`。

---

## 构建 Android APK

```bash
# 1. 构建 Web
cd web-app && npm run build

# 2. 同步产物到 Android assets
cd ..
rm -rf android-shell/app/src/main/assets/www
mkdir -p android-shell/app/src/main/assets/www
cp -r web-app/dist/. android-shell/app/src/main/assets/www/

# 3. 打包 Debug APK
cd android-shell
./gradlew :app:assembleDebug
```

产物：`android-shell/app/build/outputs/apk/debug/app-debug.apk`。

说明：

- `android-shell/gradle.properties` 已固定 `org.gradle.java.home`（Android Studio JBR 21）、`-Xmx1200m`、`workers.max=1`；如本机 JDK / SDK 路径不同请按环境调整，`local.properties` 不入库。
- 应用版本号在 `android-shell/app/build.gradle.kts` 中维护：`versionName = "2.2.0"`。
- 真机安装 Debug 包即可体验通知提醒、触感与 SAF 备份；无真机环境仅能完成编译验证。

---

## 数据模型

| 实体 | 说明 |
| --- | --- |
| `Plan` | 计划定义：标题、起止日期、是否全天、起止时间、重复规则 `repeatType: once / daily / interval / weekdays / custom_days`、间隔、每周固定日、结束日期、排除日期 `exDates`、提醒开关与提前量、归档 |
| `PlanInstance` | 某一天的计划实例（由纯函数 `selectors.ts` 从 `Plan` 展开，不落库） |
| `CheckInLog` | 打卡记录，主键 `${planId}_${date}` |
| `PlannerSettings` | 外观（主题模式 / 种子色 / 减弱动效 / 触感 / 高对比度）与偏好（每周起始日 / 默认提醒提前量 / 日历显示每日习惯） |

所有页面只读 `store.ts` 暴露的内存快照；写操作先落 IndexedDB 再 `refresh()` 重读，派生统计由 `selectors.ts` 纯函数统一计算。旧版备份（含任务 / 日程 / 目标）在导入时自动迁移。

---

## 技术栈

- React 19 · TypeScript 5.9 · Vite 7
- Dexie 4（IndexedDB）· `@material/material-color-utilities`
- 原生 CSS（M3 tokens，无 UI 框架）· Material Symbols Rounded 离线字体
- Android：Kotlin · `androidx.webkit:1.12.1` · `androidx.core:core-ktx:1.13.1` · `androidx.activity:activity-ktx:1.9.2`

## 许可

本项目基于 [MIT License](LICENSE) 开源，Copyright (c) 2026 Eirvane。
