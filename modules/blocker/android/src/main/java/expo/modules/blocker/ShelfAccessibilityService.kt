package expo.modules.blocker

import android.accessibilityservice.AccessibilityService
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.os.SystemClock
import android.view.accessibility.AccessibilityEvent
import android.view.inputmethod.InputMethodManager
import android.widget.Toast

class ShelfAccessibilityService : AccessibilityService() {
  private var lastHomeAt = 0L

  // Package lookups run on every window event - cache them for the lifetime
  // of the service. A session is short and the caches only grow.
  private val launchableCache = HashMap<String, Boolean>()
  private var imeCache: Set<String>? = null
  private var homeCache: Set<String>? = null

  override fun onAccessibilityEvent(event: AccessibilityEvent?) {
    if (event == null || event.eventType != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) return
    val openedPackage = event.packageName?.toString() ?: return

    // A queued event can be delivered after the user is already back in
    // Shelf - acting on it would minimize Shelf itself. Only fresh events
    // describe what is on screen right now.
    if (SystemClock.uptimeMillis() - event.eventTime > STALE_EVENT_MS) return

    val prefs = getSharedPreferences(BlockerModule.PREFS_NAME, Context.MODE_PRIVATE)
    if (!prefs.getBoolean(BlockerModule.KEY_ACTIVE, false)) return

    if (System.currentTimeMillis() > prefs.getLong(BlockerModule.KEY_ENDS_AT, 0L)) {
      prefs.edit().putBoolean(BlockerModule.KEY_ACTIVE, false).apply()
      return
    }

    // Never bounce Shelf itself, in any mode. This is the last line of
    // defence against the strict lock trapping the user out of the app.
    if (isSelfPackage(openedPackage, prefs)) return

    if (prefs.getBoolean(BlockerModule.KEY_STRICT, false)) {
      if (!strictModeBlocks(openedPackage, prefs)) return
    } else {
      val blocked = prefs.getStringSet(BlockerModule.KEY_BLOCKED, emptySet()) ?: emptySet()
      if (!blocked.contains(openedPackage)) return
    }
    bounce(prefs)
  }

  /**
   * Strict mode polices apps - and only apps. Anything that merely appears
   * above Shelf (keyboard, system dialogs, share sheets, permission prompts)
   * must never trigger a bounce, because the bounce closes Shelf too and the
   * user would be locked out of the app until the session ends.
   */
  private fun strictModeBlocks(openedPackage: String, prefs: SharedPreferences): Boolean {
    // Never lock yourself out: Shelf's own windows are always fine.
    if (isSelfPackage(openedPackage, prefs)) return false

    // ...and never act while Shelf is the window actually in front.
    val foreground = foregroundPackage()
    if (foreground != null && isSelfPackage(foreground, prefs)) return false

    // The home screen, system UI and the call surfaces always stay.
    if (openedPackage == "com.android.systemui" || openedPackage == "android") return false
    if (openedPackage == prefs.getString(BlockerModule.KEY_LAUNCHER, null)) return false
    if (homePackages().contains(openedPackage)) return false
    if (SAFETY_PACKAGES.contains(openedPackage)) return false

    // Keyboards and similar companion windows are not apps to punish.
    if (isInputMethod(openedPackage)) return false
    if (SYSTEM_WINDOW_PACKAGES.contains(openedPackage)) return false

    // Apps the user chose to keep.
    val allowed = prefs.getStringSet(BlockerModule.KEY_ALLOWED, emptySet()) ?: emptySet()
    if (allowed.contains(openedPackage)) return false

    // Settings stays closed even if it somehow made it into the keep-list:
    // it is where this service gets switched off.
    if (isSettingsPackage(openedPackage)) return true

    // Everything left that has no launcher icon is system chrome, not a
    // distraction - a dialog from Play services or a photo picker is not an
    // app switch.
    return isLaunchable(openedPackage)
  }

