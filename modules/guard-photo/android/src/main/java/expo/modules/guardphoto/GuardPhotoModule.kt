package expo.modules.guardphoto

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.media.ExifInterface
import android.net.Uri
import android.util.Base64
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.ByteArrayInputStream

class GuardPhotoModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("GuardPhoto")

    AsyncFunction("prepareImage") { uriString: String ->
      val context = appContext.reactContext ?: throw IllegalStateException("Application context unavailable")
      try {
        val uri = Uri.parse(uriString)
        val bytes = context.contentResolver.openInputStream(uri)?.use { input ->
          val output = java.io.ByteArrayOutputStream()
          val buffer = ByteArray(64 * 1024)
          var total = 0L
          while (true) {
            val count = input.read(buffer)
            if (count < 0) break
            total += count
            if (total > 128L * 1024 * 1024) return@AsyncFunction mapOf("status" to "too-large")
            output.write(buffer, 0, count)
          }
          output.toByteArray()
        } ?: throw IllegalArgumentException("Unable to open the photo")
        val jpeg = bytes.size >= 2 && bytes[0] == 0xff.toByte() && bytes[1] == 0xd8.toByte()
        val png = bytes.size >= 8 && bytes[0] == 0x89.toByte() && bytes[1] == 0x50.toByte() && bytes[2] == 0x4e.toByte() && bytes[3] == 0x47.toByte()
        val webp = bytes.size >= 16 && String(bytes, 0, 4, Charsets.US_ASCII) == "RIFF" && String(bytes, 8, 4, Charsets.US_ASCII) == "WEBP"
        if (!jpeg && !png && !webp) return@AsyncFunction mapOf("status" to "unsupported")
        if (!jpeg && android.os.Build.VERSION.SDK_INT < 31) return@AsyncFunction mapOf("status" to "unsupported")
        if (webp && bytes.size >= 25) {
          val tag = String(bytes, 12, 4, Charsets.US_ASCII)
          val alpha = (tag == "VP8X" && (bytes[20].toInt() and 0x10) != 0) ||
            (tag == "VP8L" && bytes[20] == 0x2f.toByte() && (bytes[24].toInt() and 0x10) != 0)
          if (alpha) throw IllegalArgumentException("Transparent images are not supported. Please choose an opaque photo.")
        }
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
        val pixels = bounds.outWidth.toLong() * bounds.outHeight.toLong()
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) throw IllegalArgumentException("Invalid JPEG dimensions")
        if (pixels > 24_000_000L) return@AsyncFunction mapOf("status" to "too-large")
        val orientation = ExifInterface(ByteArrayInputStream(bytes)).getAttributeInt(
          ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL
        )
        val working = bytes.size.toLong() + 256L * 1024 * 1024 + pixels * 3 * if (orientation == 1) 1 else 2
        if (working > 512L * 1024 * 1024) return@AsyncFunction mapOf("status" to "too-large")
        val decoded = BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
          ?: throw IllegalArgumentException("Unable to decode the photo")
        if (png && decoded.hasAlpha()) {
          val row = IntArray(decoded.width)
          for (y in 0 until decoded.height) {
            decoded.getPixels(row, 0, decoded.width, 0, y, decoded.width, 1)
            if (row.any { (it ushr 24) != 255 }) {
              decoded.recycle()
              throw IllegalArgumentException("Transparent PNGs are not supported.")
            }
          }
        }
        val matrix = Matrix()
        when (orientation) {
          2 -> matrix.setScale(-1f, 1f)
          3 -> matrix.setRotate(180f)
          4 -> matrix.setScale(1f, -1f)
          5 -> { matrix.setRotate(90f); matrix.postScale(-1f, 1f) }
          6 -> matrix.setRotate(90f)
          7 -> { matrix.setRotate(-90f); matrix.postScale(-1f, 1f) }
          8 -> matrix.setRotate(-90f)
        }
        val oriented = if (matrix.isIdentity) decoded else Bitmap.createBitmap(decoded, 0, 0, decoded.width, decoded.height, matrix, false)
        val resized = Bitmap.createScaledBitmap(oriented, 224, 224, true)
        val colors = IntArray(224 * 224)
        resized.getPixels(colors, 0, 224, 0, 0, 224, 224)
        val rgb = ByteArray(colors.size * 3)
        colors.forEachIndexed { index, color ->
          rgb[index * 3] = (color shr 16).toByte()
          rgb[index * 3 + 1] = (color shr 8).toByte()
          rgb[index * 3 + 2] = color.toByte()
        }
        if (resized !== oriented) resized.recycle()
        if (oriented !== decoded) oriented.recycle()
        decoded.recycle()
        mapOf("status" to "ok", "rgb" to Base64.encodeToString(rgb, Base64.NO_WRAP))
      } catch (error: Exception) {
        mapOf("status" to "invalid", "message" to (error.message ?: "Unable to decode the photo"))
      }
    }
  }
}
