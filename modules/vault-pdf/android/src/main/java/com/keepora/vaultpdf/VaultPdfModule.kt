package com.keepora.vaultpdf

import android.graphics.Bitmap
import android.net.Uri
import android.util.Base64
import com.tom_roush.pdfbox.android.PDFBoxResourceLoader
import com.tom_roush.pdfbox.pdmodel.PDDocument
import com.tom_roush.pdfbox.pdmodel.encryption.InvalidPasswordException
import com.tom_roush.pdfbox.rendering.PDFRenderer
import com.tom_roush.pdfbox.text.PDFTextStripper
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.util.UUID

class VaultPdfModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("VaultPdf")

    OnCreate {
      appContext.reactContext?.let { ctx ->
        PDFBoxResourceLoader.init(ctx)
      }
    }

    AsyncFunction("inspect") { uriString: String, password: String? ->
      val file = resolveTempOrLocalFile(uriString)
      try {
        val doc = if (password.isNullOrEmpty()) {
          PDDocument.load(file)
        } else {
          PDDocument.load(file, password)
        }
        doc.use { pd ->
          val pageCount = pd.numberOfPages
          val stripper = PDFTextStripper().apply {
            startPage = 1
            endPage = minOf(pageCount, 5)
          }
          val text = stripper.getText(pd)?.trim().orEmpty()
          mapOf(
            "pageCount" to pageCount,
            "isEncrypted" to false,
            "extractedText" to text
          )
        }
      } catch (e: InvalidPasswordException) {
        if (password.isNullOrEmpty()) {
          mapOf(
            "pageCount" to 0,
            "isEncrypted" to true,
            "extractedText" to ""
          )
        } else {
          throw IllegalArgumentException("WRONG_PDF_PASSWORD")
        }
      }
    }

    AsyncFunction("unlockToBase64") { uriString: String, password: String ->
      val file = resolveTempOrLocalFile(uriString)
      try {
        PDDocument.load(file, password).use { pd ->
          // Remove PDF password strictly in memory so Keepora re-encrypts inside the vault
          pd.isAllSecurityToBeRemoved = true
          val out = ByteArrayOutputStream()
          pd.save(out)
          Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
        }
      } catch (e: InvalidPasswordException) {
        throw IllegalArgumentException("WRONG_PDF_PASSWORD")
      }
    }

    AsyncFunction("rasterizePages") { uriString: String, maxPages: Int, dpi: Float, password: String? ->
      val ctx = appContext.reactContext ?: throw IllegalStateException("React context unavailable")
      val cacheDir = File(ctx.cacheDir, "keepora_ephemeral/ocr_pages").apply { mkdirs() }
      val file = resolveTempOrLocalFile(uriString)
      val doc = if (password.isNullOrEmpty()) PDDocument.load(file) else PDDocument.load(file, password)

      val uris = mutableListOf<String>()
      doc.use { pd ->
        val renderer = PDFRenderer(pd)
        val count = minOf(pd.numberOfPages, maxPages)
        for (idx in 0 until count) {
          val bitmap: Bitmap = renderer.renderImageWithDPI(idx, dpi)
          val outFile = File(cacheDir, "page_${UUID.randomUUID()}.png")
          FileOutputStream(outFile).use { fos ->
            bitmap.compress(Bitmap.CompressFormat.PNG, 95, fos)
          }
          bitmap.recycle()
          uris.add(Uri.fromFile(outFile).toString())
        }
      }
      uris
    }
  }

  private fun resolveTempOrLocalFile(uriString: String): File {
    val parsed = Uri.parse(uriString)
    if (parsed.scheme == "content") {
      val ctx = appContext.reactContext ?: throw IllegalStateException("React context unavailable")
      val temp = File(ctx.cacheDir, "keepora_ephemeral/in_${UUID.randomUUID()}.pdf").apply {
        parentFile?.mkdirs()
      }
      ctx.contentResolver.openInputStream(parsed)?.use { input ->
        FileOutputStream(temp).use { output -> input.copyTo(output) }
      } ?: throw IllegalArgumentException("Cannot read PDF URI.")
      return temp
    }
    return File(parsed.path ?: uriString)
  }
}
