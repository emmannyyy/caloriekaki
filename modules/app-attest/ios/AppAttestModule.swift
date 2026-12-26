import DeviceCheck
import ExpoModulesCore

public class AppAttestModule: Module {
  public func definition() -> ModuleDefinition {
    Name("AppAttest")

    // False in simulators and on phones without a Secure Enclave.
    Function("isSupported") { () -> Bool in
      return DCAppAttestService.shared.isSupported
    }

    // Makes a key in the Secure Enclave and gives back its id.
    AsyncFunction("generateKey") { (promise: Promise) in
      DCAppAttestService.shared.generateKey { keyId, error in
        guard let keyId = keyId else {
          rejectAttest(promise, error)
          return
        }
        promise.resolve(keyId)
      }
    }

    // Asks Apple about the key. Works once for each key, and needs the internet.
    AsyncFunction("attestKey") { (keyId: String, challengeHashBase64: String, promise: Promise) in
      guard let hash = Data(base64Encoded: challengeHashBase64), hash.count == 32 else {
        promise.reject("ERR_APP_ATTEST_FAILED", "The hash must be 32 bytes in base64")
        return
      }
      DCAppAttestService.shared.attestKey(keyId, clientDataHash: hash) { attestation, error in
        guard let attestation = attestation else {
          rejectAttest(promise, error)
          return
        }
        promise.resolve(attestation.base64EncodedString())
      }
    }
  }
}

/// `src/services/appAttest.ts` decides what to do next from these codes.
private func rejectAttest(_ promise: Promise, _ error: Error?) {
  let code: String
  switch (error as? DCError)?.code {
  case .invalidKey:
    code = "ERR_APP_ATTEST_INVALID_KEY"
  case .serverUnavailable:
    code = "ERR_APP_ATTEST_SERVER_UNAVAILABLE"
  default:
    code = "ERR_APP_ATTEST_FAILED"
  }
  promise.reject(code, error?.localizedDescription ?? "App Attest failed")
}
