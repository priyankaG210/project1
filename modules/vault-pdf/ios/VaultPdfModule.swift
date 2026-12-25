import ExpoModulesCore
import PDFKit
import UIKit

public class VaultPdfModule: Module {
  public func definition() -> ModuleDefinition {
    Name("VaultPdf")

    AsyncFunction("inspect") { (uri: String, password: String?) -> [String: Any] in
      guard let url = self.resolveFileURL(uri), let doc = PDFDocument(url: url) else {
        throw NSError(domain: "VaultPdf", code: 1, userInfo: [NSLocalizedDescriptionKey: "Unable to open PDF file."])
      }

      if doc.isEncrypted {
        guard let pwd = password, !pwd.isEmpty else {
          return [
            "pageCount": doc.pageCount,
            "isEncrypted": true,
            "extractedText": ""
          ]
        }
        let unlocked = doc.unlock(withPassword: pwd)
        if !unlocked {
          throw NSError(domain: "VaultPdf", code: 2, userInfo: [NSLocalizedDescriptionKey: "WRONG_PDF_PASSWORD"])
        }
      }

      let maxPages = min(doc.pageCount, 5)
      var collected = [String]()
      for idx in 0..<maxPages {
        if let text = doc.page(at: idx)?.string?.trimmingCharacters(in: .whitespacesAndNewlines), !text.isEmpty {
          collected.append(text)
        }
      }

      return [
        "pageCount": doc.pageCount,
        "isEncrypted": false,
        "extractedText": collected.joined(separator: "\n\n")
      ]
    }

    AsyncFunction("unlockToBase64") { (uri: String, password: String) -> String in
      guard let url = self.resolveFileURL(uri), let doc = PDFDocument(url: url) else {
        throw NSError(domain: "VaultPdf", code: 1, userInfo: [NSLocalizedDescriptionKey: "Unable to open PDF file."])
      }
      if doc.isEncrypted && !doc.unlock(withPassword: password) {
        throw NSError(domain: "VaultPdf", code: 2, userInfo: [NSLocalizedDescriptionKey: "WRONG_PDF_PASSWORD"])
      }
      // Strictly in-memory unlocked PDF serialization — never writes plaintext PDF to disk
      guard let data = doc.dataRepresentation() else {
        throw NSError(domain: "VaultPdf", code: 3, userInfo: [NSLocalizedDescriptionKey: "Failed to serialize unlocked PDF."])
      }
      return data.base64EncodedString()
    }

    AsyncFunction("rasterizePages") { (uri: String, maxPages: Int, dpi: Double, password: String?) -> [String] in
      guard let url = self.resolveFileURL(uri), let doc = PDFDocument(url: url) else {
        throw NSError(domain: "VaultPdf", code: 1, userInfo: [NSLocalizedDescriptionKey: "Unable to open PDF file."])
      }
      if doc.isEncrypted {
        guard let pwd = password, doc.unlock(withPassword: pwd) else {
          throw NSError(domain: "VaultPdf", code: 2, userInfo: [NSLocalizedDescriptionKey: "WRONG_PDF_PASSWORD"])
        }
      }

      let cacheDir = FileManager.default.temporaryDirectory.appendingPathComponent("keepora_ephemeral/ocr_pages", isDirectory: true)
      try FileManager.default.createDirectory(at: cacheDir, withIntermediateDirectories: true)

      let scale = max(1.0, dpi / 72.0)
      let limit = min(doc.pageCount, maxPages)
      var outputUris = [String]()

      for idx in 0..<limit {
        guard let page = doc.page(at: idx) else { continue }
        let bounds = page.bounds(for: .mediaBox)
        let targetSize = CGSize(width: bounds.width * scale, height: bounds.height * scale)
        let img = page.thumbnail(of: targetSize, for: .mediaBox)
        guard let pngData = img.pngData() else { continue }

        let fileUrl = cacheDir.appendingPathComponent("page_\(UUID().uuidString).png")
        try pngData.write(to: fileUrl, options: .atomic)
        outputUris.append(fileUrl.absoluteString)
      }
      return outputUris
    }
  }

  private func resolveFileURL(_ uri: String) -> URL? {
    if uri.hasPrefix("file://") {
      return URL(string: uri)
    }
    return URL(fileURLWithPath: uri)
  }
}
