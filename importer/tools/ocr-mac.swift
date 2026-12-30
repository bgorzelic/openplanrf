// Room-label OCR with Apple's Vision framework (macOS 13+), for the plan importer's "Import OCR results (JSON)".
// Usage:  swift tools/ocr-mac.swift plan-for-ocr.png [--upscale 2] > ocr.json
//    or:  swiftc -O tools/ocr-mac.swift -o ocr-mac && ./ocr-mac plan-for-ocr.png > ocr.json
// Output: [{"text": "Classroom", "confidence": 100, "box": [x, y, w, h]}], box in pixels of the input PNG, origin top-left,
// confidence 0-100 (Vision reports 0-1). Runs locally; nothing leaves the machine.
import CoreGraphics
import Foundation
import ImageIO
import Vision

func fail(_ msg: String) -> Never {
  FileHandle.standardError.write((msg + "\n").data(using: .utf8)!)
  exit(1)
}

var args = Array(CommandLine.arguments.dropFirst())
var upscale = 2.0
if let i = args.firstIndex(of: "--upscale"), i + 1 < args.count, let v = Double(args[i + 1]) { upscale = max(1, v); args.removeSubrange(i...(i + 1)) }
guard let path = args.first else { fail("usage: ocr-mac <image.png> [--upscale N]") }
guard let src = CGImageSourceCreateWithURL(URL(fileURLWithPath: path) as CFURL, nil),
      let input = CGImageSourceCreateImageAtIndex(src, 0, nil) else { fail("cannot read image: \(path)") }

// Small labels (10-14 px at 150 dpi) read better upscaled; boxes are mapped back to input pixels.
let W = input.width, H = input.height
var image = input
if upscale > 1 {
  let w = Int(Double(W) * upscale), h = Int(Double(H) * upscale)
  guard let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(),
                            bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { fail("cannot allocate \(w)x\(h)") }
  ctx.interpolationQuality = .high
  ctx.draw(input, in: CGRect(x: 0, y: 0, width: w, height: h))
  guard let up = ctx.makeImage() else { fail("upscale failed") }
  image = up
}

let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
request.usesLanguageCorrection = false // room codes such as 221 or B-12 are not words
request.recognitionLanguages = ["en-US"]
request.minimumTextHeight = 0 // labels are tiny relative to the sheet
do { try VNImageRequestHandler(cgImage: image, options: [:]).perform([request]) } catch { fail("Vision failed: \(error)") }

struct Item: Encodable { let text: String; let confidence: Double; let box: [Double] }
var items: [Item] = []
for obs in request.results ?? [] {
  guard let cand = obs.topCandidates(1).first else { continue }
  let b = obs.boundingBox // normalised, origin bottom-left
  let x = Double(b.minX) * Double(W), y = (1 - Double(b.maxY)) * Double(H)
  items.append(Item(text: cand.string, confidence: (Double(cand.confidence) * 1000).rounded() / 10,
                    box: [x, y, Double(b.width) * Double(W), Double(b.height) * Double(H)].map { ($0 * 10).rounded() / 10 }))
}
let enc = JSONEncoder()
enc.outputFormatting = [.prettyPrinted, .withoutEscapingSlashes]
FileHandle.standardOutput.write(try! enc.encode(items))
FileHandle.standardOutput.write("\n".data(using: .utf8)!)
