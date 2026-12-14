import ExpoModulesCore
import CommonCrypto

/**
 * Single-call native PBKDF2-HMAC-SHA256 (RFC 2898) — iOS.
 *
 * Same contract as the Android module: password and salt arrive as HEX from
 * JS (the app owns the one true UTF-8 encoder), so this code never touches
 * string encoding. CCKeyDerivationPBKDF takes raw bytes + length, which
 * avoids any encoding ambiguity.
 *
 * Byte-identity is verified against Node crypto.pbkdf2Sync and the project's
 * pure-TS path (app/src/__tests__/pbkdf2-verify.ts).
 */
public class Pbkdf2Module: Module {
  public func definition() -> ModuleDefinition {
    Name("Pbkdf2")

    AsyncFunction("deriveSha256") { (pwHex: String, saltHex: String, iters: Int, dkLen: Int) -> String in
      guard (1...10_000_000).contains(iters) else {
        throw PBKDF2Error("iterations out of range: \(iters)")
      }
      guard (1...64).contains(dkLen) else {
        throw PBKDF2Error("dkLen out of range: \(dkLen)")
      }
      guard let pw = Data(hex: pwHex), !pw.isEmpty else {
        throw PBKDF2Error("empty or invalid password hex")
      }
      guard let salt = Data(hex: saltHex) else {
        throw PBKDF2Error("invalid salt hex")
      }
      let derived = try derive(password: pw, salt: salt, iters: iters, dkLen: dkLen)
      return derived.hexString
    }
  }

  private func derive(password: Data, salt: Data, iters: Int, dkLen: Int) throws -> Data {
    var out = Data(count: dkLen)
    let status = out.withUnsafeMutableBytes { dkPtr -> Int32 in
      password.withUnsafeBytes { pwPtr in
        salt.withUnsafeBytes { saltPtr in
          CCKeyDerivationPBKDF(
            CCPBKDFAlgorithm(kCCPBKDF2),
            pwPtr.bindMemory(to: UInt8.self).baseAddress, password.count,
            saltPtr.bindMemory(to: UInt8.self).baseAddress, salt.count,
            CCPseudoRandomAlgorithm(kCCPRFHmacAlgSHA256),
            UInt32(iters),
            dkPtr.bindMemory(to: UInt8.self).baseAddress, dkLen
          )
        }
      }
    }
    guard status == kCCSuccess else {
      throw PBKDF2Error("CCKeyDerivationPBKDF failed with status \(status)")
    }
    return out
  }
}

public struct PBKDF2Error: Error, LocalizedError {
  public let errorDescription: String?
  public init(_ message: String) { self.errorDescription = message }
}

private extension Data {
  init?(hex: String) {
    guard hex.count % 2 == 0 else { return nil }
    var data = Data(capacity: hex.count / 2)
    var index = hex.startIndex
    while index < hex.endIndex {
      let next = hex.index(index, offsetBy: 2)
      guard let byte = UInt8(hex[index..<next], radix: 16) else { return nil }
      data.append(byte)
      index = next
    }
    self = data
  }

  var hexString: String {
    map { String(format: "%02x", $0) }.joined()
  }
}
