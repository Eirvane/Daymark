package com.qingxiao.planner.shell

import android.webkit.JavascriptInterface

/**
 * 注入到 Web 的 window.AndroidBridge。
 * 只暴露「能力」不暴露「数据」：没有文件路径、没有任意 URL 读取。
 * 所有方法都在 JS 线程被调用，必须切回主线程再做 UI 操作。
 */
class WebAppBridge(private val activity: MainActivity) {

    @JavascriptInterface
    fun haptic(type: String) {
        activity.vibrate(type)
    }

    @JavascriptInterface
    fun setSystemBarTheme(isDark: Boolean) {
        activity.applySystemBarTheme(isDark)
    }

    /** 导出备份：唤起系统「创建文档」选择器（SAF），不申请存储权限 */
    @JavascriptInterface
    fun exportJson(filename: String, json: String) {
        activity.requestExport(filename, json)
    }

    /** 导入备份：唤起系统「打开文档」选择器，读到内容后回调 window.__plannerImportResult */
    @JavascriptInterface
    fun importJson() {
        activity.requestImport()
    }

    /** 原生提醒：预约 / 覆盖一条最近排期的闹钟通知（triggerAtMillis 为本地时区 UTC 毫秒） */
    @JavascriptInterface
    fun scheduleReminder(id: String, title: String, triggerAtMillis: Long) {
        activity.scheduleReminder(id, title, triggerAtMillis)
    }

    /** 原生提醒：取消一条提醒并收起已展示的通知 */
    @JavascriptInterface
    fun cancelReminder(id: String) {
        activity.cancelReminder(id)
    }

    /** 提醒权限诊断：返回 {"notifications":bool,"exactAlarm":bool,"sdk":int} */
    @JavascriptInterface
    fun getReminderPermissionStatus(): String = activity.reminderPermissionStatus()

    /** 跳转系统「应用通知设置」页 */
    @JavascriptInterface
    fun openNotificationSettings() {
        activity.openNotificationSettings()
    }

    /** 跳转系统「闹钟和提醒（精确闹钟）」设置页 */
    @JavascriptInterface
    fun openExactAlarmSettings() {
        activity.openExactAlarmSettings()
    }

    /** 3 秒后弹出一条真实系统测试通知 */
    @JavascriptInterface
    fun sendTestReminder() {
        activity.sendTestReminder()
    }

    @JavascriptInterface
    fun runtime(): String = "android-webview"

    @JavascriptInterface
    fun version(): String = activity.versionName()
}
