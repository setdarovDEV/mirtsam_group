package com.signage.panel

import android.app.ActivityManager
import android.app.admin.DevicePolicyManager
import android.content.ComponentName
import android.os.Build
import android.os.Bundle
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {

    private val isPinned: Boolean
        get() {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true
            val am = getSystemService(ACTIVITY_SERVICE) as ActivityManager
            return am.lockTaskModeState != ActivityManager.LOCK_TASK_MODE_NONE
        }

    /// Device Owner bo'lsa: o'zini lock-task whitelist'iga qo'shadi va
    /// so'rovsiz qadaydi — bu rejimda yechish ishorasi (back+recents)
    /// O'CHIRILGAN, faqat stopLockTask() chiqaradi. Aks holda oddiy screen
    /// pinning'ga urinadi (tizim tasdiq so'raydi, ishora bilan yechiladi).
    private fun pin(allowPrompt: Boolean) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M || isPinned) return
        val dpm = getSystemService(DEVICE_POLICY_SERVICE) as DevicePolicyManager
        try {
            if (dpm.isDeviceOwnerApp(packageName)) {
                dpm.setLockTaskPackages(
                    ComponentName(this, DeviceAdmin::class.java),
                    arrayOf(packageName),
                )
                startLockTask()
            } else if (allowPrompt) {
                startLockTask()
            }
        } catch (_: Exception) {
            // kiosk still enforced by HOME launcher + back-block
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        pin(allowPrompt = true)
    }

    override fun onResume() {
        super.onResume()
        // Device Owner rejimida qadash qandaydir yo'l bilan yechilgan bo'lsa
        // (masalan, eski versiyadan qolgan holat) — darhol qayta qadaydi.
        pin(allowPrompt = false)
    }

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "signage/kiosk")
            .setMethodCallHandler { call, result ->
                when (call.method) {
                    "exitKiosk" -> {
                        // While pinned, finish() alone can't leave the screen —
                        // lock task must be released first.
                        try {
                            stopLockTask()
                        } catch (_: Exception) {
                        }
                        result.success(null)
                        finishAndRemoveTask()
                    }
                    else -> result.notImplemented()
                }
            }
    }
}
