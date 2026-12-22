package com.qingxiao.planner.shell

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log
import org.json.JSONObject

/**
 * 本地计划提醒（对接 web-app bridge/android.ts 的 scheduleReminder / cancelReminder）：
 * - AlarmManager 定时：优先精确闹钟 setExactAndAllowWhileIdle；无 SCHEDULE_EXACT_ALARM 权限时降级 setAndAllowWhileIdle；
 * - 通知渠道 planner_reminders（IMPORTANCE_HIGH）；
 * - 当前提醒表持久化在 SharedPreferences（planner_reminders/alarms），
 *   BootReceiver 开机后按表恢复未过期的闹钟；
 * - Web 侧每次只预约「最近一次」排期，触发后由本类移除记录，下一次排期由 Web 在下次打卡 / 保存时重新预约。
 */
object Reminders {
    private const val TAG = "DaymarkReminder"
    private const val CHANNEL_ID = "planner_reminders"
    private const val CHANNEL_NAME = "计划提醒"
    private const val PREFS = "planner_reminders"
    private const val KEY_ALARMS = "alarms"

    const val EXTRA_ID = "reminder_id"
    const val EXTRA_TITLE = "reminder_title"

    fun ensureChannel(context: Context) {
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
        if (manager.getNotificationChannel(CHANNEL_ID) != null) return
        val channel = NotificationChannel(CHANNEL_ID, CHANNEL_NAME, NotificationManager.IMPORTANCE_HIGH).apply {
            description = "计划到点提醒"
            enableVibration(true)
        }
        manager.createNotificationChannel(channel)
    }

    /** 写入 / 覆盖一条提醒：同一 id 只保留最新的触发时刻 */
    fun schedule(context: Context, id: String, title: String, triggerAtMillis: Long) {
        if (id.isBlank() || triggerAtMillis <= System.currentTimeMillis()) {
            cancel(context, id)
            return
        }
        ensureChannel(context)
        save(context, id, title, triggerAtMillis)

        val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
        val pending = alarmPendingIntent(context, id, title)
        val canExact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarmManager.canScheduleExactAlarms()
        if (canExact) {
            try {
                alarmManager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMillis, pending)
                return
            } catch (_: SecurityException) {
                // 权限被回收：落到非精确闹钟
            }
        }
        alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMillis, pending)
    }

    /** 取消一条提醒：撤销闹钟、清除记录并收起已展示的通知 */
    fun cancel(context: Context, id: String) {
        if (id.isBlank()) return
        forget(context, id)
        val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager
        alarmManager?.cancel(alarmPendingIntent(context, id, ""))
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
        manager?.cancel(id.hashCode())
    }

    /** 仅移除记录（闹钟已触发时使用，不再 cancel 自己） */
    fun forget(context: Context, id: String) {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val alarms = readAlarms(prefs)
        if (alarms.remove(id) != null) persist(context, alarms)
    }

    /** 开机恢复：重登未过期的提醒，清理已过期记录 */
    fun restore(context: Context) {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val alarms = readAlarms(prefs)
        if (alarms.isEmpty()) return
        val now = System.currentTimeMillis()
        for ((id, value) in alarms.toList()) {
            val (title, triggerAt) = value
            if (triggerAt > now) {
                val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: continue
                val pending = alarmPendingIntent(context, id, title)
                val canExact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarmManager.canScheduleExactAlarms()
                if (canExact) {
                    try {
                        alarmManager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pending)
                        continue
                    } catch (_: SecurityException) {
                    }
                }
                alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pending)
            } else {
                alarms.remove(id)
            }
        }
        persist(context, alarms)
    }

    /** 展示到点通知（Android 13+ 需已授予 POST_NOTIFICATIONS，否则静默跳过） */
    fun showNotification(
        context: Context,
        id: String,
        title: String,
        body: String = "计划到点了，点按打开 Daymark 打卡"
    ) {
        ensureChannel(context)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            context.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            return
        }
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
        val launch = context.packageManager.getLaunchIntentForPackage(context.packageName)
            ?: Intent(context, MainActivity::class.java)
        launch.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        val contentIntent = PendingIntent.getActivity(
            context,
            id.hashCode(),
            launch,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val notification = Notification.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_reminder)
            .setContentTitle(title.ifBlank { "Daymark 提醒" })
            .setContentText(body)
            .setCategory(Notification.CATEGORY_REMINDER)
            .setAutoCancel(true)
            .setContentIntent(contentIntent)
            .build()
        manager.notify(id.hashCode(), notification)
    }

    /**
     * 设置页「发送测试提醒」：3 秒后发出一条真实系统通知，
     * 用于真机快速确认通知渠道 / POST_NOTIFICATIONS 是否可用。
     */
    fun sendTestReminder(context: Context, delayMillis: Long = 3000L) {
        Handler(Looper.getMainLooper()).postDelayed({
            runCatching {
                ensureChannel(context)
                val canNotify = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
                    context.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) ==
                    PackageManager.PERMISSION_GRANTED
                Log.d(TAG, "sendTestReminder fired, notificationsGranted=$canNotify")
                showNotification(
                    context,
                    "daymark_test_${System.currentTimeMillis()}",
                    "Daymark 测试提醒",
                    "提醒通道工作正常"
                )
            }.onFailure { Log.w(TAG, "sendTestReminder failed", it) }
        }, delayMillis)
    }

    private fun alarmPendingIntent(context: Context, id: String, title: String): PendingIntent {
        val intent = Intent(context, ReminderReceiver::class.java).apply {
            action = "com.qingxiao.planner.shell.REMINDER_$id"
            putExtra(EXTRA_ID, id)
            putExtra(EXTRA_TITLE, title)
        }
        return PendingIntent.getBroadcast(
            context,
            id.hashCode(),
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
    }

    private fun save(context: Context, id: String, title: String, triggerAtMillis: Long) {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val alarms = readAlarms(prefs)
        alarms[id] = title to triggerAtMillis
        persist(context, alarms)
    }

    private fun persist(context: Context, alarms: Map<String, Pair<String, Long>>) {
        val root = JSONObject()
        for ((id, value) in alarms) {
            root.put(id, JSONObject().put("title", value.first).put("at", value.second))
        }
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY_ALARMS, root.toString()).apply()
    }

    private fun readAlarms(prefs: android.content.SharedPreferences): MutableMap<String, Pair<String, Long>> {
        val result = linkedMapOf<String, Pair<String, Long>>()
        val raw = prefs.getString(KEY_ALARMS, null) ?: return result
        runCatching {
            val root = JSONObject(raw)
            val keys = root.keys()
            while (keys.hasNext()) {
                val id = keys.next()
                val item = root.optJSONObject(id) ?: continue
                result[id] = item.optString("title", "") to item.optLong("at", 0L)
            }
        }
        return result
    }
}

/** 闹钟到点：发通知并移除本条记录（下次排期由 Web 侧重新预约） */
class ReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val id = intent.getStringExtra(Reminders.EXTRA_ID) ?: run {
            Log.w(TAG, "ReminderReceiver: missing reminder id, ignored")
            return
        }
        val title = intent.getStringExtra(Reminders.EXTRA_TITLE) ?: ""
        // 安全日志：只记录 id 与标题，不打印任何持久化数据
        Log.d(TAG, "ReminderReceiver fired id=$id title=$title action=${intent.action}")
        Reminders.showNotification(context, id, title)
        Reminders.forget(context, id)
    }

    companion object {
        private const val TAG = "DaymarkReminder"
    }
}

/** 开机后恢复尚未触发的提醒 */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED) return
        runCatching { Reminders.restore(context) }
    }
}