  private fun bounce(prefs: SharedPreferences) {
    // One app switch can fire several window events - bounce once.
    val now = SystemClock.uptimeMillis()
    if (now - lastHomeAt < HOME_DEBOUNCE_MS) return

    // Final safety net: never send the user home if Shelf is already the
    // foreground app.
    val foreground = foregroundPackage()
    if (foreground != null && isSelfPackage(foreground, prefs)) return

    lastHomeAt = now
    prefs.edit()
      .putInt(BlockerModule.KEY_BLOCKED_COUNT, prefs.getInt(BlockerModule.KEY_BLOCKED_COUNT, 0) + 1)
      .apply()
    // Echo the user's own commitment message as the app is closed.
    val message = prefs.getString(BlockerModule.KEY_MESSAGE, null)
    if (!message.isNullOrBlank()) {
      Toast.makeText(this, message, Toast.LENGTH_SHORT).show()
    }
    performGlobalAction(GLOBAL_ACTION_HOME)
  }

  /** Package of the window the user is interacting with, when it is known. */
  private fun foregroundPackage(): String? {
    return try {
      val current = windows ?: return null
      val focused = current.firstOrNull { it.isFocused }
        ?: current.firstOrNull { it.isActive }
        ?: return null
      focused.root?.packageName?.toString()
    } catch (_: Throwable) {
      null
    }
  }

  private fun isInputMethod(candidate: String): Boolean {
    imeCache?.let { return it.contains(candidate) }
    val packages = HashSet<String>()
    val imm = getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager
    imm?.enabledInputMethodList?.forEach { packages.add(it.packageName) }
    // All installed IMEs, not just the enabled ones: a keyboard that is being
    // switched on must not get bounced in the middle of a session.
    val imeIntent = Intent(android.view.inputmethod.InputMethod.SERVICE_INTERFACE)
    packageManager.queryIntentServices(imeIntent, 0).forEach { info ->
      info.serviceInfo?.packageName?.let(packages::add)
    }
    imeCache = packages
    return packages.contains(candidate)
  }

  private fun homePackages(): Set<String> {
    homeCache?.let { return it }
    val intent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
    val packages = packageManager.queryIntentActivities(intent, 0)
      .mapNotNull { it.activityInfo?.packageName }
      .toSet()
    homeCache = packages
    return packages
  }

  private fun isLaunchable(candidate: String): Boolean = launchableCache.getOrPut(candidate) {
    packageManager.getLaunchIntentForPackage(candidate) != null
  }

  private fun isSelfPackage(candidate: String, prefs: SharedPreferences): Boolean {
    if (candidate.isBlank()) return false
    val appPackage = applicationContext.packageName
    if (candidate.equals(appPackage, ignoreCase = true)) return true
    if (candidate.equals(packageName, ignoreCase = true)) return true
    val stored = prefs.getString(BlockerModule.KEY_SELF_PACKAGE, null)
    return !stored.isNullOrBlank() && candidate.equals(stored, ignoreCase = true)
  }

  private fun isSettingsPackage(candidate: String): Boolean =
    candidate.equals("settings", ignoreCase = true) ||
      candidate.endsWith(".settings", ignoreCase = true)

  override fun onInterrupt() {}

  companion object {
    private const val STALE_EVENT_MS = 500L
    private const val HOME_DEBOUNCE_MS = 1_000L
    private val SYSTEM_WINDOW_PACKAGES = setOf(
      "com.android.permissioncontroller",
      "com.google.android.permissioncontroller",
      "com.android.packageinstaller",
      "com.google.android.packageinstaller",
      "com.android.intentresolver",
      "com.google.android.providers.media.module",
      "com.android.providers.media.module"
    )
    // Surfaces that must always stay reachable for safety: an ongoing call is
    // never a distraction.
    private val SAFETY_PACKAGES = setOf(
      "com.android.server.telecom",
      "com.android.incallui",
      "com.samsung.android.incallui",
      "com.android.phone"
    )
  }
}
