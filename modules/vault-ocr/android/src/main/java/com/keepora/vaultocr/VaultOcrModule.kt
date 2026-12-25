package com.keepora.vaultocr

import android.net.Uri
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File

class VaultOcrModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("VaultOcr")

    AsyncFunction("recognizeImages") { imageUris: List<String> ->
      val ctx = appContext.reactContext ?: throw IllegalStateException("React context unavailable")
      val recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)

      val pageTexts = mutableListOf<String>()
      var confSum = 0.0
      var confCount = 0

      try {
        for (uriString in imageUris) {
          val parsed = Uri.parse(uriString)
          val inputImage = if (parsed.scheme == "content" || parsed.scheme == "file") {
            InputImage.fromFilePath(ctx, parsed)
          } else {
            InputImage.fromFilePath(ctx, Uri.fromFile(File(uriString)))
          }

          val visionText = Tasks.await(recognizer.process(inputImage))
          val lines = mutableListOf<String>()
          for (block in visionText.textBlocks) {
            for (line in block.lines) {
              lines.add(line.text)
              val lineConf = line.confidence
              if (lineConf > 0f) {
                confSum += lineConf.toDouble()
                confCount++
              }
            }
          }
          if (lines.isNotEmpty()) {
            pageTexts.add(lines.joinToString("\n"))
          }
        }
      } finally {
        recognizer.close()
      }

      val avgConf = if (confCount > 0) confSum / confCount else 0.75
      mapOf(
        "text" to pageTexts.joinToString("\n\n"),
        "averageConfidence" to avgConf
      )
    }
  }
}
