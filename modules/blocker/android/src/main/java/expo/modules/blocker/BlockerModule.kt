package expo.modules.blocker

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class BlockerModule : Module() {
  private fun prefs() = appContext.reactContext
    ?.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

  override fun definition() = ModuleDefinition {
    Name("Blocker")

    Function("isAccessibilityEnabled") {
      val context = appContext.reactContext ?: return@Function false
      isAccessibilityServiceEnabled(context)
    }

    Function("getInstalledApps") {
      val context = appContext.reactContext ?: return@Function emptyList<Map<String, String>>()
      val pm = context.packageManager
      val intent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
      pm.queryIntentActivities(intent, 0)
        .map { it.activityInfo.applicationInfo }
        .distinctBy { it.packageName }
        .map {
          mapOf(
            "packageName" to it.packageName,
            "name" to it.loadLabel(pm).toString()
          )
        }
        .sortedBy { entry -> (entry["name"] ?: "").lowercase() }
    }

    Function("startSession") { blockedPackages: List<String>, allowedPackages: List<String>, strict: Boolean, seconds: Int, message: String ->
      val context = appContext.reactContext ?: return@Function false
      val editor = prefs()?.edit() ?: return@Function false
      editor
        .putStringSet(KEY_BLOCKED, blockedPackages.toSet())
        .putStringSet(KEY_ALLOWED, allowedPackages.toSet())
        .putBoolean(KEY_STRICT, strict)
        .putString(KEY_LAUNCHER, resolveLauncherPackage(context))
        .putString(KEY_SELF_PACKAGE, context.packageName)
        .putString(KEY_MESSAGE, message)
        .putLong(KEY_ENDS_AT, System.currentTimeMillis() + seconds.coerceAtLeast(1) * 1_000L)
        .putBoolean(KEY_ACTIVE, true)
        .putInt(KEY_BLOCKED_COUNT, 0)
        .apply()
      true
    }

    Function("endSession") {
      prefs()?.edit()?.putBoolean(KEY_ACTIVE, false)?.apply()
      true
    }

    Function("getBlockedCount") {
      prefs()?.getInt(KEY_BLOCKED_COUNT, 0) ?: 0
    }

    Function("openAccessibilitySettings") {
      val context = appContext.reactContext ?: return@Function false
      val intent = Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      context.startActivity(intent)
      true
    }
  }

  companion object {
    const val PREFS_NAME = "shelf_blocker"
    const val KEY_ACTIVE = "active"
    const val KEY_ENDS_AT = "endsAt"
    const val KEY_BLOCKED = "blocked"
    const val KEY_ALLOWED = "allowed"
    const val KEY_STRICT = "strict"
    const val KEY_LAUNCHER = "launcher"
    const val KEY_SELF_PACKAGE = "selfPackage"
    const val KEY_MESSAGE = "message"
    const val KEY_BLOCKED_COUNT = "blockedCount"

    fun resolveLauncherPackage(context: Context): String? {
      val intent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
      return context.packageManager
        .resolveActivity(intent, PackageManager.MATCH_DEFAULT_ONLY)
        ?.activityInfo
        ?.packageName
    }

    fun isAccessibilityServiceEnabled(context: Context): Boolean {
      val enabled = Settings.Secure.getString(
        context.contentResolver,
        Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
      ) ?: return false
      val component = "${context.packageName}/${ShelfAccessibilityService::class.java.name}"
      return enabled.split(':').any { it.equals(component, ignoreCase = true) }
    }
  }
}
