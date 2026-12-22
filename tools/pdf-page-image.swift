// Dump the largest raster image of one PDF page as a binary PPM (P6), untouched.
//
// Used to pull the pixel-art collage out of the PIONEER 21-season merchandise notes
// (page 3 holds a single 1280x914 8-bit RGB image). CoreGraphics only, nothing to install.
//
// Usage:
//   swift tools/pdf-page-image.swift <file.pdf> <page number, 1-based> <out.ppm>
import CoreGraphics
import Foundation

let args = CommandLine.arguments
guard args.count == 4, let pageNo = Int(args[2]) else {
  FileHandle.standardError.write("usage: swift pdf-page-image.swift <file.pdf> <page> <out.ppm>\n".data(using: .utf8)!)
  exit(2)
}
guard let doc = CGPDFDocument(URL(fileURLWithPath: args[1]) as CFURL),
      let page = doc.page(at: pageNo), let pageDict = page.dictionary else {
  FileHandle.standardError.write("cannot open page \(pageNo)\n".data(using: .utf8)!)
  exit(1)
}

func intValue(_ d: CGPDFDictionaryRef, _ key: String) -> Int {
  var v: CGPDFInteger = 0
  return CGPDFDictionaryGetInteger(d, key, &v) ? Int(v) : 0
}

var best: (w: Int, h: Int, data: Data)? = nil
var resources: CGPDFDictionaryRef? = nil
var xobjects: CGPDFDictionaryRef? = nil
if CGPDFDictionaryGetDictionary(pageDict, "Resources", &resources), let res = resources,
   CGPDFDictionaryGetDictionary(res, "XObject", &xobjects), let xo = xobjects {
  var keys: [String] = []
  CGPDFDictionaryApplyBlock(xo, { key, _, _ in keys.append(String(cString: key)); return true }, nil)
  for key in keys {
    var stream: CGPDFStreamRef? = nil
    guard CGPDFDictionaryGetStream(xo, key, &stream), let st = stream,
          let sd = CGPDFStreamGetDictionary(st) else { continue }
    var subtype: UnsafePointer<CChar>? = nil
    guard CGPDFDictionaryGetName(sd, "Subtype", &subtype), let s = subtype, String(cString: s) == "Image" else { continue }
    let w = intValue(sd, "Width"), h = intValue(sd, "Height")
    var format = CGPDFDataFormat.raw
    guard intValue(sd, "BitsPerComponent") == 8,
          let data = CGPDFStreamCopyData(st, &format) as Data?,
          format == .raw, data.count == w * h * 3 else { continue }   // 8-bit RGB only
    if best == nil || w * h > best!.w * best!.h { best = (w, h, data) }
  }
}
guard let img = best else {
  FileHandle.standardError.write("no 8-bit RGB image on page \(pageNo)\n".data(using: .utf8)!)
  exit(1)
}
var out = "P6\n\(img.w) \(img.h)\n255\n".data(using: .ascii)!
out.append(img.data)
try out.write(to: URL(fileURLWithPath: args[3]))
print("wrote \(args[3]) \(img.w)x\(img.h)")
