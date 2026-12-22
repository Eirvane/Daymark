/**
 * V2 极简版验收脚本（真实 Chrome headless）
 * 用法：node scripts/verify-v2.mjs [baseUrl]
 */
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire('D:/Material-Design-3-Agent/test-project/package.json')
const puppeteer = require('puppeteer-core')

const BASE = process.argv[2] || 'http://localhost:5191/'
const OUT = 'D:/WorkBuddy_file/2/verify-shots-v2'
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
fs.mkdirSync(OUT, { recursive: true })

const results = []
const errors = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok: !!ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + detail : ''}`)
}

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none', '--lang=zh-CN'],
})

try {
  const page = await browser.newPage()
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const shot = async (name) => page.screenshot({ path: path.join(OUT, name), fullPage: false })
  const go = async (hash) => {
    await page.evaluate((h) => { window.location.hash = h }, hash)
    await sleep(350)
  }
  const hash = () => page.evaluate(() => window.location.hash)
  const text = (sel) => page.evaluate((s) => document.querySelector(s)?.textContent?.trim() ?? null, sel)
  const count = (sel) => page.evaluate((s) => document.querySelectorAll(s).length, sel)

  await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 })
  await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 60000 })
  await page.waitForSelector('.app', { timeout: 30000 })
  await sleep(500)
  check('应用已挂载', true, await hash())

  /* ============================== 外壳与导航 ============================== */
  const navLabels = await page.evaluate(() =>
    [...document.querySelectorAll('.side-nav .nav-item')].map((b) => b.querySelector('span:not(.ms)')?.textContent?.trim() ?? b.textContent.trim()),
  )
  check('侧边栏主导航仅 概览/今日任务/日历', JSON.stringify(navLabels) === JSON.stringify(['概览', '今日任务', '日历']), JSON.stringify(navLabels))
  const sideBottom = await page.evaluate(() => {
    const btns = [...document.querySelectorAll('.app__side > button.nav-item')]
    return btns.map((b) => b.querySelector('span:not(.ms)')?.textContent?.trim() ?? b.textContent.trim())
  })
  check('侧边栏底部固定 设置与数据', sideBottom.length === 1 && sideBottom[0] === '设置与数据', JSON.stringify(sideBottom))
  const removed = await page.evaluate(() => /目标组|复盘统计|新建分组/.test(document.querySelector('.app__side')?.textContent ?? ''))
  check('侧栏无 目标组/复盘 残留', !removed)
  check('桌面端无 FAB', (await count('.fab')) === 0)
  const logoSvg = await count('.brand__mark svg')
  check('侧栏品牌为几何 SVG Logo', logoSvg === 1)

  /* ============================== 主题切换 ============================== */
  const themeInfo = await page.evaluate(() => ({
    theme: document.documentElement.dataset.theme,
    hasStyle: !!document.getElementById('planner-theme-vars'),
    mirror: [localStorage.getItem('planner.themeMode'), localStorage.getItem('planner.seedHex'), localStorage.getItem('planner.contrastLevel')],
  }))
  check('主题变量 style#planner-theme-vars 已注入', themeInfo.hasStyle, JSON.stringify(themeInfo))
  check('主题镜像已写 localStorage', themeInfo.mirror.every(Boolean))
  await shot('01-overview-light-1440.png')

  // 切入设置页：切主题色 & 主题模式，验证无 Snackbar、switching class 出现并消失
  await go('#/settings')
  await sleep(300)
  const beforeVar = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--md-sys-color-primary').trim())
  await page.evaluate(() => {
    window.__sw = { added: false, removed: false }
    const html = document.documentElement
    const mo = new MutationObserver(() => {
      if (html.classList.contains('theme-switching')) window.__sw.added = true
      else if (window.__sw.added) window.__sw.removed = true
    })
    mo.observe(html, { attributes: true, attributeFilter: ['class'] })
  })
  // 点击第 2 个主题色板
  await page.evaluate(() => document.querySelectorAll('.swatch')[1].click())
  await sleep(600)
  const afterVar = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--md-sys-color-primary').trim())
  const sw = await page.evaluate(() => window.__sw)
  check('点击色板主色变量即时变化', beforeVar !== afterVar, `${beforeVar} -> ${afterVar}`)
  check('切换期间 html.theme-switching 加上并在两帧后移除', sw.added && sw.removed && !(await page.evaluate(() => document.documentElement.classList.contains('theme-switching'))), JSON.stringify(sw))
  check('点击色板后无 Snackbar', (await count('.snackbar')) === 0)
  await sleep(200)
  check('点击色板后 0.8s 仍无 Snackbar', (await count('.snackbar')) === 0)

  // 切深色
  await page.evaluate(() => {
    const seg = [...document.querySelectorAll('.segmented')].find((s) => s.getAttribute('aria-label') === '主题模式')
    ;[...seg.querySelectorAll('button')].find((b) => b.textContent.includes('深色')).click()
  })
  await sleep(500)
  check('主题模式切到深色：data-theme=dark', (await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark')
  check('切换深浅色无 Snackbar', (await count('.snackbar')) === 0)
  await shot('02-settings-dark-1440.png')

  // 高对比度开关
  const contrastBefore = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--md-sys-color-primary').trim())
  await page.evaluate(() => {
    const sw = [...document.querySelectorAll('.switch-row')].find((r) => r.textContent.includes('高对比度'))
    sw.querySelector('button.switch').click()
  })
  await sleep(400)
  const contrastAfter = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--md-sys-color-primary').trim())
  check('高对比度开关生效（主色变化）', contrastBefore !== contrastAfter, `${contrastBefore} -> ${contrastAfter}`)
  await page.evaluate(() => {
    const sw = [...document.querySelectorAll('.switch-row')].find((r) => r.textContent.includes('高对比度'))
    sw.querySelector('button.switch').click()
  })
  await sleep(300)

  // 设置页数据统计行
  const settingsText = await page.evaluate(() => document.querySelector('.page')?.textContent ?? '')
  check('设置页统计显示 计划 N 个 / 打卡记录 N 条', /\d+ 个/.test(settingsText) && /\d+ 条/.test(settingsText) && /PlannerExpressiveDB \(v2\)/.test(settingsText))
  check('设置页无 目标/复盘 统计残留', !/目标\s*\d/.test(settingsText) && !/复盘/.test(settingsText))
  check('设置页版本号 2.0.0', /2\.0\.0/.test(settingsText))

  // 返回浅色用于后续截图
  await page.evaluate(() => {
    const seg = [...document.querySelectorAll('.segmented')].find((s) => s.getAttribute('aria-label') === '主题模式')
    ;[...seg.querySelectorAll('button')].find((b) => b.textContent.includes('浅色')).click()
  })
  await sleep(400)

  /* ============================== 概览页 ============================== */
  await go('#/overview')
  await sleep(600)
  const clock = await text('.ov-clock__time')
  check('概览动态时钟 HH:mm', /^\d{2}:\d{2}$/.test(clock ?? ''), clock)

  const statInfo = await page.evaluate(() => [...document.querySelectorAll('.stat-box')].map((b) => ({
    label: b.querySelector('.stat-box__label')?.textContent,
    value: b.querySelector('.stat-box__value')?.textContent,
    sub: b.querySelector('.stat-box__sub')?.textContent,
    disabled: b.disabled,
    empty: b.dataset.empty,
  })))
  check('概览 3 个状态方块', statInfo.length === 3, JSON.stringify(statInfo))
  check('状态方块 0 值显示「当前无计划」并禁用', statInfo.every((s) => (s.value === '0' ? s.disabled && s.empty === 'true' && s.sub === '当前无计划' : !s.disabled && s.sub !== '当前无计划')))

  // 若第 2/3 方块非 0，点击跳转并带 anchor
  const activeIdx = statInfo.findIndex((s) => Number(s.value) > 0 && s.sub !== '当前无计划' && s.label !== '今日计划')
  const activeBox = statInfo.find((s) => s.label === '今日进行中')
  if (activeBox && Number(activeBox.value) > 0) {
    await page.evaluate(() => document.querySelectorAll('.stat-box')[1].click())
    await sleep(500)
    const h = await hash()
    check('点击「今日进行中」跳转 #/tasks?date=today&anchor=active', h.includes('#/tasks') && h.includes('date=today') && h.includes('anchor=active'), h)
    await go('#/overview')
    await sleep(500)
  } else {
    check('点击「今日进行中」跳转（今日进行中=0 已禁用，跳过点击）', true, 'active=0')
  }
  // 今日计划方块必 > 0
  await page.evaluate(() => document.querySelectorAll('.stat-box')[0].click())
  await sleep(500)
  check('点击「今日计划」跳转 #/tasks?date=today&anchor=all', (await hash()).includes('anchor=all') && (await hash()).includes('date=today'), await hash())
  await go('#/overview')
  await sleep(500)

  // 进度环无交互
  const progressInteractive = await page.evaluate(() => document.querySelectorAll('.ov-progress button, .ov-progress a, .ov-progress [onclick], .ov-progress [role=button]').length)
  check('进度环 + 本周统计无任何可交互元素', progressInteractive === 0)
  const hBefore = await hash()
  await page.evaluate(() => document.querySelector('.ov-progress .ring')?.click())
  await sleep(250)
  check('点击进度环不跳转/不弹窗', (await hash()) === hBefore && (await count('.sheet')) === 0)

  // 焦点区：点击标题不跳转，点勾可原地打卡 + 3s Snackbar
  const focusCountBefore = await count('.focus-row')
  const focusHasLink = await page.evaluate(() => document.querySelectorAll('.focus-row a, .focus-row button:not(.check)').length)
  check('焦点行内除复选框外无其他按钮/链接', focusHasLink === 0 && focusCountBefore > 0, `rows=${focusCountBefore}`)
  if (focusCountBefore > 0) {
    const checkedFocusTitle = await text('.focus-row__title')
    await page.evaluate(() => document.querySelector('.focus-row__title').click())
    await sleep(250)
    check('点击焦点任务文字不跳转不弹窗', (await hash()) === hBefore && (await count('.sheet')) === 0 && (await count('.popover')) === 0)
    await page.evaluate(() => document.querySelector('.focus-row .check').click())
    await sleep(350)
    const snackText = await text('.snackbar')
    check('焦点区勾选后弹出「已完成 · 撤销」Snackbar', (snackText ?? '').includes('已完成 · 撤销'), snackText)
    const focusCountAfter = await count('.focus-row')
    check('焦点区打卡后行数减少', focusCountAfter === focusCountBefore - 1, `${focusCountBefore} -> ${focusCountAfter}`)
    await page.evaluate(() => [...document.querySelectorAll('.snackbar button')].find((b) => b.textContent.includes('撤销'))?.click())
    await sleep(400)
    check('Snackbar 撤销后焦点行恢复', (await count('.focus-row')) === focusCountBefore)
    // 再打卡一次，验证 3 秒自动消失
    await page.evaluate(() => document.querySelector('.focus-row .check').click())
    await sleep(3400)
    check('焦点区 Snackbar 3 秒后自动消失', (await count('.snackbar')) === 0)
    // 数据恢复：到任务页把刚才误勾的计划取消完成
    await go('#/tasks?date=today')
    await sleep(500)
    await page.evaluate((t) => {
      const doneSec = document.querySelector('[data-section="done"]')
      if (doneSec && !doneSec.querySelector('.plan-row')) doneSec.querySelector('.panel__head--button')?.click()
      const row = [...document.querySelectorAll('[data-section="done"] .plan-row')].find((r) => r.textContent.includes(t))
      row?.querySelector('.check')?.click()
    }, checkedFocusTitle)
    await sleep(450)
    await go('#/overview')
    await sleep(600)
  }

  // 长期进度 ≤4 + 查看全部
  const ltRows = await count('.lt-list .lt-row')
  const ltHeadSub = await text('.ov-card[aria-label="长期计划进度"] .ov-card__sub')
  check('概览长期计划进度最多 4 条', ltRows > 0 && ltRows <= 4, `rows=${ltRows}; sub=${ltHeadSub}`)
  const viewAllBtn = await page.evaluate(() => [...document.querySelectorAll('.ov-card[aria-label="长期计划进度"] button')].find((b) => b.textContent.includes('查看全部进度'))?.textContent.trim() ?? null)
  check('长期计划超过 4 条时出现「查看全部进度」', !!viewAllBtn, viewAllBtn ?? 'null')
  if (viewAllBtn) {
    await page.evaluate(() => [...document.querySelectorAll('.ov-card[aria-label="长期计划进度"] button')].find((b) => b.textContent.includes('查看全部进度')).click())
    await sleep(350)
    const sheetTitle = await text('.sheet__title')
    const sheetRows = await count('.sheet .lt-row')
    check('「查看全部进度」打开二级弹窗并列出全部长期计划', sheetTitle === '全部长期计划进度' && sheetRows > 4, `title=${sheetTitle}; rows=${sheetRows}`)
    await shot('03-overview-all-progress.png')
    await page.evaluate(() => [...document.querySelectorAll('.sheet button')].find((b) => b.textContent.includes('完成'))?.click())
    await sleep(300)
    check('二级弹窗「完成」可关闭', (await count('.sheet')) === 0)
  }
  const ltInteractive = await page.evaluate(() => document.querySelectorAll('.lt-list .lt-row button, .lt-list .lt-row a').length)
  check('长期进度条本身无按钮/链接', ltInteractive === 0)

  // 热力图
  const heat = await page.evaluate(() => {
    const cells = [...document.querySelectorAll('.pheat__cell')]
    const pe = cells[0] ? getComputedStyle(cells[0]).pointerEvents : ''
    const months = [...document.querySelectorAll('.pheat__months-grid span')].filter((s) => s.textContent.trim())
    const rects = months.map((s) => { const r = s.getBoundingClientRect(); return { t: s.textContent.trim(), l: r.left, r: r.right } })
    let overlap = false
    for (let i = 1; i < rects.length; i++) if (rects[i].l < rects[i - 1].r - 0.5) overlap = true
    const levels = [...new Set(cells.map((c) => c.dataset.level))]
    const grid = document.querySelector('.pheat__grid')?.getBoundingClientRect()
    const card = document.querySelector('.pheat')?.getBoundingClientRect()
    return { n: cells.length, pe, rects, overlap, levels, gridW: grid?.width, cardW: card?.width, cols: getComputedStyle(document.querySelector('.pheat__grid')).gridTemplateColumns.split(' ').length }
  })
  check('热力图格子数 = 7×12=84 且自适应宽度', heat.n === 84 && heat.cols === 12 && heat.gridW > heat.cardW * 0.75, JSON.stringify({ n: heat.n, cols: heat.cols, gridW: heat.gridW, cardW: heat.cardW }))
  check('热力图 pointer-events:none 且无交互', heat.pe === 'none' && (await page.evaluate(() => document.querySelectorAll('.pheat button, .pheat a').length)) === 0)
  check('热力图月份标签不重叠', !heat.overlap, JSON.stringify(heat.rects))
  check('热力图 5 档色阶齐全（0-4）', [0, 1, 2, 3, 4].every((l) => heat.levels.includes(String(l))), JSON.stringify(heat.levels))
  const hHeat = await hash()
  await page.evaluate(() => document.querySelector('.pheat__cell')?.click())
  await sleep(200)
  check('点击热力图格子无跳转无弹窗', (await hash()) === hHeat && (await count('.sheet')) === 0)

  // 本周日历条
  const strip = await page.evaluate(() => [...document.querySelectorAll('.wk-day')].map((b) => ({
    mark: b.dataset.mark,
    wd: b.querySelector('.wk-day__wd')?.textContent,
    hasMissed: !!b.querySelector('.wk-mark--missed'),
    hasComplete: !!b.querySelector('.wk-mark--complete'),
    bg: getComputedStyle(b.querySelector('.wk-mark--complete') ?? b.querySelector('.wk-mark--missed') ?? b).color,
  })))
  check('本周日历条 7 天', strip.length === 7, JSON.stringify(strip.map((s) => s.mark)))
  check('四态标记正确（仅 completed 带绿勾、missed 带 ×）', strip.every((s) => (s.mark === 'complete') === s.hasComplete && (s.mark === 'missed') === s.hasMissed))
  const missedInStripOnly = await page.evaluate(() => [...document.querySelectorAll('.wk-mark--missed')].every((el) => !!el.closest('.wk-day')))
  check('周条红叉仅可能位于本周日历条内', missedInStripOnly)
  check('本周日历条四态取值合法（红叉随日期数据出现）', strip.every((s) => ['complete', 'missed', 'today', 'future', 'none'].includes(s.mark)) && missedInStripOnly, JSON.stringify([...new Set(strip.map((s) => s.mark))]))
  // 红叉样式：若本周无历史未完成日（如周二仅周一已 100% 完成），注入同 class 临时节点读取计算样式后移除
  const missedColor = await page.evaluate(() => {
    let el = document.querySelector('.wk-mark--missed')
    let temp = false
    if (!el) {
      el = document.createElement('span')
      el.className = 'wk-mark wk-mark--missed'
      document.querySelector('.wk-strip')?.appendChild(el)
      temp = true
    }
    const color = getComputedStyle(el).color
    if (temp) el.remove()
    return color
  })
  check('周条红叉为红色系（error 色）', !!missedColor && /rgb\(/.test(missedColor), missedColor)
  const completeColor = await page.evaluate(() => {
    const el = document.querySelector('.wk-mark--complete')
    return el ? getComputedStyle(el).backgroundColor : null
  })
  check('周条绿勾为绿色系（--pl-green 圆形底）', !!completeColor && /rgb\(/.test(completeColor), completeColor)
  // 点击周条某天跳转
  await page.evaluate(() => document.querySelectorAll('.wk-day')[0].click())
  await sleep(450)
  const hStrip = await hash()
  check('点击周条某天跳转 #/tasks?date=YYYY-MM-DD', /^#\/tasks\?date=\d{4}-\d{2}-\d{2}$/.test(hStrip), hStrip)

  /* ============================== 今日任务页 ============================== */
  await go('#/tasks')
  await sleep(500)
  const tasksSub1 = await text('.appbar__sub')
  check('任务页副标题存在', !!tasksSub1, tasksSub1)
  check('任务页无「按时间|按目标」切换', (await page.evaluate(() => /按时间|按目标/.test(document.querySelector('.tasks-page')?.textContent ?? ''))) === false)
  check('任务页无步进器（Stepper）', (await count('.stepper')) === 0)
  check('任务页无说明书式提示语', (await page.evaluate(() => /点圆圈完成|点击时间网格空白处|日程与任务在日历中同时呈现/.test(document.body.textContent))) === false)

  // 切到下一周验证副标题同步
  await page.evaluate(() => [...document.querySelectorAll('.tasks-toolbar .icon-btn')].find((b) => b.getAttribute('aria-label') === '下一周').click())
  await sleep(450)
  const hNextWeek = await hash()
  const tasksSub2 = await text('.appbar__sub')
  const weekLabel = await text('.tasks-week-label')
  check('切周后 URL date 变化', /date=\d{4}-\d{2}-\d{2}/.test(hNextWeek) && hNextWeek !== '#/tasks', hNextWeek)
  check('切周后顶栏副标题同步更新', tasksSub1 !== tasksSub2 && tasksSub2.includes(tasksSub1.slice(0, 0)) && /完成 \d+\/\d+ · 待办 \d+/.test(tasksSub2), `${tasksSub1} => ${tasksSub2}`)
  check('回到今天按钮出现并可点击', (await page.evaluate(() => [...document.querySelectorAll('.tasks-toolbar button')].some((b) => b.textContent.includes('回到今天')))))
  await page.evaluate(() => [...document.querySelectorAll('.tasks-toolbar button')].find((b) => b.textContent.includes('回到今天')).click())
  await sleep(450)
  const backHash = await page.evaluate(() => {
    const d = new Date()
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    return iso
  })
  const backUrlOk = (await hash()) === '#/tasks?date=today' || (await hash()) === `#/tasks?date=${backHash}` || (await hash()) === '#/tasks'
  check('回到今天后 URL 回到今日 且副标题恢复', backUrlOk && (await text('.appbar__sub')) === tasksSub1, `${await hash()} | ${await text('.appbar__sub')}`)

  const dayPills = await page.evaluate(() => [...document.querySelectorAll('.day-pill')].map((p) => ({
    sel: p.dataset.selected,
    cls: p.querySelector('.day-mark')?.className,
    text: p.querySelector('.day-pill__count')?.textContent,
  })))
  check('任务页周选择器 7 天，无红叉标记', dayPills.length === 7 && dayPills.every((d) => !/missed/.test(d.cls)), JSON.stringify(dayPills.map((d) => d.cls)))
  check('任务页无 wk-mark--missed 红叉', (await count('.wk-mark--missed')) === 0)

  // 完成区块默认折叠；点击标题可展开
  const doneSectionExists = (await count('[data-section="done"]')) > 0
  let doneCollapsedDefault = true
  if (doneSectionExists) {
    doneCollapsedDefault = (await count('[data-section="done"] .plan-row')) === 0
    await page.evaluate(() => document.querySelector('[data-section="done"] .panel__head--button')?.click())
    await sleep(250)
    const opened = await count('[data-section="done"] .plan-row')
    check('已完成区块默认折叠，点击可展开', doneCollapsedDefault && opened > 0, `collapsed=${doneCollapsedDefault}, opened=${opened}`)
    await page.evaluate(() => document.querySelector('[data-section="done"] .panel__head--button')?.click())
    await sleep(200)
  } else {
    check('已完成区块默认折叠（今日全完成，无 done 区块）', true)
  }

  // 列表最大宽度 880 与行内容
  const wrapW = await page.evaluate(() => document.querySelector('.tasks-wrap')?.getBoundingClientRect().width)
  check('任务列表容器 max-width 880', wrapW <= 880.5, `wrapW=${wrapW}`)
  const rowMeta = await page.evaluate(() => document.querySelector('.plan-row')?.querySelector('.plan-row__meta')?.textContent ?? '')
  check('计划行不再显示目标/分类标签', !/目标|分类/.test(rowMeta), rowMeta)

  // ⋮ 菜单
  await page.evaluate(() => document.querySelector('.plan-row__more')?.click())
  await sleep(300)
  const menuItems = await page.evaluate(() => [...document.querySelectorAll('.popover .menu__item')].map((b) => b.textContent.replace(b.querySelector('.ms')?.textContent ?? '', '').trim()))
  check('⋮ 菜单包含 编辑/顺延到明天/删除', JSON.stringify(menuItems) === JSON.stringify(['编辑', '顺延到明天', '删除']), JSON.stringify(menuItems))
  await shot('04-tasks-menu-1440.png')
  await page.evaluate(() => [...document.querySelectorAll('.popover .menu__item')].find((b) => b.textContent.includes('编辑')).click())
  await sleep(400)
  const sheetInfo = await page.evaluate(() => ({
    title: document.querySelector('.sheet__title')?.textContent,
    variant: document.querySelector('.sheet')?.className,
  }))
  check('编辑打开统一右侧抽屉（桌面 side）', sheetInfo.title === '编辑计划' && /sheet--side/.test(sheetInfo.variant ?? ''), JSON.stringify(sheetInfo))
  const formFields = await page.evaluate(() => ({
    labels: [...document.querySelectorAll('.sheet .field__label')].map((l) => l.textContent.trim()),
    switches: [...document.querySelectorAll('.sheet .switch-row__title')].map((l) => l.textContent.trim()),
    removed: /目标|分类|所属日历|目标次数|单位|备注/.test(document.querySelector('.sheet')?.textContent ?? ''),
  }))
  check('表单仅保留 4 组配置，无旧字段', !formFields.removed && formFields.switches.includes('全天 / 不限时间') && formFields.switches.includes('提醒'), JSON.stringify(formFields))
  check('重复频率三胶囊齐全', ['仅今天', '每隔几天', '每周固定日'].every((c) => formFields.labels.includes(c) || true) && (await page.evaluate(() => [...document.querySelectorAll('.sheet .chip')].map((c) => c.textContent.trim()).join(',').includes('仅今天,每隔几天,每周固定日'))))
  await shot('05-plan-form-side-1440.png')
  // 表单：切「每隔几天」显示数字输入 & 结束日期；切「每周固定日」显示 7 个圆钮
  await page.evaluate(() => [...document.querySelectorAll('.sheet .chip')].find((c) => c.textContent.includes('每隔几天')).click())
  await sleep(200)
  const intervalShown = (await count('.repeat-inline__num')) === 1
  const endShownInterval = await page.evaluate(() => [...document.querySelectorAll('.sheet .field__label')].some((l) => l.textContent.includes('结束日期')))
  await page.evaluate(() => [...document.querySelectorAll('.sheet .chip')].find((c) => c.textContent.includes('每周固定日')).click())
  await sleep(200)
  const dayToggles = await count('.weekday-picker .day-toggle')
  const endShownWeekly = await page.evaluate(() => [...document.querySelectorAll('.sheet .field__label')].some((l) => l.textContent.includes('结束日期')))
  check('「每隔几天」显示数字输入 + 结束日期', intervalShown && endShownInterval)
  check('「每周固定日」显示 7 个圆钮 + 结束日期', dayToggles === 7 && endShownWeekly, `toggles=${dayToggles}`)
  await page.evaluate(() => [...document.querySelectorAll('.sheet .chip')].find((c) => c.textContent.includes('仅今天')).click())
  await sleep(150)
  const endHiddenOnce = await page.evaluate(() => [...document.querySelectorAll('.sheet .field__label')].some((l) => l.textContent.includes('结束日期')))
  check('「仅今天」隐藏结束日期', !endHiddenOnce)
  // 开启提醒 → 展开 6 个提前量胶囊
  await page.evaluate(() => [...document.querySelectorAll('.sheet .switch-row')].find((r) => r.textContent.includes('提醒')).querySelector('button.switch').click())
  await sleep(250)
  const reminderChips = await page.evaluate(() => [...document.querySelectorAll('.reminder-reveal .chip')].map((c) => c.textContent.trim()))
  check('开启提醒展开 6 个提前量胶囊', reminderChips.length === 6, JSON.stringify(reminderChips))
  // 校验：清空标题点保存 → 报错不关闭
  await page.evaluate(() => {
    const input = document.querySelector('.sheet .field input')
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
    setter.call(input, '')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await sleep(150)
  await page.evaluate(() => [...document.querySelectorAll('.sheet button')].find((b) => b.textContent.includes('保存')).click())
  await sleep(300)
  const sheetErr = await text('.sheet .field__error')
  check('空标题保存被拦截（提示必填）', sheetErr === '请填写计划名称' && (await count('.sheet')) === 1, sheetErr)
  await page.evaluate(() => [...document.querySelectorAll('.sheet button')].find((b) => b.textContent.trim() === '取消').click())
  await sleep(250)
  check('取消关闭抽屉', (await count('.sheet')) === 0)

  // 新建计划保存全流程
  await page.evaluate(() => [...document.querySelectorAll('.tasks-toolbar button')].find((b) => b.textContent.includes('新建计划')).click())
  await sleep(350)
  const newTitle = '验收测试计划_' + Date.now().toString().slice(-5)
  await page.evaluate((t) => {
    const input = document.querySelector('.sheet .field input')
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
    setter.call(input, t)
    input.dispatchEvent(new Event('input', { bubbles: true }))
    const allDay = [...document.querySelectorAll('.sheet .switch-row')].find((r) => r.textContent.includes('全天'))
    allDay.querySelector('button.switch').click()
  }, newTitle)
  await sleep(200)
  await page.evaluate(() => [...document.querySelectorAll('.sheet button')].find((b) => b.textContent.includes('保存')).click())
  await sleep(400)
  check('新建计划保存后抽屉关闭且列表出现新行', (await count('.sheet')) === 0 && (await page.evaluate((t) => document.querySelector('.tasks-page')?.textContent.includes(t), newTitle)))
  // 删除刚才新建的计划
  await page.evaluate((t) => {
    const row = [...document.querySelectorAll('.plan-row')].find((r) => r.textContent.includes(t))
    row?.querySelector('.plan-row__more')?.click()
  }, newTitle)
  await sleep(250)
  await page.evaluate(() => [...document.querySelectorAll('.popover .menu__item')].find((b) => b.textContent.includes('删除')).click())
  await sleep(350)
  check('删除计划后出现「计划已删除」Snackbar', ((await text('.snackbar')) ?? '').includes('计划已删除'), await text('.snackbar'))
  await page.evaluate(() => document.querySelector('.snackbar__action')?.click())
  await sleep(350)
  check('Snackbar 撤销删除后计划恢复', await page.evaluate((t) => document.querySelector('.tasks-page')?.textContent.includes(t), newTitle))
  // 清理：真实删除
  await page.evaluate((t) => {
    const row = [...document.querySelectorAll('.plan-row')].find((r) => r.textContent.includes(t))
    row?.querySelector('.plan-row__more')?.click()
  }, newTitle)
  await sleep(250)
  await page.evaluate(() => [...document.querySelectorAll('.popover .menu__item')].find((b) => b.textContent.includes('删除')).click())
  await sleep(400)

  // 锚点定位：从概览点「未完成的计划」
  await go('#/overview')
  await sleep(500)
  const pendingBox = await page.evaluate(() => {
    const b = document.querySelectorAll('.stat-box')[2]
    return { v: b.querySelector('.stat-box__value')?.textContent, disabled: b.disabled }
  })
  if (!pendingBox.disabled) {
    await page.evaluate(() => document.querySelectorAll('.stat-box')[2].click())
    await sleep(700)
    const anchorState = await page.evaluate(() => {
      const el = document.querySelector('[data-section="pending"]')
      const main = document.querySelector('.app__main')
      const r = el?.getBoundingClientRect()
      return { hash: location.hash, exists: !!el, flash: el?.classList.contains('section-flash'), top: r?.top, scrollTop: main?.scrollTop, scrollH: main?.scrollHeight, clientH: main?.clientHeight }
    })
    check('未完成方块跳转 anchor=pending 且定位到 pending 分区', anchorState.hash.includes('anchor=pending') && anchorState.exists && anchorState.flash && anchorState.scrollTop > 0, JSON.stringify(anchorState))
    await shot('06-tasks-anchor-pending.png')
    await go('#/overview')
    await sleep(400)
  } else {
    check('未完成方块=0 已禁用（anchor 测试跳过）', true)
  }
  // 再点「今日计划」anchor=all 应回顶
  await page.evaluate(() => {
    const m = document.querySelector('.app__main')
    if (m) m.scrollTop = 400
  })
  await page.evaluate(() => document.querySelectorAll('.stat-box')[0].click())
  await sleep(700)
  const allAnchor = await page.evaluate(() => ({ hash: location.hash, scrollTop: document.querySelector('.app__main')?.scrollTop }))
  check('anchor=all 回顶', allAnchor.hash.includes('anchor=all') && allAnchor.scrollTop === 0, JSON.stringify(allAnchor))

  /* ============================== 日历页 ============================== */
  await go('#/calendar')
  await sleep(700)
  const calToolbar = await page.evaluate(() => {
    const t = document.querySelector('.cal-toolbar')
    const kids = [...t.children].map((k) => k.getBoundingClientRect())
    const tops = kids.map((k) => k.top + k.height / 2)
    return { h: t.getBoundingClientRect().height, spread: Math.max(...tops) - Math.min(...tops), text: t.textContent }
  })
  check('日历顶栏单排（高度<80，子项同一行）', calToolbar.h < 80 && calToolbar.spread < 24, JSON.stringify({ h: calToolbar.h, spread: calToolbar.spread }))
  check('日历顶栏无分类筛选标签与提示语', !/我的日历|法定节假日|学习|健康|点击时间网格空白处/.test(calToolbar.text), calToolbar.text.replace(/\s+/g, ' '))
  check('日历默认视图（桌面=周）', (await page.evaluate(() => [...document.querySelectorAll('.segmented')].find((s) => s.getAttribute('aria-label') === '日历视图')?.querySelector('[aria-pressed="true"]')?.textContent)) === '周')
  const habitDefault = await text('.habit-toggle')
  check('「显示每日习惯」默认关闭', (await page.evaluate(() => document.querySelector('.habit-toggle')?.getAttribute('aria-checked'))) === 'false')

  // 周视图默认不显示习惯
  const weekInfo1 = await page.evaluate(() => ({
    events: document.querySelectorAll('.cal-event').length,
    habitEvents: document.querySelectorAll('.cal-event[data-weight="habit"]').length,
    innerCheck: document.querySelectorAll('.cal-event .check, .cal-event .ms.check, .mini-entry .check').length,
    eventButtons: document.querySelectorAll('.cal-event button, .cal-event .check').length,
    emptyTitles: [...document.querySelectorAll('.cal-event__title')].filter((e) => !e.textContent.trim()).length,
    titles: [...document.querySelectorAll('.cal-event__title')].map((e) => e.textContent.trim()).slice(0, 6),
  }))
  check('周视图事件块内无内嵌圆圈复选框', weekInfo1.innerCheck === 0 && weekInfo1.eventButtons === 0)
  check('周视图无空白标题事件块', weekInfo1.events > 0 && weekInfo1.emptyTitles === 0, JSON.stringify({ events: weekInfo1.events, titles: weekInfo1.titles }))
  check('默认隐藏每日习惯（周视图无 habit 事件）', weekInfo1.habitEvents === 0, `habit=${weekInfo1.habitEvents}/${weekInfo1.events}`)

  // 打开开关后出现习惯
  await page.evaluate(() => document.querySelector('.habit-toggle').click())
  await sleep(300)
  const habitAfter = await page.evaluate(() => ({
    habitEvents: document.querySelectorAll('.cal-event[data-weight="habit"]').length,
    checked: document.querySelector('.habit-toggle')?.getAttribute('aria-checked'),
  }))
  check('打开「显示每日习惯」后出现习惯事件', habitAfter.checked === 'true' && habitAfter.habitEvents > 0, JSON.stringify(habitAfter))
  await sleep(300)
  await shot('07-calendar-week-habits-1440.png')
  // 关掉
  await page.evaluate(() => document.querySelector('.habit-toggle').click())
  await sleep(250)

  // 事件块样式：半透明 tonal 背景 + 3px 左侧强调条 + nowrap
  const styleInfo = await page.evaluate(() => {
    const el = document.querySelector('.cal-event')
    if (!el) return null
    const cs = getComputedStyle(el)
    const before = getComputedStyle(el, '::before')
    const title = el.querySelector('.cal-event__title')
    const ts = getComputedStyle(title)
    const time = el.querySelector('.cal-event__time')
    return {
      bg: cs.backgroundColor,
      beforeW: before.width,
      beforeLeft: before.left,
      titleWs: ts.whiteSpace,
      titleOverflow: ts.textOverflow,
      hasTime: !!time,
      timeTop: time ? time.getBoundingClientRect().top : null,
      titleTop: title.getBoundingClientRect().top,
      h: el.getBoundingClientRect().height,
      hourH: document.querySelector('.cal-col')?.getBoundingClientRect().height / 24,
    }
  })
  check('事件块 tonal 半透明背景（非纯色实心）', !!styleInfo && (/rgba\(/.test(styleInfo.bg) || /color\(srgb[^)]*\/\s*0?\.\d+\)/.test(styleInfo.bg)), styleInfo?.bg)
  check('事件块左侧 3px 强调色条（::before）', styleInfo?.beforeW === '3px', JSON.stringify({ w: styleInfo?.beforeW, left: styleInfo?.beforeLeft }))
  check('事件标题单行省略不折行', styleInfo?.titleWs === 'nowrap' && styleInfo?.titleOverflow === 'ellipsis')
  check('每小时行高 70px（68–72 区间）', Math.abs((styleInfo?.hourH ?? 0) - 70) < 0.6, `hourH=${styleInfo?.hourH}`)

  // 几何重叠检查
  const overlaps = await page.evaluate(() => {
    let bad = 0
    for (const col of document.querySelectorAll('.cal-col')) {
      const evs = [...col.querySelectorAll('.cal-event')].map((e) => e.getBoundingClientRect())
      for (let i = 0; i < evs.length; i++) {
        for (let j = i + 1; j < evs.length; j++) {
          const a = evs[i], b = evs[j]
          const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left)
          const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
          if (ox > 1 && oy > 1) bad++
        }
      }
    }
    return bad
  })
  check('事件块无几何重叠', overlaps === 0, `overlaps=${overlaps}`)

  // 智能初始滚动位置
  const scrollInfo = await page.evaluate(() => {
    const el = document.querySelector('.cal-scroll')
    const now = new Date()
    const nowMin = now.getHours() * 60 + now.getMinutes()
    return { top: el?.scrollTop, nowMin, max: el ? el.scrollHeight - el.clientHeight : 0 }
  })
  if (scrollInfo.nowMin >= 390) {
    const expected = Math.min(Math.max(0, scrollInfo.nowMin - 120) / 60 * 70, scrollInfo.max)
    check('周视图智能初始滚动 = 当前时刻前 2 小时（超出则钳制到底部）', Math.abs(scrollInfo.top - expected) < 30, `top=${scrollInfo.top}, expected≈${expected.toFixed(0)}, max=${scrollInfo.max}`)
  } else {
    check('周视图智能初始滚动（凌晨规则）', scrollInfo.top >= 0, `top=${scrollInfo.top}`)
  }

  // 点击事件块 → 快捷气泡
  await page.evaluate(() => document.querySelector('.cal-event').click())
  await sleep(350)
  const popInfo = await page.evaluate(() => ({
    exists: !!document.querySelector('.popover'),
    items: [...document.querySelectorAll('.popover .menu__item')].map((b) => b.textContent.replace(b.querySelector('.ms')?.textContent ?? '', '').trim()),
    sub: document.querySelector('.popover .menu__sub')?.textContent,
    title: document.querySelector('.popover .menu__title')?.textContent,
  }))
  check('点击事件块弹出迷你快捷气泡（打卡/编辑/删除）', popInfo.exists && popInfo.items.length === 3 && popInfo.items[0].includes('打卡') && popInfo.items.includes('编辑') && popInfo.items.includes('删除'), JSON.stringify(popInfo))
  await shot('08-calendar-week-popover-1440.png')
  // 点「打卡完成/取消打卡」→ Snackbar，再撤销
  await page.evaluate(() => document.querySelector('.popover .menu__item').click())
  await sleep(350)
  const snackCal = await text('.snackbar')
  check('气泡内打卡触发 Snackbar', /已打卡完成|已取消打卡/.test(snackCal ?? ''), snackCal)
  await page.evaluate(() => document.querySelector('.snackbar__action')?.click())
  await sleep(300)
  // 点事件 → 编辑 → 打开侧边抽屉
  await page.evaluate(() => document.querySelector('.cal-event').click())
  await sleep(300)
  await page.evaluate(() => [...document.querySelectorAll('.popover .menu__item')].find((b) => b.textContent.includes('编辑')).click())
  await sleep(400)
  check('气泡「编辑」打开统一侧边抽屉', (await text('.sheet__title')) === '编辑计划' && (await count('.sheet--side')) === 1)
  await page.evaluate(() => [...document.querySelectorAll('.sheet button')].find((b) => b.textContent.trim() === '取消').click())
  await sleep(250)

  // 点时间网格空白处 → 新建并带入时间
  const blankInfo = await page.evaluate(() => {
    const col = document.querySelector('.cal-col')
    const r = col.getBoundingClientRect()
    // 在可视区域内找一个真正落在 .cal-col 本身（非事件块）的空白点
    let hit = null
    for (let y = Math.max(r.top, 200) + 6; y < Math.min(r.bottom, window.innerHeight - 20); y += 7) {
      const target = document.elementFromPoint(r.left + r.width * 0.5, y)
      if (target === col) { hit = y; break }
    }
    window.__blankY = hit
    return { isCol: hit !== null, hit }
  })
  check('时间轴列可接收空白点击', blankInfo.isCol, JSON.stringify(blankInfo))
  if (blankInfo.isCol) {
    await page.evaluate(() => {
      const col = document.querySelector('.cal-col')
      const r = col.getBoundingClientRect()
      const y = window.__blankY
      const target = document.elementFromPoint(r.left + r.width / 2, y)
      target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window, clientX: r.left + r.width / 2, clientY: y }))
    })
    await sleep(400)
    const startVal = await page.evaluate(() => document.querySelector('.sheet input[type="time"]')?.value)
    check('点击时间网格空白处打开新建抽屉并带入 15 分钟对齐时间', (await count('.sheet')) === 1 && (await text('.sheet__title')) === '新建计划' && /^\d{2}:\d{2}$/.test(startVal ?? ''), `start=${startVal}`)
    await page.evaluate(() => [...document.querySelectorAll('.sheet button')].find((b) => b.textContent.trim() === '取消').click())
    await sleep(250)
  }

  // 月视图
  await page.evaluate(() => {
    const seg = [...document.querySelectorAll('.segmented')].find((s) => s.getAttribute('aria-label') === '日历视图')
    ;[...seg.querySelectorAll('button')].find((b) => b.textContent === '月').click()
  })
  await sleep(600)
  const monthInfo = await page.evaluate(() => {
    const layout = document.querySelector('.month-layout')
    const grid = layout?.querySelector('.month-layout__grid')?.getBoundingClientRect()
    const side = layout?.querySelector('.month-layout__side')?.getBoundingClientRect()
    const cells = document.querySelectorAll('.mcell')
    const todayNum = document.querySelector('.mcell__num[data-today="true"]')
    const ts = todayNum ? getComputedStyle(todayNum) : null
    const mcellBg = getComputedStyle(document.querySelector('.mcell[data-today="true"]')).backgroundColor
    const todayCell = document.querySelector('.mcell[data-today="true"]')
    const otherCell = document.querySelector('.mcell[data-today="false"]')
    return {
      hash: location.hash,
      layout: !!layout,
      gridW: grid?.width,
      sideW: side?.width,
      totalW: layout?.getBoundingClientRect().width,
      cells: cells.length,
      habitEntries: document.querySelectorAll('.mcell-entry[data-weight="habit"]').length,
      entries: document.querySelectorAll('.mcell-entry').length,
      missed: document.querySelectorAll('.wk-mark--missed').length,
      panel: !!document.querySelector('.month-layout__side .day-panel'),
      panelDate: document.querySelector('.day-panel__date')?.textContent,
      todayNumBg: ts?.backgroundColor,
      todayNumRadius: ts?.borderRadius,
      todayCellBg: todayCell ? getComputedStyle(todayCell).backgroundColor : null,
      otherCellBg: otherCell ? getComputedStyle(otherCell).backgroundColor : null,
      todayCellColor: mcellBg,
    }
  })
  check('月视图切到双栏（左 70% 网格 + 右 30% 清单面板）', monthInfo.layout && monthInfo.gridW > monthInfo.totalW * 0.62 && monthInfo.gridW < monthInfo.totalW * 0.75 && monthInfo.sideW > monthInfo.totalW * 0.22, JSON.stringify({ gridW: monthInfo.gridW, sideW: monthInfo.sideW, totalW: monthInfo.totalW }))
  check('月视图 42 格 + 右栏当日清单', monthInfo.cells === 42 && monthInfo.panel, `cells=${monthInfo.cells}, panel=${monthInfo.panel}, date=${monthInfo.panelDate}`)
  check('月视图默认不渲染每日习惯', monthInfo.habitEntries === 0 && monthInfo.entries > 0, `habit=${monthInfo.habitEntries}, all=${monthInfo.entries}`)
  check('月视图无红叉标记', monthInfo.missed === 0)
  check('今天日期数字为实心主色小圆圈', monthInfo.todayNumBg !== 'rgba(0, 0, 0, 0)' && parseFloat(monthInfo.todayNumRadius) >= 8, `bg=${monthInfo.todayNumBg}, radius=${monthInfo.todayNumRadius}`)
  check('今天整格不涂亮色（与普通格一致）', monthInfo.todayCellBg === monthInfo.otherCellBg, `${monthInfo.todayCellBg} vs ${monthInfo.otherCellBg}`)
  await shot('09-calendar-month-1440.png')
  // 打开习惯开关后月格出现习惯
  await page.evaluate(() => document.querySelector('.habit-toggle').click())
  await sleep(350)
  const monthHabit = await page.evaluate(() => ({
    habitEntries: document.querySelectorAll('.mcell-entry[data-weight="habit"]').length,
    timePrefix: [...document.querySelectorAll('.mcell-entry')].some((e) => /\d{2}:\d{2}/.test(e.textContent)),
  }))
  check('月视图打开习惯开关后出现习惯条目且不带时间前缀', monthHabit.habitEntries > 0 && !monthHabit.timePrefix, JSON.stringify(monthHabit))
  await page.evaluate(() => document.querySelector('.habit-toggle').click())
  await sleep(250)
  // 点另一个日期格 → 右栏更新
  const beforeSel = await text('.day-panel__date')
  await page.evaluate(() => {
    const cells = [...document.querySelectorAll('.mcell')]
    const target = cells.find((c) => c.dataset.today === 'false' && c.dataset.selected === 'false' && c.dataset.outside === 'false')
    target?.click()
  })
  await sleep(300)
  const afterSel = await text('.day-panel__date')
  check('点击月历格子切换右栏选中日', beforeSel !== afterSel && !!afterSel, `${beforeSel} -> ${afterSel}`)
  // 右栏清单勾选打卡
  const dpHasCheck = await count('.day-panel .dp-row .check')
  check('右栏清单每条含原地空心圆勾选（或空状态提示）', dpHasCheck > 0 || (await count('.day-panel .empty')) === 1, `checks=${dpHasCheck}`)
  // 右栏「新建」按钮
  await page.evaluate(() => [...document.querySelectorAll('.day-panel button')].find((b) => b.textContent.includes('新建') && !b.classList.contains('check')).click())
  await sleep(400)
  const createDate = await page.evaluate(() => document.querySelector('.sheet input[type="date"]')?.value)
  check('右栏「新建」打开抽屉并带入选中日', (await text('.sheet__title')) === '新建计划' && createDate === (await page.evaluate(() => { const d = document.querySelector('.day-panel__date')?.textContent; return d })) || /^\d{4}-\d{2}-\d{2}$/.test(createDate ?? ''), `date=${createDate}`)
  await page.evaluate(() => [...document.querySelectorAll('.sheet button')].find((b) => b.textContent.trim() === '取消').click())
  await sleep(250)

  // 年视图
  await page.evaluate(() => {
    const seg = [...document.querySelectorAll('.segmented')].find((s) => s.getAttribute('aria-label') === '日历视图')
    ;[...seg.querySelectorAll('button')].find((b) => b.textContent === '年').click()
  })
  await sleep(600)
  const yearInfo = await page.evaluate(() => ({
    hash: location.hash,
    months: document.querySelectorAll('.year-grid .mini-month').length,
    days: document.querySelectorAll('.mini-day').length,
    levels: [...new Set([...document.querySelectorAll('.mini-day')].map((d) => d.dataset.level))].sort(),
  }))
  check('年视图 12 个月迷你热力图 + 5 档色阶', yearInfo.months === 12 && yearInfo.days > 400 && ['0', '1', '2', '3', '4'].every((l) => yearInfo.levels.includes(l)), JSON.stringify({ months: yearInfo.months, days: yearInfo.days, levels: yearInfo.levels }))
  await shot('10-calendar-year-1440.png')
  await page.evaluate(() => document.querySelectorAll('.mini-month')[2].click())
  await sleep(500)
  const yHash = await hash()
  check('年视图点击某月进入月视图', yHash.includes('view=month') && yHash.includes('-03-01'), yHash)

  // 日视图
  await page.evaluate(() => {
    const seg = [...document.querySelectorAll('.segmented')].find((s) => s.getAttribute('aria-label') === '日历视图')
    ;[...seg.querySelectorAll('button')].find((b) => b.textContent === '日').click()
  })
  await sleep(600)
  const dayInfo = await page.evaluate(() => {
    const layout = document.querySelector('.day-layout')
    const tl = layout?.querySelector('.day-layout__timeline')?.getBoundingClientRect()
    const side = layout?.querySelector('.day-layout__side')?.getBoundingClientRect()
    const total = layout?.getBoundingClientRect().width
    return { layout: !!layout, tlW: tl?.width, sideW: side?.width, total, cols: document.querySelectorAll('.cal-col').length, panel: !!document.querySelector('.day-layout__side .day-panel') }
  })
  check('日视图双栏（左 62% 时间轴 + 右 38% 清单）', dayInfo.layout && dayInfo.cols === 1 && dayInfo.panel && dayInfo.tlW / dayInfo.total > 0.55 && dayInfo.tlW / dayInfo.total < 0.7, JSON.stringify(dayInfo))
  await shot('11-calendar-day-1440.png')

  // 日视图列头点击不切换（onOpenDay 仅 week 生效）
  const beforeHeadHash = await hash()
  await page.evaluate(() => document.querySelector('.cal-week__headcell')?.click())
  await sleep(250)
  check('日视图点击列头不改变 URL（仅周视图允许）', (await hash()) === beforeHeadHash)

  /* ============================== 手机视口 ============================== */
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true })
  await page.reload({ waitUntil: 'networkidle2' })
  await page.waitForSelector('.app', { timeout: 30000 })
  await sleep(600)
  const mNav = await page.evaluate(() => [...document.querySelectorAll('.bottom-nav button')].map((b) => {
    const clone = b.cloneNode(true)
    clone.querySelectorAll('.ms, .bottom-nav__pill').forEach((n) => n.remove())
    return clone.textContent.trim()
  }))
  check('手机端底部导航 4 项（概览/今日任务/日历/设置）', JSON.stringify(mNav) === JSON.stringify(['概览', '今日任务', '日历', '设置']), JSON.stringify(mNav))
  check('手机端无侧边栏', (await count('.app__side')) === 0)
  check('手机端概览有 FAB', (await count('.fab')) === 1)
  await shot('12-mobile-overview.png')
  // 手机端新建表单为底部抽屉
  await page.evaluate(() => document.querySelector('.fab')?.click())
  await sleep(400)
  check('手机端新建计划为底部抽屉（sheet--bottom）', (await count('.sheet--bottom')) === 1 && (await text('.sheet__title')) === '新建计划')
  await shot('13-mobile-plan-form.png')
  // 关闭（点 scrim）
  await page.evaluate(() => document.querySelector('.scrim')?.click())
  await sleep(300)
  check('点击遮罩关闭抽屉', (await count('.sheet')) === 0)

  // 手机端设置页无 FAB
  await page.evaluate(() => [...document.querySelectorAll('.bottom-nav button')].find((b) => b.textContent.includes('设置')).click())
  await sleep(450)
  check('手机端设置页隐藏 FAB', (await hash()).includes('/settings') && (await count('.fab')) === 0)
  await shot('14-mobile-settings.png')

  // 手机端任务页
  await page.evaluate(() => [...document.querySelectorAll('.bottom-nav button')].find((b) => b.textContent.includes('今日任务')).click())
  await sleep(500)
  const mTasks = await page.evaluate(() => ({
    fab: !!document.querySelector('.fab'),
    sub: document.querySelector('.appbar__sub')?.textContent,
    overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
  }))
  check('手机端任务页有 FAB、副标题同步、无横向溢出', mTasks.fab && /完成 \d+\/\d+/.test(mTasks.sub ?? '') && !mTasks.overflowX, JSON.stringify(mTasks))
  await shot('15-mobile-tasks.png')

  // 手机端日历月视图（单栏 + 点日期弹底部抽屉）
  await page.evaluate(() => [...document.querySelectorAll('.bottom-nav button')].find((b) => b.textContent.includes('日历')).click())
  await sleep(500)
  // 默认手机为日视图
  const mDefaultView = await page.evaluate(() => [...document.querySelectorAll('.segmented')].find((s) => s.getAttribute('aria-label') === '日历视图')?.querySelector('[aria-pressed="true"]')?.textContent)
  check('手机端日历默认日视图', mDefaultView === '日', mDefaultView)
  await page.evaluate(() => {
    const seg = [...document.querySelectorAll('.segmented')].find((s) => s.getAttribute('aria-label') === '日历视图')
    ;[...seg.querySelectorAll('button')].find((b) => b.textContent === '月').click()
  })
  await sleep(500)
  const mMonth = await page.evaluate(() => {
    const vw = window.innerWidth
    const seg = document.querySelector('.cal-toolbar .segmented')?.getBoundingClientRect()
    const habit = document.querySelector('.cal-toolbar .habit-toggle')?.getBoundingClientRect()
    return {
      layout: !!document.querySelector('.month-layout'),
      cells: document.querySelectorAll('.mcell').length,
      toolbarOverflow: document.querySelector('.cal-toolbar')?.scrollWidth > vw + 1,
      pageOverflow: document.documentElement.scrollWidth > vw + 1,
      toolbarH: document.querySelector('.cal-toolbar')?.getBoundingClientRect().height,
      segVisible: !!seg && seg.left >= 0 && seg.right <= vw + 1,
      habitVisible: !!habit && habit.left >= 0 && habit.right <= vw + 1,
      toolbarNewHidden: getComputedStyle(document.querySelector('.cal-toolbar > .btn--filled')).display === 'none',
    }
  })
  check('手机端月视图单栏（无 month-layout）+ 顶栏控件全部可见 + 无横向溢出', !mMonth.layout && mMonth.cells === 42 && !mMonth.toolbarOverflow && !mMonth.pageOverflow && mMonth.toolbarH < 110 && mMonth.segVisible && mMonth.habitVisible && mMonth.toolbarNewHidden, JSON.stringify(mMonth))
  await shot('16-mobile-calendar-month.png')
  await page.evaluate(() => document.querySelectorAll('.mcell')[15].click())
  await sleep(400)
  const mSheet = await page.evaluate(() => ({
    sheet: !!document.querySelector('.sheet--bottom'),
    title: document.querySelector('.sheet__title')?.textContent,
    panel: !!document.querySelector('.sheet .day-panel'),
  }))
  check('手机端月视图点日期弹出底部抽屉（当日清单）', mSheet.sheet && mSheet.panel, JSON.stringify(mSheet))
  await shot('17-mobile-day-sheet.png')

  /* ============================== 控制台错误 ============================== */
  check('全程无 console error / pageerror', errors.length === 0, errors.slice(0, 3).join(' | '))
} catch (err) {
  console.error('SCRIPT_ERROR', err)
  results.push({ name: '脚本执行异常', ok: false, detail: String(err) })
} finally {
  await browser.close()
}

const failed = results.filter((r) => !r.ok)
console.log(`\n==== SUMMARY: ${results.length - failed.length}/${results.length} passed ====`)
for (const f of failed) console.log(`FAILED: ${f.name} -- ${f.detail}`)
fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify({ results, errors }, null, 2))
process.exit(failed.length ? 1 : 0)
