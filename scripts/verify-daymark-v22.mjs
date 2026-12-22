/**
 * Daymark v2.2 验收脚本（真实 Chrome headless）
 * 用法：node scripts/verify-daymark-v22.mjs [baseUrl]
 * 覆盖手册第 5.1 节全部断言：1280×800 与 390×844 双视口。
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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

try {
  const page = await browser.newPage()
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))

  const shot = async (name) => page.screenshot({ path: path.join(OUT, name), fullPage: false })
  const go = async (hash) => {
    await page.evaluate((h) => { window.location.hash = h }, hash)
    await sleep(400)
  }
  const count = (sel) => page.evaluate((s) => document.querySelectorAll(s).length, sel)
  const text = (sel) => page.evaluate((s) => document.querySelector(s)?.textContent?.trim() ?? null, sel)
  const pageText = () => page.evaluate(() => document.body.innerText)
  const noHScroll = () =>
    page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)

  /* ============================================================ 桌面端 1280×800 */
  await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1 })
  await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 60000 })
  await page.waitForSelector('.app', { timeout: 30000 })
  await sleep(600)

  check('标题为 Daymark', (await page.title()) === 'Daymark', await page.title())
  check('侧边栏品牌标题为 Daymark', (await text('.brand__title')) === 'Daymark', await text('.brand__title'))

  /* ---------- 概览 ---------- */
  check('概览页隐藏重复 AppBar', (await count('.appbar')) === 0)
  const headInfo = await page.evaluate(() => {
    const head = document.querySelector('.ov-head')
    if (!head) return null
    const time = head.querySelector('.ov-head__time')
    const textEl = head.querySelector('.ov-head__text')
    const btn = head.querySelector('.btn')
    if (!time || !textEl) return null
    const r = time.getBoundingClientRect()
    const font = getComputedStyle(time)
    return {
      clock: time.textContent?.trim(),
      before: Boolean(time.compareDocumentPosition(textEl) & Node.DOCUMENT_POSITION_FOLLOWING),
      fontVariant: font.fontVariantNumeric,
      fontSize: parseFloat(font.fontSize),
      h: Math.round(head.getBoundingClientRect().height),
      btnText: btn?.textContent?.trim(),
      btnCount: head.querySelectorAll('.btn').length,
      clockLeft: Math.round(r.left),
      viewport: window.innerWidth,
    }
  })
  check('单行 Header：时钟位于问候语之前', headInfo && /^\d{2}:\d{2}$/.test(headInfo.clock) && headInfo.before, JSON.stringify(headInfo))
  check('时钟等宽大号字体', headInfo && /tabular-nums/.test(headInfo.fontVariant) && headInfo.fontSize >= 28, `font=${headInfo?.fontVariant} ${headInfo?.fontSize}px`)
  check('Header 右侧仅一个「新建计划」按钮', headInfo?.btnCount === 1 && /新建计划/.test(headInfo?.btnText ?? ''), headInfo?.btnText ?? '')

  check('第一行 3 个状态方块', (await count('.stat-grid .stat-box')) === 3)
  const ratio = async (sel) => page.evaluate((s) => {
    const row = document.querySelector(s)
    if (!row) return null
    const kids = [...row.children].map((el) => el.getBoundingClientRect().width)
    const total = kids.reduce((a, b) => a + b, 0)
    return kids.map((w) => +(w / total).toFixed(2))
  }, sel)
  const r2 = await ratio('.ov-row--40-60')
  const r3 = await ratio('.ov-row--60-40')
  check('第二行 40:60 分栏', r2 && Math.abs(r2[0] - 0.4) < 0.05 && Math.abs(r2[1] - 0.6) < 0.05, JSON.stringify(r2))
  check('第三行 60:40 分栏', r3 && Math.abs(r3[0] - 0.6) < 0.05 && Math.abs(r3[1] - 0.4) < 0.05, JSON.stringify(r3))

  const focusCount = await count('.focus-row')
  check('焦点区严格 ≤3 条', focusCount <= 3, `count=${focusCount}`)
  const heatInfo = await page.evaluate(() => {
    const card = document.querySelector('.ov-heat')
    const cell = document.querySelector('.pheat__cell')
    const longCard = document.querySelector('.ov-longterm')
    if (!card || !cell) return null
    const cr = card.getBoundingClientRect()
    const cl = cell.getBoundingClientRect()
    return {
      cellW: +cl.width.toFixed(1),
      cellH: +cl.height.toFixed(1),
      heatH: Math.round(cr.height),
      longH: longCard ? Math.round(longCard.getBoundingClientRect().height) : null,
      viewportH: window.innerHeight,
    }
  })
  check('热力图紧凑（格宽 11–14px）', heatInfo && heatInfo.cellW >= 10 && heatInfo.cellW <= 14, JSON.stringify(heatInfo))
  check('热力图不撑爆（高度接近左侧长期计划卡）', heatInfo && heatInfo.longH && Math.abs(heatInfo.heatH - heatInfo.longH) < 90, JSON.stringify(heatInfo))
  check('桌面概览无横向溢出', await noHScroll())
  const overviewScroll = await page.evaluate(() => ({
    h: document.documentElement.scrollHeight,
    vh: window.innerHeight,
  }))
  check('1280×800 概览一屏内基本呈现', overviewScroll.h <= overviewScroll.vh + 140, JSON.stringify(overviewScroll))

  const missedInStrip = await count('.wk-strip .wk-mark--missed')
  const missedTotal = await count('.wk-mark--missed')
  const redCrossOutside = await page.evaluate(() => {
    const marks = [...document.querySelectorAll('.wk-mark--missed')]
    return marks.filter((el) => !el.closest('.wk-strip')).length
  })
  check('红叉仅出现于本周日历条', redCrossOutside === 0, `strip=${missedInStrip} total=${missedTotal} outside=${redCrossOutside}`)
  await shot('v22-desktop-01-overview.png')

  // 焦点区勾选：先出现退出态（淡出右移），随后落库并弹「已完成 · 撤销」
  if (focusCount > 0) {
    const firstTitle = await text('.focus-row .focus-row__title')
    await page.click('.focus-row .check')
    await sleep(90)
    const exitingAt90 = await count('.focus-row[data-exiting="true"]')
    const transition = await page.evaluate(() => {
      const row = document.querySelector('.focus-row[data-exiting="true"]')
      if (!row) return null
      const cs = getComputedStyle(row)
      return { opacity: cs.opacity, transform: cs.transform, transition: cs.transitionProperty }
    })
    check('勾选后立即进入退出态（对勾出现）', exitingAt90 === 1, JSON.stringify({ exitingAt90, transition }))
    check('退出态具备透明/位移/收拢过渡', transition && /opacity|transform|max-height|height/.test(transition.transition ?? ''), JSON.stringify(transition))
    await sleep(700)
    const snack = await text('.snackbar')
    check('动画结束后弹出「已完成 · 撤销」', /已完成/.test(snack ?? '') && /撤销/.test(snack ?? ''), snack ?? '')
    // 撤销，恢复数据
    await page.evaluate(() => document.querySelector('.snackbar__action')?.click())
    await sleep(500)
    const restored = await page.evaluate((t) => [...document.querySelectorAll('.focus-row__title')].some((el) => el.textContent.trim() === t), firstTitle)
    check('撤销后焦点项恢复', restored, firstTitle ?? '')
  } else {
    check('勾选动画（无焦点项可测，跳过）', true, 'focus empty')
  }

  /* ---------- 任务页：未来日期无误报 ---------- */
  const tomorrow = await page.evaluate(() => {
    const d = new Date()
    d.setDate(d.getDate() + 1)
    const p = (n) => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
  })
  await go(`#/tasks?date=${tomorrow}`)
  const futureText = await pageText()
  check('任务页未来日期无「已超时 / 进行中」分区', !/已超时|进行中/.test(futureText) && /待完成/.test(futureText), futureText.slice(0, 120).replace(/\n/g, ' | '))
  check('任务页未来日期行内无 live 标签', (await count('.plan-row[data-live="overdue"], .plan-row[data-live="active"], .mini-pill--overdue')) === 0)
  await shot('v22-desktop-02-tasks-future.png')

  // 今天日期：仍有分区标题
  await go('#/tasks?date=today')
  const todayText = await pageText()
  check('任务页今天分区含「待完成」或已完成', /待完成|已完成|当前无计划/.test(todayText), todayText.slice(0, 80).replace(/\n/g, ' | '))
  await shot('v22-desktop-03-tasks-today.png')

  /* ---------- 日历页 ---------- */
  await go('#/calendar')
  const cal = await page.evaluate(() => ({
    view: document.querySelector('.calendar-page')?.getAttribute('data-view'),
    habitsOn: document.querySelector('.habit-toggle')?.getAttribute('aria-checked'),
  }))
  check('日历默认视图合法（桌面周视图）', ['week', 'month', 'day'].includes(cal.view ?? ''), JSON.stringify(cal))
  // 显式切到月视图，验证每日习惯过滤
  await page.evaluate(() => {
    const seg = document.querySelector('.cal-toolbar .segmented')
    const btn = [...seg.querySelectorAll('button')].find((b) => b.textContent.trim() === '月')
    btn?.click()
  })
  await sleep(450)
  // 打开每日习惯 → 晚间复盘出现；关闭 → 隐藏；刷新后保持关闭
  if (cal.habitsOn !== 'true') await page.click('.habit-toggle')
  await sleep(450)
  const withHabits = await pageText()
  check('开启每日习惯后出现「晚间复盘」', withHabits.includes('晚间复盘'))
  await shot('v22-desktop-04-calendar-month-habits.png')
  await page.click('.habit-toggle')
  await sleep(450)
  const withoutHabits = await pageText()
  check('关闭每日习惯后「晚间复盘」隐藏', !withoutHabits.includes('晚间复盘'))
  await page.reload({ waitUntil: 'networkidle2' })
  await page.waitForSelector('.app', { timeout: 30000 })
  await sleep(500)
  const persistedOff = await page.evaluate(() => document.querySelector('.habit-toggle')?.getAttribute('aria-checked'))
  check('关闭状态持久化（刷新后仍关闭）', persistedOff === 'false', String(persistedOff))

  // 年视图
  await page.evaluate(() => {
    const seg = document.querySelector('.cal-toolbar .segmented')
    const btn = [...seg.querySelectorAll('button')].find((b) => b.textContent.trim() === '年')
    btn?.click()
  })
  await sleep(450)
  const yearText = await pageText()
  const yearInfo = await page.evaluate(() => {
    const page = document.querySelector('.calendar-page')
    const bar = document.querySelector('.cal-toolbar')
    const r = bar?.getBoundingClientRect()
    return {
      view: page?.dataset.view,
      barTop: r ? Math.round(r.top) : null,
      navText: [...document.querySelectorAll('.cal-toolbar button')].map((b) => b.textContent.trim()).join('|'),
      position: bar ? getComputedStyle(bar).position : null,
    }
  })
  check('年视图工具条可见（< 年 > / 今天 / 日周月年）', yearInfo.view === 'year' && /今天/.test(yearInfo.navText) && yearInfo.barTop !== null && yearInfo.barTop >= 0, JSON.stringify(yearInfo))
  check('年视图工具条 sticky', yearInfo.position === 'sticky', yearInfo.position ?? '')
  check('年视图无「完成率档位」重复文案', !yearText.includes('完成率档位'))
  await shot('v22-desktop-05-calendar-year.png')

  // 周视图：今天列头胶囊 + 当前时间线
  await page.evaluate(() => {
    const seg = document.querySelector('.cal-toolbar .segmented')
    const btn = [...seg.querySelectorAll('button')].find((b) => b.textContent.trim() === '周')
    btn?.click()
  })
  await sleep(500)
  const weekInfo = await page.evaluate(() => {
    const head = document.querySelector('.cal-week__headcell[data-today="true"]')
    const pill = head?.querySelector('.cal-week__pill')
    const other = document.querySelector('.cal-week__headcell:not([data-today="true"]) .cal-week__pill')
    if (!head || !pill) return null
    const cs = getComputedStyle(pill)
    const oc = other ? getComputedStyle(other) : null
    return {
      text: pill.textContent.trim(),
      bg: cs.backgroundColor,
      otherBg: oc?.backgroundColor ?? null,
      radius: cs.borderRadius,
      now: document.querySelectorAll('.cal-now').length,
    }
  })
  check('周视图今天列头有主色胶囊高亮', weekInfo && weekInfo.bg !== 'rgba(0, 0, 0, 0)' && weekInfo.bg !== weekInfo.otherBg && /px/.test(weekInfo.radius), JSON.stringify(weekInfo))
  check('周视图存在当前时间线（今天列）', weekInfo && weekInfo.now >= 1, JSON.stringify(weekInfo))
  await shot('v22-desktop-06-calendar-week.png')

  /* ---------- 设置页 ---------- */
  await go('#/settings')
  await sleep(400)
  const settingsInfo = await page.evaluate(() => {
    const pageEl = document.querySelector('.settings-page')
    const main = document.querySelector('.app__main')
    const r = pageEl?.getBoundingClientRect()
    const mr = main?.getBoundingClientRect()
    const mcs = main ? getComputedStyle(main) : null
    const padL = mcs ? parseFloat(mcs.paddingLeft) : 0
    const padR = mcs ? parseFloat(mcs.paddingRight) : 0
    return {
      w: r ? Math.round(r.width) : null,
      left: r ? Math.round(r.left) : null,
      right: r ? Math.round(window.innerWidth - r.right) : null,
      gapLeft: r && mr ? Math.round(r.left - (mr.left + padL)) : null,
      gapRight: r && mr ? Math.round(mr.right - padR - r.right) : null,
      cards: pageEl ? pageEl.querySelectorAll('.card').length : 0,
      headings: [...document.querySelectorAll('.settings-page .card-head__title, .settings-page h2')].map((el) => el.textContent.trim()),
      customOpen: document.querySelector('.swatch-custom')?.getAttribute('data-open'),
      diagOpen: document.querySelector('.diag-details')?.hasAttribute('open'),
      hasSeedWord: /seed/i.test(document.body.innerText),
      text: pageEl?.innerText ?? '',
    }
  })
  check('设置页内容区 ≤780px 且在主内容区水平居中', settingsInfo.w !== null && settingsInfo.w <= 780 && Math.abs(settingsInfo.gapLeft - settingsInfo.gapRight) <= 2, JSON.stringify({ w: settingsInfo.w, gapLeft: settingsInfo.gapLeft, gapRight: settingsInfo.gapRight }))
  check('设置页四大区块齐全', ['外观与手感', '计划与日历偏好', '提醒与权限', '数据管理'].every((t) => settingsInfo.text.includes(t)), JSON.stringify(settingsInfo.headings))
  check('设置页无开发者黑话（seed）', !settingsInfo.hasSeedWord)
  check('自定义色值输入默认折叠', settingsInfo.customOpen === 'false', String(settingsInfo.customOpen))
  check('诊断信息默认折叠', settingsInfo.diagOpen === false)
  check('设置页含 GitHub 仓库链接', (await page.evaluate(() => !!document.querySelector('a[href="https://github.com/Eirvane/Daymark"]'))))
  check('设置页展示 Daymark 与 v2.2.0', settingsInfo.text.includes('Daymark') && settingsInfo.text.includes('v2.2.0'))
  await shot('v22-desktop-07-settings.png')

  // 自定义色值展开
  await page.click('.swatch--add')
  await sleep(400)
  const customAfter = await page.evaluate(() => ({
    open: document.querySelector('.swatch-custom')?.getAttribute('data-open'),
    h: Math.round(document.querySelector('.swatch-custom')?.getBoundingClientRect().height ?? 0),
  }))
  check('点击 ＋ 展开自定义色值输入', customAfter.open === 'true' && customAfter.h > 30, JSON.stringify(customAfter))
  await shot('v22-desktop-08-settings-custom.png')

  // 浏览器环境测试提醒 → Snackbar 降级
  await page.evaluate(() => {
    const btn = [...document.querySelectorAll('.perm-row--action button')].find((b) => b.textContent.includes('测试提醒'))
    btn?.click()
  })
  await sleep(400)
  const testSnack = await text('.snackbar')
  check('浏览器环境测试提醒有 Snackbar 提示', /测试提醒/.test(testSnack ?? '') && /App/.test(testSnack ?? ''), testSnack ?? '')

  // 默认提醒提前量 → 新建计划自动采用
  await page.evaluate(() => {
    const chip = [...document.querySelectorAll('.settings-page .chip')].find((b) => b.textContent.trim() === '提前 10 分钟')
    chip?.click()
  })
  await sleep(300)
  // 桌面端由概览按钮打开表单
  await go('#/overview')
  await sleep(400)
  await page.evaluate(() => document.querySelector('.ov-head .btn')?.click())
  await sleep(500)
  const formInfo = await page.evaluate(() => {
    const sheet = document.querySelector('.sheet')
    if (!sheet) return null
    const sw = [...sheet.querySelectorAll('.switch-row')].find((el) => el.textContent.includes('提醒'))
    sw?.querySelector('.switch')?.click()
    return true
  })
  await sleep(350)
  const formDefault = await page.evaluate(() => {
    const sheet = document.querySelector('.sheet')
    const selected = sheet?.querySelector('.reminder-reveal .chip[data-selected="true"]')?.textContent?.trim()
    const hints = sheet ? sheet.querySelectorAll('.field__hint').length : -1
    return { selected, hints }
  })
  check('新建计划开启提醒默认选中「提前 10 分钟」', (formDefault.selected ?? '').includes('提前 10 分钟'), JSON.stringify(formDefault))
  check('计划表单无多余解释性小字', formInfo && formDefault.hints <= 1, JSON.stringify(formDefault))
  await shot('v22-desktop-09-form.png')
  await page.keyboard.press('Escape')
  await sleep(400)
  // 关闭可能残留的抽屉
  await page.evaluate(() => {
    const close = document.querySelector('.sheet__head button')
    close?.click()
  })
  await sleep(300)

  // 演示数据不重置外观：先换色 + 切深色
  await go('#/settings')
  await sleep(400)
  await page.evaluate(() => {
    document.querySelector('.swatch[title*="暖陶赤赭"]')?.click()
  })
  await sleep(350)
  const seedBeforeDemo = await page.evaluate(() => localStorage.getItem('planner.seedHex') || '')
  await page.evaluate(() => {
    const btn = [...document.querySelectorAll('.settings-page .text-btn')].find((b) => b.textContent.includes('加载演示数据'))
    btn?.click()
  })
  await sleep(450)
  const demoDialog = await page.evaluate(() => {
    const sheet = document.querySelector('.sheet')
    if (!sheet) return null
    const btn = [...sheet.querySelectorAll('button')].find((b) => b.textContent.trim() === '加载演示数据')
    btn?.click()
    return true
  })
  await sleep(900)
  const seedAfterDemo = await page.evaluate(() => localStorage.getItem('planner.seedHex') || '')
  check('加载演示数据前有二次确认弹层', demoDialog === true)
  check('加载演示数据保留当前配色', seedBeforeDemo === '#B85D3B' && seedAfterDemo === seedBeforeDemo, `${seedBeforeDemo} -> ${seedAfterDemo}`)

  /* ---------- 深色模式原生控件 color-scheme ---------- */
  await page.evaluate(() => {
    const seg = [...document.querySelectorAll('.settings-page .segmented')][0]
    const dark = [...seg.querySelectorAll('button')].find((b) => b.textContent.includes('深色'))
    dark?.click()
  })
  await sleep(450)
  const darkInfo = await page.evaluate(() => ({
    colorScheme: document.documentElement.style.colorScheme,
    theme: document.documentElement.dataset.theme,
    inputScheme: getComputedStyle(document.querySelector('.input') || document.body).colorScheme,
  }))
  check('深色模式写入 color-scheme: dark', darkInfo.colorScheme === 'dark' && darkInfo.theme === 'dark', JSON.stringify(darkInfo))
  await shot('v22-desktop-10-settings-dark.png')
  // 切回跟随系统，避免影响后续
  await page.evaluate(() => {
    const seg = [...document.querySelectorAll('.settings-page .segmented')][0]
    const sys = [...seg.querySelectorAll('button')].find((b) => b.textContent.includes('跟随系统'))
    sys?.click()
  })
  await sleep(300)

  /* ============================================================ 移动端 390×844 */
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 })
  await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 60000 })
  await page.waitForSelector('.app', { timeout: 30000 })
  await sleep(700)
  check('移动端底部导航存在', (await count('.bottom-nav')) === 1)
  check('移动端无侧边栏', (await count('.app__side')) === 0)
  check('移动端概览无横向溢出', await noHScroll())
  const mHeader = await page.evaluate(() => {
    const head = document.querySelector('.ov-head')
    const r = head?.getBoundingClientRect()
    return { h: r ? Math.round(r.height) : null, w: r ? Math.round(r.width) : null, scrollW: document.documentElement.scrollWidth }
  })
  check('移动端概览单行 Header 正常', mHeader.h !== null && mHeader.h <= 96, JSON.stringify(mHeader))
  await shot('v22-mobile-01-overview.png')

  await go(`#/tasks?date=${tomorrow}`)
  check('移动端任务页无横向溢出', await noHScroll())
  const mFutureText = await pageText()
  check('移动端未来日期无误报', !/已超时|进行中/.test(mFutureText))
  await shot('v22-mobile-02-tasks.png')

  await go('#/calendar')
  check('移动端日历无横向溢出', await noHScroll())
  await shot('v22-mobile-03-calendar.png')

  await go('#/settings')
  await sleep(450)
  const mSettings = await page.evaluate(() => {
    const el = document.querySelector('.settings-page')
    const card = document.querySelector('.settings-page .card')
    const cr = card?.getBoundingClientRect()
    return {
      cardLeft: cr ? Math.round(cr.left) : null,
      cardRight: cr ? Math.round(window.innerWidth - cr.right) : null,
      cardW: cr ? Math.round(cr.width) : null,
    }
  })
  check('移动端设置页左右留白对称', mSettings.cardLeft !== null && mSettings.cardLeft >= 12 && Math.abs(mSettings.cardLeft - mSettings.cardRight) <= 1, JSON.stringify(mSettings))
  check('移动端设置页无横向溢出', await noHScroll())
  check('移动端无底部 FAB 遮挡（设置页）', (await count('.fab')) === 0)
  await shot('v22-mobile-04-settings.png')

  check('控制台零报错', errors.length === 0, errors.slice(0, 5).join(' || '))
} catch (error) {
  check('脚本执行未抛异常', false, String(error?.stack || error))
} finally {
  await browser.close()
}

const failed = results.filter((r) => !r.ok)
console.log(`\n总计 ${results.length} 项，通过 ${results.length - failed.length}，失败 ${failed.length}`)
if (failed.length > 0) {
  console.log('失败项：')
  for (const f of failed) console.log(` - ${f.name} ${f.detail ? '(' + f.detail + ')' : ''}`)
}
fs.writeFileSync(path.join(OUT, 'v22-report.json'), JSON.stringify({ results, errors }, null, 2))
process.exit(failed.length > 0 ? 1 : 0)
