package com.signage.panel

import android.app.admin.DeviceAdminReceiver

/// Device Owner target for true kiosk mode:
///   adb shell dpm set-device-owner com.signage.panel/.DeviceAdmin
/// Once owner, MainActivity whitelists itself via setLockTaskPackages and
/// startLockTask() pins silently — the unpin gesture (back+recents hold)
/// is disabled, so the only way out is the in-app password dialog.
class DeviceAdmin : DeviceAdminReceiver()
