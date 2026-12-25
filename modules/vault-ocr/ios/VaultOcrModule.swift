import ExpoModulesCore
import UIKit
import Vision

public class VaultOcrModule: Module {
  public func definition() -> ModuleDefinition {
    Name("VaultOcr")

    AsyncFunction("recognizeImages") { (imageUris: [String]) -> [String: Any] in
      var pageTexts = [String]()
      var confidenceSum: Double = 0
      var confidenceCount: Int = 0

      for uri in imageUris {
        guard let url = self.resolveFileURL(uri),
              let image = UIImage(contentsOfFile: url.path),
              let cgImage = image.cgImage else {
          continue
        }

        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .accurate
        request.usesLanguageCorrection = true
        // Prioritise English (en-IN / en-US) cleanly on-device with zero network calls
        request.recognitionLanguages = ["en-IN", "en-US", "en-GB"]

        let handler = VNImageRequestHandler(cgImage: cgImage, options: [:])
        try handler.perform([request])

        let observations = request.results ?? []
        var lines = [String]()
        for obs in observations {
          guard let candidate = obs.topCandidates(1).first else { continue }
          lines.append(candidate.string)
          confidenceSum += Double(candidate.confidence)
          confidenceCount += 1
        }
        if !lines.isEmpty {
          pageTexts.append(lines.joined(separator: "\n"))
        }
      }

      let avgConf = confidenceCount > 0 ? (confidenceSum / Double(confidenceCount)) : 0.0
      return [
        "text": pageTexts.joined(separator: "\n\n"),
        "averageConfidence": avgConf
      ]
    }
  }

  private func resolveFileURL(_ uri: String) -> URL? {
    if uri.hasPrefix("file://") {
      return URL(string: uri)
    }
    return URL(fileURLWithPath: uri)
  }
}
