package expo.modules.vaultguard

import android.content.Context
import android.os.Build
import android.view.View
import android.view.Window
import android.view.WindowManager
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.functions.Queues
import java.io.File
import java.net.URI

class VaultGuardModule : Module() {
  @Volatile
  private var secureOn = false

  override fun definition() = ModuleDefinition {
    Name("VaultGuard")

    // Confirms the folder is inside app-private storage covered by our backup/extraction XML rules.
    AsyncFunction("excludeFromBackup") { path: String ->
      val context = appContext.reactContext ?: return@AsyncFunction false
      val target = resolveFile(path)
      if (!target.exists()) {
        throw IllegalArgumentException("Vault path does not exist: ${target.path}")
      }
      if (!isAllowedPrivatePath(context, target)) {
        return@AsyncFunction false
      }
      hasBackupExclusionRules(context)
    }

    // Locks directory/file permissions to app owner only inside credential-encrypted private storage.
    AsyncFunction("setCompleteProtection") { path: String ->
      val context = appContext.reactContext ?: return@AsyncFunction false
      val target = resolveFile(path)
      if (!target.exists()) {
        throw IllegalArgumentException("Vault path does not exist: ${target.path}")
      }
      if (!isCredentialEncryptedStorage(context, target)) {
        return@AsyncFunction false
      }
      lockDownRecursive(target)
      true
    }

    // Applies FLAG_SECURE on the activity window and any open React Native Modal Dialog windows.
    AsyncFunction("setPrivacyCover") { isOn: Boolean ->
      secureOn = isOn
      applySecureFlag(isOn)
    }.runOnQueue(Queues.MAIN)

    OnActivityEntersForeground {
      if (secureOn) {
        appContext.currentActivity?.runOnUiThread {
          applySecureFlag(true)
        }
      }
    }

    OnDestroy {
      secureOn = false
      appContext.currentActivity?.runOnUiThread {
        applySecureFlag(false)
      }
    }
  }

  private fun resolveFile(rawPath: String): File {
    return if (rawPath.startsWith("file://")) {
      runCatching { File(URI(rawPath)) }
        .getOrElse { File(rawPath.removePrefix("file://")) }
    } else {
      File(rawPath)
    }
  }

  private fun isInsideDir(target: File, root: File?): Boolean {
    if (root == null) return false
    val targetPath = target.canonicalPath
    val rootPath = root.canonicalPath
    return targetPath == rootPath || targetPath.startsWith(rootPath + File.separator)
  }

  private fun isAllowedPrivatePath(context: Context, target: File): Boolean {
    val filesDir = context.filesDir
    val vaultDir = File(filesDir, "physique_vault")
    val healthDir = File(filesDir, "health-private")
    return isInsideDir(target, vaultDir) ||
      isInsideDir(target, healthDir) ||
      isInsideDir(target, context.noBackupFilesDir) ||
      isInsideDir(target, context.cacheDir)
  }

  private fun isCredentialEncryptedStorage(context: Context, target: File): Boolean {
    val inPrivate = isInsideDir(target, context.filesDir) || isInsideDir(target, context.noBackupFilesDir)
    if (!inPrivate) return false
    val credentialProtected = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
      !context.isDeviceProtectedStorage
    } else {
      true
    }
    return credentialProtected
  }

  private fun hasBackupExclusionRules(context: Context): Boolean {
    val res = context.resources
    val pkg = context.packageName
    val backupId = res.getIdentifier("otterly_backup_rules", "xml", pkg)
    val extractionId = res.getIdentifier("otterly_data_extraction_rules", "xml", pkg)
    return backupId != 0 && extractionId != 0
  }

  private fun lockDownRecursive(target: File) {
    val items = if (target.isDirectory) target.walkTopDown().toList() else listOf(target)
    for (item in items) {
      if (item.isDirectory) {
        item.setReadable(false, false)
        item.setReadable(true, true)
        item.setWritable(false, false)
        item.setWritable(true, true)
        item.setExecutable(false, false)
        item.setExecutable(true, true)
      } else {
        item.setReadable(false, false)
        item.setReadable(true, true)
        item.setWritable(false, false)
        item.setWritable(true, true)
        item.setExecutable(false, false)
      }
    }
  }

  private fun applySecureFlag(enabled: Boolean) {
    val activityWindow = appContext.currentActivity?.window
    if (activityWindow != null) {
      setWindowSecure(activityWindow, enabled)
    }
    for (window in findProcessWindows()) {
      setWindowSecure(window, enabled)
    }
  }

  private fun setWindowSecure(window: Window, enabled: Boolean) {
    if (enabled) {
      window.setFlags(
        WindowManager.LayoutParams.FLAG_SECURE,
        WindowManager.LayoutParams.FLAG_SECURE,
      )
    } else {
      window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
    }
  }

  private fun findProcessWindows(): List<Window> {
    return runCatching {
      val wmgClass = Class.forName("android.view.WindowManagerGlobal")
      val wmg = wmgClass.getMethod("getInstance").invoke(null) ?: return emptyList()
      val viewsField = wmgClass.getDeclaredField("mViews").apply { isAccessible = true }
      @Suppress("UNCHECKED_CAST")
      val views = (viewsField.get(wmg) as? List<View>) ?: return emptyList()
      val windows = mutableListOf<Window>()
      for (view in views) {
        val window = runCatching {
          val field = view.javaClass.getDeclaredField("mWindow")
          field.isAccessible = true
          field.get(view) as? Window
        }.getOrNull()
        if (window != null) {
          windows.add(window)
        }
      }
      windows
    }.getOrDefault(emptyList())
  }
}
