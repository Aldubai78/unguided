package expo.modules.pbkdf2

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec
import kotlin.experimental.xor

/**
 * Single-call native PBKDF2-HMAC-SHA256 (RFC 2898).
 *
 * WHY THIS EXISTS: the previous approach hashed via expo-crypto's native
 * SHA-256 digest, one call per HMAC round — 420,000 bridge round trips for
 * 210,000 iterations (~36 µs each) = ~15 s on device. PBKDF2 iterations form
 * a strict chain (U_i needs U_{i-1}), so nothing can be batched. The only fix
 * is to run the ENTIRE loop natively in ONE bridge call.
 *
 * BYTE-IDENTICAL GUARANTEE: password and salt arrive as HEX from JS (the app
 * owns the one true UTF-8 encoder in authLocal.ts), so this code never touches
 * string encoding — no char[] pitfalls (which is why we do NOT use
 * SecretKeyFactory("PBKDF2WithHmacSHA256"): it encodes char[] -> bytes itself
 * and that encoding has differed across Android versions/providers, breaking
 * byte-identity for non-ASCII passwords). We loop over javax.crypto.Mac on
 * raw bytes instead. Output is verified against Node crypto.pbkdf2Sync and
 * the project's pure-TS path (app/src/__tests__/pbkdf2-verify.ts).
 */
class Pbkdf2Module : Module() {
  override fun definition() = ModuleDefinition {
    Name("Pbkdf2")

    AsyncFunction("deriveSha256") { pwHex: String, saltHex: String, iters: Int, dkLen: Int ->
      require(iters in 1..10_000_000) { "iterations out of range: $iters" }
      require(dkLen in 1..64) { "dkLen out of range: $dkLen" }
      val pw = pwHex.hexToByteArray()
      val salt = saltHex.hexToByteArray()
      require(pw.isNotEmpty()) { "empty password" }
      derive(pw, salt, iters, dkLen).toHexString()
    }
  }

  /**
   * PBKDF2 (RFC 2898 §5.2) with HmacSHA256. Single output block only
   * (dkLen <= 32 in practice; we support up to 64 = two blocks).
   *
   * Per block i: U_1 = PRF(P, S || INT(i)); U_j = PRF(P, U_{j-1});
   * T = U_1 xor U_2 xor ... xor U_c.
   */
  private fun derive(pw: ByteArray, salt: ByteArray, iters: Int, dkLen: Int): ByteArray {
    val hLen = 32
    val blocks = (dkLen + hLen - 1) / hLen
    val out = ByteArray(dkLen)
    val u = ByteArray(hLen)
    val t = ByteArray(hLen)
    val mac = Mac.getInstance("HmacSHA256")
    val keySpec = SecretKeySpec(pw, "HmacSHA256")

    for (block in 1..blocks) {
      mac.init(keySpec)
      mac.update(salt)
      mac.update(
        byteArrayOf(
          (block ushr 24).toByte(),
          (block ushr 16).toByte(),
          (block ushr 8).toByte(),
          block.toByte(),
        ),
      )
      mac.doFinal(u, 0)
      u.copyInto(t)
      repeat(iters - 1) {
        mac.update(u)
        mac.doFinal(u, 0)
        for (j in 0 until hLen) t[j] = t[j] xor u[j]
      }
      val take = minOf(hLen, dkLen - (block - 1) * hLen)
      t.copyInto(out, (block - 1) * hLen, 0, take)
    }
    return out
  }
}
