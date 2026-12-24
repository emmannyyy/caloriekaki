import ExpoModulesCore
import UIKit

public class VaultGuardModule: Module {
  private var coverIsOn = false
  private var covers: [UIView] = []
  private var observers: [NSObjectProtocol] = []

  public func definition() -> ModuleDefinition {
    Name("VaultGuard")

    // Leaves the folder and everything in it out of iCloud and computer backups.
    AsyncFunction("excludeFromBackup") { (path: String) -> Bool in
      for var item in try self.itemAndContents(path) {
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try item.setResourceValues(values)
      }
      return true
    }

    // The files can't be read while the phone is locked.
    AsyncFunction("setCompleteProtection") { (path: String) -> Bool in
      for item in try self.itemAndContents(path) {
        try FileManager.default.setAttributes([.protectionKey: FileProtectionType.complete], ofItemAtPath: item.path)
      }
      return true
    }

    // While on, covers every window before iOS takes the app-switcher picture.
    AsyncFunction("setPrivacyCover") { (isOn: Bool) in
      self.coverIsOn = isOn
    }.runOnQueue(.main)

    OnCreate {
      let center = NotificationCenter.default
      self.observers = [
        center.addObserver(forName: UIApplication.willResignActiveNotification, object: nil, queue: nil) { [weak self] _ in
          self?.showCovers()
        },
        center.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: nil) { [weak self] _ in
          self?.hideCovers()
        }
      ]
    }

    OnDestroy {
      self.observers.forEach(NotificationCenter.default.removeObserver)
      DispatchQueue.main.async { self.hideCovers() }
    }
  }

  private func itemAndContents(_ path: String) throws -> [URL] {
    let root = path.hasPrefix("file://") ? (URL(string: path) ?? URL(fileURLWithPath: path)) : URL(fileURLWithPath: path)
    // Throws when the folder isn't there, so nothing is reported as protected by mistake.
    _ = try root.checkResourceIsReachable()
    let contents = FileManager.default.enumerator(at: root, includingPropertiesForKeys: nil)?.allObjects as? [URL] ?? []
    return [root] + contents
  }

  private func showCovers() {
    guard coverIsOn, covers.isEmpty else { return }
    let windows = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap(\.windows)
    covers = windows.map { window in
      let cover = UIView(frame: window.bounds)
      cover.autoresizingMask = [.flexibleWidth, .flexibleHeight]
      cover.backgroundColor = UIColor(red: 252 / 255, green: 250 / 255, blue: 247 / 255, alpha: 1)
      window.addSubview(cover)
      return cover
    }
  }

  private func hideCovers() {
    covers.forEach { $0.removeFromSuperview() }
    covers = []
  }
}
